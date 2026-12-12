import { basename, resolve } from "node:path";
import { filesystem } from "./filesystem";
import { supabase } from "./supabase";
import { storageConfig } from "./config";
import type { Publication } from "./types";
import type { AdelantoConnection } from "cardano-hackathon-off-chain";

export const workspace = basename(process.cwd()) === "frontend" ? process.cwd() : resolve("frontend");
export const storageRoot = resolve(workspace, ".adelanto");

export function chainOf(network: AdelantoConnection["network"]) {
  return typeof network === "string" ? network : `devnet-${network.slotConfig.zeroTime}`;
}

export function storageFor(chain: string, validateLegacy?: (id: string, record: Publication) => Promise<boolean>) {
  const config = storageConfig();
  return config.backend === "supabase" ? supabase(config.url, config.key, chain) : filesystem(storageRoot, chain, validateLegacy);
}
