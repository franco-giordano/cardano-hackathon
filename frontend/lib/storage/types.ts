import type { AdelantoDeployment, BuiltTx } from "cardano-hackathon-off-chain";
import type { AdelantoSignRequest, ChainCampaign } from "../adelanto-live";
import { findCampaign } from "../campaigns";
import { isDeepStrictEqual } from "node:util";
import type { StoredPhoto } from "../campaign-media";

export type Presentation = Pick<ChainCampaign, "shop" | "neighborhood" | "purpose"> & { photo: string | null; photoAlt: string };
export type Publication = { deployment: AdelantoDeployment; presentation: Presentation; openingPhotos?: StoredPhoto[] };
export type Draft = {
  chain: string;
  id: string;
  expires: number;
  campaign: string;
  operation: AdelantoSignRequest["operation"];
  merchant: string;
  amount?: string;
  stage: "payer" | "merchant" | "submitting" | "submitted";
  tx: ReturnType<BuiltTx["toJSON"]>;
  publication?: Publication;
  version: number;
  updated: number;
};
export type Submission = {
  hash: string;
  campaign: string;
  draft: string;
  status: "submitting" | "submitted" | "included" | "failed";
  confirmed?: string;
};

export class StorageUnavailable extends Error {}
export class StorageConflict extends Error {}

export function normalize(id: string, value: AdelantoDeployment | PartialPublication): Publication {
  const { deployment, presentation } = "deployment" in value ? value : { deployment: value };
  const { shop, neighborhood, purpose, photo, photoAlt } = presentation ?? findCampaign(id) ?? {
    shop: id, neighborhood: "", purpose: "", photo: null, photoAlt: "",
  };
  return { deployment, presentation: { shop, neighborhood, purpose, photo, photoAlt } };
}
type PartialPublication = { deployment: AdelantoDeployment; presentation?: Presentation };

export function change(previous: Publication | null, next: Publication) {
  if (!previous) return "created";
  if (!isDeepStrictEqual(previous.deployment, next.deployment)) throw new StorageConflict("Deployment conflict");
  return isDeepStrictEqual(previous.presentation, next.presentation) ? "skipped" : "updated";
}

export interface CampaignStore {
  list(): Promise<string[]>;
  get(id: string): Promise<Publication | null>;
  register(id: string, value: Publication): Promise<ReturnType<typeof change>>;
}
export interface DraftStore {
  create(draft: Draft): Promise<void>;
  get(id: string): Promise<Draft | null>;
  update(previous: Draft, stage: Draft["stage"], tx: Draft["tx"]): Promise<Draft>;
  cleanup(now: number): Promise<number>;
}
export interface SubmissionStore {
  get(hash: string): Promise<Submission | null>;
  begin(draft: Draft): Promise<Submission>;
  finish(hash: string, status: Exclude<Submission["status"], "submitting">): Promise<Submission | null>;
  revision(campaign: string): Promise<string>;
}
export interface AdelantoStorage {
  campaigns: CampaignStore;
  drafts: DraftStore;
  submissions: SubmissionStore;
}
