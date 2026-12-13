import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";

const cli = vi.hoisted(() => ({
  loadEnv: vi.fn(), wallet: vi.fn(), wait: vi.fn(), topup: vi.fn(), launch: vi.fn(), prepare: vi.fn(),
  campaign: {} as Record<string, unknown>, provider: { fetchAddressUTxOs: vi.fn() }, waitUntil: vi.fn(),
}));

vi.mock("./node.js", () => ({
  loadConnectionEnv: cli.loadEnv, createProvider: () => cli.provider, resolveNetwork: async ({ network }: { network: string }) => network,
  walletFromMnemonic: cli.wallet, waitForTx: cli.wait, topupOnDevnet: cli.topup, waitUntil: cli.waitUntil,
}));
vi.mock("./settings.js", () => ({ chainTime: async () => 1_800_000_000_000 }));
vi.mock("@meshsdk/core", async load => ({
  ...await load<typeof import("@meshsdk/core")>(),
  MeshWallet: { brew: () => ["temporary words"] },
}));
vi.mock("./yapa.js", () => ({
  YapaCampaign: class { constructor() { Object.assign(this, cli.campaign); } },
  paymentKey: (address: string) => address,
  formatOutputRef: ({ txHash, outputIndex }: { txHash: string; outputIndex: number }) => txHash + "#" + outputIndex,
  launchYapaSettings: cli.launch, prepareYapaCampaign: cli.prepare,
}));

const hash = "ab".repeat(32);
const buyer = { getChangeAddress: async () => "buyer" };
const merchant = { getChangeAddress: async () => "merchant" };
const platform = { getChangeAddress: async () => "platform" };
const preprod = { network: "preprod", networkId: 0, provider: { kind: "blockfrost", url: "https://provider.example" } };
const deployment = { registry: { authKeyHash: "platform" }, campaignSettings: {}, merchantSeed: {} };
const tx = {
  txHash: hash, signedTx: "signed", missing: [], signers: { keyHashes: ["merchant", "platform"] },
  sign: vi.fn(), submit: vi.fn(),
};

let folder: string;
let file: string;
let savedExitCode: typeof process.exitCode;
let savedArgv: string[];
let log: MockInstance<typeof console.log>;
let error: MockInstance<typeof console.error>;

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  log = vi.spyOn(console, "log").mockImplementation(() => {});
  error = vi.spyOn(console, "error").mockImplementation(() => {});
  savedArgv = process.argv;
  savedExitCode = process.exitCode;
  process.exitCode = 0;
  folder = mkdtempSync(join(tmpdir(), "yapa-cli-test-"));
  file = join(folder, "campaign.json");
  writeFileSync(file, JSON.stringify({ deployment, presentation: { shop: "Café" } }));
  for (const role of ["PLATFORM", "MERCHANT", "BUYER"]) vi.stubEnv(role + "_MNEMONIC", role.toLowerCase() + "   fixture");
  cli.loadEnv.mockReturnValue({ ok: true, env: preprod });
  cli.wallet.mockImplementation(async (_provider, _network, [role]) => ({ buyer, merchant, platform })[role as "buyer" | "platform" | "merchant"]);
  cli.topup.mockResolvedValue(true);
  cli.provider.fetchAddressUTxOs.mockResolvedValue(Array.from({ length: 8 }, () => ({})));
  cli.launch.mockResolvedValue({ deployment, built: tx });
  cli.prepare.mockResolvedValue({ campaign: { deployment }, built: tx });
  cli.campaign = { deployment, logicHash: "compiled", policyId: "policy", address: "script", creditUnit: "asset" };
  for (const method of ["activate", "buyOffer", "cancel", "claim", "contribute", "list", "open", "refund",
    "redeem", "settle", "transfer", "withdrawOffer", "applyUpgrade", "proposeUpgrade"]) {
    cli.campaign[method] = vi.fn(async () => tx);
  }
  cli.campaign.readState = vi.fn(async () => ({
    utxo: { input: { txHash: hash, outputIndex: 0 } },
    datum: { status: { kind: "settled", at: 1_800_000_030_000 }, raised: 2_000_000n, terms: { bonusBps: 2500n } },
  }));
  cli.campaign.readReceipts = vi.fn(async () => [
    { utxo: { input: { txHash: hash, outputIndex: 1 } }, datum: { buyer: "buyer", principal: 2_000_000n } },
    { utxo: { input: { txHash: hash, outputIndex: 2 } }, datum: { buyer: "merchant", principal: 3_000_000n } },
  ]);
  cli.campaign.readVestings = vi.fn(async () => [{
    utxo: { input: { txHash: hash, outputIndex: 3 } },
    datum: { beneficiary: { hash: "buyer" }, startTime: 1, endTime: 2, vesting: [{ total: 2_500_000n }] },
    remaining: 2_000_000n, claimable: 500_000n,
  }]);
  cli.campaign.readOffers = vi.fn(async () => [{
    utxo: { input: { txHash: hash, outputIndex: 4 }, output: { amount: [{ unit: "asset", quantity: "2000000" }] } },
    datum: { seller: "merchant", price: 5_000_000n },
  }]);
  cli.campaign.readCreditBalance = vi.fn(async () => 10_000_000n);
  cli.prepare.mockResolvedValue({ campaign: cli.campaign, built: tx });
});

