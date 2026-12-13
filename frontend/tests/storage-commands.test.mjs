import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  storage: vi.fn(), env: vi.fn(), provider: vi.fn(), network: vi.fn(), time: vi.fn(),
  open: vi.fn(), readState: vi.fn(), prepare: vi.fn(), wallet: vi.fn(), confirm: vi.fn(), normalize: vi.fn(),
  workspace: "", storageRoot: "",
}));
vi.mock("@/lib/storage", () => ({
  get workspace() { return fake.workspace; },
  get storageRoot() { return fake.storageRoot; },
  chainOf: network => typeof network === "string" ? network : "devnet-" + network.slotConfig.zeroTime,
  storageFor: fake.storage,
}));
vi.mock("@/lib/campaign-image-server", () => ({ normalizeCampaignImage: fake.normalize }));
vi.mock("cardano-hackathon-off-chain", () => ({
  YapaCampaign: class { open = fake.open; readState = fake.readState; deployment = deployment; },
  chainTime: fake.time, prepareYapaCampaign: fake.prepare,
}));
vi.mock("cardano-hackathon-off-chain/node", () => ({
  createProvider: fake.provider, loadConnectionEnv: fake.env, resolveNetwork: fake.network,
  waitForTx: fake.confirm, walletFromMnemonic: fake.wallet,
}));

const now = 1_800_000_000_000;
const day = 86_400_000;
const id = "123e4567-e89b-42d3-a456-426614174000";
const address = "addr_test1merchant";
const ref = { txHash: "ab".repeat(32), outputIndex: 2 };
const settings = { seedUtxo: ref, authKeyHash: "cd".repeat(28), applyDelay: 60000 };
const deployment = { campaignSettings: settings, registry: settings, merchantSeed: ref };
const request = {
  id, address, shop: "Café", neighborhood: "Palermo", purpose: "Un horno",
  days: 30, weeks: 8, amount: "10000000", bonus: 2500, photos: [{ digest: "ab".repeat(32), alt: "Entrada" }],
};
const env = { network: "preprod", networkId: 0, provider: { kind: "blockfrost" } };
let store;
let root;
let saveArgv;
let savedExitCode;
let log;
let error;

beforeEach(async () => {
  vi.resetModules();
  vi.resetAllMocks();
  root = await mkdtemp(join(tmpdir(), "yapa-storage-cli-"));
  fake.workspace = root;
  fake.storageRoot = join(root, ".yapa");
  saveArgv = process.argv;
  savedExitCode = process.exitCode;
  process.exitCode = 0;
  log = vi.spyOn(console, "log").mockImplementation(() => {});
  error = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("PLATFORM_MNEMONIC", "mock   credentials");
  fake.env.mockReturnValue({ ok: true, env });
  fake.network.mockResolvedValue("preprod");
  fake.time.mockResolvedValue(now);
  fake.provider.mockReturnValue({ fetchAddressUTxOs: vi.fn(async () => [{ input: ref }]) });
  fake.wallet.mockResolvedValue({ fixture: "platform" });
  fake.normalize.mockResolvedValue(Buffer.from("webp"));
  fake.readState.mockResolvedValue(true);
  store = {
    campaigns: { list: vi.fn(async () => []), get: vi.fn(async () => null), register: vi.fn(async () => "created") },
    media: { get: vi.fn(async () => ({ revision: null })), upload: vi.fn(), save: vi.fn() },
    drafts: { cleanup: vi.fn(async () => 3), get: vi.fn(async () => null), create: vi.fn() },
    requests: { list: vi.fn(async () => []), get: vi.fn(async () => ({ request, draftId: null })), approve: vi.fn() },
  };
  fake.storage.mockReturnValue(store);
});

afterEach(async () => {
  process.argv = saveArgv;
  process.exitCode = savedExitCode;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await rm(root, { force: true, recursive: true });
});

async function settingsFile() {
  const file = join(root, "settings.json");
  await writeFile(file, JSON.stringify(settings));
  return file;
}

async function run(args, message, failing = false) {
  process.argv = ["node", "storage", ...args];
  await import("../scripts/storage.mts");
  await vi.waitFor(() => expect(failing ? error : log).toHaveBeenCalledWith(expect.stringContaining(message)));
  expect(process.exitCode).toBe(failing ? 1 : 0);
}

it("cleans drafts according to the current chain time", async () => {
  await run(["cleanup"], "Removed 3 expired drafts for preprod");
  expect(store.drafts.cleanup).toHaveBeenCalledWith(now);
  expect(fake.storage).toHaveBeenCalledWith("preprod");
});

it("reports bad commands and missing chain configuration without leaking provider data", async () => {
  fake.env.mockReturnValueOnce({ ok: false });
  await run(["cleanup"], "Configure the Cardano connection first.", true);
  expect(fake.provider).not.toHaveBeenCalled();
});

it("reports a dry-run import without writing a publication or reading the image", async () => {
  const preprod = join(fake.storageRoot, "preprod");
  await mkdir(preprod, { recursive: true });
  await writeFile(join(preprod, "cafe.json"), JSON.stringify(deployment));
  await run(["import-campaign", "cafe", "--dry-run"], "Dry run. 1 created");
  expect(store.campaigns.register).not.toHaveBeenCalled();
  expect(fake.normalize).not.toHaveBeenCalled();
});

