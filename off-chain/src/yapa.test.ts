import { registryToData, settingsDatumToData, vestingDatumToData, vestingScriptAddress } from "@contracts-library/meshjs";
import { type BuiltTx, type Data, DEFAULT_PROTOCOL_PARAMETERS, pubKeyAddress, serializeAddressObj, serializeData, TxBuilder, type UTxO } from "@meshsdk/core";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";

import { hasBundledBlueprint } from "./blueprint.js";
import { createProvider } from "./node.js";
import { creditToken, offerData, receiptData, receiptToken, settingsData, stateToken, type CampaignState, stateData } from "./yapa-data.js";
import { launchYapaSettings, type OpeningTerms, prepareYapaCampaign, YapaCampaign } from "./yapa.js";

const key = "ab".repeat(28);
const address = serializeAddressObj(pubKeyAddress(key), 0);
const seed = { txHash: "cd".repeat(32), outputIndex: 0 };
const settings = { seedUtxo: seed, authKeyHash: key, applyDelay: 60_000 };
const deadline = 1_800_000_000_000;
const terms: OpeningTerms = {
  payout: address, target: 100_000_000n, cap: null, deadline, bonusBps: 2500n,
  vestingDelayMs: 5_000, vestingDurationMs: 60_000, reserve: 3_000_000n,
};
const state: CampaignState = {
  terms: { ...terms, merchant: key, treasury: address, feeBps: 400n },
  status: { kind: "fundraising" }, raised: 10_000_000n, escrow: 10_000_000n, receipts: 1,
};

function output(outputIndex: number, at: string, assets: UTxO["output"]["amount"], datum?: Data): UTxO {
  return {
    input: { ...seed, outputIndex },
    output: {
      address: at, amount: [{ unit: "lovelace", quantity: "3000000" }, ...assets],
      ...(datum === undefined ? {} : { plutusData: serializeData(datum) }),
    },
  };
}

function campaignFixture() {
  const provider = createProvider({ kind: "yaci", url: "http://localhost:8080/api/v1/" });
  const fetchOutputs = vi.spyOn(provider, "fetchAddressUTxOs").mockResolvedValue([]);
  const get = vi.spyOn(provider, "get").mockResolvedValue({ time: deadline / 1000 - 1 });
  const campaign = new YapaCampaign({ provider, network: "preview" }, {
    campaignSettings: settings,
    registry: { ...settings, seedUtxo: { ...seed, outputIndex: 1 } },
    merchantSeed: { ...seed, outputIndex: 2 },
  });
  const credits = (quantity: string) => [{ unit: campaign.creditUnit, quantity }];
  const wallet = { getChangeAddress: vi.fn().mockResolvedValue(address), getUtxos: vi.fn().mockResolvedValue([]) };
  return { campaign, provider, fetchOutputs, get, credits, wallet };
}

