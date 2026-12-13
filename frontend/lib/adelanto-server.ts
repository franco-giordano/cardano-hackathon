import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

import { cacheLife, cacheTag, revalidateTag } from "next/cache";

import {
  AdelantoCampaign, type AdelantoConnection, type AdelantoDeployment, BPS, type BuiltTx, TxBuilder,
  chainTime, type CampaignState, type CampaignTerms, creditsFor, formatOutputRef, hasBundledBlueprint,
  linearVested, paymentFor, paymentKey,
} from "cardano-hackathon-off-chain";
import {
  type ChainProvider, checkSignature, loadConnectionEnv, resolveNetwork, type CardanoConnectionEnv,
} from "cardano-hackathon-off-chain/node";

import type {
  AdelantoNetwork, AdelantoOperation, AdelantoSignRequest, AdelantoSubmission, ChainCampaign, ChainReceipt,
  VestingSchedule,
} from "./adelanto-live";
import { z } from "zod";
import { campaignRequest, openingPhotos, type CampaignRequestStatus } from "./campaign-request";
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

const transactionExplorers: Partial<Record<CardanoConnectionEnv["network"], string>> = {
  preprod: "https://preprod.cardanoscan.io/transaction/",
  preview: "https://preview.cardanoscan.io/transaction/",
};

