import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import sharp from "sharp";
import { normalizeCampaignImage } from "../campaign-image-server";
import { CAMPAIGN_REQUEST_IMAGES_BUCKET } from "../campaign-media";
import { campaignRequest, openingPhotos } from "../campaign-request";
import { sendDraft } from "../submission";
import { storageConfig } from "./config";
import { importCampaigns } from "./import-campaigns";
import { supabase } from "./supabase";
import { change, normalize, StorageConflict, StorageUnavailable, type YapaStorage, type CampaignStore, type Draft, type Publication } from "./types";

const ref = { txHash: "a".repeat(64), outputIndex: 0 };
const settings = { seedUtxo: ref, authKeyHash: "b".repeat(56), applyDelay: 60_000 };
const deployment = { campaignSettings: settings, registry: settings, merchantSeed: ref };
const campaign = normalize("cafe-lo-de-marta", deployment);

function submissionFixture(t: TestContext, changes: Partial<Draft> = {}) {
  const now = Date.now();
  const draft: Draft = {
    id: randomUUID(), chain: "preprod", campaign: "cafe", operation: "redeem", merchant: "Café",
    stage: "submitting", expires: now + 60_000, version: 2, updated: now,
    tx: { kind: "BuiltTx", version: 1, txHash: ref.txHash, built: {}, witnesses: "82" },
    ...changes,
  };
  const record = { hash: draft.tx.txHash, campaign: draft.campaign, draft: draft.id, status: "submitting" as const };
  const storage = {
    campaigns: {
      list: async () => [], get: async () => null,
      register: t.mock.fn<CampaignStore["register"]>(async () => "created"),
    },
    drafts: {
      create: async () => {}, get: t.mock.fn<YapaStorage["drafts"]["get"]>(async () => draft),
      update: t.mock.fn<YapaStorage["drafts"]["update"]>(async (previous, stage, tx) =>
        ({ ...previous, stage, tx, version: previous.version + 1 })),
      cleanup: async () => 0,
    },
    submissions: {
      get: t.mock.fn<YapaStorage["submissions"]["get"]>(async () => record),
      begin: t.mock.fn<YapaStorage["submissions"]["begin"]>(async () => record),
      finish: t.mock.fn<YapaStorage["submissions"]["finish"]>(async (_, status) => ({ ...record, status })),
      revision: async () => "0",
    },
  } satisfies YapaStorage;
  const lookup = t.mock.fn<Parameters<typeof sendDraft>[0]["lookup"]>(async () => "missing");
  const send = t.mock.fn<Parameters<typeof sendDraft>[0]["send"]>(async () => {});
  return { draft, now, storage, lookup, send };
}

test("an opening publishes its metadata before sending the signed transaction", async t => {
  const fixture = submissionFixture(t, { operation: "open", publication: campaign });
  const { draft, storage, lookup, send } = fixture;
  const events: string[] = [];
  storage.campaigns.register.mock.mockImplementationOnce(async (id, publication) => {
    assert.equal(id, draft.campaign);
    assert.deepEqual(publication, campaign);
    events.push("publish");
    return "created";
  });
  send.mock.mockImplementationOnce(async tx => {
    assert.deepEqual(tx, draft.tx);
    events.push("send");
  });

  assert.equal(await sendDraft({ ...fixture, recovering: false }), "submitted");
  assert.deepEqual(events, ["publish", "send"]);
  assert.equal(lookup.mock.callCount(), 0);
  assert.deepEqual(storage.submissions.finish.mock.calls.map(call => call.arguments), [[draft.tx.txHash, "submitted"]]);
  assert.deepEqual(storage.drafts.update.mock.calls.map(call => call.arguments), [[draft, "submitted", draft.tx]]);
});

test("recovery gives the first sender time to complete before resending a missing transaction", async t => {
  const fixture = submissionFixture(t);
  const { draft, storage, lookup, send } = fixture;
  assert.equal(await sendDraft({ ...fixture, recovering: true }), "busy");
  assert.deepEqual(lookup.mock.calls.map(call => call.arguments), [[draft.tx.txHash]]);
  assert.equal(storage.drafts.update.mock.callCount(), 0);
  assert.equal(send.mock.callCount(), 0);
});

