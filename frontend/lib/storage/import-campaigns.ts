import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { change, normalize, StorageConflict, type CampaignStore, type Publication } from "./types";

export const campaignId = /^[a-z0-9][a-z0-9-]{0,79}$/;
const input = z.strictObject({
  txHash: z.string().regex(/^[0-9a-f]{64}$/),
  outputIndex: z.number().int().min(0).max(65535),
});
const settings = z.strictObject({
  seedUtxo: input,
  authKeyHash: z.string().regex(/^[0-9a-f]{56}$/),
  applyDelay: z.number().int().nonnegative(),
});
const deployment = z.strictObject({ campaignSettings: settings, registry: settings, merchantSeed: input });
const presentation = z.strictObject({
  shop: z.string().trim().min(1),
  neighborhood: z.string(),
  purpose: z.string(),
  photo: z.string().nullable(),
  photoAlt: z.string(),
});
const campaign = z.union([deployment, z.strictObject({ deployment, presentation: presentation.optional() })]);

export async function importCampaigns({
  folder, store, ids, dryRun = false, validate, onImported, report = () => {},
}: {
  folder: string;
  store: CampaignStore;
  ids?: string[];
  dryRun?: boolean;
  validate?: (record: Publication) => Promise<boolean>;
  onImported?: (id: string, record: Publication) => Promise<void>;
  report?: (id: string, result: string) => void;
}) {
  const summary = { created: 0, updated: 0, skipped: 0, rejected: 0 };
  const files = ids ?? (await readdir(folder)).filter(file => file.endsWith(".json")).map(file => file.slice(0, -5)).sort();
  for (const id of new Set(files)) {
    let record: Publication;
    try {
      if (!campaignId.test(id)) throw new Error();
      const data = JSON.parse(await readFile(join(folder, id + ".json"), "utf8"));
      record = normalize(id, campaign.parse(data));
    } catch {
      summary.rejected++;
      report(id, "rejected (invalid or unreadable campaign record)");
      continue;
    }

    try {
      if (validate && !await validate(record)) {
        summary.rejected++;
        report(id, "rejected (campaign not found on this chain)");
        continue;
      }
      const result = dryRun ? change(await store.get(id), record) : await store.register(id, record);
      if (!dryRun) await onImported?.(id, record);
      summary[result]++;
      report(id, result);
    } catch (error) {
      if (!(error instanceof StorageConflict)) throw error;
      summary.rejected++;
      report(id, "rejected (deployment conflict)");
    }
  }
  return summary;
}
