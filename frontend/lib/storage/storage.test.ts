import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { sendDraft } from "../submission";
import { storageConfig } from "./config";
import { filesystem } from "./filesystem";
import { importCampaigns } from "./import-campaigns";
import { supabase } from "./supabase";
import { normalize, StorageConflict, StorageUnavailable, type AdelantoStorage, type Draft } from "./types";

const ref = { txHash: "a".repeat(64), outputIndex: 0 };
const settings = { seedUtxo: ref, authKeyHash: "b".repeat(56), applyDelay: 60_000 };
const deployment = { campaignSettings: settings, registry: settings, merchantSeed: ref };
const campaign = normalize("cafe-lo-de-marta", deployment);

async function contracts(storeFor: (chain: string) => AdelantoStorage) {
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

test("filesystem storage contract", async t => {
  const root = await mkdtemp(join(tmpdir(), "adelanto-storage-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await contracts(chain => filesystem(root, chain));
});

const url = process.env.TEST_SUPABASE_URL;
const secret = process.env.TEST_SUPABASE_SECRET_KEY;
test("Supabase storage contract", { skip: !url || !secret }, async () => {
  await contracts(chain => supabase(url!, secret!, chain));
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
  const source = await mkdtemp(join(tmpdir(), "adelanto-campaigns-"));
  const target = await mkdtemp(join(tmpdir(), "adelanto-storage-"));
  t.after(() => Promise.all([source, target].map(dir => rm(dir, { recursive: true, force: true }))));
  const store = filesystem(target, "preprod").campaigns;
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
  assert.equal(storageConfig({}).backend, "filesystem");
  assert.throws(() => storageConfig({ ADELANTO_STORAGE: "supabase" }), StorageUnavailable);
  const unavailable = supabase("http://127.0.0.1:1", "test", "preprod");
  await assert.rejects(unavailable.campaigns.register("cafe", campaign), StorageUnavailable);
});
