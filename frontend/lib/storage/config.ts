import { StorageUnavailable } from "./types";

export function storageConfig(env: Record<string, string | undefined> = process.env) {
  const backend = env.ADELANTO_STORAGE?.trim() || "filesystem";
  if (backend === "filesystem") return { backend } as const;
  const url = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_SECRET_KEY?.trim();
  if (backend !== "supabase" || !url || !key) {
    throw new StorageUnavailable("Set ADELANTO_STORAGE to filesystem or configure SUPABASE_URL and SUPABASE_SECRET_KEY for supabase.");
  }
  return { backend, url, key } as const;
}
