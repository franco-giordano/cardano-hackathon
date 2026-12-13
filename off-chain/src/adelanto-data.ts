import { addressToData, option, outputRefToData, type VestingDatum } from "@contracts-library/meshjs";
import {
  type Data, deserializeDatum, mConStr, mConStr0, mConStr1,
  type PubKeyAddress, type ScriptAddress, serializeAddressObj, stringToHex,
  type TxInput, type UTxO,
} from "@meshsdk/core";

import { BPS, creditsFor } from "./math.js";

export const stateToken = stringToHex("ADELANTO_STATE");
export const receiptToken = stringToHex("ADELANTO_RECEIPT");
export const creditToken = stringToHex("ADELANTO_CREDIT");

export type CampaignSettings = {
  feeBps: bigint;
  treasury: string;
  platform: string;
  paused: boolean;
  maxBonusBps: bigint;
};

export type CampaignTerms = {
  merchant: string;
  payout: string;
  treasury: string;
  target: bigint;
  cap: bigint | null;
  deadline: number;
  bonusBps: bigint;
  feeBps: bigint;
  vestingDelayMs: number;
  vestingDurationMs: number;
  reserve: bigint;
};

export type CampaignStatus =
  | { kind: "fundraising" }
  | { kind: "settled"; at: number }
  | { kind: "cancelled" };

export type CampaignState = {
  terms: CampaignTerms;
  status: CampaignStatus;
  raised: bigint;
  escrow: bigint;
  receipts: number;
};

export type CampaignReceipt = { buyer: string; principal: bigint };
export type CampaignOffer = { seller: string; price: bigint };

// The forwarder exposes opaque Data in CIP-57. These encode the datum and
// redeemer layout of the registered Adelanto logic version.
type DatumJson = {
  constructor?: number | bigint;
  fields?: DatumJson[];
  int?: bigint | number | string;
  bytes?: string;
  map?: { k: DatumJson; v: DatumJson }[];
  list?: DatumJson[];
};

function constructorIndex(data: DatumJson): number {
  const index = data.constructor;
  return typeof index === "number" || typeof index === "bigint" ? Number(index) : -1;
}

function fields(data: DatumJson, index: number, length: number): DatumJson[] {
  if (constructorIndex(data) !== index || data.fields?.length !== length) {
    throw new Error("Unexpected Adelanto datum constructor");
  }
  return data.fields;
}

function integer(data: DatumJson): bigint {
  if (data.int === undefined) throw new Error("Expected an integer in the Adelanto datum");
  return BigInt(data.int);
}

function safeNumber(data: DatumJson): number {
  const value = Number(integer(data));
  if (!Number.isSafeInteger(value)) throw new Error("Adelanto datum integer exceeds the safe range");
  return value;
}

function bytes(data: DatumJson): string {
  if (data.bytes === undefined) throw new Error("Expected bytes in the Adelanto datum");
  return data.bytes;
}

function address(data: DatumJson, networkId: number): string {
  return serializeAddressObj(data as unknown as PubKeyAddress | ScriptAddress, networkId);
}

function decodeInline(utxo: UTxO): DatumJson {
  if (!utxo.output.plutusData) throw new Error("Adelanto output has no inline datum");
  return deserializeDatum<DatumJson>(utxo.output.plutusData);
}

export function settingsData(settings: CampaignSettings): Data {
  return mConStr0([mConStr0([
    settings.feeBps, addressToData(settings.treasury), settings.platform,
    settings.paused ? mConStr1([]) : mConStr0([]), settings.maxBonusBps,
  ])]);
}

export function decodeCampaignSettings(utxo: UTxO, networkId: number): CampaignSettings {
  const [current] = fields(decodeInline(utxo), 0, 3);
  const [params] = fields(current, 0, 1);
  const [fee, treasury, platform, paused, maxBonus] = fields(params, 0, 5);
  const flag = constructorIndex(paused);
  if (flag !== 0 && flag !== 1) throw new Error("Invalid pause flag");
  return {
    feeBps: integer(fee), treasury: address(treasury, networkId), platform: bytes(platform),
    paused: flag === 1, maxBonusBps: integer(maxBonus),
  };
}

export function decodeRegistryProposal(utxo: UTxO, policyId: string) {
  const [, next, nextApply] = fields(decodeInline(utxo), 0, 3);
  if (constructorIndex(next) === 1) {
    fields(next, 1, 0);
    fields(nextApply, 1, 0);
    return null;
  }
  const [pending] = fields(next, 0, 1);
  if (pending.map?.length !== 1 || bytes(pending.map[0].k) !== policyId) {
    throw new Error("Pending registry proposal is for a different policy");
  }
  const logicHash = bytes(pending.map[0].v);
  if (!/^[0-9a-f]{56}$/.test(logicHash)) throw new Error("Invalid pending delegate hash");
  return { logicHash, applyAt: safeNumber(fields(nextApply, 0, 1)[0]) };
}

