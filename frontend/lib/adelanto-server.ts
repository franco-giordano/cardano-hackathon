import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

import { cacheLife, cacheTag, revalidateTag } from "next/cache";

import {
  AdelantoCampaign, type AdelantoConnection, type AdelantoDeployment, BPS, type BuiltTx, MeshWallet, TxBuilder,
  chainTime, type CampaignState, type CampaignTerms, creditsFor, formatOutputRef, hasBundledBlueprint,
  launchAdelantoSettings, linearVested, paymentFor, paymentKey, prepareAdelantoCampaign,
} from "cardano-hackathon-off-chain";
import {
  type ChainProvider, loadConnectionEnv, resolveNetwork, topupOnDevnet, waitForTx,
  walletFromMnemonic, type CardanoConnectionEnv,
} from "cardano-hackathon-off-chain/node";

import type {
  AdelantoNetwork, AdelantoOperation, AdelantoSignRequest, AdelantoSubmission, ChainCampaign, ChainReceipt,
  VestingSchedule,
} from "./adelanto-live";
import { FEE_BPS } from "./campaigns";
import { chainOf, storageFor, workspace } from "./storage";
import { type Draft } from "./storage/types";
import { sendDraft } from "./submission";
import { createCountingProvider } from "./indexer";

const campaignId = /^[a-z0-9][a-z0-9-]{0,79}$/;
const draftId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const outputRef = /^([0-9a-f]{64})#(\d{1,5})$/;
const txHash = /^[0-9a-f]{64}$/;
type RequestBody = Record<string, unknown>;

export class AdelantoError extends Error {
  constructor(message: string, readonly status: number = 400) {
    super(message);
  }
}

function loadEnv() {
  const result = loadConnectionEnv([
    resolve(workspace, "../.env"), resolve(workspace, ".env.local"),
  ]);
  if (!result.ok) throw new AdelantoError("La conexión a Cardano no está configurada.", 503);
  return result.env;
}

function networkOf(env: CardanoConnectionEnv): AdelantoNetwork {
  const admin = env.provider.kind === "yaci" ? env.provider.adminUrl : undefined;
  const url = admin ? new URL(admin) : null;
  const isLocal = url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  return {
    name: env.provider.kind === "yaci" ? "Devnet local" : env.network,
    networkId: env.provider.kind === "yaci" ? 0 : env.networkId,
    localWallet: isLocal ? new URL("/wallet", url).href : null,
  };
}

export function publicNetwork(): AdelantoNetwork {
  return networkOf(loadEnv());
}

/**
 * The connection to build a transaction or submit one: nothing in it is
 * reused. The time of the chain is read now, and the provider is its own.
 * Mesh's builder reads through a cache it keeps per provider for 10 seconds,
 * so a provider that outlived the request would build on outputs another
 * request read.
 */
async function connect() {
  const env = loadEnv();
  const provider = createCountingProvider(env.provider);
  const [network, now] = await Promise.all([resolveNetwork(env, provider), chainTime(provider)]);
  const builder = new TxBuilder({ network, provider });
  const chain = chainOf(network);
  return { provider, network, now, publicNetwork: networkOf(env), builder, chain, storage: storageFor(chain) };
}

type Connection = Awaited<ReturnType<typeof connect>>;
type Network = AdelantoConnection["network"];

/*
 * What the screens read from the chain is kept in the server's memory with
 * Next's "use cache", so that visitors share one answer instead of each
 * asking the indexer, whose key is one for all of them. `revalidate` is how
 * many seconds an answer is served; a transaction sent from here drops the
 * answers of its campaign at once. A persisted confirmation changes the cache key on every instance.
 *
 * `next dev` differs once an answer is past that time: it serves the old one
 * once more while it reads the next, where `next start` waits for the new one.
 * `expire` is 5 minutes, the least for which `next dev` does not also read
 * the chain again behind every request.
 *
 * A cached function takes and returns plain data only, and an error thrown
 * inside one loses its class. So each one takes the network and the campaign
 * id, finds its own provider and campaign, and what can fail with a message
 * for the visitor is checked before calling it.
 */
const CLOCK_LIFE = { revalidate: 5, expire: 300 };
const CAMPAIGN_LIFE = { revalidate: 20, expire: 300 };

const tagOf = (network: Network, id: string) => `campaign:${chainOf(network)}:${id}`;

