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
  CampanaEnRed, EnvioAdelanto, FirmaAdelanto, Liberacion, OperacionAdelanto, ReciboEnRed, RedAdelanto,
} from "./adelanto-live";
import { buscarCampana, COMISION_BPS } from "./campanas";
import { crearProveedor } from "./indexador";

const campaignId = /^[a-z0-9][a-z0-9-]{0,79}$/;
const draftId = /^[0-9a-f-]{36}$/;
const outputRef = /^([0-9a-f]{64})#(\d{1,5})$/;
const txHash = /^[0-9a-f]{64}$/;
const workspace = basename(process.cwd()) === "frontend" ? process.cwd() : resolve("frontend");
const storage = resolve(workspace, ".adelanto");

type Presentacion = Pick<CampanaEnRed, "comercio" | "barrio" | "proposito" | "foto" | "fotoAlt">;
type Publicacion = { deployment: AdelantoDeployment; presentacion?: Presentacion };
type Draft = {
  chain: string;
  id: string;
  expires: number;
  campaign: string;
  operation: FirmaAdelanto["operacion"];
  merchant: string;
  amount?: string;
  stage: "payer" | "merchant" | "submitted";
  tx: ReturnType<BuiltTx["toJSON"]>;
  publication?: Publicacion;
};
type Entrada = Record<string, unknown>;

export class AdelantoError extends Error {
  constructor(message: string, readonly status: number = 400) {
    super(message);
  }
}

function configurar() {
  const result = loadConnectionEnv([
    resolve(workspace, "../.env"), resolve(workspace, ".env.local"),
  ]);
  if (!result.ok) throw new AdelantoError("La conexión a Cardano no está configurada.", 503);
  return result.env;
}

function redPublica(env: CardanoConnectionEnv): RedAdelanto {
  const admin = env.provider.kind === "yaci" ? env.provider.adminUrl : undefined;
  const url = admin ? new URL(admin) : null;
  const esLocal = url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  return {
    nombre: env.provider.kind === "yaci" ? "Devnet local" : env.network,
    networkId: env.provider.kind === "yaci" ? 0 : env.networkId,
    billeteraLocal: esLocal ? new URL("/wallet", url).href : null,
  };
}

export function configuracionPublica(): RedAdelanto {
  return redPublica(configurar());
}

/** Where the campaigns published on the environment's network are recorded. */
function carpetaDe(env: CardanoConnectionEnv) {
  return resolve(storage, env.provider.kind === "yaci" ? "devnet" : env.network);
}

/**
 * The connection to build a transaction or submit one: nothing in it is
 * reused. The time of the chain is read now, and the provider is its own.
 * Mesh's builder reads through a cache it keeps per provider for 10 seconds,
 * so a provider that outlived the request would build on outputs another
 * request read.
 */
async function conectar() {
  const env = configurar();
  const provider = crearProveedor(env.provider);
  const [network, now] = await Promise.all([resolveNetwork(env, provider), chainTime(provider)]);
  const builder = new TxBuilder({ network, provider });
  const chain = env.provider.kind === "yaci" ? `devnet-${builder.network.slotConfig.zeroTime}` : env.network;
  return { provider, network, now, red: redPublica(env), builder, chain, folder: carpetaDe(env) };
}

type Conexion = Awaited<ReturnType<typeof conectar>>;
type Red = AdelantoConnection["network"];

/*
 * What the screens read from the chain is kept in the server's memory with
 * Next's "use cache", so that visitors share one answer instead of each
 * asking the indexer, whose key is one for all of them. `revalidate` is how
 * many seconds an answer is served; a transaction sent from here drops the
 * answers of its campaign at once (see `invalidar`).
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
const VIDA_DEL_RELOJ = { revalidate: 5, expire: 300 };
const VIDA_DE_CAMPANA = { revalidate: 20, expire: 300 };

const etiqueta = (id: string) => `campana:${id}`;

/**
 * Transactions this server submitted that are not in a block yet, with the
 * campaign each one changes. Only these can drop cached answers, so asking
 * for the state of a transaction is no way to empty the cache from outside.
 */
