import { StorageUnavailable } from "./types";

export function storageConfig(env: Record<string, string | undefined> = process.env) {
  const url = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !key) {
    throw new StorageUnavailable("Configure SUPABASE_URL and SUPABASE_SECRET_KEY.");
  }
  return { url, key };
}