let reader: ChainProvider | undefined;

/** The one provider all the cached reads share. It never builds a transaction. */
function readProvider(env: CardanoConnectionEnv) {
  return reader ??= createCountingProvider(env.provider);
}

/**
 * The network and the time of the chain. A local devnet's network is read
 * from the indexer, and it changes when the devnet starts over.
 */
async function readClock(): Promise<{ network: Network; now: number }> {
  "use cache";
  cacheLife(CLOCK_LIFE);
  const env = loadEnv();
  const provider = readProvider(env);
  const [network, now] = await Promise.all([resolveNetwork(env, provider), chainTime(provider)]);
  return { network, now };
}

type Reading = Awaited<ReturnType<typeof readClock>> & { publicNetwork: AdelantoNetwork; storage: ReturnType<typeof storageFor> };
type CampaignRead = {
  network: Network;
  id: string;
  deployment: AdelantoDeployment;
  // Changes across server instances when a known transaction is confirmed.
  revision: string;
};

async function readRecord(storage: ReturnType<typeof storageFor>, id: string) {
  if (!campaignId.test(id)) throw new AdelantoError("Campaña inválida.", 404);
  const record = await storage.campaigns.get(id);
  if (record && !hasBundledBlueprint()) throw new AdelantoError("Primero compilá los contratos de Adelanto.", 503);
  return record;
}

/** A campaign to build a transaction with, on the connection of this request. */
async function openCampaign(connection: Connection, id: string) {
  const record = await readRecord(connection.storage, id);
  return record && {
    campaign: new AdelantoCampaign(connection, record.deployment), presentation: record.presentation,
  };
}

const readCampaigns = new Map<string, AdelantoCampaign>();

function campaignForReading({ network, deployment }: CampaignRead) {
  const key = `${chainOf(network)}/${JSON.stringify(deployment)}`;
  let campaign = readCampaigns.get(key);
  if (!campaign) {
    campaign = new AdelantoCampaign({ provider: readProvider(loadEnv()), network }, deployment);
    readCampaigns.set(key, campaign);
  }
  return campaign;
}

function keyOfAddress(address: string, network: AdelantoNetwork) {
  const prefix = network.networkId === 0 ? "addr_test1" : "addr1";
  if (!address.startsWith(prefix) || address.length > 120) {
    throw new AdelantoError(`Usá una billetera de ${network.name}.`);
  }
  try {
    return paymentKey(address);
  } catch {
    throw new AdelantoError("La dirección de la billetera no es válida.");
  }
}

/**
 * Vesting starts at settlement plus the delay. Activation uses that same
 * schedule for every receipt. Until settlement, the deadline gives the
 * earliest possible start.
 */
function vestingOf(terms: CampaignTerms, settledAt: number | null): VestingSchedule {
  const start = (settledAt ?? terms.deadline) + terms.vestingDelayMs;
  return { start, end: start + terms.vestingDurationMs };
}

/** The terms that vest the credits during `weeks` weeks, starting at the settlement. */
function vestingTerms(weeks: number) {
  return { vestingDurationMs: weeks * 7 * 86_400_000, vestingDelayMs: 0 };
}

/** Outstanding receipts, shared by the wallet views of this campaign. */
async function readContributions(read: CampaignRead) {
  "use cache";
  cacheLife(CAMPAIGN_LIFE);
  cacheTag(tagOf(read.network, read.id));
  const receipts = await campaignForReading(read).readReceipts();
  return receipts.map(({ datum, utxo }) => ({
    ref: formatOutputRef(utxo.input), buyer: datum.buyer, principal: datum.principal,
  }));
}

/** The vesting outputs of a settled campaign, of every buyer. */
async function readVestings(read: CampaignRead) {
  "use cache";
  cacheLife(CAMPAIGN_LIFE);
  cacheTag(tagOf(read.network, read.id));
  // Only the outputs are kept. What each one lets claim depends on when it is
  // asked, so that is worked out on the way out and the time given here is unused.
  const vestings = await campaignForReading(read).readVestings(0);
  return vestings.map(({ datum, utxo, remaining }) => ({
    ref: formatOutputRef(utxo.input), beneficiary: datum.beneficiary.hash, total: datum.vesting[0].total,
    remaining, start: datum.startTime, end: datum.endTime,
  }));
}