describe.runIf(hasBundledBlueprint())("campaign reads and validation", () => {
  let fixture: ReturnType<typeof campaignFixture>;
  beforeEach(() => { fixture = campaignFixture(); });

  it("returns no state before opening and queries by the campaign state token", async () => {
    const { campaign, fetchOutputs } = fixture;
    expect(await campaign.readState()).toBeNull();
    expect(fetchOutputs).toHaveBeenCalledWith(campaign.address, campaign.policyId + stateToken);

    const utxo = output(0, campaign.address, [{ unit: campaign.policyId + stateToken, quantity: "1" }], stateData(state));
    fetchOutputs.mockResolvedValue([utxo]);
    expect(await campaign.readState()).toEqual({ utxo, datum: state });
  });

  it("lists only marketplace offers with credits and a valid positive price", async () => {
    const { campaign, fetchOutputs, credits } = fixture;
    const offer = { seller: key, price: 30_000_000n };
    const valid = output(0, campaign.address, credits("25"), offerData(offer));
    fetchOutputs.mockResolvedValue([
      valid,
      output(1, campaign.address, credits("25"), offerData({ ...offer, price: 0n })),
      output(2, campaign.address, credits("25"), receiptData({ buyer: key, principal: 10n })),
      output(3, campaign.address, [{ unit: "other-asset", quantity: "25" }], offerData(offer)),
      output(4, campaign.address, [...credits("25"), { unit: "other-asset", quantity: "1" }], offerData(offer)),
    ]);
    expect(await campaign.readOffers()).toEqual([{ utxo: valid, datum: offer }]);
    expect(fetchOutputs).toHaveBeenCalledWith(campaign.address, campaign.creditUnit);
  });

  it("counts only unclaimed vested credits and ignores unrelated outputs at the shared script", async () => {
    const { campaign, fetchOutputs, credits, get } = fixture;
    const script = vestingScriptAddress(0);
    const owner = { kind: "key" as const, hash: key };
    const vesting = {
      beneficiary: owner, locker: owner, startTime: 1_000, endTime: 2_000, recoveryTime: 2_001,
      vesting: [{ policyId: campaign.policyId, assetName: creditToken, total: 100n }],
    };
    const datum = vestingDatumToData(vesting);
    const partiallyClaimed = output(0, script, credits("80"), datum);
    const fullyClaimedForNow = output(1, script, credits("40"), datum);
    fetchOutputs.mockResolvedValue([
      partiallyClaimed,
      fullyClaimedForNow,
      output(2, script, credits("101"), datum),
      output(3, script, credits("80")),
      output(4, address, credits("80"), datum),
    ]);
    expect(await campaign.readVestings(1_500)).toEqual([
      { utxo: partiallyClaimed, datum: vesting, remaining: 80n, claimable: 30n },
      { utxo: fullyClaimedForNow, datum: vesting, remaining: 40n, claimable: 0n },
    ]);
    expect(fetchOutputs).toHaveBeenCalledWith(script, campaign.creditUnit);
    expect(get).not.toHaveBeenCalled();
  });

  it("adds credits at both wallet addresses without counting an enterprise address twice", async () => {
    const { campaign, fetchOutputs, credits } = fixture;
    const base = serializeAddressObj(pubKeyAddress(key, "fe".repeat(28)), 0);
    fetchOutputs
      .mockResolvedValueOnce([output(0, base, credits("230"))])
      .mockResolvedValueOnce([output(1, address, credits("70"))]);

    expect(await campaign.readCreditBalance(base)).toBe(300n);
    expect(fetchOutputs.mock.calls).toEqual([[base, campaign.creditUnit], [address, campaign.creditUnit]]);
    fetchOutputs.mockClear().mockResolvedValue([output(1, address, credits("70"))]);
    expect(await campaign.readCreditBalance(address)).toBe(70n);
    expect(fetchOutputs.mock.calls).toEqual([[address, campaign.creditUnit]]);
  });

  it("rejects settlement before the deadline and on cancelled campaigns", async () => {
    const { campaign, fetchOutputs, get, wallet } = fixture;
    const assets = [{ unit: campaign.policyId + stateToken, quantity: "1" }];
    fetchOutputs.mockResolvedValueOnce([output(0, campaign.address, assets, stateData(state))]);
    await expect(campaign.prepareSettlement(wallet)).rejects.toThrow("at or after its deadline");

    get.mockResolvedValue({ time: deadline / 1000 + 1 });
    const cancelled: CampaignState = { ...state, status: { kind: "cancelled" } };
    fetchOutputs.mockResolvedValueOnce([output(0, campaign.address, assets, stateData(cancelled))]);
    await expect(campaign.prepareSettlement(wallet)).rejects.toThrow("requires a fundraising campaign");
    expect(wallet.getUtxos).not.toHaveBeenCalled();
  });
});

