import { beforeEach, describe, expect, it, vi } from "vitest";

const service = vi.hoisted(() => ({
  env: vi.fn(), signature: vi.fn(), time: vi.fn(), restore: vi.fn(),
  fetchTx: vi.fn(), fetchOutputs: vi.fn(), storage: vi.fn(), campaign: {}, invalidate: vi.fn(),
  blueprint: vi.fn(),
}));

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn(), revalidateTag: service.invalidate }));
vi.mock("@/lib/indexer", () => ({
  createCountingProvider: () => ({ fetchTxInfo: service.fetchTx, fetchAddressUTxOs: service.fetchOutputs }),
}));
vi.mock("@/lib/storage", () => ({
  workspace: "/unused", chainOf: (network) => typeof network === "string" ? network : "local-chain", storageFor: service.storage,
}));
vi.mock("cardano-hackathon-off-chain/node", () => ({
  checkSignature: service.signature, loadConnectionEnv: service.env,
  resolveNetwork: async ({ provider, network }) => provider.kind === "yaci" ? { name: "devnet" } : network,
}));
vi.mock("cardano-hackathon-off-chain", async (load) => ({
  ...await load(),
  hasBundledBlueprint: service.blueprint,
  chainTime: service.time,
  paymentKey: (address) => {
    const key = /^addr_test1(merchant|buyer|alternate|platform)$/.exec(address)?.[1];
    if (!key) throw new Error("Invalid address");
    return key === "alternate" ? "buyer" : key;
  },
  YapaCampaign: class { constructor() { return service.campaign; } },
  TxBuilder: class { restore = service.restore; },
}));

import {
  campaignEditContext, catalog, openingPhotoContext, openingRequestStatus, prepare,
  publicNetwork, readRedemption, requestOpening, submit, txStatus,
} from "../lib/yapa-server";

const hash = "aa".repeat(32);
const id = "123e4567-e89b-42d3-a456-426614174000";
const now = 1_800_000_000_000;
const origin = "https://yapa.example";
const address = "addr_test1buyer";
const merchant = "addr_test1merchant";
const config = { network: "preprod", networkId: 0, provider: { kind: "blockfrost", url: "https://indexer.example" } };
const photo = { path: "preprod/cafe/abc.webp", alt: "Local" };
const record = { presentation: { shop: "Café", neighborhood: "Palermo", purpose: "Horno" }, deployment: { fixture: true } };
const output = { input: { txHash: hash, outputIndex: 2 } };
const terms = {
  merchant: "merchant", target: 50n, cap: null, deadline: now + 60_000, bonusBps: 2500n, feeBps: 400n,
  vestingDelayMs: 5000, vestingDurationMs: 60_000, reserve: 2_000_000n,
};
const state = { terms, status: { kind: "fundraising" }, raised: 10n };
const draft = {
  id, chain: "preprod", campaign: "cafe", operation: "redeem", merchant: "Café", stage: "payer",
  expires: now + 60_000, version: 1, updated: 0, tx: { txHash: hash },
};

function built(keys = ["buyer"]) {
  return {
    partialTx: "abcd", txHash: hash, fee: 42n, signers: { keyHashes: keys },
    missing: keys.map(keyHash => ({ keyHash })), validity: { until: now + 30_000 },
    addWitnesses: vi.fn(), toJSON: () => draft.tx, submit: vi.fn(),
  };
}

let stores;
beforeEach(() => {
  vi.resetAllMocks();
  service.blueprint.mockReturnValue(true);
  service.env.mockReturnValue({ ok: true, env: config });
  service.time.mockResolvedValue(now);
  service.signature.mockResolvedValue(true);
  service.fetchOutputs.mockResolvedValue([output]);
  Object.assign(service.campaign, {
    readState: vi.fn(async () => ({ datum: state })),
    readSettings: vi.fn(async () => ({ platform: "platform" })),
    readReceipts: vi.fn(async () => [
      { datum: { buyer: "buyer", principal: 11n }, utxo: output },
      { datum: { buyer: "another", principal: 90n }, utxo: output },
    ]),
    readVestings: vi.fn(async () => [{
      datum: { beneficiary: { hash: "buyer" }, vesting: [{ total: 100n }], startTime: now - 100, endTime: now + 100 },
      utxo: output, remaining: 80n,
    }]),
    readCreditHolders: vi.fn(async () => [
      { address, quantity: "12" }, { address: "credit:buyer", quantity: "7" }, { address: "unrelated", quantity: "100" },
    ]),
    creditAddress: (key) => "credit:" + key,
  });
  for (const name of ["contribute", "redeem", "cancel", "activate", "refund", "claim"]) {
    service.campaign[name] = vi.fn(async () => built());
  }
  service.campaign.prepareSettlement = vi.fn(async () => ({ built: built(), topUp: 11n }));
  stores = {
    campaigns: { get: vi.fn(async () => record), list: vi.fn(async () => ["cafe"]), register: vi.fn() },
    media: { get: vi.fn(async () => ({ photos: [photo], revision: null })), publicUrl: (path) => "/img/" + path, staged: vi.fn(async () => true) },
    drafts: {
      get: vi.fn(async () => draft), create: vi.fn(),
      update: vi.fn(async (previous, stage, tx) => ({ ...previous, stage, tx, version: previous.version + 1 })),
    },
    requests: { get: vi.fn(), create: vi.fn() },
    submissions: { revision: vi.fn(async () => "0"), get: vi.fn(), finish: vi.fn(), begin: vi.fn() },
  };
  service.storage.mockReturnValue(stores);
});