/** The credits of a campaign an address holds, as a decimal string. */
async function readBalance(read: CampaignRead, address: string) {
  "use cache";
  cacheLife(CAMPAIGN_LIFE);
  cacheTag(tagOf(read.network, read.id));
  return (await campaignForReading(read).readCreditBalance(address)).toString();
}

async function readReceipts(
  read: CampaignRead, now: number, status: ChainCampaign["status"], bonusBps: bigint, holder: string,
): Promise<ChainReceipt[]> {
  const rate = { num: BPS + bonusBps, den: BPS };
  const [contributions, vestings] = await Promise.all([
    readContributions(read),
    status === "settled" ? readVestings(read) : [],
  ]);
  const pending: ChainReceipt[] = contributions.filter(({ buyer }) => buyer === holder).map(({ ref, principal }) => {
    const credits = status === "cancelled" ? "0" : creditsFor(principal, rate).toString();
    return { kind: "receipt", ref, principal: principal.toString(), credits, claimed: "0", pending: credits, available: "0" };
  });
  const active: ChainReceipt[] = vestings.filter(({ beneficiary }) => beneficiary === holder).map(({ ref, total, remaining, start, end }) => {
    const unvested = total - linearVested(total, start, end, now);
    return {
      kind: "vesting",
      ref,
      // The vesting output keeps the credits, not what was paid for them.
      principal: paymentFor(total, rate).toString(),
      credits: total.toString(),
      claimed: (total - remaining).toString(),
      pending: remaining.toString(),
      available: (remaining > unvested ? remaining - unvested : 0n).toString(),
    };
  });
  return [...pending, ...active];
}

async function readPlatform(read: CampaignRead) {
  "use cache";
  cacheLife(CAMPAIGN_LIFE);
  cacheTag(tagOf(read.network, read.id));
  try {
    return (await campaignForReading(read).readSettings()).platform;
  } catch {
    return null;
  }
}

/**
 * The campaign's state, or null when it has none this version of the contract
 * can read. A logic upgrade keeps the campaign's address, so a campaign opened
 * before the terms changed is still there with a datum of another shape. It
 * is left out instead of failing the whole catalogue.
 */
async function readState(read: CampaignRead): Promise<CampaignState | null> {
  "use cache";
  cacheLife(CAMPAIGN_LIFE);
  cacheTag(tagOf(read.network, read.id));
  const campaign = campaignForReading(read);
  try {
    return (await campaign.readState())?.datum ?? null;
  } catch (error) {
    if (error instanceof Error && /Adelanto (datum|output)/.test(error.message)) return null;
    throw error;
  }
}

async function readCampaign(
  reading: Reading, id: string, address: string | null, includeCancellation = false,
): Promise<ChainCampaign | null> {
  const record = await readRecord(reading.storage, id);
  if (!record) return null;
  const { presentation } = record;
  const read = { network: reading.network, id, deployment: record.deployment,
    revision: await reading.storage.submissions.revision(id) };
  const state = await readState(read);
  if (!state) return null;
  const { terms } = state;
  const holder = address ? keyOfAddress(address, reading.publicNetwork) : null;
  const [receipts, balance, gallery, platform] = await Promise.all([
    holder ? readReceipts(read, reading.now, state.status.kind, terms.bonusBps, holder) : [],
    address ? readBalance(read, address) : "0",
    reading.storage.media.get(id),
    includeCancellation && holder && state.status.kind === "fundraising" ? readPlatform(read) : null,
  ]);
  const settledAt = state.status.kind === "settled" ? state.status.at : null;
  return {
    id,
    shop: presentation.shop,
    neighborhood: presentation.neighborhood,
    purpose: presentation.purpose,
    photos: (gallery?.photos ?? []).map(photo => ({ ...photo, url: reading.storage.media.publicUrl(photo.path) })),
    status: state.status.kind,
    target: terms.target.toString(),
    raised: state.raised.toString(),
    bonusBps: terms.bonusBps.toString(),
    feeBps: terms.feeBps.toString(),
    deadline: terms.deadline,
    settledAt,
    now: reading.now,
    vesting: vestingOf(terms, settledAt),
    receiptDeposit: terms.reserve.toString(),
    canContribute: state.status.kind === "fundraising" && reading.now < terms.deadline &&
      (terms.cap === null || state.raised < terms.cap),
    receipts,
    balance,
    isMerchant: holder === terms.merchant,
    canCancel: holder !== null && holder === platform,
  };
}