test("a stale worker cannot send after another worker advances the draft version", async t => {
  const fixture = submissionFixture(t);
  const { draft, storage, send } = fixture;
  storage.drafts.get.mock.mockImplementationOnce(async () => ({ ...draft, version: draft.version + 1 }));
  assert.equal(await sendDraft({ ...fixture, recovering: false }), "busy");
  assert.equal(send.mock.callCount(), 0);
  assert.equal(storage.submissions.finish.mock.callCount(), 0);
});

test("a transport error can be reconciled by looking up the submitted hash", async t => {
  const fixture = submissionFixture(t);
  const { draft, storage, send, lookup } = fixture;
  send.mock.mockImplementationOnce(async () => { throw new Error("Connection closed"); });
  lookup.mock.mockImplementationOnce(async () => "included");
  assert.equal(await sendDraft({ ...fixture, recovering: false }), "submitted");
  assert.deepEqual(lookup.mock.calls.map(call => call.arguments), [[draft.tx.txHash]]);
  assert.deepEqual(storage.submissions.finish.mock.calls[0]?.arguments, [draft.tx.txHash, "included"]);
  assert.deepEqual(storage.drafts.update.mock.calls.map(call => call.arguments), [[draft, "submitted", draft.tx]]);
});

test("a finish conflict succeeds only if another worker already marked the draft submitted", async t => {
  const fixture = submissionFixture(t);
  const { draft, storage, send } = fixture;
  const conflict = new StorageConflict();
  storage.drafts.update.mock.mockImplementation(async () => { throw conflict; });
  send.mock.mockImplementationOnce(async () => {
    storage.drafts.get.mock.mockImplementationOnce(async () => ({ ...draft, stage: "submitted" }));
  });
  assert.equal(await sendDraft({ ...fixture, recovering: false }), "submitted");

  await assert.rejects(sendDraft({ ...fixture, recovering: false }), error => error === conflict);
});

test("Supabase draft updates are scoped to the chain, current stage, and version", async t => {
  const { draft } = submissionFixture(t);
  const updatedAt = draft.updated + 1_000;
  const row = {
    id: draft.id, chain: draft.chain, campaign_id: draft.campaign, operation: draft.operation,
    merchant: draft.merchant, stage: "submitted", amount: null, publication: null, tx: draft.tx,
    version: draft.version + 1, expires_at: new Date(draft.expires).toISOString(),
    updated_at: new Date(updatedAt).toISOString(),
  };
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json([]));
  fetch.mock.mockImplementationOnce(async () => Response.json([row]));
  const { drafts } = supabase("https://storage.example.test", "test", draft.chain);
  const updated = await drafts.update(draft, "submitted", draft.tx);
  assert.deepEqual(updated, {
    ...draft, stage: "submitted", version: draft.version + 1, updated: updatedAt,
    amount: undefined, publication: undefined,
  });
  const [request, init] = fetch.mock.calls[0].arguments;
  const url = new URL(String(request));
  assert.equal(url.pathname, "/rest/v1/transaction_drafts");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    chain: "eq.preprod", id: `eq.${draft.id}`, stage: "eq.submitting", version: `eq.${draft.version}`, select: "*",
  });
  assert.equal(init?.method, "PATCH");
  assert.deepEqual(JSON.parse(String(init?.body)), { stage: "submitted", tx: draft.tx, version: draft.version + 1 });
  await assert.rejects(drafts.update(draft, "submitted", draft.tx), StorageConflict);
});

