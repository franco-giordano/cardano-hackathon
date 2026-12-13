import { describe, expect, it } from "vitest";

import {
  isLogicRegistered,
  type SettingsDeployment,
  settingsRefFor,
} from "./settings.js";

// Offline: Settings script derivation is pure.
const DEPLOYMENT: SettingsDeployment = {
  seedUtxo: {
    txHash: "0000000000000000000000000000000000000000000000000000000000000000",
    outputIndex: 0,
  },
  authKeyHash: "00000000000000000000000000000000000000000000000000000000",
  applyDelay: 0,
};

describe("Adelanto Settings references", () => {
  it("derives the settings NFT and address from a deployment", () => {
    const ref = settingsRefFor(DEPLOYMENT, 0);
    expect(ref.policyId).toMatch(/^[0-9a-f]{56}$/);
    expect(ref.tokenName).toBe("73657474696e6773"); // "settings"
    expect(ref.address.startsWith("addr_test")).toBe(true);
  });

  it("binds the instance to its seed UTxO", () => {
    const other = { ...DEPLOYMENT, seedUtxo: { ...DEPLOYMENT.seedUtxo, outputIndex: 1 } };
    expect(settingsRefFor(other, 0).policyId).not.toBe(
      settingsRefFor(DEPLOYMENT, 0).policyId,
    );
  });
});

describe("logic reward registration", () => {
  const hash = "a".repeat(56);
  it("uses the most recent registration certificate", async () => {
    await expect(isLogicRegistered({
      get: async (path) => {
        expect(path).toMatch(/^accounts\/stake_test1.+\/registrations\?count=1&order=desc$/);
        return [{ action: "registered" }];
      },
    }, hash, 0)).resolves.toBe(true);
    await expect(isLogicRegistered({
      get: async () => [{ action: "deregistered" }],
    }, hash, 0)).resolves.toBe(false);
  });

  it("distinguishes a missing credential from an unavailable indexer", async () => {
    await expect(isLogicRegistered({
      get: async () => { throw '{"status":404}'; },
    }, hash, 0)).resolves.toBe(false);
    await expect(isLogicRegistered({
      get: async () => { throw new Error("Provider unavailable"); },
    }, hash, 0)).rejects.toThrow("Provider unavailable");
  });
});