export async function catalog(id: string | null, address: string | null) {
  const env = loadEnv();
  const clock = await readClock();
  const reading: Reading = { ...clock, publicNetwork: networkOf(env), storage: storageFor(chainOf(clock.network)) };
  if (id) {
    const campaign = await readCampaign(reading, id, address, true);
    if (!campaign) throw new AdelantoError("Esta campaña todavía no está abierta en esta red.", 404);
    return { network: reading.publicNetwork, campaigns: [campaign] };
  }
  const ids = await reading.storage.campaigns.list();
  const campaigns = (await Promise.all(ids.map((key) => readCampaign(reading, key, address)))).filter(
    (campaign) => campaign !== null,
  );
  return { network: reading.publicNetwork, campaigns };
}

export async function campaignEditContext(id: string, address: string) {
  const env = loadEnv();
  const provider = readProvider(env);
  const network = await resolveNetwork(env, provider);
  const chain = chainOf(network);
  const storage = storageFor(chain);
  const signer = keyOfAddress(address, networkOf(env));
  const record = await readRecord(storage, id);
  if (!record) throw new AdelantoError("Campaña no disponible.", 404);
  const campaign = new AdelantoCampaign({ provider, network }, record.deployment);
  const state = await campaign.readState();
  if (!state) throw new AdelantoError("Campaña no disponible.", 404);
  if (signer !== state.datum.terms.merchant) throw new AdelantoError("Sólo el comercio puede editar la campaña.", 403);
  const gallery = await storage.media.get(id);
  if (!gallery) throw new AdelantoError("Campaña no disponible.", 404);
  return { chain, media: storage.media, gallery };
}

function field(body: RequestBody, key: string, pattern?: RegExp) {
  const value = body[key];
  if (typeof value !== "string" || !value || (pattern && !pattern.test(value))) {
    throw new AdelantoError("Faltan datos válidos para la operación.");
  }
  return value;
}

function signRequest(connection: Connection, draft: Draft, built: BuiltTx): AdelantoSignRequest {
  return {
    id: draft.id, cbor: built.partialTx, network: connection.publicNetwork, operation: draft.operation,
    shop: draft.merchant, amount: draft.amount,
  };
}

async function saveDraft(connection: Connection, draft: Omit<Draft, "version" | "updated">, built: BuiltTx) {
  const saved = { ...draft, version: 0, updated: Date.now() };
  await connection.storage.drafts.create(saved);
  return signRequest(connection, saved, built);
}

async function readDraft(connection: Connection, id: string) {
  if (!draftId.test(id)) throw new AdelantoError("Firma inválida.", 404);
  const draft = await connection.storage.drafts.get(id);
  if (!draft || draft.chain !== connection.chain) throw new AdelantoError("No se encontró la firma en esta red.", 404);
  if ((draft.stage === "payer" || draft.stage === "merchant") && connection.now >= draft.expires) {
    throw new AdelantoError("La transacción venció. Preparala de nuevo.", 409);
  }
  return draft;
}

export async function readRedemption(id: string) {
  const connection = await connect();
  const draft = await readDraft(connection, id);
  if (draft.operation !== "redeem" || draft.stage !== "merchant") {
    throw new AdelantoError("El canje no está pendiente de la firma del comercio.", 409);
  }
  return signRequest(connection, draft, await connection.builder.restore(draft.tx));
}