it("checks that local seed campaigns have opened and writes to their devnet namespace", async () => {
  fake.env.mockReturnValue({ ok: true, env: { ...env, provider: { kind: "yaci" } } });
  fake.network.mockResolvedValue({ slotConfig: { zeroTime: now } });
  const source = join(fake.storageRoot, "devnet");
  await mkdir(source, { recursive: true });
  await mkdir(join(root, "seed"));
  await writeFile(join(source, "cafe.json"), JSON.stringify(deployment));
  await writeFile(join(root, "seed", "campaigns.json"), JSON.stringify([{ id: "cafe" }]));
  await run(["seed-devnet"], "1 created");
  expect(fake.readState).toHaveBeenCalledOnce();
  expect(fake.storage).toHaveBeenCalledWith("devnet-" + now);
  expect(store.campaigns.register).toHaveBeenCalledOnce();
});

it("migrates only unset galleries and tolerates a simultaneous merchant edit", async () => {
  const { StorageConflict } = await import("../lib/storage/types");
  store.campaigns.list.mockResolvedValue(["old", "edited", "missing"]);
  const record = { deployment, presentation: { shop: "Café", photo: "/shops/cafe.jpg", photoAlt: " Entrada " } };
  store.campaigns.get.mockResolvedValueOnce(record).mockResolvedValueOnce(record).mockResolvedValueOnce(null);
  store.media.get.mockResolvedValueOnce({ revision: null }).mockResolvedValueOnce({ revision: id });
  store.media.save.mockRejectedValueOnce(new StorageConflict());
  await mkdir(join(root, "seed", "shops"), { recursive: true });
  await writeFile(join(root, "seed", "shops", "cafe.jpg"), "fixture");
  await run(["migrate-images", "preprod"], "Campaign image migration completed");
  expect(store.media.upload).toHaveBeenCalledTimes(1);
  const [path, bytes, allowExisting] = store.media.upload.mock.calls[0];
  expect(path).toMatch(/^preprod\/old\/seed-[a-f0-9]{64}\.webp$/);
  expect(bytes).toEqual(Buffer.from("webp"));
  expect(allowExisting).toBe(true);
  expect(store.media.save).toHaveBeenCalledWith("old", null, [{ path, alt: "Entrada" }]);
});

it("paginates opening requests using each page's last id", async () => {
  store.requests.list.mockResolvedValueOnce([{ request, draftId: null }]).mockResolvedValueOnce([]);
  const { campaignRequests } = await import("../scripts/campaign-requests.mts");
  await campaignRequests(env, ["requests"]);
  expect(store.requests.list.mock.calls).toEqual([["00000000-0000-0000-0000-000000000000"], [id]]);
  expect(JSON.parse(log.mock.calls[0][0])).toEqual({ request, draftId: null });
});

it("creates a merchant-signable approval draft with the signed terms and staged photos", async () => {
  const file = await settingsFile();
  const prepare = { sign: vi.fn(), submit: vi.fn(), txHash: ref.txHash };
  const opening = { sign: vi.fn(), missing: [{ keyHash: "merchant" }], validity: { until: now + day }, toJSON: () => ({ txHash: ref.txHash }) };
  fake.open.mockResolvedValue(opening);
  fake.prepare.mockResolvedValue({ campaign: { deployment, open: fake.open }, built: prepare });
  const { campaignRequests } = await import("../scripts/campaign-requests.mts");
  await campaignRequests(env, ["approve-request", id, file]);
  expect(fake.prepare).toHaveBeenCalledWith(expect.anything(), JSON.parse(await readFile(file, "utf8")),
    { fixture: "platform" }, expect.anything(), 60_000);
  expect(prepare.submit).toHaveBeenCalledOnce();
  expect(fake.confirm).toHaveBeenCalledWith(expect.anything(), ref.txHash);
  expect(fake.open).toHaveBeenCalledWith(expect.anything(), {
    payout: address, target: 10_000_000n, bonusBps: 2500n, cap: null, deadline: now + 30 * day,
    vestingDurationMs: 56 * day, vestingDelayMs: 0, reserve: 3_000_000n,
  }, day);
  expect(opening.sign).toHaveBeenCalledWith({ signers: { fixture: "platform" } });
  const [draft] = store.drafts.create.mock.calls[0];
  expect(draft).toMatchObject({
    chain: "preprod", campaign: id, stage: "payer", expires: now + day,
    publication: { deployment, openingPhotos: [{ path: "preprod/" + id + "/" + request.photos[0].digest + ".webp", alt: "Entrada" }] },
  });
  expect(store.requests.approve).toHaveBeenCalledWith(id, null, draft.id);
});

it("refuses an active approval and reuses an expired deployment whose merchant seed still exists", async () => {
  const file = await settingsFile();
  const previous = { stage: "payer", expires: now + 1, publication: { deployment } };
  store.requests.get.mockResolvedValue({ request, draftId: "previous" });
  store.drafts.get.mockResolvedValueOnce(previous).mockResolvedValueOnce({ ...previous, expires: now });
  const opening = { sign: vi.fn(), missing: [{ keyHash: "merchant" }], validity: { until: now + day }, toJSON: () => ({ txHash: ref.txHash }) };
  fake.open.mockResolvedValue(opening);
  const { campaignRequests } = await import("../scripts/campaign-requests.mts");
  await expect(campaignRequests(env, ["approve-request", id, file])).rejects.toThrow("already has an active");
  await campaignRequests(env, ["approve-request", id, file]);
  expect(fake.prepare).not.toHaveBeenCalled();
  expect(fake.open).toHaveBeenCalledOnce();
  expect(store.requests.approve).toHaveBeenCalledWith(id, "previous", expect.any(String));
});
