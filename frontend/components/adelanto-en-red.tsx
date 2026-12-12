"use client";

import { useEffect, useRef, useState } from "react";

import {
  adelantoApi, type CatalogoAdelanto, type EnvioAdelanto, type FirmaAdelanto, type OperacionAdelanto,
} from "@/lib/adelanto-live";
import { useBilletera, type Conexion } from "./billetera-contexto";

export function useCampanasEnRed(id?: string, conBilletera = false) {
  const { estado } = useBilletera();
  const direccion = conBilletera && estado.paso === "conectada" ? estado.conexion.direccion : undefined;
  const params = new URLSearchParams();
  if (id) params.set("id", id);
  const urlPublica = `?${params}`;
  if (direccion) params.set("address", direccion);
  const url = `?${params}`;
  const [revision, setRevision] = useState(0);
  // The last answer to each request. The one asked without a wallet is kept
  // apart from the wallet's, so a screen can show what is public while the
  // wallet's answer loads, or when it fails.
  const [respuestas, setRespuestas] = useState<Record<string, { datos?: CatalogoAdelanto; error?: string }>>({});
  useEffect(() => {
    const controller = new AbortController();
    adelantoApi<CatalogoAdelanto>(url, undefined, controller.signal)
      .then((datos) => setRespuestas((anteriores) => ({ ...anteriores, [url]: { datos } })))
      .catch((error: Error) => {
        if (!controller.signal.aborted) {
          setRespuestas((anteriores) => ({ ...anteriores, [url]: { error: error.message } }));
        }
      });
    return () => controller.abort();
  }, [url, revision]);
  const actual = respuestas[url] as (typeof respuestas)[string] | undefined;
  return {
    ...actual,
    cargando: !actual,
    /** What the same request answered without a wallet, if it was asked. */
    publica: respuestas[urlPublica]?.datos,
    actualizar: () => setRevision((anterior) => anterior + 1),
  };
}

async function firmar(firma: FirmaAdelanto, conexion: Conexion) {
  if (await conexion.wallet.getNetworkId() !== firma.red.networkId) {
    throw new Error(`Seleccioná ${firma.red.nombre} en tu billetera y volvé a conectar.`);
  }
  if (await conexion.wallet.getChangeAddress() !== conexion.direccion) {
    throw new Error("Cambiaste de cuenta. Volvé a conectar tu billetera.");
  }
  const witness = await conexion.wallet.signTx(firma.cbor, true, false);
  return adelantoApi<EnvioAdelanto>("", { draft: firma.id, witness });
}

/**
 * Asks whether a transaction is in a block until it is, for about 105
 * seconds. A public network takes about 20 seconds per block and a devnet
 * one, so the first question comes after 2 seconds and each wait is half as
 * long again as the last, up to 10: 13 questions at most.
 */
async function esperarConfirmacion(hash: string) {
  for (let espera = 2_000, total = 0; total < 100_000; total += espera, espera = Math.min(espera * 1.5, 10_000)) {
    await new Promise((resolve) => setTimeout(resolve, espera));
    const status = await adelantoApi<{ estado: string }>(`?tx=${hash}`).catch(() => null);
    if (status?.estado === "included") return true;
    if (status?.estado === "failed") throw new Error("La transacción entró en un bloque, pero el contrato la rechazó.");
  }
  return false;
}

export function useTransaccion(actualizar?: () => void) {
  const { estado } = useBilletera();
  const [aviso, setAviso] = useState<string>();
  const [hash, setHash] = useState<string>();
  const [publicada, setPublicada] = useState<string>();
  const [canje, setCanje] = useState<string>();
  const [ocupado, setOcupado] = useState(false);
  const pendiente = useRef(false);

  /** Resolves to true once the transaction is in a block, so a caller can chain the next one. */
  async function ejecutar(preparar: (conexion: Conexion) => Promise<FirmaAdelanto>): Promise<boolean> {
    if (pendiente.current) return false;
    if (estado.paso !== "conectada") {
      setAviso("Conectá tu billetera para continuar.");
      return false;
    }
    pendiente.current = true;
    setOcupado(true);
    setHash(undefined);
    setPublicada(undefined);
    setCanje(undefined);
    setAviso("Preparando la transacción…");
    try {
      const firma = await preparar(estado.conexion);
      setAviso("Confirmá la firma en tu billetera…");
      const envio = await firmar(firma, estado.conexion);
      if (envio.estado === "awaiting-merchant") {
        setCanje(firma.id);
        setAviso("Firmaste el canje. Compartí el enlace con el comercio para que lo confirme.");
        return false;
      }
      setHash(envio.hash);
      setAviso("Transacción enviada. Esperando confirmación…");
      const incluida = await esperarConfirmacion(envio.hash);
      setAviso(incluida ? "Confirmada en Cardano." : "Enviada a Cardano. La confirmación sigue pendiente.");
      if (incluida) setPublicada(envio.campana);
      actualizar?.();
      return incluida;
    } catch (error) {
      const detalle = error as { message?: string; info?: string; code?: number };
      setAviso(detalle.code === 2 ? "Se canceló la firma en la billetera." :
        detalle.info || detalle.message || "No se pudo completar la transacción.");
      return false;
    } finally {
      pendiente.current = false;
      setOcupado(false);
    }
  }

  return {
    aviso, hash, canje, publicada, ocupado,
    iniciar: (id: string, operation: OperacionAdelanto, detalle: { amount?: string; vesting?: string } = {}) =>
      ejecutar(({ direccion }) => adelantoApi("", { id, operation, address: direccion, ...detalle })),
    publicar: (datos: Record<string, string>) =>
      ejecutar(({ direccion }) => adelantoApi("", { ...datos, operation: "open", address: direccion })),
    aceptar: (firma: FirmaAdelanto) => ejecutar(async () => firma),
  };
}

export function EstadoTransaccion({ aviso, hash }: { aviso?: string; hash?: string }) {
  if (!aviso && !hash) return null;
  return (
    <div role="status" className="break-all font-body-sm text-body-sm text-primary">
      {aviso}
      {hash && <p className="mt-space-xs font-mono text-xs">{hash}</p>}
    </div>
  );
}