async function prepareOpening(
  connection: Connection, body: RequestBody, address: string, payer: Parameters<AdelantoCampaign["open"]>[0],
) {
  if (!connection.publicNetwork.localWallet) {
    throw new AdelantoError("En esta red la plataforma debe aprobar y publicar la campaña antes de que aparezca en la web.");
  }
  const shop = field(body, "shop").trim();
  const neighborhood = field(body, "neighborhood").trim();
  const purpose = field(body, "purpose").trim();
  if (![shop, neighborhood, purpose].every(Boolean) || shop.length > 80 || neighborhood.length > 80 || purpose.length > 300) {
    throw new AdelantoError("Revisá el nombre, el barrio y la descripción.");
  }
  const target = BigInt(field(body, "amount", /^[1-9]\d{0,14}$/));
  const bonusBps = BigInt(field(body, "bonus", /^(?:0|[1-9]\d{0,3})$/));
  const days = Number(field(body, "days", /^(?:[1-9]|[1-8]\d|90)$/));
  const weeks = Number(field(body, "weeks", /^(?:[1-9]|[1-4]\d|5[0-2])$/));
  if (bonusBps > 5000n) throw new AdelantoError("El extra máximo del devnet es 50 %.");
  if (!hasBundledBlueprint()) throw new AdelantoError("Primero compilá los contratos de Adelanto.", 503);

  const platform = await walletFromMnemonic(connection.provider, 0, MeshWallet.brew() as string[]);
  const treasury = await platform.getChangeAddress();
  await topupOnDevnet(connection.provider, treasury, "10");
  await topupOnDevnet(connection.provider, treasury, "50");
  const settings = await launchAdelantoSettings(connection, platform, {
    treasury, feeBps: FEE_BPS, maxBonusBps: 5000n, paused: false,
  }, 60_000);
  await settings.built.sign();
  await settings.built.submit();
  await waitForTx(connection.provider, settings.built.txHash, undefined, 45_000);
  const { built: registration, campaign } = await prepareAdelantoCampaign(connection, settings.deployment, platform, payer, 60_000);
  await registration.sign();
  await registration.submit();
  await waitForTx(connection.provider, registration.txHash, undefined, 45_000);
  const opening = await campaign.open(payer, {
    payout: address,
    target, bonusBps, cap: null, deadline: await chainTime(connection.provider) + days * 86_400_000,
    ...vestingTerms(weeks), reserve: 3_000_000n,
  });
  await opening.sign({ signers: platform });
  return { opening, publication: { deployment: campaign.deployment, presentation: {
    shop, neighborhood, purpose, photo: null, photoAlt: "",
  } } };
}

export async function prepare(body: RequestBody): Promise<AdelantoSignRequest> {
  const connection = await connect();
  const address = field(body, "address");
  const key = keyOfAddress(address, connection.publicNetwork);
  const op = field(body, "operation", /^(open|contribute|settle|cancel|activate|refund|claim|redeem)$/) as AdelantoOperation | "open";
  const utxos = await connection.provider.fetchAddressUTxOs(address);
  if (!utxos.length) throw new AdelantoError(`Tu billetera no tiene fondos en ${connection.publicNetwork.name}.`);
  const payer = { getChangeAddress: async () => address, getUtxos: async () => utxos };
  if (op === "open") {
    const { opening, publication } = await prepareOpening(connection, body, address, payer);
    return saveDraft(connection, {
      id: randomUUID(), chain: connection.chain, expires: opening.validity?.until ?? connection.now + 180_000,
      campaign: campaignSlug(publication.presentation.shop), operation: op, merchant: publication.presentation.shop,
      stage: "payer", tx: opening.toJSON(), publication,
    }, opening);
  }
  const id = field(body, "id", campaignId);
  const record = await openCampaign(connection, id);
  if (!record) throw new AdelantoError("No se encontró la campaña.", 404);
  const { campaign, presentation } = record;
  let built: BuiltTx;
  let amount: string | undefined;
  switch (op) {
    case "contribute":
    case "redeem":
      amount = field(body, "amount", /^[1-9]\d{0,15}$/);
      built = op === "contribute"
        ? await campaign.contribute(payer, BigInt(amount))
        : await campaign.redeem(payer, BigInt(amount));
      break;
    case "settle":
      built = await campaign.settle(payer);
      break;
    case "cancel":
      built = await campaign.cancel(payer);
      break;
    case "activate":
    case "refund": {
      const match = outputRef.exec(field(body, "receipt", outputRef))!;
      const ref = { txHash: match[1], outputIndex: Number(match[2]) };
      built = op === "activate" ? await campaign.activate(payer, ref) : await campaign.refund(payer, ref);
      break;
    }
    case "claim": {
      const ref = outputRef.exec(field(body, "vesting", outputRef))!;
      built = await campaign.claim(payer, { txHash: ref[1], outputIndex: Number(ref[2]) });
      break;
    }
  }
  if (!built.signers.keyHashes.includes(key)) {
    throw new AdelantoError("La billetera conectada no puede firmar la operación.");
  }
  return saveDraft(connection, {
    chain: connection.chain, id: randomUUID(), expires: built.validity?.until ?? connection.now + 180_000,
    campaign: id, operation: op, merchant: presentation.shop, amount, stage: "payer", tx: built.toJSON(),
  }, built);
}