async function contracts(storeFor: (chain: string) => YapaStorage) {
  const prefix = Date.now().toString();
  const chain = `devnet-${prefix}`;
  const store = storeFor(chain);
  const restarted = storeFor(chain);
  const reset = storeFor(`devnet-${Number(prefix) + 1}`);

  assert.equal(await store.campaigns.register("cafe", campaign), "created");
  assert.equal(await restarted.campaigns.register("cafe", campaign), "skipped");
  const edited = { ...campaign, presentation: { ...campaign.presentation, shop: "New name" } };
  assert.equal(await restarted.campaigns.register("cafe", edited), "updated");
  await assert.rejects(store.campaigns.register("cafe", {
    ...campaign, deployment: { ...deployment, merchantSeed: { ...ref, outputIndex: 1 } },
  }), StorageConflict);
  assert.deepEqual(await store.campaigns.list(), ["cafe"]);
  assert.deepEqual(await reset.campaigns.list(), []);
  assert.deepEqual(await store.campaigns.get("cafe"), edited);

  const draft: Draft = {
    id: randomUUID(), chain, campaign: "cafe", operation: "redeem", merchant: "Café", stage: "payer", amount: "100",
    expires: Date.now() + 60_000, version: 0, updated: Date.now(),
    tx: { kind: "BuiltTx", version: 1, txHash: ref.txHash, built: {} },
  };
  await store.drafts.create(draft);
  assert.equal(await reset.drafts.get(draft.id), null);
  const partlySigned = { ...draft.tx, witnesses: "81" };
  const signed = { ...draft.tx, witnesses: "82" };
  const merchant = await store.drafts.update(draft, "merchant", partlySigned);
  assert.deepEqual(await restarted.drafts.get(draft.id), merchant);
  const race = await Promise.allSettled([
    store.drafts.update(merchant, "submitting", signed),
    restarted.drafts.update(merchant, "submitting", signed),
  ]);
  const acquired = race.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
  assert.equal(acquired.length, 1);
  assert.equal(race.filter(result => result.status === "rejected" && result.reason instanceof StorageConflict).length, 1);

  const tracked = await store.submissions.begin(acquired[0]);
  assert.equal(tracked.status, "submitting");
  assert.equal(await reset.submissions.get(ref.txHash), null);
  // Another server sees the hash on chain after the original process stopped.
  const revision = await store.submissions.revision("cafe");
  const recovered = await sendDraft({
    storage: restarted, draft: acquired[0], now: Date.now(), recovering: true,
    lookup: async hash => { assert.equal(hash, ref.txHash); return "included"; },
    send: async () => { assert.fail("A confirmed transaction should not be sent again"); },
  });
  assert.equal(recovered, "submitted");
  assert.equal((await store.drafts.get(draft.id))?.stage, "submitted");
  assert.equal((await restarted.submissions.get(ref.txHash))?.status, "included");
  await store.submissions.finish(ref.txHash, "submitted");
  assert.equal((await store.submissions.get(ref.txHash))?.status, "included");
  assert.notEqual(await store.submissions.revision("cafe"), revision);
  assert.equal(await store.submissions.revision("elsewhere"), "0");

  const retry = { ...draft, id: randomUUID(), tx: { ...signed, txHash: "b".repeat(64) } };
  await store.drafts.create(retry);
  const pending = await store.drafts.update(retry, "submitting", retry.tx);
  const first = await sendDraft({
    storage: store, draft: pending, now: Date.now(), recovering: false, lookup: async () => "missing",
    send: async () => { throw new Error("Connection lost"); },
  });
  assert.equal(first, "unavailable");
  assert.equal((await store.submissions.get(retry.tx.txHash))?.status, "submitting");
  const cannotSend = async () => assert.fail("A missing or uncertain lookup must not send an expired draft");
  assert.equal(await sendDraft({
    storage: restarted, draft: pending, now: pending.expires, recovering: true,
    lookup: async () => "missing", send: cannotSend,
  }), "expired");
  assert.equal(await sendDraft({
    storage: restarted, draft: pending, now: Date.now(), recovering: true,
    lookup: async () => "unknown", send: cannotSend,
  }), "unavailable");
  const events: string[] = [];
  const again = await sendDraft({
    storage: restarted, draft: { ...pending, updated: 0 }, now: Date.now(), recovering: true,
    lookup: async () => { events.push("lookup"); return "missing"; },
    send: async tx => { assert.deepEqual(tx, retry.tx); events.push("send"); },
  });
  assert.equal(again, "submitted");
  assert.deepEqual(events, ["lookup", "send"]);

  const expired = { ...draft, id: randomUUID(), operation: "open" as const, campaign: "unpublished", expires: Date.now() - 1 };
  await store.drafts.create(expired);
  assert.equal(await store.drafts.cleanup(Date.now() + 60_000), 1);
  assert.equal(await store.drafts.get(expired.id), null);
  assert.equal((await store.drafts.get(draft.id))?.stage, "submitted");
}

