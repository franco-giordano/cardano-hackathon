import { campaignRequests } from "./campaign-requests.mjs";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { YapaCampaign, chainTime } from "cardano-hackathon-off-chain";
import { createProvider, loadConnectionEnv, resolveNetwork } from "cardano-hackathon-off-chain/node";
import { chainOf, storageFor, storageRoot, workspace } from "../lib/storage";
import { importCampaigns } from "../lib/storage/import-campaigns";
import { normalizeCampaignImage } from "../lib/campaign-image-server";
import { StorageConflict, StorageUnavailable, type Publication } from "../lib/storage/types";

function connectionEnv() {
  const result = loadConnectionEnv([resolve(workspace, "../.env")]);
  if (!result.ok) throw new StorageUnavailable("Configure the Cardano connection first.");
  return result.env;
}

function migrateImage(chain: string, store: ReturnType<typeof storageFor>) {
  return async (id: string, { presentation: { photo, photoAlt } }: Publication) => {
    if (!photo) return;
    const gallery = await store.media.get(id);
    if (!gallery || gallery.revision !== null) return;
    const filename = /^\/shops\/([a-z0-9-]+\.(?:jpg|png))$/.exec(photo)?.[1];
    const alt = photoAlt.trim();
    if (!filename || !alt || alt.length > 200) {
      throw new StorageUnavailable(`Campaign ${id} needs a seed image under seed/shops/ and alt text.`);
    }
    const source = await readFile(resolve(workspace, "seed/shops", filename));
    const bytes = await normalizeCampaignImage(source);
    const digest = createHash("sha256").update(bytes).digest("hex");
    const path = `${chain}/${id}/seed-${digest}.webp`;
    await store.media.upload(path, bytes, true);
    try {
      await store.media.save(id, null, [{ path, alt }]);
    } catch (error) {
      // A simultaneous import or merchant edit already set up the gallery.
      if (!(error instanceof StorageConflict)) throw error;
    }
  };
}

async function main() {
  for (const file of [".env.local", ".env"]) {
    const path = resolve(workspace, file);
    if (existsSync(path)) process.loadEnvFile(path);
  }
  const [command, ...args] = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const positional = args.filter(arg => arg !== "--dry-run");
  const report = (id: string, result: string) => console.log(JSON.stringify(id), result);

  if (command === "requests" || command === "approve-request") {
    return campaignRequests(connectionEnv(), [command, ...args]);
  }

  if (command === "cleanup" && !args.length) {
    const env = connectionEnv();
    const provider = createProvider(env.provider);
    const [network, now] = await Promise.all([resolveNetwork(env, provider), chainTime(provider)]);
    const chain = chainOf(network);
    const removed = await storageFor(chain).drafts.cleanup(now);
    console.log(`Removed ${removed} expired drafts for ${chain}.`);
    return;
  }

  if (command === "migrate-images" && args.length === 1 && /^(preprod|preview|mainnet|devnet-[0-9]+)$/.test(args[0])) {
    const chain = args[0];
    const store = storageFor(chain);
    const migrate = migrateImage(chain, store);
    for (const id of await store.campaigns.list()) {
      const record = await store.campaigns.get(id);
      if (record) await migrate(id, record);
    }
    console.log(`Campaign image migration completed for ${chain}.`);
    return;
  }

  let summary;
  if ((command === "seed-preprod" && !positional.length) ||
      (command === "import-campaign" && positional.length === 1)) {
    const store = storageFor("preprod");
    summary = await importCampaigns({
      store: store.campaigns, folder: resolve(storageRoot, "preprod"),
      onImported: migrateImage("preprod", store),
      ids: positional.length ? positional : undefined, dryRun, report,
    });
  } else if (command === "seed-devnet" && !args.length) {
    const env = connectionEnv();
    if (env.provider.kind !== "yaci") throw new StorageUnavailable("A running Yaci devnet is required.");
    const provider = createProvider(env.provider);
    const network = await resolveNetwork(env, provider);
    const seeds = JSON.parse(await readFile(resolve(workspace, "seed/campaigns.json"), "utf8")) as { id: string }[];
    const chain = chainOf(network);
    const store = storageFor(chain);
    summary = await importCampaigns({
      store: store.campaigns, folder: resolve(storageRoot, "devnet"),
      onImported: migrateImage(chain, store),
      ids: seeds.map(seed => seed.id), report,
      validate: async ({ deployment }) => Boolean(await new YapaCampaign({ provider, network }, deployment).readState()),
    });
  } else {
    console.error("Usage: storage seed-preprod [--dry-run] | import-campaign ID [--dry-run] | seed-devnet | migrate-images CHAIN | cleanup | requests | approve-request REQUEST_ID SETTINGS_JSON");
    process.exitCode = 1;
    return;
  }

  const counts = Object.entries(summary).map(([result, count]) => `${count} ${result}`);
  console.log(`${dryRun ? "Dry run. " : ""}${counts.join(", ")}.`);
  if (summary.rejected) process.exitCode = 1;
}

/**
 * What went wrong, safe to print. Provider and database errors can carry the
 * request and its credentials, so every configured secret is cut out of the
 * text, and so is anything after a URL's host.
 */
function describe(error: unknown): string {
  if (error instanceof StorageUnavailable) return error.message;
  const { name = "Error", code, message = "" } = error as { name?: string; code?: unknown; message?: string };
  let text = message;
  for (const secret of ["SUPABASE_SECRET_KEY", "DEMETER_API_KEY", "PLATFORM_MNEMONIC"]) {
    const value = process.env[secret]?.trim();
    if (value) text = text.split(value).join(`<${secret}>`);
  }
  text = text.replace(/(https?:\/\/)[^\s/]*@/g, "$1").replace(/(https?:\/\/[^\s/?#]+)[^\s]*/g, "$1/…");
  const kind = typeof code === "string" || typeof code === "number" ? `${name} ${code}` : name;
  return `The storage command could not complete (${kind}${text ? `: ${text.split("\n")[0].slice(0, 300)}` : ""}).`;
}

main().catch(error => {
  console.error(describe(error));
  process.exitCode = 1;
});
