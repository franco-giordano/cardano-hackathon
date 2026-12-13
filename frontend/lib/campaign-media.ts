import { z } from "zod";

export const CAMPAIGN_IMAGES_BUCKET = "campaign-images";
export const CAMPAIGN_REQUEST_IMAGES_BUCKET = "campaign-request-images";
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_CAMPAIGN_IMAGES = 8;
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

const alt = z.string().trim().min(1).max(200);
const path = z.string().regex(/^[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9-]+\.webp$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);

export const storedPhoto = z.object({ path, alt });
export const requestedPhoto = z.object({ digest, alt });
export type StoredPhoto = z.infer<typeof storedPhoto>;
export type CampaignPhoto = StoredPhoto & { url: string };

export const presentationFields = z.object({
  shop: z.string().trim().min(1).max(80),
  neighborhood: z.string().trim().min(1).max(80),
  purpose: z.string().trim().min(1).max(300),
});

export const campaignEdit = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("upload"), alt, digest }),
  z.object({ kind: z.literal("cover"), path }),
  z.object({ kind: z.literal("remove"), path }),
  z.object({ kind: z.literal("presentation"), fields: presentationFields }),
]);
export type CampaignEdit = z.infer<typeof campaignEdit>;
export type EditChallenge = { revision: string | null; expires: number; message: string };