function networkOf(env: CardanoConnectionEnv): AdelantoNetwork {
  const admin = env.provider.kind === "yaci" ? env.provider.adminUrl : undefined;
  const url = admin ? new URL(admin) : null;
  const isLocal = url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  return {
    name: env.provider.kind === "yaci" ? "Devnet local" : env.network,
    networkId: env.provider.kind === "yaci" ? 0 : env.networkId,
    localWallet: isLocal ? new URL("/wallet", url).href : null,
    transactionExplorer: env.provider.kind === "yaci" ? null : transactionExplorers[env.network] ?? null,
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

function walletAddresses(primary: string | null, additional: unknown, network: AdelantoNetwork) {
  const addresses = new Map<string, string>();
  const extra = additional === undefined ? [] : additional;
  if (!Array.isArray(extra) || extra.length > 256) {
    throw new AdelantoError("La lista de direcciones de la billetera no es válida.");
  }
  for (const address of [...(primary ? [primary] : []), ...extra]) {
    if (typeof address !== "string") throw new AdelantoError("La dirección de la billetera no es válida.");
    addresses.set(address, keyOfAddress(address, network));
  }
  return addresses;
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

/** The indexer paginates holders once per campaign, across all connected wallets. */
async function readCreditHolders(read: CampaignRead) {
  "use cache";
  cacheLife(CAMPAIGN_LIFE);
  cacheTag(tagOf(read.network, read.id));
  return campaignForReading(read).readCreditHolders();
}

async function readBalance(read: CampaignRead, addresses: ReadonlyMap<string, string>) {
  const campaign = campaignForReading(read);
  const owned = new Set([...addresses.keys(), ...[...addresses.values()].map(key => campaign.creditAddress(key))]);
  const holders = await readCreditHolders(read);
  return holders.reduce((sum, holder) => owned.has(holder.address) ? sum + BigInt(holder.quantity) : sum, 0n).toString();
}

async function readReceipts(
  read: CampaignRead, now: number, status: ChainCampaign["status"], bonusBps: bigint, holders: ReadonlySet<string>,
): Promise<ChainReceipt[]> {
  const rate = { num: BPS + bonusBps, den: BPS };
  const [contributions, vestings] = await Promise.all([
    readContributions(read),
    status === "settled" ? readVestings(read) : [],
  ]);
  const pending: ChainReceipt[] = contributions.filter(({ buyer }) => holders.has(buyer)).map(({ ref, principal }) => {
    const credits = status === "cancelled" ? "0" : creditsFor(principal, rate).toString();
    return { kind: "receipt", ref, principal: principal.toString(), credits, claimed: "0", pending: credits, available: "0" };
  });
  const active: ChainReceipt[] = vestings.filter(({ beneficiary }) => holders.has(beneficiary)).map(({ ref, total, remaining, start, end }) => {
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
  reading: Reading, id: string, addresses: ReadonlyMap<string, string>, includeCancellation = false,
): Promise<ChainCampaign | null> {
  const record = await readRecord(reading.storage, id);
  if (!record) return null;
  const { presentation } = record;
  const read = { network: reading.network, id, deployment: record.deployment,
    revision: await reading.storage.submissions.revision(id) };
  const state = await readState(read);
  if (!state) return null;
  const { terms } = state;
  const holders = new Set(addresses.values());
  const merchantAddress = [...addresses].find(([, key]) => key === terms.merchant)?.[0];
  const [receipts, balance, gallery, platform] = await Promise.all([
    holders.size ? readReceipts(read, reading.now, state.status.kind, terms.bonusBps, holders) : [],
    holders.size && state.status.kind === "settled" ? readBalance(read, addresses) : "0",
    reading.storage.media.get(id),
    includeCancellation && holders.size && state.status.kind === "fundraising" ? readPlatform(read) : null,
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
    isMerchant: merchantAddress !== undefined,
    merchantAddress,
    canCancel: platform !== null && holders.has(platform),
  };
}

export async function catalog(id: string | null, address: string | null, additional?: unknown) {
  const env = loadEnv();
  const clock = await readClock();
  const reading: Reading = { ...clock, publicNetwork: networkOf(env), storage: storageFor(chainOf(clock.network)) };
  const addresses = walletAddresses(address, additional, reading.publicNetwork);
  if (id) {
    const campaign = await readCampaign(reading, id, addresses, true);
    if (!campaign) throw new AdelantoError("Esta campaña todavía no está abierta en esta red.", 404);
    return { network: reading.publicNetwork, campaigns: [campaign] };
  }
  const ids = await reading.storage.campaigns.list();
  const campaigns = (await Promise.all(ids.map((key) => readCampaign(reading, key, addresses)))).filter(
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

function signRequest(connection: Pick<Connection, "publicNetwork">, draft: Draft, built: BuiltTx): AdelantoSignRequest {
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

const requestProof = z.object({
  expires: z.number().int(),
  proof: z.object({
    key: z.string().regex(/^(?:[a-f0-9]{2}){1,4096}$/i),
    signature: z.string().regex(/^(?:[a-f0-9]{2}){1,4096}$/i),
  }),
});
const requestLifetime = 300_000;

async function requestNetwork() {
  const env = loadEnv();
  const network = env.provider.kind === "yaci" ? (await readClock()).network : env.network;
  return { network, publicNetwork: networkOf(env), chain: chainOf(network) };
}

async function openingRequestContext(body: RequestBody, origin: string) {
  const parsed = campaignRequest.safeParse(body);
  if (!parsed.success) throw new AdelantoError("Revisá los datos de la campaña.");
  const request = parsed.data;
  const { chain, publicNetwork } = await requestNetwork();
  keyOfAddress(request.address, publicNetwork);
  const message = (expires: number) => "Adelanto · Solicitar campaña\n" +
    JSON.stringify({ origin, chain, expires, ...request });
  return { request, chain, message };
}

async function signedOpeningRequest(body: RequestBody, context: Awaited<ReturnType<typeof openingRequestContext>>) {
  const signed = requestProof.safeParse(body);
  if (!signed.success) throw new AdelantoError("La firma de la billetera no es válida.", 403);
  const { expires, proof } = signed.data;
  if (expires <= Date.now() || expires > Date.now() + requestLifetime ||
      !await checkSignature(context.message(expires), proof, context.request.address).catch(() => false)) {
    throw new AdelantoError("La firma venció o no corresponde a la billetera.", 403);
  }
  return storageFor(context.chain);
}

export async function openingPhotoContext(body: RequestBody, origin: string, digest: string) {
  const context = await openingRequestContext(body, origin);
  const { request, chain } = context;
  const index = request.photos?.findIndex(photo => photo.digest === digest) ?? -1;
  if (index < 0) throw new AdelantoError("La foto no coincide con la solicitud firmada.", 403);
  const { media } = await signedOpeningRequest(body, context);
  return { media, path: openingPhotos(chain, request)[index].path };
}

export async function requestOpening(body: RequestBody, origin: string) {
  const context = await openingRequestContext(body, origin);
  const { request, chain, message } = context;
  if (body.proof === undefined) {
    const expires = Date.now() + requestLifetime;
    return { expires, message: message(expires) };
  }
  const { requests, media } = await signedOpeningRequest(body, context);
  const uploaded = await Promise.all(openingPhotos(chain, request).map(({ path }) => media.staged(path)));
  if (uploaded.includes(false)) throw new AdelantoError("Faltan fotos por subir. Volvé a enviar la solicitud.");
  await requests.create(request);
  return { id: request.id };
}

export async function openingRequestStatus(id: string): Promise<CampaignRequestStatus> {
  if (!draftId.test(id)) throw new AdelantoError("Solicitud inválida.", 404);
  const { chain, network, publicNetwork } = await requestNetwork();
  const storage = storageFor(chain);
  const saved = await storage.requests.get(id);
  if (!saved) throw new AdelantoError("No se encontró la solicitud en esta red.", 404);
  const { request: { shop }, draftId: approval } = saved;
  if (!approval) return { shop, status: "pending" };
  const draft = await storage.drafts.get(approval);
  if (!draft) {
    const record = await storage.campaigns.get(id);
    if (record && await campaignForReading({ network, id, deployment: record.deployment, revision: "request" }).readState()) {
      return { shop, status: "published" };
    }
    return { shop, status: "expired" };
  }
  const hash = draft.tx.txHash;
  if (draft.stage === "submitted" || draft.stage === "submitting") {
    const { status } = await txStatus(hash);
    if (status === "included") return { shop, status: "published", hash };
    if (status === "failed") return { shop, status: "failed", hash };
    return { shop, status: draft.stage, hash, draft: draft.id };
  }
  const connection = await connect();
  if (connection.now >= draft.expires) return { shop, status: "expired" };
  return { shop, status: "approved", signing: signRequest({ publicNetwork }, draft, await connection.builder.restore(draft.tx)) };
}

export async function prepare(body: RequestBody): Promise<AdelantoSignRequest> {
  const connection = await connect();
  const address = field(body, "address");
  const addresses = walletAddresses(address, body.addresses, connection.publicNetwork);
  const keys = new Set(addresses.values());
  const funding = walletAddresses(address, body.fundingAddresses, connection.publicNetwork);
  if ([...funding.keys()].some(candidate => !addresses.has(candidate))) {
    throw new AdelantoError("La dirección de pago no pertenece a la billetera conectada.");
  }
  const op = field(body, "operation", /^(contribute|settle|cancel|activate|refund|claim|redeem)$/) as AdelantoOperation;
  const utxos = (await Promise.all([...funding.keys()].map(candidate => connection.provider.fetchAddressUTxOs(candidate)))).flat();
  if (!utxos.length) throw new AdelantoError(`Tu billetera no tiene fondos en ${connection.publicNetwork.name}.`);
  const payer = {
    getChangeAddress: async () => address,
    getUsedAddresses: async () => [...addresses.keys()],
    getUtxos: async () => utxos,
  };
  const id = field(body, "id", campaignId);
  const record = await openCampaign(connection, id);
  if (!record) throw new AdelantoError("No se encontró la campaña.", 404);
  const { campaign, presentation } = record;
  let built: BuiltTx;
  let amount: string | undefined;
  let settlementCost: AdelantoSignRequest["settlementCost"];
  switch (op) {
    case "contribute":
    case "redeem":
      amount = field(body, "amount", /^[1-9]\d{0,15}$/);
      built = op === "contribute"
        ? await campaign.contribute(payer, BigInt(amount))
        : await campaign.redeem(payer, BigInt(amount));
      break;
    case "settle": {
      const settlement = await campaign.prepareSettlement(payer);
      built = settlement.built;
      settlementCost = { fee: built.fee.toString(), topUp: settlement.topUp.toString() };
      break;
    }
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
  if (!built.signers.keyHashes.some(key => keys.has(key))) {
    throw new AdelantoError("La billetera conectada no puede firmar la operación.");
  }
  const draft = await saveDraft(connection, {
    chain: connection.chain, id: randomUUID(), expires: built.validity?.until ?? connection.now + 180_000,
    campaign: id, operation: op, merchant: presentation.shop, amount, stage: "payer", tx: built.toJSON(),
  }, built);
  return { ...draft, settlementCost };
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
