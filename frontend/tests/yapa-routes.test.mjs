import { createHash } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  catalog: vi.fn(), prepare: vi.fn(), submit: vi.fn(), publicNetwork: vi.fn(), openingRequestStatus: vi.fn(),
  readRedemption: vi.fn(), requestOpening: vi.fn(), txStatus: vi.fn(),
  campaignEditContext: vi.fn(), openingPhotoContext: vi.fn(), signature: vi.fn(), normalize: vi.fn(),
}));
vi.mock("@/lib/yapa-server", () => ({
  ...api,
  YapaError: class extends Error { constructor(message, status = 400) { super(message); this.status = status; } },
}));
vi.mock("@/lib/indexer", () => ({ measuring: false, indexerCallCount: () => 0 }));
vi.mock("@/lib/campaign-image-server", () => ({ normalizeCampaignImage: api.normalize }));
vi.mock("cardano-hackathon-off-chain/node", () => ({ checkSignature: api.signature }));

import { GET, POST } from "../app/api/yapa/route";
import { POST as mediaPost } from "../app/api/yapa/media/route";
import { YapaError } from "../lib/yapa-server";
import { StorageConflict, StorageUnavailable } from "../lib/storage/types";

const endpoint = "https://yapa.example/api/yapa";
const revision = "123e4567-e89b-42d3-a456-426614174000";
const address = "addr_test1merchant";
const bytes = Buffer.from("image fixture");
const digest = createHash("sha256").update(bytes).digest("hex");
const photos = [
  { path: "preprod/cafe/one.webp", alt: "Mostrador" },
  { path: "preprod/cafe/two.webp", alt: "Local" },
];

function json(url, value) {
  return new Request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) });
}

function signed(edit, overrides = {}, image) {
  const form = new FormData();
  form.set("payload", JSON.stringify({
    id: "cafe", address, revision, edit, proof: { key: "ab", signature: "cd" },
    expires: Date.now() + 60_000, ...overrides,
  }));
  if (image) form.set("image", new Blob([image], { type: "image/png" }), "image.png");
  return new Request(endpoint + "/media", { method: "POST", body: form });
}

let media;
beforeEach(() => {
  vi.resetAllMocks();
  media = { save: vi.fn(), remove: vi.fn(), upload: vi.fn(), stage: vi.fn() };
  api.signature.mockResolvedValue(true);
  api.normalize.mockResolvedValue(Buffer.from("normalized"));
  api.campaignEditContext.mockResolvedValue({ chain: "preprod", gallery: { revision, photos }, media });
  api.openingPhotoContext.mockResolvedValue({ path: "preprod/cafe/pending.webp", media });
});

it.each([
  ["config", "publicNetwork", []], ["opening=abc", "openingRequestStatus", ["abc"]], ["tx=abc", "txStatus", ["abc"]],
  ["draft=abc", "readRedemption", ["abc"]], ["id=cafe&address=wallet", "catalog", ["cafe", "wallet"]],
])("dispatches GET %s and returns the service result", async (query, operation, args) => {
  api[operation].mockResolvedValue({ result: operation });
  const response = await GET(new Request(endpoint + "?" + query));
  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toEqual({ result: operation });
  expect(api[operation]).toHaveBeenCalledWith(...args);
});

it.each([
  [{ operation: "catalog", address, addresses: [address] }, "catalog", [null, address, [address]]],
  [{ operation: "request-opening" }, "requestOpening", [{ operation: "request-opening" }, "https://yapa.example"]],
  [{ operation: "contribute" }, "prepare", [{ operation: "contribute" }]],
  [{ draft: "pending", witness: "ab" }, "submit", [{ draft: "pending", witness: "ab" }]],
])("dispatches POST %# with the original input", async (body, operation, args) => {
  api[operation].mockResolvedValue({});
  expect((await POST(json(endpoint, body))).status).toBe(200);
  expect(api[operation]).toHaveBeenCalledWith(...args);
});

it("rejects oversized or invalid requests before touching the service", async () => {
  expect((await POST(json(endpoint, "x".repeat(40_001)))).status).toBe(413);
  expect((await POST(json(endpoint, []))).status).toBe(400);
  expect((await POST(json(endpoint, { operation: "catalog", id: 4, address }))).status).toBe(400);
  expect(api.catalog).not.toHaveBeenCalled();
  expect(api.prepare).not.toHaveBeenCalled();
});

it.each([
  [new YapaError("Campaña cerrada", 404), 404, "Campaña cerrada"],
  [new StorageConflict(), 409, "La operación cambió. Volvé a intentar."],
  [new StorageUnavailable(), 503, "El almacenamiento no está disponible. Volvé a intentar."],
  [new Error("connection credentials"), 422, /La red no pudo completar/],
])("translates service failures to public HTTP errors", async (error, status, message) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    api.catalog.mockRejectedValue(error);
    const response = await GET(new Request(endpoint));
    const body = await response.json();
    expect(response.status).toBe(status);
    expect(body.error).toMatch(message);
    expect(body.error).not.toContain("connection credentials");
  } finally {
    log.mockRestore();
  }
});