describe("campaign catalogue", () => {
  it("presents the public network and only exposes the built-in wallet on localhost", () => {
    expect(publicNetwork()).toMatchObject({ name: "preprod", localWallet: null, transactionExplorer: expect.stringContaining("preprod") });
    const env = { ...config, provider: { kind: "yaci", adminUrl: "http://127.0.0.1:3000/api/admin" } };
    service.env.mockReturnValueOnce({ ok: true, env });
    expect(publicNetwork()).toEqual({ name: "Devnet local", networkId: 0, localWallet: "http://127.0.0.1:3000/wallet", transactionExplorer: null });
    service.env.mockReturnValueOnce({ ok: true, env: { ...env, provider: { kind: "yaci", adminUrl: "https://remote.example" } } });
    expect(publicNetwork().localWallet).toBeNull();
    service.env.mockReturnValueOnce({ ok: false });
    expect(() => publicNetwork()).toThrow("no está configurada");
  });

  it("exposes gallery and contribution data and recognizes the platform and merchant keys in the connected wallet", async () => {
    const result = await catalog("cafe", address, [merchant, "addr_test1platform", "addr_test1alternate"]);
    expect(result.campaigns).toEqual([expect.objectContaining({
      shop: "Café", status: "fundraising", canContribute: true, canCancel: true, isMerchant: true,
      merchantAddress: merchant, photos: [{ ...photo, url: "/img/" + photo.path }],
      vesting: { start: terms.deadline + 5000, end: terms.deadline + 65_000 },
      receipts: [{ kind: "receipt", ref: hash + "#2", principal: "11", credits: "13", claimed: "0", pending: "13", available: "0" }],
    })]);
    expect(service.campaign.readVestings).not.toHaveBeenCalled();
  });

  it("uses the settlement time and reports issued balances and what a buyer can claim", async () => {
    service.campaign.readState.mockResolvedValueOnce({ datum: { ...state, status: { kind: "settled", at: now - 5_000 } } });
    const { campaigns: [campaign] } = await catalog("cafe", address);
    expect(campaign).toMatchObject({ balance: "19", canContribute: false, canCancel: false, vesting: { start: now, end: now + 60_000 } });
    expect(campaign.receipts[1]).toMatchObject({ kind: "vesting", credits: "100", claimed: "20", pending: "80", available: "30" });
  });

  it("retains refund receipts when cancelled and tolerates legacy datum shapes in the list", async () => {
    stores.campaigns.list.mockResolvedValueOnce(["cafe", "legacy"]);
    service.campaign.readState
      .mockResolvedValueOnce({ datum: { ...state, status: { kind: "cancelled" } } })
      .mockRejectedValueOnce(new Error("Unexpected Yapa datum constructor"));
    const { campaigns } = await catalog(null, address);
    expect(campaigns).toHaveLength(1);
    expect(campaigns[0]).toMatchObject({ status: "cancelled", canContribute: false, receipts: [{ principal: "11", credits: "0" }] });
  });

  it("rejects malformed address lists, unavailable contracts, and campaigns that have not opened", async () => {
    await expect(catalog("cafe", "addr1mainnet")).rejects.toThrow("billetera de preprod");
    await expect(catalog("cafe", address, [8])).rejects.toThrow("dirección de la billetera");
    await expect(catalog("cafe", address, "wrong")).rejects.toThrow("lista de direcciones");
    await expect(catalog("../cafe", null)).rejects.toMatchObject({ status: 404 });
    service.blueprint.mockReturnValueOnce(false);
    await expect(catalog("cafe", null)).rejects.toMatchObject({ status: 503 });
    service.campaign.readState.mockResolvedValueOnce(null);
    await expect(catalog("cafe", null)).rejects.toMatchObject({ status: 404 });
  });

  it("permits gallery changes only from the merchant and only for an opened campaign", async () => {
    await expect(campaignEditContext("cafe", address)).rejects.toMatchObject({ status: 403 });
    await expect(campaignEditContext("cafe", merchant)).resolves.toMatchObject({ chain: "preprod", gallery: { photos: [photo] } });
    service.campaign.readState.mockResolvedValueOnce(null);
    await expect(campaignEditContext("cafe", merchant)).rejects.toMatchObject({ status: 404 });
  });
});

