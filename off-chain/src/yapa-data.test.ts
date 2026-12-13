import { addressToData, registryToData, settingsDatumToData, vestingDatumToData } from "@contracts-library/meshjs";
import {
  type Data, mConStr, mConStr0, mConStr1, pubKeyAddress, serializeAddressObj, serializeData, type UTxO,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import {
  type CampaignState, creditFaceValue, decodeCampaignSettings, decodeCreditVesting, decodeOffer,
  decodeReceipt, decodeRegistryProposal, decodeState, offerData, paymentTag, receiptData, settingsData,
  spendAction, stateData,
} from "./yapa-data.js";

const buyer = "ab".repeat(28);
const platform = "cd".repeat(28);
const policyId = "de".repeat(28);
const logicHash = "ef".repeat(28);
const payout = serializeAddressObj(pubKeyAddress(buyer), 0);
const treasury = serializeAddressObj(pubKeyAddress(platform), 0);
const ref = { txHash: "ab".repeat(32), outputIndex: 3 };
const creditAsset = "594150415f435245444954"; // YAPA_CREDIT

function output(datum?: Data): UTxO {
  return {
    input: ref,
    output: {
      address: payout, amount: [{ unit: "lovelace", quantity: "3000000" }],
      ...(datum === undefined ? {} : { plutusData: serializeData(datum) }),
    },
  };
}

const terms: CampaignState["terms"] = {
  merchant: buyer, payout, treasury, target: 100_000_000n, cap: null,
  deadline: 1_800_000_000_000, bonusBps: 2500n, feeBps: 400n,
  vestingDelayMs: 5_000, vestingDurationMs: 60_000, reserve: 3_000_000n,
};

const fundraising: CampaignState = {
  terms, status: { kind: "fundraising" }, raised: 24_000_000n, escrow: 24_000_000n, receipts: 2,
};

function stateDatum(status: Data, deadline: bigint): Data {
  return mConStr0([mConStr0([
    mConStr0([
      buyer, addressToData(payout), addressToData(treasury), 100_000_000n, mConStr1([]),
      deadline, 2500n, 400n, 5_000, 60_000, 3_000_000n,
    ]),
    status, 24_000_000n, 24_000_000n, 2,
  ])]);
}

describe("Yapa inline datums", () => {
  it("decodes the fundraising layout and preserves the on-chain field order", () => {
    const datum = stateDatum(mConStr0([]), BigInt(terms.deadline));
    expect(decodeState(output(datum), 0)).toEqual(fundraising);
    expect(serializeData(stateData(fundraising))).toBe(serializeData(datum));
  });

  it.each([
    { kind: "settled", at: terms.deadline + 1_000 },
    { kind: "cancelled" },
  ] as const)("round trips a $kind campaign with a contribution cap", (status) => {
    const state: CampaignState = { ...fundraising, terms: { ...terms, cap: 200_000_000n }, status };
    expect(decodeState(output(stateData(state)), 0)).toEqual(state);
  });

  it("rejects unknown campaign states and timestamps that would lose precision", () => {
    expect(() => decodeState(output(stateDatum(mConStr(3, []), BigInt(terms.deadline))), 0))
      .toThrow("Unknown Yapa campaign status");
    expect(() => decodeState(output(stateDatum(mConStr0([]), 9_007_199_254_740_992n)), 0))
      .toThrow("exceeds the safe range");
  });

  it("keeps receipt principal and offer price precise and distinguishes their datum tags", () => {
    const amount = 9_007_199_254_740_993n;
    const receipt = output(mConStr1([mConStr0([buyer, amount])]));
    const offer = output(mConStr(2, [mConStr0([buyer, amount])]));
    expect(decodeReceipt(receipt)).toEqual({ buyer, principal: amount });
    expect(decodeOffer(offer)).toEqual({ seller: buyer, price: amount });
    expect(serializeData(receiptData({ buyer, principal: amount }))).toBe(receipt.output.plutusData);
    expect(serializeData(offerData({ seller: buyer, price: amount }))).toBe(offer.output.plutusData);
    expect(() => decodeReceipt(offer)).toThrow("Unexpected Yapa datum constructor");
    expect(() => decodeReceipt(output())).toThrow("no inline datum");
    expect(() => decodeReceipt(output(mConStr1([mConStr0([buyer, "aa"])])))).toThrow("Expected an integer");
    expect(() => decodeReceipt(output(mConStr1([mConStr0([1, amount])])))).toThrow("Expected bytes");
  });

  it.each([false, true])("reads current settings when paused is %s, even with a pending change", (paused) => {
    const current = { feeBps: 400n, treasury, platform, paused, maxBonusBps: 5000n };
    const pending = settingsData({ ...current, feeBps: 800n, paused: !paused });
    const datum = settingsDatumToData({ current: settingsData(current), next: pending, nextApply: terms.deadline });
    expect(decodeCampaignSettings(output(datum), 0)).toEqual(current);
  });

  it("rejects an unknown settings pause flag", () => {
    const current = mConStr0([mConStr0([400n, addressToData(treasury), platform, mConStr(2, []), 5000n])]);
    const datum = settingsDatumToData({ current, next: null, nextApply: null });
    expect(() => decodeCampaignSettings(output(datum), 0)).toThrow("Invalid pause flag");
  });
});

describe("Yapa registry proposals", () => {
  const current = registryToData(new Map([[policyId, platform]]));

  it("reads the delegate and activation time, or null when there is no proposal", () => {
    const next = registryToData(new Map([[policyId, logicHash]]));
    expect(decodeRegistryProposal(output(settingsDatumToData({ current, next, nextApply: terms.deadline })), policyId))
      .toEqual({ logicHash, applyAt: terms.deadline });
    expect(decodeRegistryProposal(output(settingsDatumToData({ current, next: null, nextApply: null })), policyId))
      .toBeNull();
  });

  it("rejects proposals for a different policy or an invalid delegate hash", () => {
    const wrongPolicy = registryToData(new Map([[buyer, logicHash]]));
    const invalidHash = registryToData(new Map([[policyId, "ff"]]));
    expect(() => decodeRegistryProposal(
      output(settingsDatumToData({ current, next: wrongPolicy, nextApply: terms.deadline })), policyId,
    )).toThrow("different policy");
    expect(() => decodeRegistryProposal(
      output(settingsDatumToData({ current, next: invalidHash, nextApply: terms.deadline })), policyId,
    )).toThrow("Invalid pending delegate hash");
  });
});

describe("Yapa vesting datums", () => {
  const key = { kind: "key" as const, hash: buyer };
  const vesting = {
    beneficiary: key, locker: key, startTime: 1_000, endTime: 2_000, recoveryTime: 2_001,
    vesting: [{ policyId, assetName: creditAsset, total: 25_000_000n }],
  };

  it("decodes a single credit asset locked for the buyer", () => {
    expect(decodeCreditVesting(output(vestingDatumToData(vesting)), policyId)).toEqual(vesting);
  });

  it("rejects a lock with a different recovery key", () => {
    const datum = vestingDatumToData({ ...vesting, locker: { kind: "key", hash: platform } });
    expect(() => decodeCreditVesting(output(datum), policyId)).toThrow("Unexpected Yapa vesting beneficiary");
  });

  it("rejects a credit from another campaign or a schedule with delayed recovery", () => {
    expect(() => decodeCreditVesting(output(vestingDatumToData(vesting)), platform))
      .toThrow("Unexpected Yapa vesting asset or schedule");
    expect(() => decodeCreditVesting(output(vestingDatumToData({ ...vesting, recoveryTime: 2_100 })), policyId))
      .toThrow("Unexpected Yapa vesting asset or schedule");
  });
});

it("binds payments and receipt activation to the source transaction output", () => {
  const source = mConStr0([ref.txHash, ref.outputIndex]);
  expect(serializeData(paymentTag(ref, "activatedCredits"))).toBe(serializeData(mConStr0([source, mConStr(6, [])])));
  expect(serializeData(spendAction.activateReceipt(ref))).toBe(serializeData(mConStr(8, [source])));
  expect(creditFaceValue(101n, 2500n)).toBe(126n);
});
