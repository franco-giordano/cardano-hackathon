"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { BrowserWallet, Wallet } from "cardano-hackathon-off-chain";

import { adelantoApi, type RedAdelanto } from "@/lib/adelanto-live";

// Mesh is several megabytes, so it loads only here, after the page is up.
const cargarMesh = () => import("cardano-hackathon-off-chain");

let cargaLocal: Promise<void> | undefined;

async function cargarBilleteraLocal(red: RedAdelanto | null) {
  const walletUrl = red?.billeteraLocal;
  if (!walletUrl) return;
  cargaLocal ??= new Promise<void>((terminar) => {
    const script = document.createElement("script");
    const finalizar = () => {
      clearTimeout(espera);
      window.removeEventListener("yacidevkit:ready", finalizar);
      terminar();
    };
    const espera = window.setTimeout(finalizar, 4_000);
    window.addEventListener("yacidevkit:ready", finalizar, { once: true });
    script.src = new URL("/wallet-sdk.js", walletUrl).href;
    script.onerror = finalizar;
    document.head.appendChild(script);
  });
  await cargaLocal;
}

// The id of the wallet the person connected last, kept in this browser so a
// reload brings the connection back without asking again.
const CLAVE_RECORDADA = "adelanto:billetera";

function leerRecordada(): string | null {
  try {
    return window.localStorage.getItem(CLAVE_RECORDADA);
  } catch {
    // Storage can be blocked (private mode); then nothing is remembered.
    return null;
  }
}

function recordar(id: string | null) {
  try {
    if (id === null) window.localStorage.removeItem(CLAVE_RECORDADA);
    else window.localStorage.setItem(CLAVE_RECORDADA, id);
  } catch {
    // See leerRecordada.
  }
}

// The remembered id never changes behind React's back, so there is nothing to
// subscribe to; the store only serves to read it after hydration.
const sinSuscripcion = () => () => {};

/** Opens the wallet and reads what the page shows about it. */
async function abrir(elegida: Wallet): Promise<Conexion> {
  const { BrowserWallet } = await cargarMesh();
  const wallet = await BrowserWallet.enable(elegida.id);
  const [lovelace, direccion, red] = await Promise.all([
    wallet.getLovelace(),
    wallet.getChangeAddress(),
    wallet.getNetworkId(),
  ]);
  return {
    nombre: elegida.name,
    wallet,
    saldo: BigInt(lovelace),
    direccion,
    redDePrueba: red === 0,
  };
}

export type Conexion = {
  nombre: string;
  /** The CIP-30 wallet; hand it to the off-chain builders as the payer. */
  wallet: BrowserWallet;
  /** Balance in lovelace. */
  saldo: bigint;
  direccion: string;
  /** CIP-30 reports testnet as network ID 0. */
  redDePrueba: boolean;
};

export type EstadoBilletera =
  | { paso: "buscando" }
  /** Mesh itself failed to load. */
  | { paso: "sin-conexion" }
  /** No CIP-30 wallet extension in this browser. */
  | { paso: "sin-billetera" }
  | { paso: "elegir"; billeteras: Wallet[]; error?: string }
  | { paso: "conectando"; billeteras: Wallet[]; nombre: string }
  | { paso: "conectada"; billeteras: Wallet[]; conexion: Conexion };

type Contexto = {
  estado: EstadoBilletera;
  /** The page just loaded and is bringing back the wallet connected last time. */
  reconectando: boolean;
  red: RedAdelanto | null;
  conectar: (billetera: Wallet) => Promise<void>;
  desconectar: () => void;
};

const BilleteraContexto = createContext<Contexto | null>(null);

/** The wallet connection, shared by every page. */
export function BilleteraProvider({ children }: { children: React.ReactNode }) {
  const [estado, setEstado] = useState<EstadoBilletera>({ paso: "buscando" });
  // The wallet extensions found in this browser; they do not change while the
  // page is open.
  const instaladas = useRef<Wallet[]>([]);
  const [red, setRed] = useState<RedAdelanto | null>(null);
  const hayRecordada = useSyncExternalStore(
    sinSuscripcion,
    () => leerRecordada() !== null,
    () => false,
  );

  useEffect(() => {
    let vigente = true;
    Promise.all([cargarMesh(), adelantoApi<RedAdelanto>("?config").catch(() => null)])
      .then(async ([{ BrowserWallet }, configurada]) => {
        if (!vigente) return;
        setRed(configurada);
        await cargarBilleteraLocal(configurada);
        if (!vigente) return;
        const billeteras = BrowserWallet.getInstalledWallets();
        instaladas.current = billeteras;

        // Bring back the wallet connected last time. A wallet that still
        // trusts this site answers `enable` without showing anything; one
        // whose permission was revoked asks again. CIP-30 `isEnabled` cannot
        // tell the two apart beforehand: Lace answers false on every fresh
        // page load, until `enable` has run.
        const idRecordada = leerRecordada();
        const recordada = billeteras.find((b) => b.id === idRecordada);
        if (recordada) {
          try {
            const conexion = await abrir(recordada);
            if (vigente) setEstado({ paso: "conectada", billeteras, conexion });
            return;
          } catch {
            // Fall through: the person connects by hand.
          }
        }
        if (!vigente) return;
        if (idRecordada !== null) recordar(null);
        setEstado(
          billeteras.length === 0
            ? { paso: "sin-billetera" }
            : { paso: "elegir", billeteras },
        );
      })
      .catch(() => {
        if (vigente) setEstado({ paso: "sin-conexion" });
      });
    return () => {
      vigente = false;
    };
  }, []);

  const conectar = useCallback(async (elegida: Wallet) => {
    const billeteras = instaladas.current;
    setEstado({ paso: "conectando", billeteras, nombre: elegida.name });
    try {
      const conexion = await abrir(elegida);
      recordar(elegida.id);
      setEstado({ paso: "conectada", billeteras, conexion });
    } catch {
      setEstado({
        paso: "elegir",
        billeteras,
        error: `No se conectó ${elegida.name}. Abrila, aceptá el pedido de conexión y probá de nuevo.`,
      });
    }
  }, []);

  const desconectar = useCallback(() => {
    recordar(null);
    setEstado({ paso: "elegir", billeteras: instaladas.current });
  }, []);

  const reconectando = estado.paso === "buscando" && hayRecordada;
  const valor = useMemo(
    () => ({ estado, reconectando, red, conectar, desconectar }),
    [estado, reconectando, red, conectar, desconectar],
  );
  return <BilleteraContexto.Provider value={valor}>{children}</BilleteraContexto.Provider>;
}

export function useBilletera(): Contexto {
  const contexto = useContext(BilleteraContexto);
  if (contexto === null) {
    throw new Error("useBilletera must be used inside <BilleteraProvider>");
  }
  return contexto;
}