describe("transaction requests", () => {
  it.each([
    ["contribute", { amount: "1500000" }, 1500000n], ["redeem", { amount: "20" }, 20n],
    ["cancel", {}, undefined], ["activate", { receipt: hash + "#2" }, output.input],
    ["refund", { receipt: hash + "#2" }, output.input], ["claim", { vesting: hash + "#2" }, output.input],
  ])("prepares and stores the %s draft", async (operation, input, argument) => {
    const result = await prepare({ id: "cafe", address, addresses: ["addr_test1alternate"], operation, ...input });
    const args = service.campaign[operation].mock.calls[0];
    expect(args[1]).toEqual(argument);
    expect(await args[0].getUsedAddresses()).toEqual([address, "addr_test1alternate"]);
    expect(await args[0].getUtxos()).toEqual([output]);
    expect(result).toMatchObject({ operation, cbor: "abcd", shop: "Café" });
    expect(stores.drafts.create).toHaveBeenCalledWith(expect.objectContaining({ id: result.id, operation, stage: "payer", expires: now + 30_000 }));
  });

  it("reports settlement costs and rejects inputs that cannot be funded or signed by the connected wallet", async () => {
    const request = { id: "cafe", address, operation: "settle" };
    await expect(prepare(request)).resolves.toMatchObject({ settlementCost: { fee: "42", topUp: "11" } });
    await expect(prepare({ ...request, fundingAddresses: [merchant] })).rejects.toThrow("no pertenece");
    service.fetchOutputs.mockResolvedValueOnce([]);
    await expect(prepare(request)).rejects.toThrow("no tiene fondos");
    service.campaign.prepareSettlement.mockResolvedValueOnce({ built: built(["merchant"]), topUp: 0n });
    await expect(prepare(request)).rejects.toThrow("no puede firmar");
  });

  it("asks for the merchant signature only after the buyer has signed a redemption", async () => {
    const tx = built(["buyer", "merchant"]);
    tx.addWitnesses.mockImplementation(async () => { tx.missing = [{ keyHash: "merchant" }]; });
    service.restore.mockResolvedValueOnce(tx);
    await expect(submit({ draft: id, witness: "ab" })).resolves.toEqual({ hash, status: "awaiting-merchant" });
    expect(stores.drafts.update).toHaveBeenCalledWith(draft, "merchant", draft.tx);

    stores.drafts.get.mockResolvedValueOnce({ ...draft, stage: "merchant" });
    service.restore.mockResolvedValueOnce(tx);
    await expect(readRedemption(id)).resolves.toMatchObject({ operation: "redeem", cbor: "abcd" });
    await expect(readRedemption(id)).rejects.toMatchObject({ status: 409 });
  });

  it("refuses expired drafts, unchanged witnesses, and a merchant signature supplied first", async () => {
    stores.drafts.get.mockResolvedValueOnce({ ...draft, expires: now });
    await expect(submit({ draft: id, witness: "ab" })).rejects.toMatchObject({ status: 409 });
    service.restore.mockResolvedValueOnce(built());
    await expect(submit({ draft: id, witness: "ab" })).rejects.toThrow("no firmó");
    const tx = built(["buyer", "merchant"]);
    tx.addWitnesses.mockImplementation(async () => { tx.missing = [{ keyHash: "buyer" }]; });
    service.restore.mockResolvedValueOnce(tx);
    await expect(submit({ draft: id, witness: "ab" })).rejects.toThrow("comprador debe firmar antes");
    expect(stores.drafts.update).not.toHaveBeenCalled();
  });

  it("submits a fully signed draft, updates storage and invalidates the campaign cache", async () => {
    const tx = built();
    tx.addWitnesses.mockImplementation(async () => { tx.missing = []; });
    service.restore.mockResolvedValueOnce(tx);
    stores.submissions.begin.mockResolvedValue({ status: "submitting" });
    stores.drafts.get.mockResolvedValueOnce(draft).mockResolvedValue({ ...draft, stage: "submitting", version: 2 });
    await expect(submit({ draft: id, witness: "ab" })).resolves.toMatchObject({ hash, status: "submitted" });
    expect(tx.submit).toHaveBeenCalledOnce();
    expect(stores.submissions.finish).toHaveBeenCalledWith(hash, "submitted");
    expect(service.invalidate).toHaveBeenCalledWith("campaign:preprod:cafe", { expire: 0 });
  });

  it("reconciles a previously confirmed hash and keeps unindexed transactions pending", async () => {
    stores.submissions.get.mockResolvedValueOnce({ status: "included", confirmed: "today" });
    await expect(txStatus(hash)).resolves.toEqual({ status: "included" });
    expect(service.fetchTx).not.toHaveBeenCalled();
    service.fetchTx.mockRejectedValueOnce('{"status":404}');
    await expect(txStatus(hash)).resolves.toEqual({ status: "pending" });
    stores.submissions.get.mockResolvedValueOnce({ campaign: "cafe" });
    service.fetchTx.mockResolvedValueOnce({ hash, validContract: false });
    await expect(txStatus(hash)).resolves.toEqual({ status: "failed" });
    expect(stores.submissions.finish).toHaveBeenCalledWith(hash, "failed");
    expect(service.invalidate).toHaveBeenCalledWith("campaign:preprod:cafe", { expire: 0 });
  });
});

