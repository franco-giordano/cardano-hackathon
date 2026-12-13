// Serves the web app against Cardano Preprod with the database on this
// machine, in one step: starts the local Supabase stack if it is not up,
// imports the committed Preprod deployment records into it and starts Next.js.
//
// The chain and the database are set for this run only, over whatever ../.env
// and .env.local say, so a devnet connection or a hosted database left there
// does not change what this serves. The one thing it cannot supply is the
// provider key.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const fromFile = (path) => existsSync(path) ? parseEnv(readFileSync(path, "utf8")) : {};
const key = [process.env, fromFile(".env.local"), fromFile(".env"), fromFile("../.env")]
  .map((env) => env.DEMETER_API_KEY?.trim()).find(Boolean);
if (!key) {
  console.error("Set DEMETER_API_KEY to a Demeter key for Preprod in frontend/.env.local (see frontend/.env.example).");
  process.exit(1);
}

function localSupabase() {
  try {
    const status = JSON.parse(execFileSync("supabase", ["status", "-o", "json"], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
    }));
    return status.API_URL && status.SECRET_KEY ? status : undefined;
  } catch {
    return undefined;
  }
}

/**
 * True when the stack's file storage answers. `supabase status` reports a
 * stack as running even when one of its services is stopped, and without
 * storage the import fails on the first photo with "name resolution failed".
 */
async function storageAnswers({ API_URL }) {
  try {
    const response = await fetch(new URL("storage/v1/status", API_URL.replace(/\/?$/, "/")), { signal: AbortSignal.timeout(5000) });
    return response.ok;
  } catch {
    return false;
  }
}

function start() {
  if (spawnSync("supabase", ["start"], { stdio: "inherit" }).status !== 0) {
    console.error("Supabase did not start. It runs on Docker: check that Docker is running.");
    process.exit(1);
  }
  const started = localSupabase();
  if (!started) {
    console.error("Supabase started but did not report its API URL and secret key.");
    process.exit(1);
  }
  return started;
}

let supabase = localSupabase();
if (!supabase) {
  console.log("Starting the local Supabase stack. The first start downloads its images and takes a few minutes.");
  supabase = start();
}
if (!await storageAnswers(supabase)) {
  // Stopping keeps the data: it is backed up to a Docker volume and restored.
  console.log("The local Supabase stack is running without its file storage. Restarting it.");
  spawnSync("supabase", ["stop"], { stdio: "inherit" });
  supabase = start();
  if (!await storageAnswers(supabase)) {
    console.error("Supabase's file storage is still not answering. See why with `docker logs supabase_storage_frontend`.");
    process.exit(1);
  }
}

const env = {
  ...process.env,
  CARDANO_NETWORK: "preprod",
  // Blank, not unset: an empty value here wins over one a devnet left in ../.env.
  INDEXER_URL: "",
  YACI_ADMIN_URL: "",
  DEMETER_API_KEY: key,
  SUPABASE_URL: supabase.API_URL,
  SUPABASE_SECRET_KEY: supabase.SECRET_KEY,
};

console.log(`Importing the Preprod campaigns into ${supabase.API_URL}.`);
const imported = spawnSync("tsx", ["scripts/storage.mts", "seed-preprod"], { stdio: "inherit", env });
if (imported.status !== 0) process.exit(imported.status ?? 1);

// Ctrl-C reaches Next.js directly; this waits for it. Supabase keeps running.
process.on("SIGINT", () => {});
const served = spawnSync("next", ["dev"], { stdio: "inherit", env });
console.log("The local Supabase stack is still running. Stop it with `npx supabase stop` in frontend/.");
process.exit(served.status ?? 0);
