import { basename, resolve } from "node:path";
import { filesystem } from "./filesystem";
import { supabase } from "./supabase";
import { storageConfig } from "./config";

export const workspace = basename(process.cwd()) === "frontend" ? process.cwd() : resolve("frontend");
export const storageRoot = resolve(workspace, ".adelanto");

export function storageFor(chain: string) {
  const config = storageConfig();
  return config.backend === "supabase" ? supabase(config.url, config.key, chain) : filesystem(storageRoot, chain);
}