const url = process.env.TEST_SUPABASE_URL;
const secret = process.env.TEST_SUPABASE_SECRET_KEY;
test("Supabase storage contract", { skip: !url || !secret }, async () => {
  await contracts(chain => supabase(url!, secret!, chain));
});

test("campaign images are normalized and stripped of source metadata", async () => {
  const source = await sharp({
    create: { width: 40, height: 20, channels: 3, background: "red" },
  }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const result = await normalizeCampaignImage(source, "image/jpeg");
  const metadata = await sharp(result).metadata();
  assert.equal(metadata.format, "webp");
  assert.equal(metadata.width, 960);
  assert.equal(metadata.height, 640);
  assert.equal(metadata.exif, undefined);
  await assert.rejects(normalizeCampaignImage(source, "image/png"));
  await assert.rejects(normalizeCampaignImage(Buffer.from("not an image"), "image/jpeg"));
});

test("Supabase gallery survives reconnects and rejects anonymous writes and stale revisions", { skip: !url || !secret }, async () => {
  const chain = `devnet-${Date.now()}`;
  const first = supabase(url!, secret!, chain);
  const second = supabase(url!, secret!, chain);
  const id = "gallery";
  await first.campaigns.register(id, campaign);
  const path = `${chain}/${id}/${randomUUID()}.webp`;
  const image = await normalizeCampaignImage(await readFile(new URL("../../seed/shops/cafe-lo-de-marta.jpg", import.meta.url)));
  const photo = { path, alt: "Mostrador" };
  const key = process.env.TEST_SUPABASE_ANON_KEY;
  assert.ok(key);
  try {
    await first.media.upload(path, image);
    assert.deepEqual(await second.media.get(id), { photos: [], revision: null });
    await first.media.save(id, null, [photo]);
    await assert.rejects(second.media.save(id, null, []), StorageConflict);
    const saved = await second.media.get(id);
    assert.deepEqual(saved?.photos, [photo]);
    assert.ok(saved?.revision);
    const download = await fetch(second.media.publicUrl(path));
    assert.equal(download.status, 200);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), image);
    const write = await fetch(`${url}/storage/v1/object/campaign-images/${chain}/${id}/anon.webp`, {
      method: "POST", headers: { apikey: key, "Content-Type": "image/webp" }, body: new Uint8Array(image),
    });
    assert.equal(write.ok, false);
    await second.media.save(id, saved.revision, []);
    await assert.rejects(first.media.save(id, saved.revision, [photo]), StorageConflict);
  } finally {
    await first.media.remove(path);
  }
});

