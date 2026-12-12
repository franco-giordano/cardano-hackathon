import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { AdelantoCampaign, chainTime } from "cardano-hackathon-off-chain";
import { createProvider, loadConnectionEnv, resolveNetwork } from "cardano-hackathon-off-chain/node";
import { chainOf, storageFor, storageRoot, workspace } from "../lib/storage";
import { importCampaigns } from "../lib/storage/import-campaigns";
import { StorageUnavailable } from "../lib/storage/types";

function connectionEnv() {
  const result = loadConnectionEnv([resolve(workspace, "../.env")]);
  if (!result.ok) throw new StorageUnavailable("Configure the Cardano connection first.");
  return result.env;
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

  if (command === "cleanup" && !args.length) {
    const env = connectionEnv();
    const provider = createProvider(env.provider);
    const [network, now] = await Promise.all([resolveNetwork(env, provider), chainTime(provider)]);
    const chain = chainOf(network);
    const removed = await storageFor(chain).drafts.cleanup(now);
    console.log(`Removed ${removed} expired drafts for ${chain}.`);
    return;
  }

  let summary;
  if ((command === "seed-preprod" && !positional.length) ||
      (command === "import-campaign" && positional.length === 1)) {
    summary = await importCampaigns({
      store: storageFor("preprod").campaigns, folder: resolve(storageRoot, "preprod"),
      ids: positional.length ? positional : undefined, dryRun, report,
    });
  } else if (command === "seed-devnet" && !args.length) {
    const env = connectionEnv();
    if (env.provider.kind !== "yaci") throw new StorageUnavailable("A running Yaci devnet is required.");
    const provider = createProvider(env.provider);
    const network = await resolveNetwork(env, provider);
    const seeds = JSON.parse(await readFile(resolve(workspace, "seed/campaigns.json"), "utf8")) as { id: string }[];
    summary = await importCampaigns({
      store: storageFor(chainOf(network)).campaigns, folder: resolve(storageRoot, "devnet"),
      ids: seeds.map(seed => seed.id), report,
      validate: async ({ deployment }) => Boolean(await new AdelantoCampaign({ provider, network }, deployment).readState()),
    });
  } else {
    console.error("Usage: storage seed-preprod [--dry-run] | import-campaign ID [--dry-run] | seed-devnet | cleanup");
    process.exitCode = 1;
    return;
  }

  const counts = Object.entries(summary).map(([result, count]) => `${count} ${result}`);
  console.log(`${dryRun ? "Dry run. " : ""}${counts.join(", ")}.`);
  if (summary.rejected) process.exitCode = 1;
}

main().catch(error => {
  // Provider and database errors can contain request data and credentials.
  console.error(error instanceof StorageUnavailable ? error.message : "The storage command could not complete.");
  process.exitCode = 1;
});