afterEach(() => {
  process.argv = savedArgv;
  process.exitCode = savedExitCode;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

async function run(args: string[], outcome: "output" | "error" | "submission" = "output") {
  process.argv = ["node", "yapa-cli", ...args];
  await import("./yapa-cli.js");
  await vi.waitFor(() => expect(outcome === "output" ? log : outcome === "error" ? error : cli.wait).toHaveBeenCalled());
  if (outcome !== "error") expect(error).not.toHaveBeenCalled();
}

describe("CLI startup and configuration", () => {
  it("shows help without reading providers or mnemonic variables", async () => {
    await run(["--help"]);
    expect(log.mock.calls[0][0]).toContain("upgrade-propose");
    expect(cli.loadEnv).not.toHaveBeenCalled();
  });

  it("reports missing chain configuration before creating a wallet", async () => {
    cli.loadEnv.mockReturnValue({ ok: false, missing: ["INDEXER_URL"] });
    await run(["show", file], "error");
    expect(error.mock.calls[0][0]).toMatchObject({ message: "Missing configuration: INDEXER_URL" });
    expect(cli.wallet).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it("requires a local faucet for wallet topups", async () => {
    cli.topup.mockResolvedValue(false);
    await run(["wallet", "buyer", "25"], "error");
    expect(cli.topup).toHaveBeenCalledWith(expect.anything(), "buyer", "25");
    expect(error.mock.calls[0][0]).toMatchObject({ message: "Wallet top-ups require the local Yaci faucet" });
  });

  it("rejects Preprod funding on another network", async () => {
    cli.loadEnv.mockReturnValue({ ok: true, env: { ...preprod, network: "preview" } });
    await run(["fund-preprod-merchant", "1000"], "error");
    expect(error.mock.calls[0][0]).toMatchObject({ message: "This command requires the public Cardano Preprod network" });
    expect(cli.wallet).not.toHaveBeenCalled();
  });

  it("requires a local devnet with the admin endpoint before running a demo", async () => {
    await run(["demo", "web", "seed.json", folder], "error");
    expect(error.mock.calls[0][0]).toMatchObject({ message: expect.stringContaining("Start the local devnet") });
  });
});

describe("CLI transaction commands", () => {
  it.each([
    ["contribute", "contribute", ["9007199254740993"], [buyer, 9007199254740993n]],
    ["settle", "settle", [], [platform]], ["cancel", "cancel", [], [platform]],
    ["activate", "activate", [hash.toUpperCase() + "#02"], [buyer, { txHash: hash, outputIndex: 2 }]],
    ["claim", "claim", [hash + "#3"], [buyer, { txHash: hash, outputIndex: 3 }]],
    ["refund", "refund", [hash + "#4"], [buyer, { txHash: hash, outputIndex: 4 }]],
    ["buy-offer", "buyOffer", [hash + "#0"], [buyer, { txHash: hash, outputIndex: 0 }]],
    ["withdraw-offer", "withdrawOffer", [hash + "#0"], [buyer, { txHash: hash, outputIndex: 0 }]],
    ["transfer", "transfer", ["recipient", "120"], [buyer, "recipient", 120n]],
    ["list", "list", ["120", "3000000"], [buyer, 120n, 3000000n]],
  ] as const)("dispatches %s with parsed arguments and waits for its hash", async (command, method, args, expected) => {
    await run([command, file, ...args], "submission");
    expect(cli.campaign[method]).toHaveBeenCalledWith(...expected);
    expect(tx.submit).toHaveBeenCalledOnce();
    expect(cli.wait).toHaveBeenCalledWith(expect.anything(), hash);
  });

  it("collects the buyer and merchant signatures for redemption", async () => {
    await run(["redeem", file, "150"], "submission");
    expect(cli.campaign.redeem).toHaveBeenCalledWith(buyer, 150n);
    expect(tx.sign).toHaveBeenCalledWith({ signers: [buyer, merchant] });
  });

  it("keeps the opening cap optional and converts durations to milliseconds", async () => {
    const deadline = "2030-12-13T00:00:00.000Z";
    await run(["open", file, deadline, "9000000", "2500", "60", "4", "-", "2000000"], "submission");
    expect(cli.campaign.open).toHaveBeenCalledWith(merchant, {
      payout: "merchant", deadline: Date.parse(deadline), target: 9_000_000n, bonusBps: 2500n,
      vestingDurationMs: 60_000, vestingDelayMs: 4_000, cap: null, reserve: 2_000_000n,
    });
    expect(tx.sign).toHaveBeenCalledWith({ signers: [merchant, platform] });
  });

  it.each([
    ["claim", "malformed", "Expected an output reference in txhash#index format"],
    ["claim", hash + "#9007199254740992", "output index is out of range"],
    ["contribute", "2.5", "Expected an integer for principal"],
  ])("rejects invalid %s arguments before signing", async (command, input, message) => {
    await run([command, file, input], "error");
    expect(error.mock.calls[0][0]).toMatchObject({ message });
    expect(tx.sign).not.toHaveBeenCalled();
  });

  it("writes new campaign settings with the selected on-chain update delay", async () => {
    const path = join(folder, "settings.json");
    await run(["settings-init", path, "400", "5000", "85000"], "submission");
    expect(JSON.parse(readFileSync(path, "utf-8"))).toEqual(deployment);
    expect(cli.launch).toHaveBeenCalledWith(expect.anything(), platform,
      { treasury: "platform", paused: false, feeBps: 400n, maxBonusBps: 5000n }, 85_000);
  });

  it("writes the registry deployment generated for the selected Settings", async () => {
    const path = join(folder, "prepared.json");
    await run(["prepare", file, path, "65000"], "submission");
    expect(cli.prepare).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ deployment }), platform, merchant, 65_000);
    expect(JSON.parse(readFileSync(path, "utf-8"))).toEqual(deployment);
  });

  it.each([["upgrade-propose", "proposeUpgrade"], ["upgrade-apply", "applyUpgrade"]])(
    "prepares %s in dry-run mode without signing or submitting", async (command, method) => {
      await run([command, file, "--dry-run"]);
      expect(cli.campaign[method]).toHaveBeenCalledWith(platform);
      expect(JSON.parse(log.mock.calls[0][0])).toEqual({ operation: command, txHash: hash, logicHash: "compiled" });
      expect(tx.sign).not.toHaveBeenCalled();
      expect(tx.submit).not.toHaveBeenCalled();
    },
  );

  it("shows only the requested buyer's receipts and vestings while keeping marketplace offers public", async () => {
    await run(["show", file, "buyer"]);
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({
      state: { ref: hash + "#0", raised: "2000000" },
      receipts: [{ ref: hash + "#1", buyer: "buyer", face: "2500000" }],
      vestings: [{ ref: hash + "#3", claimable: "500000" }],
      offers: [{ ref: hash + "#4", credits: "2000000", price: "5000000" }],
      issuedBalance: "10000000",
    });
  });

  it("reports the upgrade activation time in ISO format", async () => {
    cli.campaign.readUpgrade = vi.fn(async () => ({
      policyId: "policy", active: "old", proposal: { logicHash: "new", applyAt: 1_800_000_000_000 },
    }));
    await run(["upgrade-status", file]);
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({
      active: "old", proposal: { logicHash: "new", applyAt: new Date(1_800_000_000_000).toISOString() },
    });
  });

  it.each(["settle", "cancel"])("runs the %s demo through the faucet and the expected final operations", async mode => {
    cli.loadEnv.mockReturnValue({ ok: true, env: { ...preprod, provider: { kind: "yaci", adminUrl: "http://admin.test" } } });
    cli.wallet.mockResolvedValueOnce(platform).mockResolvedValueOnce(merchant).mockResolvedValueOnce(buyer);
    process.argv = ["node", "yapa-cli", "demo", mode];
    await import("./yapa-cli.js");
    await vi.waitFor(() => expect(cli.campaign.readCreditBalance).toHaveBeenCalledWith("buyer"));
    expect(error).not.toHaveBeenCalled();
    expect(cli.topup.mock.calls.filter(args => args[2] === "10")).toHaveLength(3);
    expect(cli.campaign.contribute).toHaveBeenCalledWith(buyer, 20_000_000n);
    if (mode === "settle") {
      expect(cli.waitUntil).toHaveBeenCalledTimes(2);
      expect(cli.campaign.redeem).toHaveBeenCalledWith(buyer, 5_000_000n);
    } else {
      expect(cli.campaign.cancel).toHaveBeenCalledWith(platform);
      expect(cli.campaign.refund).toHaveBeenCalledWith(platform, { txHash: hash, outputIndex: 1 });
    }
  });
});
