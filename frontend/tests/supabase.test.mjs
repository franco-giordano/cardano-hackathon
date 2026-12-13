import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { supabase } from "../lib/storage/supabase";
import { StorageConflict, StorageUnavailable } from "../lib/storage/types";

const chain = "preprod";
const id = "cafe";
const uuid = "123e4567-e89b-42d3-a456-426614174000";
const hash = "ab".repeat(32);
const photo = { path: "preprod/cafe/one.webp", alt: "Entrada" };
const deployment = { merchantSeed: { txHash: hash, outputIndex: 2 } };
const presentation = { shop: "Café", purpose: "Un horno", neighborhood: "Palermo", photo: null, photoAlt: "" };
const publication = { deployment, presentation };
const campaignRow = { deployment, shop: "Café", purpose: "Un horno", neighborhood: "Palermo", photo: null, photo_alt: "" };
const submissionRow = { tx_hash: hash, campaign_id: id, draft_id: uuid, status: "included", confirmed_at: "today" };
const now = 1_800_000_000_000;
const draft = {
  id: uuid, chain, campaign: id, stage: "payer", operation: "redeem", merchant: "Café", amount: "5",
  tx: { txHash: hash }, version: 0, updated: now, expires: now + 1000,
};
const request = {
  id: uuid, address: "addr_test1merchant", shop: "Café", neighborhood: "Palermo", purpose: "Horno",
  amount: "2500000", bonus: 2500, days: 30, weeks: 8,
};
let http;
let store;

beforeEach(() => {
  http = vi.fn(async (url) => { throw new Error("Unexpected request to " + url); });
  vi.stubGlobal("fetch", http);
  store = supabase("https://storage.example", "test-key", chain);
});
afterEach(() => vi.unstubAllGlobals());

const data = (body, init) => Response.json(body, init);
const empty = () => new Response(null, { status: 204 });
const conflict = () => data({ code: "23505", message: "duplicate" }, { status: 409 });

function call(index) {
  const [url, options] = http.mock.calls[index];
  return { url: new URL(url), ...options, body: typeof options?.body === "string" ? JSON.parse(options.body) : options?.body };
}

it("pages campaign ids by the last id and scopes every query to the chain", async () => {
  const first = Array.from({ length: 500 }, (_, index) => ({ id: String(index).padStart(3, "0") }));
  http.mockResolvedValueOnce(data(first)).mockResolvedValueOnce(data([{ id: "500" }])).mockResolvedValueOnce(data([]));
  const ids = await store.campaigns.list();
  expect(ids).toHaveLength(501);
  expect(ids.at(-1)).toBe("500");
  expect(Object.fromEntries(call(1).url.searchParams)).toMatchObject({ chain: "eq.preprod", id: "gt.499", limit: "500", order: "id.asc" });
});

it("turns duplicate imports into skipped updates or a deployment conflict", async () => {
  http.mockResolvedValueOnce(conflict()).mockResolvedValueOnce(data([campaignRow]));
  await expect(store.campaigns.register(id, publication)).resolves.toBe("skipped");
  http.mockResolvedValueOnce(conflict()).mockResolvedValueOnce(data([campaignRow])).mockResolvedValueOnce(empty());
  await expect(store.campaigns.register(id, { deployment, presentation: { ...presentation, shop: "Nuevo Café" } }))
    .resolves.toBe("updated");
  expect(call(4)).toMatchObject({ method: "PATCH", body: { shop: "Nuevo Café" } });
  expect(call(4).body).not.toHaveProperty("gallery");
  http.mockResolvedValueOnce(conflict()).mockResolvedValueOnce(data([campaignRow]));
  await expect(store.campaigns.register(id, { ...publication, deployment: {} })).rejects.toBeInstanceOf(StorageConflict);
});

it("copies staged opening photos before publishing and removes staging only after persistence", async () => {
  http.mockResolvedValueOnce(data([])).mockResolvedValueOnce(data({ Key: photo.path })).mockResolvedValueOnce(empty()).mockResolvedValueOnce(data([]));
  await expect(store.campaigns.register(id, { ...publication, openingPhotos: [photo] })).resolves.toBe("created");
  expect(call(1).url.pathname).toBe("/storage/v1/object/copy");
  expect(call(1).body).toMatchObject({ bucketId: "campaign-request-images", sourceKey: photo.path, destinationBucket: "campaign-images" });
  expect(call(2).body).toMatchObject({ id, chain, gallery: [photo], gallery_revision: expect.any(String) });
  expect(call(3)).toMatchObject({ method: "DELETE", body: { prefixes: [photo.path] } });
});

it("reads the stored gallery and checks the revision before saving it", async () => {
  http.mockResolvedValueOnce(data([{ gallery: [photo], gallery_revision: uuid }]));
  await expect(store.media.get(id)).resolves.toEqual({ photos: [photo], revision: uuid });
  http.mockResolvedValueOnce(data([{ id }])).mockResolvedValueOnce(data([]));
  await store.media.save(id, uuid, [photo], { shop: "Nuevo Café" });
  expect(call(1).url.searchParams.get("gallery_revision")).toBe("eq." + uuid);
  expect(call(1).body).toMatchObject({ shop: "Nuevo Café", gallery: [photo] });
  await expect(store.media.save(id, null, [])).rejects.toBeInstanceOf(StorageConflict);
  expect(call(2).url.searchParams.get("gallery_revision")).toBe("is.null");
  expect(store.media.publicUrl(photo.path)).toBe("https://storage.example/storage/v1/object/public/campaign-images/" + photo.path);
});

