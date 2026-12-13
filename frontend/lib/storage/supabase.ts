import { randomUUID } from "node:crypto";
import { z } from "zod";
import { campaignRequest, type CampaignRequest } from "../campaign-request";
import { CAMPAIGN_IMAGES_BUCKET, CAMPAIGN_REQUEST_IMAGES_BUCKET, storedPhoto, type StoredPhoto } from "../campaign-media";
import { createClient } from "@supabase/supabase-js";
import type { Database, Json, Tables, TablesInsert } from "./database.types";
import { change, StorageConflict, StorageUnavailable, type AdelantoStorage, type Draft, type Presentation, type Publication, type Submission } from "./types";

function check(error: { code: string } | null) {
  if (error) throw new StorageUnavailable("Supabase storage request failed.");
}

function campaignOf(row: Tables<"campaigns">): Publication {
  return {
    deployment: row.deployment as Publication["deployment"],
    presentation: { shop: row.shop, neighborhood: row.neighborhood, purpose: row.purpose, photo: row.photo, photoAlt: row.photo_alt },
  };
}

function draftOf(row: Tables<"transaction_drafts">): Draft {
  return {
    id: row.id, chain: row.chain, campaign: row.campaign_id, merchant: row.merchant,
    operation: row.operation as Draft["operation"], stage: row.stage as Draft["stage"],
    amount: row.amount ?? undefined, tx: row.tx as Draft["tx"],
    publication: (row.publication as Publication | null) ?? undefined,
    expires: Date.parse(row.expires_at), updated: Date.parse(row.updated_at), version: row.version,
  };
}

function submissionOf(row: Tables<"transaction_submissions">): Submission {
  return {
    hash: row.tx_hash, campaign: row.campaign_id, draft: row.draft_id,
    status: row.status as Submission["status"], confirmed: row.confirmed_at ?? undefined,
  };
}

