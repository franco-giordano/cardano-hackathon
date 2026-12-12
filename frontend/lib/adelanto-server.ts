import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";

import { cacheLife, cacheTag, revalidateTag } from "next/cache";

import {
  AdelantoCampaign, type AdelantoConnection, type AdelantoDeployment, BPS, type BuiltTx, MeshWallet, TxBuilder,
  chainTime, type CampaignState, type CampaignTerms, creditsFor, formatOutputRef, hasBundledBlueprint,
  launchAdelantoSettings, linearVested, maxCampaignReceipts, paymentFor, paymentKey, prepareAdelantoCampaign,
} from "cardano-hackathon-off-chain";
import {
  type ChainProvider, loadConnectionEnv, resolveNetwork, topupOnDevnet, waitForTx,
  walletFromMnemonic, type CardanoConnectionEnv,
} from "cardano-hackathon-off-chain/node";

import type {
  AdelantoNetwork, AdelantoOperation, AdelantoSignRequest, AdelantoSubmission, ChainCampaign, ChainReceipt,
  VestingSchedule,
} from "./adelanto-live";
import { findCampaign, FEE_BPS } from "./campaigns";
import { createCountingProvider } from "./indexer";

const campaignId = /^[a-z0-9][a-z0-9-]{0,79}$/;
const draftId = /^[0-9a-f-]{36}$/;
const outputRef = /^([0-9a-f]{64})#(\d{1,5})$/;
const txHash = /^[0-9a-f]{64}$/;
const workspace = basename(process.cwd()) === "frontend" ? process.cwd() : resolve("frontend");
const storage = resolve(workspace, ".adelanto");

type Presentation = Pick<ChainCampaign, "shop" | "neighborhood" | "purpose" | "photo" | "photoAlt">;
type Publication = { deployment: AdelantoDeployment; presentation?: Presentation };
type Draft = {
  chain: string;
  id: string;
  expires: number;
  campaign: string;
  operation: AdelantoSignRequest["operation"];
  merchant: string;
  amount?: string;
  stage: "payer" | "merchant" | "submitted";
  tx: ReturnType<BuiltTx["toJSON"]>;
  publication?: Publication;
};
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

/** Where the campaigns published on the environment's network are recorded. */
function folderOf(env: CardanoConnectionEnv) {
  return resolve(storage, env.provider.kind === "yaci" ? "devnet" : env.network);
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
  const chain = env.provider.kind === "yaci" ? `devnet-${builder.network.slotConfig.zeroTime}` : env.network;
  return { provider, network, now, publicNetwork: networkOf(env), builder, chain, folder: folderOf(env) };
}

type Connection = Awaited<ReturnType<typeof connect>>;
type Network = AdelantoConnection["network"];

/*
 * What the screens read from the chain is kept in the server's memory with
 * Next's "use cache", so that visitors share one answer instead of each
 * asking the indexer, whose key is one for all of them. `revalidate` is how
 * many seconds an answer is served; a transaction sent from here drops the
 * answers of its campaign at once (see `invalidate`).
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

const tagOf = (id: string) => `campaign:${id}`;

/**
 * Transactions this server submitted that are not in a block yet, with the
 * campaign each one changes. Only these can drop cached answers, so asking
 * for the state of a transaction is no way to empty the cache from outside.
 */
const submitted = new Map<string, string>();

/** Makes the next read of a campaign ask the chain. */
function invalidate(id: string) {
  revalidateTag(tagOf(id), { expire: 0 });
}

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