describe("campaign opening requests", () => {
  const digest = "ab".repeat(32);
  const request = {
    id, address: merchant, shop: "Café", neighborhood: "Palermo", purpose: "Horno",
    amount: "1200000", bonus: 2500, days: 30, weeks: 8, photos: [{ digest, alt: "Local" }],
  };
  const proof = { key: "ab", signature: "cd" };

  it("binds the opening authorization to origin, chain, merchant and photo digest", async () => {
    const { expires, message } = await requestOpening(request, origin);
    expect(JSON.parse(message.split("\n")[1])).toEqual({ origin, chain: "preprod", expires, ...request });
    await expect(openingPhotoContext({ ...request, expires, proof }, origin, digest))
      .resolves.toMatchObject({ path: "preprod/" + id + "/" + digest + ".webp" });
    expect(service.signature).toHaveBeenCalledWith(message, proof, merchant);
    await expect(openingPhotoContext({ ...request, expires, proof }, origin, "ff".repeat(32)))
      .rejects.toMatchObject({ status: 403 });
  });

  it("validates fields, signature expiry and image staging before recording an opening", async () => {
    const signed = { ...request, expires: Date.now() + 60_000, proof };
    await expect(requestOpening({ ...signed, amount: "0" }, origin)).rejects.toThrow("datos de la campaña");
    await expect(requestOpening({ ...signed, expires: 0 }, origin)).rejects.toMatchObject({ status: 403 });
    service.signature.mockResolvedValueOnce(false);
    await expect(requestOpening(signed, origin)).rejects.toMatchObject({ status: 403 });
    stores.media.staged.mockResolvedValueOnce(false);
    await expect(requestOpening(signed, origin)).rejects.toThrow("Faltan fotos");
    expect(stores.requests.create).not.toHaveBeenCalled();
    await expect(requestOpening(signed, origin)).resolves.toEqual({ id });
    expect(stores.requests.create).toHaveBeenCalledWith(request);
  });

  it("presents a request as pending, approved, expired or published using its saved draft and chain status", async () => {
    stores.requests.get.mockResolvedValueOnce({ request, draftId: null });
    await expect(openingRequestStatus(id)).resolves.toEqual({ shop: "Café", status: "pending" });
    stores.requests.get.mockResolvedValue({ request, draftId: id });
    stores.drafts.get.mockResolvedValueOnce({ ...draft, operation: "open" });
    service.restore.mockResolvedValueOnce(built());
    await expect(openingRequestStatus(id)).resolves.toMatchObject({ status: "approved", signing: { operation: "open" } });
    stores.drafts.get.mockResolvedValueOnce({ ...draft, expires: now });
    await expect(openingRequestStatus(id)).resolves.toMatchObject({ status: "expired" });
    stores.drafts.get.mockResolvedValueOnce({ ...draft, stage: "submitted" });
    stores.submissions.get.mockResolvedValueOnce({ status: "included", confirmed: "today" });
    await expect(openingRequestStatus(id)).resolves.toEqual({ shop: "Café", status: "published", hash });
  });
});