export function supabase(url: string, secret: string, chain: string) {
  if (typeof window !== "undefined") throw new StorageUnavailable("Storage is server only.");
  let db;
  try {
    db = createClient<Database>(url, secret, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        fetch: (input, init) => fetch(input, {
          ...init,
          signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000),
        }),
      },
    });
  } catch {
    throw new StorageUnavailable("Invalid Supabase storage configuration.");
  }
  const getCampaign = async (id: string) => {
    const { data, error } = await db.from("campaigns").select().eq("chain", chain).eq("id", id).maybeSingle();
    check(error);
    return data && campaignOf(data);
  };
  const getSubmission = async (hash: string) => {
    const { data, error } = await db.from("transaction_submissions").select()
      .eq("chain", chain).eq("tx_hash", hash).maybeSingle();
    check(error);
    return data && submissionOf(data);
  };
  const images = db.storage.from(CAMPAIGN_IMAGES_BUCKET);
  const requestImages = db.storage.from(CAMPAIGN_REQUEST_IMAGES_BUCKET);

  async function copyRequestPhoto(path: string) {
    const { error } = await requestImages.copy(path, path, { destinationBucket: CAMPAIGN_IMAGES_BUCKET });
    if (error && !(await images.exists(path)).data) throw new StorageUnavailable("Supabase image copy failed.");
  }

  return {
    media: {
      async stage(path: string, bytes: Buffer) {
        const { error } = await requestImages.upload(path, new Uint8Array(bytes), { contentType: "image/webp" });
        if (error && !(await requestImages.exists(path)).data) throw new StorageUnavailable("Supabase image upload failed.");
      },
      async staged(path: string) {
        try {
          return (await requestImages.exists(path)).data;
        } catch {
          throw new StorageUnavailable("Supabase image lookup failed.");
        }
      },
      async get(id: string) {
        const { data, error } = await db.from("campaigns").select("gallery, gallery_revision")
          .eq("chain", chain).eq("id", id).maybeSingle();
        check(error);
        if (!data) return null;
        return { photos: z.array(storedPhoto).parse(data.gallery), revision: data.gallery_revision };
      },
      async save(id: string, previous: string | null, photos: StoredPhoto[], fields?: Pick<Presentation, "shop" | "neighborhood" | "purpose">) {
        const update = db.from("campaigns").update({ ...fields, gallery: photos, gallery_revision: randomUUID() })
          .eq("chain", chain).eq("id", id);
        const { data, error } = await (previous === null ? update.is("gallery_revision", null) :
          update.eq("gallery_revision", previous)).select("id").maybeSingle();
        check(error);
        if (!data) throw new StorageConflict();
      },
      publicUrl(path: string) {
        return images.getPublicUrl(path).data.publicUrl;
      },
      async upload(path: string, bytes: Buffer, allowExisting = false) {
        const { error } = await images.upload(path, new Uint8Array(bytes), {
          contentType: "image/webp", cacheControl: "31536000",
        });
        if (error) {
          if (allowExisting && (await images.exists(path)).data) return;
          throw new StorageUnavailable("Supabase image upload failed.");
        }
      },
      async remove(path: string) {
        const { error } = await images.remove([path]);
        if (error) console.error("Supabase could not delete a campaign image", path);
      },
    },
    campaigns: {
      async list() {
        const ids: string[] = [];
        const pageSize = 500;
        let last = "";
        for (;;) {
          const { data, error } = await db.from("campaigns").select("id").eq("chain", chain)
            .gt("id", last).order("id").limit(pageSize);
          check(error);
          if (!data?.length) return ids;
          ids.push(...data.map(row => row.id));
          last = ids.at(-1)!;
        }
      },
      get: getCampaign,
      async register(id, value) {
        const { shop, neighborhood, purpose, photo, photoAlt } = value.presentation;
        const presentation = { shop, neighborhood, purpose, photo, photo_alt: photoAlt };
        const gallery = value.openingPhotos?.length ? value.openingPhotos : undefined;
        const paths = gallery?.map(({ path }) => path);
        if (paths && !await getCampaign(id)) {
          await Promise.all(paths.map(copyRequestPhoto));
        }
        const { error } = await db.from("campaigns")
          .insert({ chain, id, deployment: value.deployment, ...presentation, gallery, gallery_revision: gallery && randomUUID() });
        if (!error) {
          if (paths) {
            // The gallery is durable. A cleanup failure must not block the opening.
            const removed = await requestImages.remove(paths).catch(() => null);
            if (!removed || removed.error) console.error("Supabase could not delete staged campaign images");
          }
          return "created";
        }
        if (error.code !== "23505") check(error);
        const previous = await getCampaign(id);
        if (!previous) throw new StorageUnavailable();
        const result = change(previous, value);
        if (result === "updated") {
          check((await db.from("campaigns").update(presentation).eq("chain", chain).eq("id", id)).error);
        }
        return result;
      },
    },
    requests: {
      async create(request: CampaignRequest) {
        const { error } = await db.from("campaign_requests").upsert(
          { chain, id: request.id, request }, { onConflict: "chain,id", ignoreDuplicates: true },
        );
        check(error);
      },
      async get(id: string) {
        const { data, error } = await db.from("campaign_requests").select("request, draft_id")
          .eq("chain", chain).eq("id", id).maybeSingle();
        check(error);
        return data && { request: campaignRequest.parse(data.request), draftId: data.draft_id };
      },
      async list(after: string) {
        const { data, error } = await db.from("campaign_requests").select("request, draft_id, created_at")
          .eq("chain", chain).gt("id", after).order("id").limit(100);
        check(error);
        return (data ?? []).map(row => ({
          request: campaignRequest.parse(row.request), draftId: row.draft_id, createdAt: row.created_at,
        }));
      },
      async approve(id: string, previous: string | null, draft: string) {
        const update = db.from("campaign_requests").update({ draft_id: draft }).eq("chain", chain).eq("id", id);
        const { data, error } = await (previous ? update.eq("draft_id", previous) :
          update.is("draft_id", null)).select("id").maybeSingle();
        check(error);
        if (!data) throw new StorageConflict();
      },
    },
    drafts: {
      async create(draft) {
        if (draft.chain !== chain) throw new StorageConflict();
        const row: TablesInsert<"transaction_drafts"> = {
          id: draft.id, chain, campaign_id: draft.campaign, operation: draft.operation, stage: draft.stage,
          merchant: draft.merchant, amount: draft.amount, tx: draft.tx as NonNullable<Json>, publication: draft.publication,
          expires_at: new Date(draft.expires).toISOString(), version: draft.version,
        };
        const { error } = await db.from("transaction_drafts").insert(row);
        if (error?.code === "23505") throw new StorageConflict();
        check(error);
      },
      async get(id) {
        const { data, error } = await db.from("transaction_drafts").select().eq("chain", chain).eq("id", id).maybeSingle();
        check(error);
        return data && draftOf(data);
      },
      async update(previous, stage, tx) {
        const { data, error } = await db.from("transaction_drafts")
          .update({ stage, tx: tx as NonNullable<Json>, version: previous.version + 1 })
          .eq("chain", chain).eq("id", previous.id).eq("version", previous.version).eq("stage", previous.stage)
          .select().maybeSingle();
        check(error);
        if (!data) throw new StorageConflict();
        return draftOf(data);
      },
      async cleanup(now) {
        const cutoff = new Date(Date.now() - 86400000).toISOString();
        const { count, error } = await db.from("transaction_drafts").delete({ count: "exact" })
          .eq("chain", chain).lte("expires_at", new Date(now).toISOString())
          .or(`stage.in.(payer,merchant),updated_at.lte.${cutoff}`);
        check(error);
        return count ?? 0;
      },
    },
    submissions: {
      get: getSubmission,
      async begin({ tx: { txHash: hash }, campaign, id }) {
        const { error } = await db.from("transaction_submissions")
          .insert({ chain, tx_hash: hash, campaign_id: campaign, draft_id: id, status: "submitting" });
        if (!error) return { hash, campaign, draft: id, status: "submitting" };
        if (error.code !== "23505") check(error);
        const saved = await getSubmission(hash);
        if (!saved || saved.draft !== id) throw new StorageConflict();
        return saved;
      },
      async finish(hash, status) {
        const { data, error } = await db.from("transaction_submissions").update({
          status, confirmed_at: status === "submitted" ? null : new Date().toISOString(),
        }).eq("chain", chain).eq("tx_hash", hash).is("confirmed_at", null).select().maybeSingle();
        check(error);
        return data ? submissionOf(data) : getSubmission(hash);
      },
      async revision(campaign) {
        const { count, error } = await db.from("transaction_submissions").select("tx_hash", { count: "exact", head: true })
          .eq("chain", chain).eq("campaign_id", campaign).not("confirmed_at", "is", null);
        check(error);
        return String(count ?? 0);
      },
    },
  } satisfies AdelantoStorage & { media: unknown; requests: unknown };
}