type Reading = Awaited<ReturnType<typeof readClock>> & { publicNetwork: AdelantoNetwork; folder: string };

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, "utf-8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function publishJson(path: string, data: unknown) {
  const temp = `${path}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(data), { flag: "wx", mode: 0o600 });
  await rename(temp, path);
}

/** What was recorded when a campaign was published: its deployment and how the web presents it. */
async function readRecord(folder: string, id: string) {
  if (!campaignId.test(id)) throw new AdelantoError("Campaña inválida.", 404);
  const saved = await readJson<Publication | AdelantoDeployment>(resolve(folder, `${id}.json`));
  if (!saved) return null;
  if (!hasBundledBlueprint()) throw new AdelantoError("Primero compilá los contratos de Adelanto.", 503);
  const record = "deployment" in saved ? saved : { deployment: saved };
  return {
    deployment: record.deployment,
    presentation: record.presentation ?? findCampaign(id) ?? {
      shop: id, neighborhood: "", purpose: "", photo: null, photoAlt: "",
    },
  };
}

/** A campaign to build a transaction with, on the connection of this request. */
async function openCampaign(connection: Connection, id: string) {
  const record = await readRecord(connection.folder, id);
  return record && {
    campaign: new AdelantoCampaign(connection, record.deployment), presentation: record.presentation,
  };
}

const readCampaigns = new Map<string, AdelantoCampaign>();

/**
 * A campaign to read with, made once: its deployment never changes, and
 * making one applies the parameters of three scripts. A devnet that starts
 * over is another network, so its campaigns are made again.
 */
async function campaignForReading(network: Network, id: string) {
  const key = `${typeof network === "string" ? network : network.slotConfig.zeroTime}/${id}`;
  let campaign = readCampaigns.get(key);
  if (!campaign) {
    const env = loadEnv();
    const record = await readRecord(folderOf(env), id);
    if (!record) throw new Error(`The campaign ${id} has no deployment record`);
    campaign = new AdelantoCampaign({ provider: readProvider(env), network }, record.deployment);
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
 * When a campaign's credits vest. The settlement writes these two moments in
 * every vesting output: its own time plus the delay, and one duration later.
 * Settlement can only come at or after the deadline, so until it does the
 * schedule counts from the deadline and gives the earliest dates.
 */
function vestingOf(terms: CampaignTerms, settledAt: number | null): VestingSchedule {
  const start = (settledAt ?? terms.deadline) + terms.vestingDelayMs;
  return { start, end: start + terms.vestingDurationMs };
}

/** The terms that vest the credits during `weeks` weeks, starting at the settlement. */
function vestingTerms(weeks: number) {
  return { vestingDurationMs: weeks * 7 * 86_400_000, vestingDelayMs: 0 };
}

/** The receipts of an open campaign, of every buyer: each visitor is given their own out of one answer. */
async function readContributions(network: Network, id: string) {
  "use cache";
  cacheLife(CAMPAIGN_LIFE);
  cacheTag(tagOf(id));
  const receipts = await (await campaignForReading(network, id)).readReceipts();
  return receipts.map(({ datum, utxo }) => ({
    ref: formatOutputRef(utxo.input), buyer: datum.buyer, principal: datum.principal,
  }));
}

/** The vesting outputs of a settled campaign, of every buyer. */
async function readVestings(network: Network, id: string) {
  "use cache";
  cacheLife(CAMPAIGN_LIFE);
  cacheTag(tagOf(id));
  // Only the outputs are kept. What each one lets claim depends on when it is
  // asked, so that is worked out on the way out and the time given here is unused.
  const vestings = await (await campaignForReading(network, id)).readVestings(0);
  return vestings.map(({ datum, utxo, remaining }) => ({
    ref: formatOutputRef(utxo.input), beneficiary: datum.beneficiary.hash, total: datum.vesting[0].total,
    remaining, start: datum.startTime, end: datum.endTime,
  }));
}

/** The credits of a campaign an address holds, as a decimal string. */
async function readBalance(network: Network, id: string, address: string) {
  "use cache";
  cacheLife(CAMPAIGN_LIFE);
  cacheTag(tagOf(id));
  return (await (await campaignForReading(network, id)).readCreditBalance(address)).toString();
}

/**
 * The contributions of one buyer. An open campaign holds them as receipts,
 * with nothing issued yet. The settlement turns each receipt into a vesting
 * output with all its credits, which the buyer claims as they vest. A
 * cancelled campaign refunded its receipts and has none.
 */
async function readReceipts(
  { network, now }: Reading, id: string, status: ChainCampaign["status"], bonusBps: bigint, holder: string,
): Promise<ChainReceipt[]> {
  const rate = { num: BPS + bonusBps, den: BPS };
  if (status === "fundraising") {
    const contributions = await readContributions(network, id);
    return contributions.filter(({ buyer }) => buyer === holder).map(({ ref, principal }) => {
      const credits = creditsFor(principal, rate).toString();
      return { ref, principal: principal.toString(), credits, claimed: "0", pending: credits, available: "0" };
    });
  }
  if (status !== "settled") return [];
  const vestings = await readVestings(network, id);
  return vestings.filter(({ beneficiary }) => beneficiary === holder).map(({ ref, total, remaining, start, end }) => {
    // As the vesting validator counts it: what is left, less what has not vested yet.
    const unvested = total - linearVested(total, start, end, now);
    return {
      ref,
      // The vesting output keeps the credits, not what was paid for them.
      principal: paymentFor(total, rate).toString(),
      credits: total.toString(),
      claimed: (total - remaining).toString(),
      pending: remaining.toString(),
      available: (remaining > unvested ? remaining - unvested : 0n).toString(),
    };
  });
}

/**
 * The campaign's state, or null when it has none this version of the contract
 * can read. A logic upgrade keeps the campaign's address, so a campaign opened
 * before the terms changed is still there with a datum of another shape. It
 * is left out instead of failing the whole catalogue.
 */
async function readState(network: Network, id: string): Promise<CampaignState | null> {
  "use cache";
  cacheLife(CAMPAIGN_LIFE);
  cacheTag(tagOf(id));
  const campaign = await campaignForReading(network, id);
  try {
    return (await campaign.readState())?.datum ?? null;
  } catch (error) {
    if (error instanceof Error && /Adelanto (datum|output)/.test(error.message)) return null;
    throw error;
  }
}

async function readCampaign(reading: Reading, id: string, address: string | null): Promise<ChainCampaign | null> {
  const record = await readRecord(reading.folder, id);
  if (!record) return null;
  const { presentation } = record;
  const state = await readState(reading.network, id);
  if (!state) return null;
  const { terms } = state;
  const holder = address ? keyOfAddress(address, reading.publicNetwork) : null;
  const [receipts, balance] = await Promise.all([
    holder ? readReceipts(reading, id, state.status.kind, terms.bonusBps, holder) : [],
    address ? readBalance(reading.network, id, address) : "0",
  ]);
  const settledAt = state.status.kind === "settled" ? state.status.at : null;
  return {
    id,
    shop: presentation.shop,
    neighborhood: presentation.neighborhood,
    purpose: presentation.purpose,
    photo: presentation.photo,
    photoAlt: presentation.photoAlt,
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
      state.receipts < maxCampaignReceipts && (terms.cap === null || state.raised < terms.cap),
    receipts,
    balance,
    isMerchant: holder === terms.merchant,
  };
}

export async function catalog(id: string | null, address: string | null) {
  const env = loadEnv();
  const reading: Reading = { ...await readClock(), publicNetwork: networkOf(env), folder: folderOf(env) };
  if (id) {
    const campaign = await readCampaign(reading, id, address);
    if (!campaign) throw new AdelantoError("Esta campaña todavía no está abierta en esta red.", 404);
    return { network: reading.publicNetwork, campaigns: [campaign] };
  }
  const files = await readdir(reading.folder).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const ids = files.filter((file) => file.endsWith(".json")).map((file) => file.slice(0, -5));
  const campaigns = (await Promise.all(ids.map((key) => readCampaign(reading, key, address)))).filter(
    (campaign) => campaign !== null,
  );
  return { network: reading.publicNetwork, campaigns };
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

const draftFolder = resolve(storage, "drafts");
const draftPath = (id: string) => resolve(draftFolder, `${id}.json`);

async function saveDraft(connection: Connection, draft: Draft, built: BuiltTx) {
  await mkdir(draftFolder, { recursive: true });
  await publishJson(draftPath(draft.id), draft);
  return signRequest(connection, draft, built);
}

async function readDraft(connection: Connection, id: string) {
  if (!draftId.test(id)) throw new AdelantoError("Firma inválida.", 404);
  const draft = await readJson<Draft>(draftPath(id));
  if (!draft || draft.chain !== connection.chain) throw new AdelantoError("No se encontró la firma en esta red.", 404);
  if (draft.stage !== "submitted" && connection.now >= draft.expires) {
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
  const op = field(body, "operation", /^(open|contribute|settle|claim|redeem)$/) as AdelantoOperation | "open";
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
    await publishJson(draftPath(draft.id), { ...draft, stage: "merchant", tx: built.toJSON() });
    return { hash: built.txHash, status: "awaiting-merchant" };
  }
  if (draft.publication) {
    await mkdir(connection.folder, { recursive: true });
    await publishJson(resolve(connection.folder, `${draft.campaign}.json`), draft.publication);
  }
  await built.submit();
  await publishJson(draftPath(draft.id), { ...draft, stage: "submitted", tx: built.toJSON() });
  // The campaign is dropped now and again once the transaction is in a block
  // (see `txStatus`): a read in between fills the cache with the state from
  // before the transaction.
  invalidate(draft.campaign);
  submitted.set(built.txHash, draft.campaign);
  // Whoever submits and never asks for the state leaves the entry behind.
  if (submitted.size > 500) submitted.delete(submitted.keys().next().value!);
  return { hash: built.txHash, status: "submitted", campaign: draft.publication ? draft.campaign : undefined };
}

/**
 * Whether a transaction is in a block. The first time one this server
 * submitted is, its campaign is dropped from the cache, so whoever sent it
 * reads its effect at once instead of when the cached answer runs out.
 */
export async function txStatus(hash: string) {
  if (!txHash.test(hash)) throw new AdelantoError("Identificador de transacción inválido.");
  // The transaction is asked for and nothing else: the time of the chain is not needed.
  const provider = readProvider(loadEnv());
  try {
    const tx = await provider.fetchTxInfo(hash);
    if (tx.hash === hash) {
      const campaign = submitted.get(hash);
      if (campaign !== undefined) {
        submitted.delete(hash);
        invalidate(campaign);
      }
      return { status: tx.validContract === false ? "failed" : "included" };
    }
  } catch {
    // The indexer may not know the transaction until it reaches a block.
  }
  return { status: "pending" };
}
