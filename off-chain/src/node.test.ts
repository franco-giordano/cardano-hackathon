import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadConnectionEnv } from "./node.js";

describe("CLI chain configuration", () => {
  beforeEach(() => {
    vi.stubEnv("CARDANO_NETWORK", "preprod");
    vi.stubEnv("INDEXER_URL", " ");
    vi.stubEnv("YACI_ADMIN_URL", " ");
    vi.stubEnv("DEMETER_API_KEY", " ");
  });

  afterEach(() => vi.unstubAllEnvs());

  it("prefers the local indexer when both providers are configured", () => {
    vi.stubEnv("INDEXER_URL", " http://localhost:8080/api/v1/ ");
    vi.stubEnv("DEMETER_API_KEY", "unused");
    expect(loadConnectionEnv([])).toEqual({
      ok: true,
      env: {
        network: "preprod", networkId: 0,
        provider: { kind: "yaci", url: "http://localhost:8080/api/v1/", adminUrl: undefined },
      },
    });
  });

  it("falls back to the public provider when the local endpoint is blank", () => {
    vi.stubEnv("DEMETER_API_KEY", "test-api-key");
    expect(loadConnectionEnv([])).toMatchObject({
      ok: true,
      env: { network: "preprod", networkId: 0, provider: { kind: "blockfrost" } },
    });
  });

  it("reports the missing provider configuration", () => {
    expect(loadConnectionEnv([])).toEqual({
      ok: false,
      missing: ["DEMETER_API_KEY (or start a local devnet: INDEXER_URL)"],
    });
  });
});
