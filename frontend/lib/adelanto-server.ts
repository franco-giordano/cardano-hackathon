import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";

import {
  AdelantoCampaign, type AdelantoDeployment, BPS, type BuiltTx, MeshWallet, TxBuilder, chainTime,
  type CampaignTerms, creditsFor, formatOutputRef, hasBundledBlueprint, launchAdelantoSettings,
  maxCampaignReceipts, paymentFor, paymentKey, prepareAdelantoCampaign,
} from "cardano-hackathon-off-chain";
import {
  createProvider, loadConnectionEnv, resolveNetwork, topupOnDevnet, waitForTx,
  walletFromMnemonic, type CardanoConnectionEnv,
} from "cardano-hackathon-off-chain/node";

import type {
  CampanaEnRed, EnvioAdelanto, FirmaAdelanto, Liberacion, OperacionAdelanto, ReciboEnRed, RedAdelanto,
} from "./adelanto-live";
import { buscarCampana, COMISION_BPS } from "./campanas";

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

async function conectar() {
  const env = configurar();
  const provider = createProvider(env.provider);
  const [network, now] = await Promise.all([resolveNetwork(env, provider), chainTime(provider)]);
  const builder = new TxBuilder({ network, provider });
  const folder = env.provider.kind === "yaci" ? "devnet" : env.network;
  const chain = env.provider.kind === "yaci" ? `devnet-${builder.network.slotConfig.zeroTime}` : folder;
  return { provider, network, now, red: redPublica(env), builder, chain, folder: resolve(storage, folder) };
}

type Conexion = Awaited<ReturnType<typeof conectar>>;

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

async function abrirCampana(conexion: Conexion, id: string) {
  if (!campaignId.test(id)) throw new AdelantoError("Campaña inválida.", 404);
  const saved = await leerJson<Publicacion | AdelantoDeployment>(resolve(conexion.folder, `${id}.json`));
  if (!saved) return null;
  if (!hasBundledBlueprint()) throw new AdelantoError("Primero compilá los contratos de Adelanto.", 503);
  const registro = "deployment" in saved ? saved : { deployment: saved };
  return {
    campaign: new AdelantoCampaign(conexion, registro.deployment),
    presentacion: registro.presentacion ?? buscarCampana(id) ?? {
      comercio: id, barrio: "", proposito: "", foto: null, fotoAlt: "",
    },
  };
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

/**
 * The contributions of one buyer. An open campaign holds them as receipts,
 * with nothing issued yet. The settlement turns each receipt into a vesting
 * output with all its credits, which the buyer claims as they vest. A
 * cancelled campaign refunded its receipts and has none.
 */
async function leerRecibos(
  conexion: Conexion, campaign: AdelantoCampaign, estado: CampanaEnRed["estado"], bonusBps: bigint, titular: string,
): Promise<ReciboEnRed[]> {
  const tasa = { num: BPS + bonusBps, den: BPS };
  if (estado === "fundraising") {
    const receipts = await campaign.readReceipts();
    return receipts.filter(({ datum }) => datum.buyer === titular).map(({ datum, utxo }) => {
      const creditos = creditsFor(datum.principal, tasa).toString();
      return {
        ref: formatOutputRef(utxo.input), principal: datum.principal.toString(),
        creditos, recibidos: "0", pendientes: creditos, disponibles: "0",
      };
    });
  }
  if (estado !== "settled") return [];
  const vestings = await campaign.readVestings(conexion.now);
  return vestings.filter(({ datum }) => datum.beneficiary.hash === titular).map(({ datum, utxo, remaining, claimable }) => {
    const { total } = datum.vesting[0];
    return {
      ref: formatOutputRef(utxo.input),
      // The vesting output keeps the credits, not what was paid for them.
      principal: paymentFor(total, tasa).toString(),
      creditos: total.toString(),
      recibidos: (total - remaining).toString(),
      pendientes: remaining.toString(),
      disponibles: claimable.toString(),
    };
  });
}

/**
 * The campaign's state, or null when it has none this version of the contract
 * can read. A logic upgrade keeps the campaign's address, so a campaign opened
 * before the terms changed is still there with a datum of another shape. It
 * is left out instead of failing the whole catalogue.
 */
async function leerEstado(campaign: AdelantoCampaign) {
  try {
    return (await campaign.readState())?.datum ?? null;
  } catch (error) {
    if (error instanceof Error && /Adelanto (datum|output)/.test(error.message)) return null;
    throw error;
  }
}

async function leerCampana(conexion: Conexion, id: string, direccion: string | null): Promise<CampanaEnRed | null> {
  const registro = await abrirCampana(conexion, id);
  if (!registro) return null;
  const { campaign, presentacion } = registro;
  const state = await leerEstado(campaign);
  if (!state) return null;
  const { terms } = state;
  const titular = direccion ? claveDeDireccion(direccion, conexion.red) : null;
  const [recibos, saldo] = await Promise.all([
    titular ? leerRecibos(conexion, campaign, state.status.kind, terms.bonusBps, titular) : [],
    direccion ? campaign.readCreditBalance(direccion) : 0n,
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
    ahora: conexion.now,
    liberacion: liberacionDe(terms, liquidada),
    depositoRecibo: terms.reserve.toString(),
    aporteDisponible: state.status.kind === "fundraising" && conexion.now < terms.deadline &&
      state.receipts < maxCampaignReceipts && (terms.cap === null || state.raised < terms.cap),
    recibos,
    saldo: saldo.toString(),
    esComercio: titular === terms.merchant,
  };
}

export async function catalogo(id: string | null, address: string | null) {
  const conexion = await conectar();
  if (id) {
    const campana = await leerCampana(conexion, id, address);
    if (!campana) throw new AdelantoError("Esta campaña todavía no está abierta en esta red.", 404);
    return { red: conexion.red, campanas: [campana] };
  }
  const archivos = await readdir(conexion.folder).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const ids = archivos.filter((file) => file.endsWith(".json")).map((file) => file.slice(0, -5));
  const campanas = (await Promise.all(ids.map((key) => leerCampana(conexion, key, address)))).filter(
    (campana) => campana !== null,
  );
  return { red: conexion.red, campanas };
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
  return { hash: built.txHash, estado: "submitted", campana: draft.publication ? draft.campaign : undefined };
}

export async function estadoTx(hash: string) {
  if (!txHash.test(hash)) throw new AdelantoError("Identificador de transacción inválido.");
  const conexion = await conectar();
  try {
    const tx = await conexion.provider.fetchTxInfo(hash);
    if (tx.hash === hash) return { estado: tx.validContract === false ? "failed" : "included" };
  } catch {
    // The indexer may not know the transaction until it reaches a block.
  }
  return { estado: "pending" };
}