const enviadas = new Map<string, string>();

/** Makes the next read of a campaign ask the chain. */
function invalidar(id: string) {
  revalidateTag(etiqueta(id), { expire: 0 });
}

let lector: ChainProvider | undefined;

/** The one provider all the cached reads share. It never builds a transaction. */
function proveedorDeLectura(env: CardanoConnectionEnv) {
  return lector ??= crearProveedor(env.provider);
}

/**
 * The network and the time of the chain. A local devnet's network is read
 * from the indexer, and it changes when the devnet starts over.
 */
async function leerReloj(): Promise<{ network: Red; now: number }> {
  "use cache";
  cacheLife(VIDA_DEL_RELOJ);
  const env = configurar();
  const provider = proveedorDeLectura(env);
  const [network, now] = await Promise.all([resolveNetwork(env, provider), chainTime(provider)]);
  return { network, now };
}

type Lectura = Awaited<ReturnType<typeof leerReloj>> & { red: RedAdelanto; folder: string };

async function leerJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, "utf-8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function publicarJson(path: string, data: unknown) {
  const temp = `${path}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(data), { flag: "wx", mode: 0o600 });
  await rename(temp, path);
}

/** What was recorded when a campaign was published: its deployment and how the web presents it. */
async function leerRegistro(folder: string, id: string) {
  if (!campaignId.test(id)) throw new AdelantoError("Campaña inválida.", 404);
  const saved = await leerJson<Publicacion | AdelantoDeployment>(resolve(folder, `${id}.json`));
  if (!saved) return null;
  if (!hasBundledBlueprint()) throw new AdelantoError("Primero compilá los contratos de Adelanto.", 503);
  const registro = "deployment" in saved ? saved : { deployment: saved };
  return {
    deployment: registro.deployment,
    presentacion: registro.presentacion ?? buscarCampana(id) ?? {
      comercio: id, barrio: "", proposito: "", foto: null, fotoAlt: "",
    },
  };
}

/** A campaign to build a transaction with, on the connection of this request. */
async function abrirCampana(conexion: Conexion, id: string) {
  const registro = await leerRegistro(conexion.folder, id);
  return registro && {
    campaign: new AdelantoCampaign(conexion, registro.deployment), presentacion: registro.presentacion,
  };
}

const campanasDeLectura = new Map<string, AdelantoCampaign>();

/**
 * A campaign to read with, made once: its deployment never changes, and
 * making one applies the parameters of three scripts. A devnet that starts
 * over is another network, so its campaigns are made again.
 */
async function campanaDeLectura(network: Red, id: string) {
  const clave = `${typeof network === "string" ? network : network.slotConfig.zeroTime}/${id}`;
  let campaign = campanasDeLectura.get(clave);
  if (!campaign) {
    const env = configurar();
    const registro = await leerRegistro(carpetaDe(env), id);
    if (!registro) throw new Error(`The campaign ${id} has no deployment record`);
    campaign = new AdelantoCampaign({ provider: proveedorDeLectura(env), network }, registro.deployment);
    campanasDeLectura.set(clave, campaign);
  }
  return campaign;
}

function claveDeDireccion(direccion: string, red: RedAdelanto) {
  const prefijo = red.networkId === 0 ? "addr_test1" : "addr1";
  if (!direccion.startsWith(prefijo) || direccion.length > 120) {
    throw new AdelantoError(`Usá una billetera de ${red.nombre}.`);
  }
  try {
    return paymentKey(direccion);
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
function liberacionDe(terms: CampaignTerms, liquidada: number | null): Liberacion {
  const inicio = (liquidada ?? terms.deadline) + terms.vestingDelayMs;
  return { inicio, fin: inicio + terms.vestingDurationMs };
}

/** The terms that vest the credits during `semanas` weeks, starting at the settlement. */
function terminosDeLiberacion(semanas: number) {
  return { vestingDurationMs: semanas * 7 * 86_400_000, vestingDelayMs: 0 };
}

/** The receipts of an open campaign, of every buyer: each visitor is given their own out of one answer. */
async function leerAportes(network: Red, id: string) {
  "use cache";
  cacheLife(VIDA_DE_CAMPANA);
  cacheTag(etiqueta(id));
  const receipts = await (await campanaDeLectura(network, id)).readReceipts();
  return receipts.map(({ datum, utxo }) => ({
    ref: formatOutputRef(utxo.input), comprador: datum.buyer, principal: datum.principal,
  }));
}

/** The vesting outputs of a settled campaign, of every buyer. */
async function leerVestings(network: Red, id: string) {
  "use cache";
  cacheLife(VIDA_DE_CAMPANA);
  cacheTag(etiqueta(id));
  // Only the outputs are kept. What each one lets claim depends on when it is
  // asked, so that is worked out on the way out and the time given here is unused.
  const vestings = await (await campanaDeLectura(network, id)).readVestings(0);
  return vestings.map(({ datum, utxo, remaining }) => ({
    ref: formatOutputRef(utxo.input), beneficiario: datum.beneficiary.hash, total: datum.vesting[0].total,
    restante: remaining, inicio: datum.startTime, fin: datum.endTime,
  }));
}

/** The credits of a campaign an address holds, as a decimal string. */
async function leerSaldo(network: Red, id: string, direccion: string) {
  "use cache";
  cacheLife(VIDA_DE_CAMPANA);
  cacheTag(etiqueta(id));
  return (await (await campanaDeLectura(network, id)).readCreditBalance(direccion)).toString();
}

/**
 * The contributions of one buyer. An open campaign holds them as receipts,
 * with nothing issued yet. The settlement turns each receipt into a vesting
 * output with all its credits, which the buyer claims as they vest. A
 * cancelled campaign refunded its receipts and has none.
 */
async function leerRecibos(
  { network, now }: Lectura, id: string, estado: CampanaEnRed["estado"], bonusBps: bigint, titular: string,
): Promise<ReciboEnRed[]> {
  const tasa = { num: BPS + bonusBps, den: BPS };
  if (estado === "fundraising") {
    const aportes = await leerAportes(network, id);
    return aportes.filter(({ comprador }) => comprador === titular).map(({ ref, principal }) => {
      const creditos = creditsFor(principal, tasa).toString();
      return { ref, principal: principal.toString(), creditos, recibidos: "0", pendientes: creditos, disponibles: "0" };
    });
  }
  if (estado !== "settled") return [];
  const vestings = await leerVestings(network, id);
  return vestings.filter(({ beneficiario }) => beneficiario === titular).map(({ ref, total, restante, inicio, fin }) => {
    // As the vesting validator counts it: what is left, less what has not vested yet.
    const sinHabilitar = total - linearVested(total, inicio, fin, now);
    return {
      ref,
      // The vesting output keeps the credits, not what was paid for them.
      principal: paymentFor(total, tasa).toString(),
      creditos: total.toString(),
      recibidos: (total - restante).toString(),
      pendientes: restante.toString(),
      disponibles: (restante > sinHabilitar ? restante - sinHabilitar : 0n).toString(),
    };
  });
}

/**
 * The campaign's state, or null when it has none this version of the contract
 * can read. A logic upgrade keeps the campaign's address, so a campaign opened
 * before the terms changed is still there with a datum of another shape. It
 * is left out instead of failing the whole catalogue.
 */
async function leerEstado(network: Red, id: string): Promise<CampaignState | null> {
  "use cache";
  cacheLife(VIDA_DE_CAMPANA);
  cacheTag(etiqueta(id));
  const campaign = await campanaDeLectura(network, id);
  try {
    return (await campaign.readState())?.datum ?? null;
  } catch (error) {
    if (error instanceof Error && /Adelanto (datum|output)/.test(error.message)) return null;
    throw error;
  }
}

async function leerCampana(lectura: Lectura, id: string, direccion: string | null): Promise<CampanaEnRed | null> {
  const registro = await leerRegistro(lectura.folder, id);
  if (!registro) return null;
  const { presentacion } = registro;
  const state = await leerEstado(lectura.network, id);
  if (!state) return null;
  const { terms } = state;
  const titular = direccion ? claveDeDireccion(direccion, lectura.red) : null;
  const [recibos, saldo] = await Promise.all([
    titular ? leerRecibos(lectura, id, state.status.kind, terms.bonusBps, titular) : [],
    direccion ? leerSaldo(lectura.network, id, direccion) : "0",
  ]);
  const liquidada = state.status.kind === "settled" ? state.status.at : null;
  return {
    id,
    comercio: presentacion.comercio,
    barrio: presentacion.barrio,
    proposito: presentacion.proposito,
    foto: presentacion.foto,
    fotoAlt: presentacion.fotoAlt,
    estado: state.status.kind,
    meta: terms.target.toString(),
    recaudado: state.raised.toString(),
    tasaBps: terms.bonusBps.toString(),
    comisionBps: terms.feeBps.toString(),
    cierre: terms.deadline,
    liquidada,
    ahora: lectura.now,
    liberacion: liberacionDe(terms, liquidada),
    depositoRecibo: terms.reserve.toString(),
    aporteDisponible: state.status.kind === "fundraising" && lectura.now < terms.deadline &&
      state.receipts < maxCampaignReceipts && (terms.cap === null || state.raised < terms.cap),
    recibos,
    saldo,
    esComercio: titular === terms.merchant,
  };
}

export async function catalogo(id: string | null, address: string | null) {
  const env = configurar();
  const lectura: Lectura = { ...await leerReloj(), red: redPublica(env), folder: carpetaDe(env) };
  if (id) {
    const campana = await leerCampana(lectura, id, address);
    if (!campana) throw new AdelantoError("Esta campaña todavía no está abierta en esta red.", 404);
    return { red: lectura.red, campanas: [campana] };
  }
  const archivos = await readdir(lectura.folder).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const ids = archivos.filter((file) => file.endsWith(".json")).map((file) => file.slice(0, -5));
  const campanas = (await Promise.all(ids.map((key) => leerCampana(lectura, key, address)))).filter(
    (campana) => campana !== null,
  );
  return { red: lectura.red, campanas };
}

function campo(body: Entrada, key: string, pattern?: RegExp) {
  const value = body[key];
  if (typeof value !== "string" || !value || (pattern && !pattern.test(value))) {
    throw new AdelantoError("Faltan datos válidos para la operación.");
  }
  return value;
}

function vistaFirma(conexion: Conexion, draft: Draft, built: BuiltTx): FirmaAdelanto {
  return {
    id: draft.id, cbor: built.partialTx, red: conexion.red, operacion: draft.operation,
    comercio: draft.merchant, monto: draft.amount,
  };
}

const draftFolder = resolve(storage, "firmas");
const rutaFirma = (id: string) => resolve(draftFolder, `${id}.json`);

async function guardarFirma(conexion: Conexion, draft: Draft, built: BuiltTx) {
  await mkdir(draftFolder, { recursive: true });
  await publicarJson(rutaFirma(draft.id), draft);
  return vistaFirma(conexion, draft, built);
}

async function leerFirma(conexion: Conexion, id: string) {
  if (!draftId.test(id)) throw new AdelantoError("Firma inválida.", 404);
  const draft = await leerJson<Draft>(rutaFirma(id));
  if (!draft || draft.chain !== conexion.chain) throw new AdelantoError("No se encontró la firma en esta red.", 404);
  if (draft.stage !== "submitted" && conexion.now >= draft.expires) {
    throw new AdelantoError("La transacción venció. Preparala de nuevo.", 409);
  }
  return draft;
}

export async function verCanje(id: string) {
  const conexion = await conectar();
  const draft = await leerFirma(conexion, id);
  if (draft.operation !== "redeem" || draft.stage !== "merchant") {
    throw new AdelantoError("El canje no está pendiente de la firma del comercio.", 409);
  }
  return vistaFirma(conexion, draft, await conexion.builder.restore(draft.tx));
}

async function prepararApertura(
  conexion: Conexion, body: Entrada, address: string, payer: Parameters<AdelantoCampaign["open"]>[0],
) {
  if (!conexion.red.billeteraLocal) {
    throw new AdelantoError("En esta red la plataforma debe aprobar y publicar la campaña antes de que aparezca en la web.");
  }
  const comercio = campo(body, "comercio").trim();
  const barrio = campo(body, "barrio").trim();
  const proposito = campo(body, "proposito").trim();
  if (![comercio, barrio, proposito].every(Boolean) || comercio.length > 80 || barrio.length > 80 || proposito.length > 300) {
    throw new AdelantoError("Revisá el nombre, el barrio y la descripción.");
  }
  const target = BigInt(campo(body, "amount", /^[1-9]\d{0,14}$/));
  const bonusBps = BigInt(campo(body, "bonus", /^(?:0|[1-9]\d{0,3})$/));
  const dias = Number(campo(body, "days", /^(?:[1-9]|[1-8]\d|90)$/));
  const semanas = Number(campo(body, "weeks", /^(?:[1-9]|[1-4]\d|5[0-2])$/));
  if (bonusBps > 5000n) throw new AdelantoError("El extra máximo del devnet es 50 %.");
  if (!hasBundledBlueprint()) throw new AdelantoError("Primero compilá los contratos de Adelanto.", 503);

  const platform = await walletFromMnemonic(conexion.provider, 0, MeshWallet.brew() as string[]);
  const treasury = await platform.getChangeAddress();
  await topupOnDevnet(conexion.provider, treasury, "10");
  await topupOnDevnet(conexion.provider, treasury, "50");
  const settings = await launchAdelantoSettings(conexion, platform, {
    treasury, feeBps: COMISION_BPS, maxBonusBps: 5000n, paused: false,
  }, 60_000);
  await settings.built.sign();
  await settings.built.submit();
  await waitForTx(conexion.provider, settings.built.txHash, undefined, 45_000);
  const { built: registro, campaign } = await prepareAdelantoCampaign(conexion, settings.deployment, platform, payer, 60_000);
  await registro.sign();
  await registro.submit();
  await waitForTx(conexion.provider, registro.txHash, undefined, 45_000);
  const opening = await campaign.open(payer, {
    payout: address,
    target, bonusBps, cap: null, deadline: await chainTime(conexion.provider) + dias * 86_400_000,
    ...terminosDeLiberacion(semanas), reserve: 3_000_000n,
  });
  await opening.sign({ signers: platform });
  return { opening, publication: { deployment: campaign.deployment, presentacion: {
    comercio, barrio, proposito, foto: null, fotoAlt: "",
  } } };
}

export async function preparar(body: Entrada): Promise<FirmaAdelanto> {
  const conexion = await conectar();
  const address = campo(body, "address");
  const key = claveDeDireccion(address, conexion.red);
  const op = campo(body, "operation", /^(open|contribute|settle|claim|redeem)$/) as OperacionAdelanto | "open";
  const utxos = await conexion.provider.fetchAddressUTxOs(address);
  if (!utxos.length) throw new AdelantoError(`Tu billetera no tiene fondos en ${conexion.red.nombre}.`);
  const payer = { getChangeAddress: async () => address, getUtxos: async () => utxos };
  if (op === "open") {
    const { opening, publication } = await prepararApertura(conexion, body, address, payer);
    return guardarFirma(conexion, {
      id: randomUUID(), chain: conexion.chain, expires: opening.validity?.until ?? conexion.now + 180_000,
      campaign: campaignSlug(publication.presentacion.comercio), operation: op, merchant: publication.presentacion.comercio,
      stage: "payer", tx: opening.toJSON(), publication,
    }, opening);
  }
  const id = campo(body, "id", campaignId);
  const registro = await abrirCampana(conexion, id);
  if (!registro) throw new AdelantoError("No se encontró la campaña.", 404);
  const { campaign, presentacion } = registro;
  let built: BuiltTx;
  let amount: string | undefined;
  switch (op) {
    case "contribute":
    case "redeem":
      amount = campo(body, "amount", /^[1-9]\d{0,15}$/);
      built = op === "contribute"
        ? await campaign.contribute(payer, BigInt(amount))
        : await campaign.redeem(payer, BigInt(amount));
      break;
    case "settle":
      built = await campaign.settle(payer);
      break;
    case "claim": {
      const ref = outputRef.exec(campo(body, "vesting", outputRef))!;
      built = await campaign.claim(payer, { txHash: ref[1], outputIndex: Number(ref[2]) });
      break;
    }
  }
  if (!built.signers.keyHashes.includes(key)) {
    throw new AdelantoError("La billetera conectada no puede firmar la operación.");
  }
  return guardarFirma(conexion, {
    chain: conexion.chain, id: randomUUID(), expires: built.validity?.until ?? conexion.now + 180_000,
    campaign: id, operation: op, merchant: presentacion.comercio, amount, stage: "payer", tx: built.toJSON(),
  }, built);
}

function campaignSlug(comercio: string) {
  const name = comercio.normalize("NFD").toLowerCase().replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 55);
  return `${name || "campana"}-${randomUUID().slice(0, 8)}`;
}

export async function enviar(body: Entrada): Promise<EnvioAdelanto> {
  const conexion = await conectar();
  const draft = await leerFirma(conexion, campo(body, "draft", draftId));
  if (draft.stage === "submitted") {
    return { hash: draft.tx.txHash, estado: "submitted", campana: draft.publication ? draft.campaign : undefined };
  }
  const witness = campo(body, "witness", /^(?:[0-9a-f]{2}){1,16384}$/i);
  const built = await conexion.builder.restore(draft.tx);
  const pending = built.missing.length;
  await built.addWitnesses(witness);
  if (built.missing.length >= pending) throw new AdelantoError("La billetera no firmó con la clave requerida.");
  if (built.missing.length > 0) {
    if (draft.operation !== "redeem" || draft.stage !== "payer") {
      throw new AdelantoError("Faltan firmas para enviar la transacción.");
    }
    const registro = await abrirCampana(conexion, draft.campaign);
    const current = await registro?.campaign.readState();
    if (built.missing.length !== 1 || built.missing[0].keyHash !== current?.datum.terms.merchant) {
      throw new AdelantoError("El comprador debe firmar antes que el comercio.");
    }
    await publicarJson(rutaFirma(draft.id), { ...draft, stage: "merchant", tx: built.toJSON() });
    return { hash: built.txHash, estado: "awaiting-merchant" };
  }
  if (draft.publication) {
    await mkdir(conexion.folder, { recursive: true });
    await publicarJson(resolve(conexion.folder, `${draft.campaign}.json`), draft.publication);
  }
  await built.submit();
  await publicarJson(rutaFirma(draft.id), { ...draft, stage: "submitted", tx: built.toJSON() });
  // The campaign is dropped now and again once the transaction is in a block
  // (see `estadoTx`): a read in between fills the cache with the state from
  // before the transaction.
  invalidar(draft.campaign);
  enviadas.set(built.txHash, draft.campaign);
  // Whoever submits and never asks for the state leaves the entry behind.
  if (enviadas.size > 500) enviadas.delete(enviadas.keys().next().value!);
  return { hash: built.txHash, estado: "submitted", campana: draft.publication ? draft.campaign : undefined };
}

/**
 * Whether a transaction is in a block. The first time one this server
 * submitted is, its campaign is dropped from the cache, so whoever sent it
 * reads its effect at once instead of when the cached answer runs out.
 */
export async function estadoTx(hash: string) {
  if (!txHash.test(hash)) throw new AdelantoError("Identificador de transacción inválido.");
  // The transaction is asked for and nothing else: the time of the chain is not needed.
  const provider = proveedorDeLectura(configurar());
  try {
    const tx = await provider.fetchTxInfo(hash);
    if (tx.hash === hash) {
      const campana = enviadas.get(hash);
      if (campana !== undefined) {
        enviadas.delete(hash);
        invalidar(campana);
      }
      return { estado: tx.validContract === false ? "failed" : "included" };
    }
  } catch {
    // The indexer may not know the transaction until it reaches a block.
  }
  return { estado: "pending" };
}
