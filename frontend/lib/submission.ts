import { StorageConflict, type AdelantoStorage, type Draft } from "./storage/types";

type Lookup = "included" | "failed" | "missing" | "unknown";
// Give the original request time to complete before another instance may send.
const retryDelay = 30_000;
export const submitTimeout = 8_000;

export async function sendDraft({
  storage, draft, now, recovering, lookup, send,
}: {
  storage: AdelantoStorage;
  draft: Draft;
  now: number;
  recovering: boolean;
  lookup: (hash: string) => Promise<Lookup>;
  send: (tx: Draft["tx"]) => Promise<void>;
}) {
  const hash = draft.tx.txHash;
  const record = await storage.submissions.begin(draft);
  let status = record.status;

  if (status === "submitting" && recovering) {
    const found = await lookup(hash);
    if (found === "included" || found === "failed") {
      await storage.submissions.finish(hash, found);
      status = found;
    } else {
      if (found === "unknown") return "unavailable";
      if (now >= draft.expires) return "expired";
      if (Date.now() - draft.updated < retryDelay) return "busy";
      // A second process may have checked the same hash. Only the winner may send.
      draft = await storage.drafts.update(draft, "submitting", draft.tx);
      const latest = await storage.submissions.get(hash);
      if (latest) status = latest.status;
    }
  }

  if (status === "submitting") {
    if (draft.publication) await storage.campaigns.register(draft.campaign, draft.publication);
    const current = await storage.drafts.get(draft.id);
    if (current?.version !== draft.version || current.stage !== "submitting") return "busy";
    try {
      await send(draft.tx);
    } catch {
      const found = await lookup(hash);
      if (found !== "included" && found !== "failed") return "unavailable";
      await storage.submissions.finish(hash, found);
    }
    await storage.submissions.finish(hash, "submitted");
  }

  // Another instance may have reconciled this hash while the sender completed.
  try {
    await storage.drafts.update(draft, "submitted", draft.tx);
  } catch (error) {
    if (!(error instanceof StorageConflict) || (await storage.drafts.get(draft.id))?.stage !== "submitted") throw error;
  }
  return "submitted";
}
