import { z } from "zod";
import { MAX_CAMPAIGN_IMAGES, presentationFields, requestedPhoto } from "./campaign-media";
import type { AdelantoSignRequest } from "./adelanto-live";

export const campaignRequest = presentationFields.extend({
  id: z.uuid(),
  address: z.string().max(120),
  amount: z.string().regex(/^[1-9]\d{0,14}$/),
  bonus: z.number().int().min(0).max(5000),
  days: z.number().int().min(1).max(90),
  weeks: z.number().int().min(1).max(52),
  photos: z.array(requestedPhoto).max(MAX_CAMPAIGN_IMAGES)
    .refine(photos => new Set(photos.map(photo => photo.digest)).size === photos.length).optional(),
});
export type CampaignRequest = z.infer<typeof campaignRequest>;

export function openingPhotos(chain: string, request: CampaignRequest) {
  return (request.photos ?? []).map(({ digest, alt }) => ({ path: `${chain}/${request.id}/${digest}.webp`, alt }));
}

export type CampaignRequestStatus = {
  shop: string;
  status: "pending" | "approved" | "expired" | "submitted" | "published" | "failed" | "submitting";
  signing?: AdelantoSignRequest;
  hash?: string;
  draft?: string;
};