it("handles repeated photo uploads and checks that a staged photo exists", async () => {
  const refused = () => data({ message: "already exists" }, { status: 400 });
  http.mockResolvedValueOnce(refused()).mockResolvedValueOnce(data({ name: photo.path }));
  await store.media.stage(photo.path, Buffer.from("webp"));
  expect(call(0).url.pathname).toContain("campaign-request-images");
  expect(call(1).url.pathname).toContain("/object/info/");
  http.mockResolvedValueOnce(data({ name: photo.path }));
  await expect(store.media.staged(photo.path)).resolves.toBe(true);
  http.mockResolvedValueOnce(refused()).mockResolvedValueOnce(data({ name: photo.path }));
  await expect(store.media.upload(photo.path, Buffer.from("webp"), true)).resolves.toBeUndefined();
  expect(call(3).url.pathname).toContain("campaign-images");
  http.mockResolvedValueOnce(refused());
  await expect(store.media.upload(photo.path, Buffer.from("webp"))).rejects.toBeInstanceOf(StorageUnavailable);
});

it("stores campaign requests idempotently and serializes approval using the previous draft id", async () => {
  http.mockResolvedValueOnce(empty())
    .mockResolvedValueOnce(data([{ request, draft_id: null }]))
    .mockResolvedValueOnce(data([{ request, draft_id: uuid, created_at: "today" }]))
    .mockResolvedValueOnce(data([{ id: uuid }]))
    .mockResolvedValueOnce(data([]));
  await store.requests.create(request);
  expect(call(0).url.searchParams.get("on_conflict")).toBe("chain,id");
  expect(call(0).body).toMatchObject({ chain, id: uuid, request });
  await expect(store.requests.get(uuid)).resolves.toEqual({ request, draftId: null });
  await expect(store.requests.list(uuid)).resolves.toEqual([{ request, draftId: uuid, createdAt: "today" }]);
  expect(call(2).url.searchParams.get("id")).toBe("gt." + uuid);
  await expect(store.requests.approve(uuid, null, uuid)).resolves.toBeUndefined();
  expect(call(3).url.searchParams.get("draft_id")).toBe("is.null");
  await expect(store.requests.approve(uuid, uuid, uuid)).rejects.toBeInstanceOf(StorageConflict);
  expect(call(4).url.searchParams.get("draft_id")).toBe("eq." + uuid);
});

it("persists a draft on its chain and cleans up only expired eligible rows", async () => {
  await expect(store.drafts.create({ ...draft, chain: "preview" })).rejects.toBeInstanceOf(StorageConflict);
  expect(http).not.toHaveBeenCalled();
  http.mockResolvedValueOnce(empty())
    .mockResolvedValueOnce(data([{
      id: uuid, chain, campaign_id: id, operation: "redeem", stage: "payer", merchant: "Café", amount: "5",
      tx: draft.tx, version: 0, updated_at: new Date(now).toISOString(), expires_at: new Date(draft.expires).toISOString(),
    }]))
    .mockResolvedValueOnce(new Response(null, { status: 200, headers: { "content-range": "0-2/3" } }));
  await store.drafts.create(draft);
  expect(call(0).body).toMatchObject({ chain, stage: "payer", expires_at: new Date(draft.expires).toISOString() });
  await expect(store.drafts.get(uuid)).resolves.toMatchObject(draft);
  await expect(store.drafts.cleanup(now)).resolves.toBe(3);
  expect(call(2).url.searchParams.get("or")).toContain("stage.in.(payer,merchant)");
  expect(call(2).url.searchParams.get("expires_at")).toBe("lte." + new Date(now).toISOString());
});

it("tracks a unique submission per draft and keeps an already confirmed result", async () => {
  http.mockResolvedValueOnce(empty())
    .mockResolvedValueOnce(conflict()).mockResolvedValueOnce(data([submissionRow]))
    .mockResolvedValueOnce(conflict()).mockResolvedValueOnce(data([{ ...submissionRow, draft_id: "other" }]))
    .mockResolvedValueOnce(data([])).mockResolvedValueOnce(data([submissionRow]))
    .mockResolvedValueOnce(new Response(null, { status: 200, headers: { "content-range": "0-2/3" } }));
  await expect(store.submissions.begin(draft)).resolves.toMatchObject({ hash, draft: uuid, status: "submitting" });
  await expect(store.submissions.begin(draft)).resolves.toMatchObject({ status: "included", confirmed: "today" });
  await expect(store.submissions.begin(draft)).rejects.toBeInstanceOf(StorageConflict);
  await expect(store.submissions.finish(hash, "submitted")).resolves.toMatchObject({ status: "included", confirmed: "today" });
  expect(call(5).url.searchParams.get("confirmed_at")).toBe("is.null");
  expect(call(5).body).toEqual({ status: "submitted", confirmed_at: null });
  await expect(store.submissions.revision(id)).resolves.toBe("3");
  expect(call(7).url.searchParams.get("confirmed_at")).toBe("not.is.null");
});
