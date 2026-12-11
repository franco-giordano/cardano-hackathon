// Browser-safe entry point for Adelanto. Node-only helpers are available at
// "cardano-hackathon-off-chain/node" and pure arithmetic at
// "cardano-hackathon-off-chain/math".
export * from "./blueprint.js";
export * from "./math.js";
export * from "./settings.js";

// The CIP-30 wallet a frontend connects (Lace, Eternl, ...). Re-exported so the
// page uses the same copy of Mesh as the builders it hands the wallet to.
export { BrowserWallet, MeshWallet, TxBuilder, type BuiltTx, type Wallet } from "@meshsdk/core";

export * from "./adelanto.js";
export type {
  CampaignOffer, CampaignReceipt, CampaignSettings, CampaignState, CampaignStatus, CampaignTerms,
} from "./adelanto-data.js";
export { creditSchedule, maxCampaignReceipts } from "./adelanto-data.js";
