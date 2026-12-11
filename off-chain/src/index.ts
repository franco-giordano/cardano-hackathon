// Library entry point. Re-exports the framework-agnostic core so the package
// can be imported from a backend or a frontend:
//
//   import { GiftCardContract, ProtocolSettings } from "cardano-hackathon-off-chain";
//
// Node-only helpers (reading the blueprint from disk, building a wallet from
// environment variables, persisting the Settings deployment) live behind the
// "cardano-hackathon-off-chain/node" subpath so they never reach a browser
// bundle.
//
// The campaign arithmetic alone is also at "cardano-hackathon-off-chain/math":
// it has no dependencies, so a page can show prices without loading Mesh.
export * from "./contract.js";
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
