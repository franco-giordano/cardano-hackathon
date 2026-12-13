import { z } from "zod";
import { presentationFields } from "./campaign-media";
import type { AdelantoSignRequest } from "./adelanto-live";

export const campaignRequest = presentationFields.extend({
  id: z.uuid(),
  address: z.string().max(120),
  amount: z.string().regex(/^[1-9]\d{0,14}$/),
  bonus: z.number().int().min(0).max(5000),
  days: z.number().int().min(1).max(90),
  weeks: z.number().int().min(1).max(52),
});
export type CampaignRequest = z.infer<typeof campaignRequest>;

export type CampaignRequestStatus = {
  shop: string;
  status: "pending" | "approved" | "expired" | "submitted" | "published" | "failed" | "submitting";
  signing?: AdelantoSignRequest;
  hash?: string;
  draft?: string;
};
