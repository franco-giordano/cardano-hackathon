import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { lock } from "proper-lockfile";
import { change, normalize, StorageConflict, type AdelantoStorage, type Draft, type Publication, type Submission } from "./types";

async function read<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function list(folder: string) {
  const files = await readdir(folder).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  return files.filter(file => file.endsWith(".json")).map(file => file.slice(0, -5)).sort();
}

async function locked<T>(path: string, action: () => Promise<T>) {
  await mkdir(dirname(path), { recursive: true });
  const release = await lock(path, { realpath: false, retries: { retries: 12, minTimeout: 10, maxTimeout: 250 } });
  try { return await action(); } finally { await release(); }
}

async function write(path: string, value: unknown) {
  const temp = path + "." + randomUUID() + ".tmp";
  await writeFile(temp, JSON.stringify(value), { flag: "wx", mode: 0o600 });
  await rename(temp, path);
}

export function filesystem(
  root: string,
  chain: string,
  validateLegacy?: (id: string, record: Publication) => Promise<boolean>,
): AdelantoStorage {
  const campaigns = join(root, chain);
  const drafts = join(root, "drafts");
  const submissions = join(root, "submissions", chain);
  const file = (folder: string, id: string) => {
    if (!/^[a-z0-9-]+$/.test(id)) throw new StorageConflict();
    return join(folder, id + ".json");
  };
  const legacy = chain.startsWith("devnet-") && validateLegacy ? join(root, "devnet") : null;
  const getCampaign = async (id: string) => {
    const value = await read<Parameters<typeof normalize>[1]>(file(campaigns, id));
    return value && normalize(id, value);
  };
  const getDraft = async (id: string) => {
    const value = await read<Draft>(file(drafts, id));
    return value?.chain === chain ? { ...value, version: value.version ?? 0, updated: value.updated ?? 0 } : null;
  };
  const getSubmission = (hash: string) => read<Submission>(file(submissions, hash));
  const storage: AdelantoStorage = {
    campaigns: {
      async list() {
        const current = await list(campaigns);
        if (!legacy) return current;
        const ids = (await list(legacy)).filter(id => !current.includes(id));
        const adopted = await Promise.all(ids.map(async id => await storage.campaigns.get(id) ? id : null));
        return current.concat(adopted.filter(id => id !== null)).sort();
      },
      async get(id) {
        const saved = await getCampaign(id);
        if (saved || !legacy || !validateLegacy) return saved;
        const candidate = await read<Parameters<typeof normalize>[1]>(file(legacy, id));
        if (!candidate) return null;
        const record = normalize(id, candidate);
        if (!await validateLegacy(id, record)) return null;
        await storage.campaigns.register(id, record);
        return record;
      },
      register(id, value) {
        const path = file(campaigns, id);
        return locked(path, async () => {
          const result = change(await getCampaign(id), value);
          if (result !== "skipped") await write(path, value);
          return result;
        });
      },
    },
    drafts: {
      get: getDraft,
      create(draft) {
        const path = file(drafts, draft.id);
        return locked(path, async () => {
          if (draft.chain !== chain || await read(path)) throw new StorageConflict();
          await write(path, draft);
        });
      },
      update(previous, stage, tx) {
        const path = file(drafts, previous.id);
        return locked(path, async () => {
          const saved = await getDraft(previous.id);
          if (!saved || saved.version !== previous.version || saved.stage !== previous.stage) throw new StorageConflict();
          const next = { ...saved, stage, tx, version: saved.version + 1, updated: Date.now() };
          await write(path, next);
          return next;
        });
      },
      async cleanup(now) {
        let count = 0;
        for (const id of await list(drafts)) {
          const path = file(drafts, id);
          await locked(path, async () => {
            const draft = await getDraft(id);
            if (!draft || draft.expires > now) return;
            if (["submitted", "submitting"].includes(draft.stage) && draft.updated > Date.now() - 86400000) return;
            await unlink(path);
            count++;
          });
        }
        return count;
      },
    },
    submissions: {
      get: getSubmission,
      begin({ tx: { txHash: hash }, campaign, id }) {
        const path = file(submissions, hash);
        return locked(path, async () => {
          const saved = await getSubmission(hash);
          if (saved && saved.draft !== id) throw new StorageConflict();
          if (saved) return saved;
          const value: Submission = { hash, campaign, draft: id, status: "submitting" };
          await write(path, value);
          return value;
        });
      },
      finish(hash, status) {
        const path = file(submissions, hash);
        return locked(path, async () => {
          const value = await getSubmission(hash);
          if (!value || value.confirmed) return value;
          value.status = status;
          if (status !== "submitted") value.confirmed = new Date().toISOString();
          await write(path, value);
          return value;
        });
      },
      async revision(campaign) {
        const values = await Promise.all((await list(submissions)).map(getSubmission));
        return String(values.filter(v => v?.campaign === campaign && v.confirmed).length);
      },
    },
  };
  return storage;
}