function campaignSlug(shop: string) {
  const name = shop.normalize("NFD").toLowerCase().replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 55);
  // The fallback is part of the campaign's URL, which the web keeps in Spanish.
  return `${name || "campana"}-${randomUUID().slice(0, 8)}`;
}

export async function submit(body: RequestBody): Promise<AdelantoSubmission> {
  const connection = await connect();
  const draft = await readDraft(connection, field(body, "draft", draftId));
  if (draft.stage === "submitted") {
    return { hash: draft.tx.txHash, status: "submitted", campaign: draft.publication ? draft.campaign : undefined };
  }
  if (draft.stage === "submitting") return completeSubmission(connection, draft, true);
  const witness = field(body, "witness", /^(?:[0-9a-f]{2}){1,16384}$/i);
  const built = await connection.builder.restore(draft.tx);
  const pending = built.missing.length;
  await built.addWitnesses(witness);
  if (built.missing.length >= pending) throw new AdelantoError("La billetera no firmó con la clave requerida.");
  if (built.missing.length > 0) {
    if (draft.operation !== "redeem" || draft.stage !== "payer") {
      throw new AdelantoError("Faltan firmas para enviar la transacción.");
    }
    const record = await openCampaign(connection, draft.campaign);
    const current = await record?.campaign.readState();
    if (built.missing.length !== 1 || built.missing[0].keyHash !== current?.datum.terms.merchant) {
      throw new AdelantoError("El comprador debe firmar antes que el comercio.");
    }
    await connection.storage.drafts.update(draft, "merchant", built.toJSON());
    return { hash: built.txHash, status: "awaiting-merchant" };
  }
  const acquired = await connection.storage.drafts.update(draft, "submitting", built.toJSON());
  return completeSubmission(connection, acquired, false, built);
}

async function completeSubmission(connection: Connection, draft: Draft, recovering: boolean, built?: BuiltTx) {
  const status = await sendDraft({
    storage: connection.storage, draft, recovering, now: connection.now,
    lookup: (hash) => lookupTransaction(connection.provider, hash),
    send: async (tx) => {
      const signed = built ?? await connection.builder.restore(tx);
      await signed.submit();
    },
  });
  if (status === "busy") throw new AdelantoError("El envío sigue en curso. Volvé a intentar.", 409);
  if (status === "expired") throw new AdelantoError("La transacción venció. Preparala de nuevo.", 409);
  if (status === "unavailable") throw new AdelantoError("No se pudo verificar el envío. Volvé a intentar.", 503);
  revalidateTag(tagOf(connection.network, draft.campaign), { expire: 0 });
  return { hash: draft.tx.txHash, status: "submitted", campaign: draft.publication ? draft.campaign : undefined } satisfies AdelantoSubmission;
}

async function lookupTransaction(provider: ChainProvider, hash: string) {
  try {
    const tx = await provider.fetchTxInfo(hash);
    if (tx.hash === hash) return tx.validContract === false ? "failed" : "included";
    return "unknown";
  } catch (error) {
    // Mesh encodes HTTP failures as JSON strings.
    if (typeof error === "string") {
      try {
        if (JSON.parse(error)?.status === 404) return "missing";
      } catch {
        // An unrecognized response cannot establish that the hash is absent.
      }
    }
    return "unknown";
  }
}

export async function txStatus(hash: string) {
  if (!txHash.test(hash)) throw new AdelantoError("Identificador de transacción inválido.");
  const env = loadEnv();
  const provider = readProvider(env);
  const network = env.provider.kind === "yaci" ? (await readClock()).network : env.network;
  const { submissions } = storageFor(chainOf(network));
  const tracked = await submissions.get(hash);
  if (tracked?.confirmed) return { status: tracked.status };
  const status = await lookupTransaction(provider, hash);
  if (status !== "failed" && status !== "included") return { status: "pending" };
  if (tracked) {
    const confirmed = await submissions.finish(hash, status);
    revalidateTag(tagOf(network, tracked.campaign), { expire: 0 });
    return { status: confirmed?.status ?? status };
  }
  return { status };
}
