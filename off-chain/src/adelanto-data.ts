import { addressToData, option, outputRefToData } from "@contracts-library/meshjs";
import {
  type Data, deserializeDatum, mConStr, mConStr0, mConStr1,
  type PubKeyAddress, type ScriptAddress, serializeAddressObj, stringToHex,
  type TxInput, type UTxO,
} from "@meshsdk/core";

import { BPS, creditsFor } from "./math.js";

export const stateToken = stringToHex("ADELANTO_STATE");
export const receiptToken = stringToHex("ADELANTO_RECEIPT");
export const creditToken = stringToHex("ADELANTO_CREDIT");
export const maxCampaignReceipts = 8;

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
  installments: number;
  intervalMs: number;
  firstDelayMs: number;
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

export type CampaignReceipt = { buyer: string; principal: bigint; claimed: bigint };
export type CampaignOffer = { seller: string; price: bigint };

// The forwarder exposes opaque Data in CIP-57. These encode the datum and
// redeemer layout of the registered Adelanto logic version.
type DatumJson = {
  constructor?: number | bigint;
  fields?: DatumJson[];
  int?: bigint | number | string;
  bytes?: string;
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

export function stateData(state: CampaignState): Data {
  const t = state.terms;
  const status = state.status.kind === "settled"
    ? mConStr1([state.status.at])
    : mConStr(state.status.kind === "fundraising" ? 0 : 2, []);
  return mConStr0([mConStr0([
    mConStr0([
      t.merchant, addressToData(t.payout), addressToData(t.treasury), t.target, option(t.cap, (x) => x),
      t.deadline, t.bonusBps, t.feeBps, t.installments, t.intervalMs, t.firstDelayMs, t.reserve,
    ]),
    status, state.raised, state.escrow, state.receipts,
  ])]);
}

export function decodeState(utxo: UTxO, networkId: number): CampaignState {
  const [state] = fields(decodeInline(utxo), 0, 1);
  const [terms, status, raised, escrow, receipts] = fields(state, 0, 5);
  const [merchant, payout, treasury, target, cap, deadline, bonus, fee,
    installments, interval, delay, reserve] = fields(terms, 0, 12);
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
      installments: safeNumber(installments), intervalMs: safeNumber(interval),
      firstDelayMs: safeNumber(delay), reserve: integer(reserve),
    },
    status: campaignStatus, raised: integer(raised), escrow: integer(escrow), receipts: safeNumber(receipts),
  };
}

export function receiptData(receipt: CampaignReceipt): Data {
  return mConStr1([mConStr0([receipt.buyer, receipt.principal, receipt.claimed])]);
}

export function decodeReceipt(utxo: UTxO): CampaignReceipt {
  const [receipt] = fields(decodeInline(utxo), 1, 1);
  const [buyer, principal, claimed] = fields(receipt, 0, 3);
  return { buyer: bytes(buyer), principal: integer(principal), claimed: integer(claimed) };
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
  deliver: (receipt: TxInput) => mConStr(3, [outputRefToData(receipt)]),
  useReceipt: (campaign: TxInput) => mConStr(4, [outputRefToData(campaign)]),
  redeem: (holder: string, amount: bigint) => mConStr(5, [holder, amount]),
  buyOffer: (buyer: string) => mConStr(6, [buyer]),
  withdrawOffer: mConStr(7, []),
};

export const paymentPurpose = {
  commission: 0, merchantProceeds: 1, principalRefund: 2, receiptDeposit: 3,
  salePayment: 4, saleCredits: 5, returnedOffer: 6, creditDelivery: 7,
} as const;

export function paymentTag(source: TxInput, purpose: keyof typeof paymentPurpose): Data {
  return mConStr0([outputRefToData(source), mConStr(paymentPurpose[purpose], [])]);
}

export function creditSchedule(state: CampaignState, receipt: CampaignReceipt, at: number) {
  const { status, terms } = state;
  const face = creditsFor(receipt.principal, { num: BPS + terms.bonusBps, den: BPS });
  const firstAt = status.kind === "settled" ? status.at + terms.firstDelayMs : null;
  const elapsed = firstAt === null ? -1 : at - firstAt;
  const unlocked = elapsed < 0 ? 0 : Math.min(terms.installments, 1 + Math.floor(elapsed / terms.intervalMs));
  const cumulative = face * BigInt(unlocked) / BigInt(terms.installments);
  return {
    face,
    claimed: receipt.claimed,
    claimable: cumulative > receipt.claimed ? cumulative - receipt.claimed : 0n,
    nextUnlock: firstAt !== null && unlocked < terms.installments
      ? firstAt + unlocked * terms.intervalMs
      : null,
  };
}