it("creates an uncached media challenge bound to the edit, revision, address and origin", async () => {
  const edit = { kind: "remove", path: photos[0].path };
  const response = await mediaPost(json(endpoint + "/media", { id: "cafe", address, edit }));
  const { message, expires } = await response.json();
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(JSON.parse(message.split("\n")[1])).toEqual({
    origin: "https://yapa.example", chain: "preprod", campaign: "cafe", address, revision, expires, change: edit,
  });
});

it("enforces the media size and content type before fetching the gallery", async () => {
  const url = endpoint + "/media";
  expect((await mediaPost(new Request(url, { method: "POST", body: "not multipart" }))).status).toBe(415);
  expect((await mediaPost(json(url, { description: "x".repeat(4096) }))).status).toBe(413);
  expect((await mediaPost(new Request(url, {
    method: "POST", body: "{}", headers: { "Content-Type": "application/json", "Content-Length": "100000" },
  }))).status).toBe(413);
  expect((await mediaPost(json(url, { id: "../cafe" }))).status).toBe(400);
  expect(api.campaignEditContext).not.toHaveBeenCalled();
});

it("checks expiry, gallery revision and wallet proof before writing edits", async () => {
  const edit = { kind: "cover", path: photos[1].path };
  expect((await mediaPost(signed(edit, { expires: 0 }))).status).toBe(403);
  expect((await mediaPost(signed(edit, { revision: null }))).status).toBe(409);
  api.signature.mockResolvedValueOnce(false);
  expect((await mediaPost(signed(edit))).status).toBe(403);
  expect(media.save).not.toHaveBeenCalled();
  expect((await mediaPost(signed(edit))).status).toBe(200);
  expect(media.save).toHaveBeenCalledWith("cafe", revision, [photos[1], photos[0]]);
  expect(media.remove).not.toHaveBeenCalled();
});

it("saves a presentation independently of the gallery and removes media only after saving", async () => {
  const fields = { shop: "Café nuevo", neighborhood: "Palermo", purpose: "Un horno" };
  expect((await mediaPost(signed({ kind: "presentation", fields }))).status).toBe(200);
  expect(media.save).toHaveBeenCalledWith("cafe", revision, photos, fields);
  expect((await mediaPost(signed({ kind: "remove", path: photos[1].path }))).status).toBe(200);
  expect(media.save).toHaveBeenLastCalledWith("cafe", revision, [photos[0]]);
  expect(media.remove).toHaveBeenCalledWith(photos[1].path);
  expect(media.remove.mock.invocationCallOrder[0]).toBeGreaterThan(media.save.mock.invocationCallOrder[1]);
  expect((await mediaPost(signed({ kind: "cover", path: "preprod/cafe/unknown.webp" }))).status).toBe(404);
});

it("rejects a changed upload and removes the new file only when saving loses a revision race", async () => {
  expect((await mediaPost(signed({ kind: "upload", digest, alt: "Entrada" }, {}, Buffer.from("changed")))).status).toBe(403);
  expect(media.upload).not.toHaveBeenCalled();
  media.save.mockRejectedValueOnce(new StorageConflict());
  expect((await mediaPost(signed({ kind: "upload", digest, alt: "Entrada" }, {}, bytes))).status).toBe(409);
  const [path] = media.upload.mock.calls[0];
  expect(path).toMatch(/^preprod\/cafe\/[a-f0-9-]+\.webp$/);
  expect(media.remove).toHaveBeenCalledWith(path);
  media.save.mockRejectedValueOnce(new StorageUnavailable());
  expect((await mediaPost(signed({ kind: "upload", digest, alt: "Entrada" }, {}, bytes))).status).toBe(503);
  expect(media.remove).toHaveBeenCalledTimes(1);
});

it("stages opening photos after checking their content digest and rejects unsupported images", async () => {
  const request = { operation: "request-opening" };
  expect((await mediaPost(signed(undefined, request))).status).toBe(413);
  api.normalize.mockRejectedValueOnce(new Error("unsupported"));
  expect((await mediaPost(signed(undefined, request, bytes))).status).toBe(400);
  expect((await mediaPost(signed(undefined, request, bytes))).status).toBe(200);
  expect(api.openingPhotoContext).toHaveBeenCalledWith(expect.objectContaining(request), "https://yapa.example", digest);
  expect(media.stage).toHaveBeenCalledWith("preprod/cafe/pending.webp", Buffer.from("normalized"));
});