describe.runIf(hasBundledBlueprint())("unsigned campaign transactions", () => {
  const platformKey = "dd".repeat(28);
  const platformAddress = serializeAddressObj(pubKeyAddress(platformKey), 0);
  const owner = { kind: "key" as const, hash: key };
  let fixture: ReturnType<typeof campaignFixture>;
  let build: MockInstance<TxBuilder["build"]>;
  let campaignState: CampaignState;
  let paused: boolean;
  let registryActive: string;
  let proposal: { hash: string; time: number } | null;

  function builtParts(call = 0): unknown[] {
    const args = build.mock.calls[call];
    expect(args).toBeDefined();
    return ([args[0]] as unknown[]).flat(Infinity);
  }

  beforeEach(() => {
    fixture = campaignFixture();
    paused = false;
    registryActive = fixture.campaign.logicHash;
    proposal = null;
    campaignState = state;
    const { campaign, fetchOutputs, get, wallet } = fixture;
    build = vi.spyOn(TxBuilder.prototype, "build").mockResolvedValue({ outputs: [] } as unknown as BuiltTx);
    vi.spyOn(TxBuilder.prototype, "chain").mockResolvedValue({
      params: DEFAULT_PROTOCOL_PARAMETERS,
    } as Awaited<ReturnType<TxBuilder["chain"]>>);
    wallet.getUtxos.mockResolvedValue([
      output(campaign.deployment.merchantSeed.outputIndex, address, []),
    ]);
    get.mockImplementation(async (path) => path === "blocks/latest" ? { time: deadline / 1000 - 1 } : []);
    fetchOutputs.mockImplementation(async (at, unit?: string) => {
      if (at === campaign.registry.address) {
        const current = registryToData(new Map([[campaign.policyId, registryActive]]));
        const next = proposal ? registryToData(new Map([[campaign.policyId, proposal.hash]])) : null;
        return [output(8, at, [{ unit: campaign.registry.policyId + campaign.registry.tokenName, quantity: "1" }],
          settingsDatumToData({ current, next, nextApply: proposal?.time ?? null }))];
      }
      if (at === campaign.settings.address) {
        const current = settingsData({ feeBps: 400n, treasury: platformAddress, platform: platformKey, paused, maxBonusBps: 5000n });
        return [output(9, at, [{ unit: campaign.settings.policyId + campaign.settings.tokenName, quantity: "1" }],
          settingsDatumToData({ current, next: null, nextApply: null }))];
      }
      if (unit === campaign.policyId + stateToken) {
        return [output(3, at, [{ unit, quantity: "1" }], stateData(campaignState))];
      }
      return [];
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it("opens with both approval keys, the merchant seed and a state output", async () => {
    const { campaign, wallet } = fixture;
    await campaign.open(wallet, terms);
    const parts = builtParts();
    expect(parts).toContainEqual(expect.objectContaining({ kind: "output", label: "campaign" }));
    expect(parts).toContainEqual(expect.objectContaining({ kind: "guard", credential: { type: "KEY", value: key } }));
    expect(parts).toContainEqual(expect.objectContaining({ kind: "guard", credential: { type: "KEY", value: platformKey } }));
    expect(parts).toContainEqual(expect.objectContaining({
      kind: "spend", input: { transaction_id: seed.txHash, index: campaign.deployment.merchantSeed.outputIndex },
    }));
    expect(build.mock.calls[0][1]).toMatchObject({ payer: wallet });
  });

  it("blocks opening if the seed is missing or the announced terms break platform settings", async () => {
    const { campaign, wallet } = fixture;
    await expect(campaign.open(wallet, terms, 0)).rejects.toThrow("Invalid opening signing window");
    await expect(campaign.open(wallet, { ...terms, bonusBps: 5001n })).rejects.toThrow("opening rules");
    wallet.getUtxos.mockResolvedValueOnce([]);
    await expect(campaign.open(wallet, terms)).rejects.toThrow("merchant seed is unavailable");
    expect(build).not.toHaveBeenCalled();
  });

  it("creates both a receipt and an updated state for a contribution at the cap", async () => {
    const { campaign, wallet } = fixture;
    campaignState = { ...state, terms: { ...state.terms, cap: state.raised + 2n }, escrow: 0n };
    await expect(campaign.contribute(wallet, 3n)).rejects.toThrow("cannot accept");
    paused = true;
    await expect(campaign.contribute(wallet, 2n)).rejects.toThrow("paused");
    paused = false;
    await campaign.contribute(wallet, 2n);
    const parts = builtParts();
    expect(parts).toContainEqual(expect.objectContaining({ kind: "output", label: "receipt" }));
    expect(parts).toContainEqual(expect.objectContaining({ kind: "output", label: "campaign" }));
  });

  it("requires the platform payment key to cancel a campaign", async () => {
    const { campaign, wallet } = fixture;
    await expect(campaign.cancel(wallet)).rejects.toThrow("platform wallet");
    const platform = { ...wallet, getChangeAddress: async () => platformAddress };
    campaignState = { ...state, escrow: 0n };
    await campaign.cancel(platform);
    expect(builtParts()).toContainEqual(expect.objectContaining({ kind: "output", label: "campaign" }));
  });

  it("refunds an authenticated receipt only once the campaign is cancelled", async () => {
    const { campaign, wallet, provider } = fixture;
    const receipt = output(4, campaign.address, [{ unit: campaign.policyId + receiptToken, quantity: "1" }],
      receiptData({ buyer: key, principal: 2n }));
    const fetchReceipt = vi.spyOn(provider, "fetchUTxOs").mockResolvedValueOnce([]).mockResolvedValue([receipt]);
    await expect(campaign.refund(wallet, receipt.input)).rejects.toThrow("not found");
    await expect(campaign.refund(wallet, receipt.input)).rejects.toThrow("cancelled campaign");
    campaignState = { ...state, status: { kind: "cancelled" }, escrow: 2n };
    await campaign.refund(wallet, receipt.input);
    expect(fetchReceipt).toHaveBeenCalledWith(receipt.input.txHash, 4);
    expect(builtParts()).toContainEqual(expect.objectContaining({ kind: "output", label: "principalRefund" }));
  });

  it("activates the receipt for its owner, paying vested credits and locking the balance", async () => {
    const { campaign, wallet, provider, get } = fixture;
    const receipt = output(4, campaign.address, [{ unit: campaign.policyId + receiptToken, quantity: "1" }],
      receiptData({ buyer: key, principal: 10_000_000n }));
    vi.spyOn(provider, "fetchUTxOs").mockResolvedValue([receipt]);
    await expect(campaign.activate(wallet, receipt.input)).rejects.toThrow("after settlement");
    campaignState = { ...state, status: { kind: "settled", at: deadline } };
    get.mockResolvedValue({ time: deadline / 1000 + 35 });
    const other = { ...wallet, getChangeAddress: async () => platformAddress, getUtxos: async () => [] };
    await expect(campaign.activate(other, receipt.input)).rejects.toThrow("buyer wallet");
    await campaign.activate(wallet, receipt.input);
    const parts = builtParts();
    expect(parts).toContainEqual(expect.objectContaining({
      kind: "mint", assets: { [creditToken]: "12500000", [receiptToken]: "-1" },
    }));
    expect(parts).toContainEqual(expect.objectContaining({
      kind: "output", label: "activatedCredits", output: expect.objectContaining({ address }),
    }));
    expect(parts).toContainEqual(expect.objectContaining({
      kind: "output", output: expect.objectContaining({ address: vestingScriptAddress(0) }),
    }));
  });

  it("requires a settled campaign and both the holder and merchant keys for redemption", async () => {
    const { campaign, wallet, credits } = fixture;
    await expect(campaign.redeem(wallet, 1n)).rejects.toThrow("settled campaign");
    campaignState = { ...state, status: { kind: "settled", at: deadline }, escrow: 0n,
      terms: { ...state.terms, merchant: platformKey } };
    wallet.getUtxos.mockResolvedValue([output(6, address, credits("60"))]);
    await campaign.redeem(wallet, 45n);
    const parts = builtParts();
    expect(parts).toContainEqual(expect.objectContaining({ kind: "guard", credential: { type: "KEY", value: key } }));
    expect(parts).toContainEqual(expect.objectContaining({ kind: "guard", credential: { type: "KEY", value: platformKey } }));
    expect(parts).toContainEqual(expect.objectContaining({ kind: "mint", assets: { [creditToken]: "-45" } }));
  });

  it("splits escrow into merchant proceeds and commission once the deadline is reached", async () => {
    const { campaign, wallet, fetchOutputs, get } = fixture;
    const current = output(3, campaign.address, [{ unit: campaign.policyId + stateToken, quantity: "1" }], stateData(state));
    current.output.amount[0].quantity = "13000000";
    const fetch = fetchOutputs.getMockImplementation()!;
    fetchOutputs.mockImplementation((at, unit?: string) =>
      unit === campaign.policyId + stateToken ? Promise.resolve([current]) : fetch(at, unit));
    get.mockResolvedValue({ time: deadline / 1000 });
    await campaign.settle(wallet);
    const parts = builtParts();
    expect(parts).toContainEqual(expect.objectContaining({
      kind: "output", label: "merchantProceeds", output: expect.objectContaining({
        address, amount: expect.objectContaining({ coin: "9600000" }),
      }),
    }));
    expect(parts).toContainEqual(expect.objectContaining({ kind: "output", label: "commission" }));
    expect(parts).toContainEqual(expect.objectContaining({ kind: "output", label: "campaign" }));
  });

  it("claims only for the beneficiary and only when additional credits are unlocked", async () => {
    const { campaign, wallet, fetchOutputs, get, credits } = fixture;
    const script = vestingScriptAddress(0);
    const vesting = vestingDatumToData({
      beneficiary: owner, locker: owner, startTime: deadline, endTime: deadline + 2_000, recoveryTime: deadline + 2_001,
      vesting: [{ policyId: campaign.policyId, assetName: creditToken, total: 100n }],
    });
    const locked = output(4, script, credits("100"), vesting);
    fetchOutputs.mockResolvedValue([locked]);
    await expect(campaign.claim(wallet, { ...locked.input, outputIndex: 5 })).rejects.toThrow("not found");
    await expect(campaign.claim(wallet, locked.input)).rejects.toThrow("no credits available");
    get.mockResolvedValue({ time: deadline / 1000 + 1 });
    const other = { ...wallet, getChangeAddress: async () => platformAddress, getUtxos: async () => [] };
    await expect(campaign.claim(other, locked.input)).rejects.toThrow("beneficiary wallet");
    await campaign.claim(wallet, locked.input);
    expect(build).toHaveBeenCalledOnce();
  });

  it("finds enterprise credit inputs for transfers and listings without reusing inputs already in the wallet", async () => {
    const { campaign, wallet, fetchOutputs, credits } = fixture;
    const known = output(5, address, credits("40"));
    const additional = output(6, address, credits("60"));
    wallet.getUtxos.mockResolvedValue([known]);
    fetchOutputs.mockResolvedValue([known, additional]);
    await expect(campaign.transfer(wallet, platformAddress, 0n)).rejects.toThrow("must be positive");
    await expect(campaign.list(wallet, 1n, 0n)).rejects.toThrow("must be positive");
    await expect(campaign.transfer(wallet, platformAddress, 101n)).rejects.toThrow("insufficient");
    await campaign.transfer(wallet, platformAddress, 40n);
    expect(build.mock.calls[0][0]).toHaveLength(1);
    await campaign.list(wallet, 80n, 3_000_000n);
    const parts = builtParts(1);
    expect(parts).toHaveLength(2);
    expect(parts).toContainEqual(expect.objectContaining({ kind: "output", label: "offer" }));
  });

  it("builds marketplace payouts and only lets the seller withdraw an offer", async () => {
    const { campaign, wallet, fetchOutputs, credits } = fixture;
    const offer = output(4, campaign.address, credits("40"), offerData({ seller: key, price: 5_000_000n }));
    const fetch = fetchOutputs.getMockImplementation()!;
    fetchOutputs.mockImplementation((at, unit?: string) =>
      at === campaign.address && unit === campaign.creditUnit ? Promise.resolve([offer]) : fetch(at, unit));
    await campaign.buyOffer(wallet, offer.input);
    const parts = builtParts();
    expect(parts).toContainEqual(expect.objectContaining({ kind: "output", label: "saleCredits" }));
    expect(parts).toContainEqual(expect.objectContaining({ kind: "output", label: "salePayment" }));
    const other = { ...wallet, getChangeAddress: async () => platformAddress };
    await expect(campaign.withdrawOffer(other, offer.input)).rejects.toThrow("seller wallet");
    await campaign.withdrawOffer(wallet, offer.input);
    expect(builtParts(1)).toContainEqual(expect.objectContaining({ kind: "output", label: "returnedOffer" }));
  });

  it("passes the registry timelock and prevents duplicate upgrade proposals", async () => {
    const { campaign, wallet, get } = fixture;
    await expect(campaign.proposeUpgrade(wallet)).rejects.toThrow("already active");
    registryActive = "ef".repeat(28);
    proposal = { hash: campaign.logicHash, time: deadline + 1_000 };
    expect(await campaign.readUpgrade()).toMatchObject({ active: registryActive, proposal: { logicHash: campaign.logicHash, applyAt: proposal.time } });
    await expect(campaign.proposeUpgrade(wallet)).rejects.toThrow("pending proposal");
    await expect(campaign.applyUpgrade(wallet)).rejects.toThrow("once the chain reaches");
    get.mockImplementation(async path => path === "blocks/latest" ? { time: deadline / 1000 + 1 } : [{ action: "registered" }]);
    await campaign.applyUpgrade(wallet);
    expect(build).toHaveBeenCalledOnce();
    proposal = null;
    await campaign.proposeUpgrade(wallet);
    expect(build).toHaveBeenCalledTimes(2);
  });

  it("selects the largest ADA-only seed and keeps the platform and merchant roles distinct", async () => {
    const { campaign, provider, wallet, credits } = fixture;
    const connection = { provider, network: "preview" as const };
    const small = output(1, platformAddress, []);
    const large = output(2, platformAddress, []);
    large.output.amount[0].quantity = "10000000";
    const platformWallet = {
      getChangeAddress: async () => platformAddress,
      getUtxos: async () => [small, large, output(3, platformAddress, credits("20"))],
    };
    const config = { treasury: platformAddress, feeBps: 400n, maxBonusBps: 5000n, paused: false };
    await expect(launchYapaSettings(connection, platformWallet, config, 0)).rejects.toThrow("apply delay");
    const launched = await launchYapaSettings(connection, platformWallet, config, 60_000);
    expect(launched.deployment).toMatchObject({ seedUtxo: large.input, authKeyHash: platformKey });
    await expect(prepareYapaCampaign(connection, campaign.deployment.campaignSettings, platformWallet, platformWallet, 60_000))
      .rejects.toThrow("distinct payment keys");
    const prepared = await prepareYapaCampaign(connection, campaign.deployment.campaignSettings, platformWallet, wallet, 60_000);
    expect(prepared.campaign.deployment.registry.authKeyHash).toBe(platformKey);
    expect(prepared.campaign.deployment.merchantSeed).toEqual(campaign.deployment.merchantSeed);
  });
});