test("opening photos stay private until registration and retries preserve gallery edits", { skip: !url || !secret }, async () => {
  const chain = `devnet-${Date.now()}`;
  const store = supabase(url!, secret!, chain);
  const request = campaignRequest.parse({ id: randomUUID(), shop: "Café", neighborhood: "Palermo", purpose: "Para el horno",
    address: "test address", amount: "1000000", days: 15, weeks: 4, bonus: 3000,
    photos: [{ digest: "a".repeat(64), alt: "Entrada" }, { digest: "b".repeat(64), alt: "Mostrador" }],
  });
  const photos = openingPhotos(chain, request);
  const publication = { ...campaign, openingPhotos: photos };
  const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: "blue" } }).webp().toBuffer();
  try {
    assert.equal(await store.media.staged(photos[0].path), false);
    for (const { path } of photos) {
      await store.media.stage(path, bytes);
      await store.media.stage(path, bytes);
      assert.equal(await store.media.staged(path), true);
      assert.equal((await fetch(store.media.publicUrl(path))).ok, false);
      assert.equal((await fetch(`${url}/storage/v1/object/public/${CAMPAIGN_REQUEST_IMAGES_BUCKET}/${path}`)).ok, false);
    }
    await store.requests.create(request);
    assert.deepEqual((await store.requests.get(request.id))?.request, request);
    assert.equal(await store.media.get(request.id), null);
    assert.equal(await store.campaigns.register(request.id, publication), "created");
    const gallery = await store.media.get(request.id);
    assert.ok(gallery?.revision);
    assert.deepEqual(gallery.photos, photos);
    for (const { path } of photos) {
      const download = await fetch(store.media.publicUrl(path));
      assert.equal(download.status, 200);
      assert.deepEqual(Buffer.from(await download.arrayBuffer()), bytes);
      assert.equal(await store.media.staged(path), false);
    }
    await store.media.save(request.id, gallery.revision, [photos[1]]);
    await store.media.remove(photos[0].path);
    assert.equal(await store.campaigns.register(request.id, publication), "skipped");
    assert.deepEqual((await store.media.get(request.id))?.photos, [photos[1]]);
    assert.equal((await fetch(store.media.publicUrl(photos[0].path))).ok, false);
  } finally {
    await Promise.all(photos.map(({ path }) => store.media.remove(path)));
  }
});

test("public API roles cannot read storage tables", { skip: !url }, async () => {
  const key = process.env.TEST_SUPABASE_ANON_KEY;
  assert.ok(key);
  for (const table of ["campaigns", "transaction_drafts", "transaction_submissions"]) {
    const response = await fetch(`${url}/rest/v1/${table}`, { headers: { apikey: key } });
    assert.ok(response.status === 401 || response.status === 403, `Unexpected response for ${table}: ${response.status}`);
  }
});

test("import validates both file formats, preserves backups and reports conflicts", async t => {
  const source = await mkdtemp(join(tmpdir(), "yapa-campaigns-"));
  t.after(() => rm(source, { recursive: true, force: true }));
  const records = new Map<string, Publication>();
  const store: CampaignStore = {
    async list() { return [...records.keys()]; },
    async get(id) { return records.get(id) ?? null; },
    async register(id, record) {
      const result = change(records.get(id) ?? null, record);
      records.set(id, record);
      return result;
    },
  };
  const options = { folder: source, store };
  await writeFile(join(source, "cafe-lo-de-marta.json"), JSON.stringify(deployment));
  await writeFile(join(source, "another.json"), JSON.stringify(campaign));
  await writeFile(join(source, "bad.json"), "{}");
  assert.deepEqual(await importCampaigns({ ...options, dryRun: true }), { created: 2, updated: 0, skipped: 0, rejected: 1 });
  assert.deepEqual(await store.list(), []);
  assert.deepEqual(await importCampaigns(options), { created: 2, updated: 0, skipped: 0, rejected: 1 });
  assert.deepEqual(await store.get("cafe-lo-de-marta"), campaign);
  assert.deepEqual(await importCampaigns(options), { created: 0, updated: 0, skipped: 2, rejected: 1 });
  await writeFile(join(source, "another.json"), JSON.stringify({ ...deployment, merchantSeed: { ...ref, outputIndex: 1 } }));
  assert.deepEqual(await importCampaigns({ ...options, ids: ["another"] }), { created: 0, updated: 0, skipped: 0, rejected: 1 });
  assert.equal((await readdir(source)).length, 3);
});

test("backend selection and connection failures", async () => {
  assert.throws(() => storageConfig({}), StorageUnavailable);
  assert.deepEqual(storageConfig({ SUPABASE_URL: "http://127.0.0.1", SUPABASE_SECRET_KEY: "test" }), {
    url: "http://127.0.0.1", key: "test",
  });
  const unavailable = supabase("http://127.0.0.1:1", "test", "preprod");
  await assert.rejects(unavailable.campaigns.register("cafe", campaign), StorageUnavailable);
});
