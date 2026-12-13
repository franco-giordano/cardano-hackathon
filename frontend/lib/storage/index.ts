import { basename, resolve } from "node:path";
import { supabase } from "./supabase";
import { storageConfig } from "./config";
import type { YapaConnection } from "cardano-hackathon-off-chain";

export const workspace = basename(process.cwd()) === "frontend" ? process.cwd() : resolve("frontend");
export const storageRoot = resolve(workspace, ".yapa");

export function chainOf(network: YapaConnection["network"]) {
  return typeof network === "string" ? network : `devnet-${network.slotConfig.zeroTime}`;
}

export function storageFor(chain: string) {
  const { url, key } = storageConfig();
  return supabase(url, key, chain);
}
