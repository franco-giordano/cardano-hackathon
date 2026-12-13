import { networkConfig, type UTxO } from "@meshsdk/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createProvider, loadConnectionEnv, resolveNetwork, waitForTx, waitUntil } from "./node.js";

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

describe("local indexer", () => {
  const config = { kind: "yaci", url: "http://localhost:8080/api/v1/" } as const;
  const env = { network: "preview", networkId: 0, provider: config } as const;

  it("collects asset holders from all zero-based pages", async () => {
    const provider = createProvider(config);
    const firstPage = Array.from({ length: 100 }, (_, i) => ({ address: `holder-${i}`, quantity: "1" }));
    const lastPage = [{ address: "holder-100", quantity: "14" }];
    const get = vi.spyOn(provider, "get").mockResolvedValueOnce(firstPage).mockResolvedValueOnce(lastPage);

    expect(await provider.fetchAssetAddresses("credit-unit")).toEqual([...firstPage, ...lastPage]);
    expect(get.mock.calls).toEqual([
      ["assets/credit-unit/addresses?page=0&count=100"],
      ["assets/credit-unit/addresses?page=1&count=100"],
    ]);
  });

  it("derives the local slot clock from the genesis and latest block", async () => {
    const provider = createProvider(config);
    const get = vi.spyOn(provider, "get")
      .mockResolvedValueOnce({ slot_length: 0.2, epoch_length: 500, network_magic: 42 })
      .mockResolvedValueOnce({ slot: 250, time: 1_800_000_050 });

    expect(networkConfig(await resolveNetwork(env, provider))).toMatchObject({
      magic: 42, slotConfig: { zeroTime: 1_800_000_000_000, slotLength: 200, epochLength: 500 },
    });
    expect(get.mock.calls).toEqual([["genesis"], ["blocks/latest"]]);
  });

  it("uses the default slot clock if genesis is unavailable and rejects a missing latest block", async () => {
    const provider = createProvider(config);
    const get = vi.spyOn(provider, "get").mockRejectedValueOnce(new Error("404"))
      .mockResolvedValueOnce({ slot: 50, time: 1_800_000_050 });
    expect(networkConfig(await resolveNetwork(env, provider))).toMatchObject({
      slotConfig: { zeroTime: 1_800_000_000_000, slotLength: 1000, epochLength: 432000 },
    });

    get.mockRejectedValueOnce(new Error("404")).mockResolvedValueOnce({});
    await expect(resolveNetwork(env, provider)).rejects.toThrow("no latest block");
  });

  describe("confirmation and chain time", () => {
    const start = 1_800_000_000_000;
    const hash = "aa".repeat(32);
    const address = "wallet-address";
    const output: UTxO = {
      input: { txHash: hash, outputIndex: 0 },
      output: { address, amount: [{ unit: "lovelace", quantity: "3000000" }] },
    };

    beforeEach(() => vi.useFakeTimers({ now: start }));
    afterEach(() => vi.useRealTimers());

    it("retries after an indexing error and waits for the wallet index to catch up", async () => {
      const provider = createProvider(config);
      const fetchTx = vi.spyOn(provider, "fetchUTxOs").mockRejectedValueOnce(new Error("404")).mockResolvedValue([output]);
      const fetchAddress = vi.spyOn(provider, "fetchAddressUTxOs")
        .mockResolvedValueOnce([{ ...output, input: { ...output.input, txHash: "bb".repeat(32) } }])
        .mockResolvedValueOnce([output]);
      const confirmed = vi.fn();
      const pending = waitForTx(provider, hash, address, 10_000).then(confirmed);

      await vi.advanceTimersByTimeAsync(2_000);
      expect(confirmed).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2_000);
      await pending;
      expect(confirmed).toHaveBeenCalledOnce();
      expect(fetchTx.mock.calls).toEqual([[hash], [hash], [hash]]);
      expect(fetchAddress.mock.calls).toEqual([[address], [address]]);
    });

    it("fails with the transaction hash when it never appears", async () => {
      const provider = createProvider(config);
      vi.spyOn(provider, "fetchUTxOs").mockResolvedValue([]);
      const result = expect(waitForTx(provider, hash, undefined, 4_000))
        .rejects.toThrow(`tx ${hash} was not confirmed in time`);
      await vi.advanceTimersByTimeAsync(4_000);
      await result;
    });

    it("waits until the latest block reaches the requested time", async () => {
      const provider = createProvider(config);
      const get = vi.spyOn(provider, "get")
        .mockResolvedValueOnce({ time: start / 1000 })
        .mockResolvedValueOnce({ time: start / 1000 + 1 });
      const ready = waitUntil(provider, start + 1000);
      await vi.advanceTimersByTimeAsync(999);
      expect(get).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2001);
      await ready;
      expect(get.mock.calls).toEqual([["blocks/latest"], ["blocks/latest"]]);
    });

    it("times out when the latest block does not advance", async () => {
      const provider = createProvider(config);
      vi.spyOn(provider, "get").mockResolvedValue({ time: start / 1000 - 1 });
      const result = expect(waitUntil(provider, start, 1000)).rejects.toThrow("chain did not advance");
      await vi.advanceTimersByTimeAsync(2000);
      await result;
    });
  });
});