export function stateData(state: CampaignState): Data {
  const t = state.terms;
  const status = state.status.kind === "settled"
    ? mConStr1([state.status.at])
    : mConStr(state.status.kind === "fundraising" ? 0 : 2, []);
  return mConStr0([mConStr0([
    mConStr0([
      t.merchant, addressToData(t.payout), addressToData(t.treasury), t.target, option(t.cap, (x) => x),
      t.deadline, t.bonusBps, t.feeBps, t.vestingDelayMs, t.vestingDurationMs, t.reserve,
    ]),
    status, state.raised, state.escrow, state.receipts,
  ])]);
}

export function decodeState(utxo: UTxO, networkId: number): CampaignState {
  const [state] = fields(decodeInline(utxo), 0, 1);
  const [terms, status, raised, escrow, receipts] = fields(state, 0, 5);
  const [merchant, payout, treasury, target, cap, deadline, bonus, fee,
    delay, duration, reserve] = fields(terms, 0, 11);
  let campaignStatus: CampaignStatus;
  switch (constructorIndex(status)) {
    case 0: campaignStatus = { kind: "fundraising" }; break;
    case 1: campaignStatus = { kind: "settled", at: safeNumber(fields(status, 1, 1)[0]) }; break;
    case 2: campaignStatus = { kind: "cancelled" }; break;
    default: throw new Error("Unknown Adelanto campaign status");
  }
  return {
    terms: {
      merchant: bytes(merchant), payout: address(payout, networkId), treasury: address(treasury, networkId),
      target: integer(target), cap: constructorIndex(cap) === 1 ? null : integer(fields(cap, 0, 1)[0]),
      deadline: safeNumber(deadline), bonusBps: integer(bonus), feeBps: integer(fee),
      vestingDelayMs: safeNumber(delay), vestingDurationMs: safeNumber(duration), reserve: integer(reserve),
    },
    status: campaignStatus, raised: integer(raised), escrow: integer(escrow), receipts: safeNumber(receipts),
  };
}

export function receiptData(receipt: CampaignReceipt): Data {
  return mConStr1([mConStr0([receipt.buyer, receipt.principal])]);
}

export function decodeReceipt(utxo: UTxO): CampaignReceipt {
  const [receipt] = fields(decodeInline(utxo), 1, 1);
  const [buyer, principal] = fields(receipt, 0, 2);
  return { buyer: bytes(buyer), principal: integer(principal) };
}

export function offerData(offer: CampaignOffer): Data {
  return mConStr(2, [mConStr0([offer.seller, offer.price])]);
}

export function decodeOffer(utxo: UTxO): CampaignOffer {
  const [offer] = fields(decodeInline(utxo), 2, 1);
  const [seller, price] = fields(offer, 0, 2);
  return { seller: bytes(seller), price: integer(price) };
}

export const spendAction = {
  contribute: (buyer: string, principal: bigint) => mConStr0([buyer, principal]),
  settle: mConStr1([]),
  cancel: mConStr(2, []),
  useReceipt: (campaign: TxInput) => mConStr(3, [outputRefToData(campaign)]),
  redeem: (holder: string, amount: bigint) => mConStr(4, [holder, amount]),
  buyOffer: (buyer: string) => mConStr(5, [buyer]),
  withdrawOffer: mConStr(6, []),
  refundReceipt: mConStr(7, []),
  activateReceipt: (campaign: TxInput) => mConStr(8, [outputRefToData(campaign)]),
  redeemWallet: (holders: string[], amount: bigint) => mConStr(9, [holders, amount]),
};

export const paymentPurpose = {
  commission: 0, merchantProceeds: 1, principalRefund: 2,
  salePayment: 3, saleCredits: 4, returnedOffer: 5, activatedCredits: 6,
} as const;

export function paymentTag(source: TxInput, purpose: keyof typeof paymentPurpose): Data {
  return mConStr0([outputRefToData(source), mConStr(paymentPurpose[purpose], [])]);
}

export function creditFaceValue(principal: bigint, bonusBps: bigint): bigint {
  return creditsFor(principal, { num: BPS + bonusBps, den: BPS });
}

/** Decode the single-credit, buyer-owned vesting outputs Adelanto creates. */
export function decodeCreditVesting(utxo: UTxO, policyId: string): VestingDatum {
  const [beneficiary, locker, bundle, start, end, recovery] = fields(decodeInline(utxo), 0, 6);
  const buyer = bytes(fields(beneficiary, 0, 1)[0]);
  if (!/^[0-9a-f]{56}$/.test(buyer) || bytes(fields(locker, 0, 1)[0]) !== buyer || bundle.list?.length !== 1) {
    throw new Error("Unexpected Adelanto vesting beneficiary or bundle");
  }
  const [policy, name, quantity] = fields(bundle.list[0], 0, 3);
  const total = integer(quantity);
  const startTime = safeNumber(start);
  const endTime = safeNumber(end);
  const recoveryTime = safeNumber(recovery);
  if (
    bytes(policy) !== policyId || bytes(name) !== creditToken || total <= 0n ||
    startTime >= endTime || recoveryTime !== endTime + 1
  ) throw new Error("Unexpected Adelanto vesting asset or schedule");
  const key = { kind: "key" as const, hash: buyer };
  return {
    beneficiary: key, locker: key,
    vesting: [{ policyId, assetName: creditToken, total }],
    startTime, endTime, recoveryTime,
  };
}
