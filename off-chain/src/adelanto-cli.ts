import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { type BuiltTx, MeshWallet, output, TxBuilder, type TxInput } from "@meshsdk/core";

import { creditFaceValue } from "./adelanto-data.js";
import {
  type AdelantoConnection, AdelantoCampaign, type AdelantoDeployment, formatOutputRef,
  launchAdelantoSettings, type OpeningTerms, paymentKey, prepareAdelantoCampaign,
} from "./adelanto.js";
import { lovelace, parseSeed, type SeedCampaign, seedTerms } from "./demo-seed.js";
import {
  type CardanoConnectionEnv, type ChainProvider, createProvider, loadConnectionEnv, resolveNetwork,
  topupOnDevnet, waitForTx, waitUntil, walletFromMnemonic,
} from "./node.js";
import { chainTime, type SettingsDeployment } from "./settings.js";

const help = `Adelanto on Cardano (amounts in lovelace or credit units)

  demo [settle|cancel]                     Local Yaci only, ephemeral funded wallets
  demo web <seed.json> <folder>            Local Yaci only, open the seed's campaigns for the web
  seed-preprod <seed.json> <folder>        Open the seed's campaigns using configured Preprod wallets
  fund-preprod-merchant <lovelace>        Send test ADA from the platform to the merchant
  wallet <platform|merchant|buyer> [ada]   Read a role address, optionally top it up on Yaci
  settings-init <settings.json> <fee-bps> <max-bonus-bps> [upgrade-delay-ms]
  prepare <settings.json> <campaign.json> [upgrade-delay-ms]
  open <campaign.json> <ISO-deadline> <target> <bonus-bps> <vesting-duration-sec> <vesting-delay-sec> [cap|-] [reserve]
  show <campaign.json> [payment-address]
  upgrade-status <campaign.json>
  upgrade-propose <campaign.json> [--dry-run]
  upgrade-apply <campaign.json> [--dry-run]
  contribute <campaign.json> <principal>
  settle <campaign.json>
  cancel <campaign.json>
  activate <campaign.json> <txhash#index>
  refund <campaign.json> <txhash#index>
  claim <campaign.json> <txhash#index>
  redeem <campaign.json> <credits>
  transfer <campaign.json> <address> <credits>
  list <campaign.json> <credits> <price>
  buy-offer <campaign.json> <txhash#index>
  withdraw-offer <campaign.json> <txhash#index>`;

const roles = ["platform", "merchant", "buyer"] as const;
type Role = typeof roles[number];
const delay = 60_000;
const reserve = 3_000_000n;
/** The platform terms of the Settings the demos create. */
const demoSettings = { feeBps: 400n, maxBonusBps: 5000n, paused: false };
/** What the web reads for a campaign: its deployment and how to show the shop. */
type Publication = { deployment: AdelantoDeployment; presentation?: unknown };

function present(value: string | undefined, label: string): string {
  if (!value) throw new Error(`Missing ${label}`);
  return value;
}

function integer(value: string | undefined, label: string): bigint {
  if (value === undefined || !/^\d+$/.test(value)) throw new Error(`Expected an integer for ${label}`);
  return BigInt(value);
}

function number(value: string | undefined, label: string, multiplier = 1): number {
  const n = Number(integer(value, label)) * multiplier;
  if (!Number.isSafeInteger(n)) throw new Error(`${label} is out of range`);
  return n;
}

function parseRef(value: string | undefined): TxInput {
  const match = value?.match(/^([0-9a-f]{64})#(\d+)$/i);
  if (!match) throw new Error("Expected an output reference in txhash#index format");
  return { txHash: match[1].toLowerCase(), outputIndex: number(match[2], "output index") };
}

function print(data: unknown): void {
  console.log(JSON.stringify(data, (_, value) => typeof value === "bigint" ? value.toString() : value, 2));
}

function load<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf-8")) as T;
}

function save(path: string, data: object): void {
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
}

/** Write or replace a file in one step, so a reader never sees half of it. */
function publish(path: string, data: object): void {
  const temp = `${path}.${process.pid}.tmp`;
  save(temp, data);
  renameSync(temp, path);
}

function roleWallet(provider: ChainProvider, networkId: 0 | 1, role: Role) {
  const variable = `${role.toUpperCase()}_MNEMONIC`;
  const phrase = present(process.env[variable]?.trim(), variable);
  return walletFromMnemonic(provider, networkId, phrase.split(/\s+/));
}

async function submit(
  provider: ChainProvider, label: string, built: BuiltTx, signers?: MeshWallet[],
): Promise<void> {
  await built.sign(signers ? { signers } : undefined);
  if (!built.signedTx) throw new Error(`Missing signatures: ${built.missing.map((k) => k.keyHash).join(", ")}`);
  await built.submit();
  console.log(`${label} submitted ${built.txHash}`);
  await waitForTx(provider, built.txHash);
}

async function show(campaign: AdelantoCampaign, walletAddress?: string) {
  const [state, receipts, vestings, offers] = await Promise.all([
    campaign.readState(), campaign.readReceipts(), campaign.readVestings(), campaign.readOffers(),
  ]);
  const buyer = walletAddress ? paymentKey(walletAddress) : undefined;
  print({
    policyId: campaign.policyId,
    address: campaign.address,
    creditUnit: campaign.creditUnit,
    state: state ? { ref: formatOutputRef(state.utxo.input), ...state.datum } : null,
    receipts: receipts.filter(({ datum }) => buyer === undefined || datum.buyer === buyer).map(({ datum, utxo }) => ({
      ref: formatOutputRef(utxo.input),
      ...datum,
      face: state ? creditFaceValue(datum.principal, state.datum.terms.bonusBps) : null,
    })),
    vestings: vestings.filter(({ datum }) => buyer === undefined || datum.beneficiary.hash === buyer).map(
      ({ datum, utxo, remaining, claimable }) => ({
        ref: formatOutputRef(utxo.input), buyer: datum.beneficiary.hash,
        startTime: datum.startTime, endTime: datum.endTime,
        total: datum.vesting[0].total, remaining, claimable,
      }),
    ),
    offers: offers.map(({ datum, utxo }) => ({
      ref: formatOutputRef(utxo.input), ...datum,
      credits: utxo.output.amount.find((asset) => asset.unit === campaign.creditUnit)?.quantity,
    })),
    issuedBalance: walletAddress ? await campaign.readCreditBalance(walletAddress) : undefined,
  });
}

const faucetChunk = 250;

/** A fresh wallet funded by the devnet faucet with `ada`, in outputs of at most `faucetChunk`. */
async function fundedWallet(provider: ChainProvider, label: string, ada = faucetChunk): Promise<MeshWallet> {
  const wallet = await walletFromMnemonic(provider, 0, MeshWallet.brew() as string[]);
  const address = await wallet.getChangeAddress();
  // A small output of its own, so there is collateral whatever the others pay for.
  if (!(await topupOnDevnet(provider, address, "10"))) throw new Error("The demo requires a local Yaci faucet");
  let outputs = 1;
  for (let left = ada; left > 0; left -= faucetChunk, outputs++) {
    await topupOnDevnet(provider, address, String(Math.min(left, faucetChunk)));
  }
  // The wallet may be read right away: wait until the indexer lists every output.
  for (let tries = 0; (await provider.fetchAddressUTxOs(address).catch(() => [])).length < outputs; tries++) {
    if (tries === 60) throw new Error(`The faucet outputs for ${label} did not reach the indexer`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  console.log(`${label} ${address}`);
  return wallet;
}

/** Create the Settings every demo campaign opens under. */
async function demoSettingsFor(connection: AdelantoConnection, provider: ChainProvider, platform: MeshWallet) {
  const settings = await launchAdelantoSettings(connection, platform, {
    treasury: await platform.getChangeAddress(), ...demoSettings,
  }, delay);
  await submit(provider, "Campaign Settings", settings.built);
  return settings.deployment;
}

/** Register a campaign for `merchant` and open it with the terms `termsAt` gives for the chain time. */
async function openDemoCampaign(
  connection: AdelantoConnection, provider: ChainProvider, settings: SettingsDeployment,
  platform: MeshWallet, merchant: MeshWallet,
  termsAt: (now: number) => Omit<OpeningTerms, "payout" | "reserve">,
) {
  const { built, campaign } = await prepareAdelantoCampaign(connection, settings, platform, merchant, delay);
  await submit(provider, "Registry and delegate registration", built);
  const terms = termsAt(await chainTime(provider));
  const opening = await campaign.open(merchant, { ...terms, payout: await merchant.getChangeAddress(), reserve });
  await submit(provider, "Campaign approved and opened", opening, [merchant, platform]);
  return { campaign, deadline: terms.deadline };
}

/**
 * Open the campaigns of a seed file for the web and publish each one in
 * `folder` as `<id>.json`, with its deployment and what the web shows about
 * the shop. A campaign that is already open on this chain is kept; only its
 * presentation is refreshed from the seed.
 */
async function demoWeb(connection: AdelantoConnection, provider: ChainProvider, seedFile: string, folder: string) {
  const seeds = parseSeed(load<unknown>(seedFile), demoSettings.maxBonusBps);
  mkdirSync(folder, { recursive: true });
  const pathOf = (seed: SeedCampaign) => join(folder, `${seed.id}.json`);
  const pending: SeedCampaign[] = [];
  for (const seed of seeds) {
    const path = pathOf(seed);
    const saved = existsSync(path) ? load<Publication | AdelantoDeployment>(path) : undefined;
    const deployment = saved && ("deployment" in saved ? saved.deployment : saved);
    if (deployment && await new AdelantoCampaign(connection, deployment).readState()) {
      publish(path, { deployment, presentation: seed.presentation });
      console.log(`${seed.id} is already open`);
    } else {
      pending.push(seed);
    }
  }
  if (!pending.length) return;

  const platform = await fundedWallet(provider, "platform");
  const settings = await demoSettingsFor(connection, provider, platform);
  // One buyer makes every opening contribution; each also leaves a receipt deposit.
  const contributions = pending.filter((seed) => seed.contributedAda > 0);
  const buyer = contributions.length
    ? await fundedWallet(provider, "buyer", Math.ceil(
      contributions.reduce((sum, seed) => sum + seed.contributedAda, 0) + contributions.length * 5 + 10,
    ))
    : undefined;
  for (const seed of pending) {
    const merchant = await fundedWallet(provider, `merchant of ${seed.id}`, 50);
    const { campaign } = await openDemoCampaign(
      connection, provider, settings, platform, merchant, (now) => seedTerms(seed, now),
    );
    if (buyer && seed.contributedAda > 0) {
      await submit(provider, "Contribution", await campaign.contribute(buyer, lovelace(seed.contributedAda)));
    }
    publish(pathOf(seed), { deployment: campaign.deployment, presentation: seed.presentation });
    console.log(`${seed.id} ready at ${pathOf(seed)}`);
  }
}

async function seedPreprod(
  connection: AdelantoConnection,
  provider: ChainProvider,
  wallet: (role: Role) => Promise<MeshWallet>,
  seedFile: string,
  folder: string,
) {
  const seeds = parseSeed(load<unknown>(seedFile), demoSettings.maxBonusBps);
  mkdirSync(folder, { recursive: true });
  const [platform, merchant, buyer] = await Promise.all([wallet("platform"), wallet("merchant"), wallet("buyer")]);
  const addresses = await Promise.all([platform, merchant, buyer].map(role => role.getChangeAddress()));
  if (new Set(addresses.map(paymentKey)).size !== addresses.length) {
    throw new Error("Use separate Preprod wallets for platform, merchant and buyer");
  }

  const settingsPath = join(folder, ".settings");
  const settings = existsSync(settingsPath)
    ? load<SettingsDeployment>(settingsPath)
    : await demoSettingsFor(connection, provider, platform);
  if (!existsSync(settingsPath)) save(settingsPath, settings);

  for (const seed of seeds) {
    const path = join(folder, `${seed.id}.json`);
    console.log(`Seeding ${seed.id}`);
    let campaign: AdelantoCampaign;
    if (existsSync(path)) {
      campaign = new AdelantoCampaign(connection, load<Publication>(path).deployment);
    } else {
      const prepared = await prepareAdelantoCampaign(connection, settings, platform, merchant, delay);
      await submit(provider, "Registry and delegate registration", prepared.built);
      campaign = prepared.campaign;
      // Save the deployment before opening so a retry uses the same registry.
      save(path, { deployment: campaign.deployment, presentation: seed.presentation });
    }
    let current = await campaign.readState();
    if (!current) {
      const terms = seedTerms(seed, await chainTime(provider));
      const opening = await campaign.open(merchant, { ...terms, payout: addresses[1], reserve });
      await submit(provider, "Campaign approved and opened", opening, [merchant, platform]);
      current = await campaign.readState();
    }
    if (!current) throw new Error(`Wait for the indexer to show ${seed.id}, then retry the seed`);
    const pending = lovelace(seed.contributedAda) - current.datum.raised;
    if (pending > 0n) await submit(provider, "Seed contribution", await campaign.contribute(buyer, pending));
    publish(path, { deployment: campaign.deployment, presentation: seed.presentation });
    console.log(`${seed.id} ready at ${path}`);
  }
}

async function fundPreprodMerchant(connection: AdelantoConnection, provider: ChainProvider, platform: MeshWallet, merchant: MeshWallet, amount: bigint) {
  if (amount <= 0n) throw new Error("Merchant funding must be positive");
  const address = await merchant.getChangeAddress();
  if (paymentKey(address) === paymentKey(await platform.getChangeAddress())) {
    throw new Error("Use separate Preprod platform and merchant wallets");
  }
  const built = await new TxBuilder(connection).build([
    output({ address, value: { lovelace: amount } }),
  ], { payer: platform });
  return submit(provider, "Preprod merchant funding", built);
}

async function demo(connection: AdelantoConnection, provider: ChainProvider, mode: string) {
  if (mode !== "settle" && mode !== "cancel") throw new Error("Expected demo settle, cancel or web");
  const platform = await fundedWallet(provider, "platform");
  const merchant = await fundedWallet(provider, "merchant");
  const buyer = await fundedWallet(provider, "buyer");
  const settings = await demoSettingsFor(connection, provider, platform);
  const { campaign, deadline } = await openDemoCampaign(connection, provider, settings, platform, merchant, (now) => ({
    target: 100_000_000n, cap: null, bonusBps: 2500n,
    deadline: now + 30_000, vestingDurationMs: 30_000, vestingDelayMs: 0,
  }));
  const buyerAddress = await buyer.getChangeAddress();
  await submit(provider, "Contribution", await campaign.contribute(buyer, 20_000_000n));
  if (mode === "cancel") {
    await submit(provider, "Cancellation", await campaign.cancel(platform));
    const [receipt] = await campaign.readReceipts();
    await submit(provider, "Refund", await campaign.refund(platform, receipt.utxo.input));
  } else {
    console.log("Waiting for the on-chain deadline to settle below target.");
    await waitUntil(provider, deadline);
    await submit(provider, "Settlement", await campaign.settle(platform));
    const { datum } = (await campaign.readState())!;
    if (datum.status.kind !== "settled") throw new Error("Expected a settled campaign");
    const [receipt] = await campaign.readReceipts();
    await waitUntil(provider, datum.status.at + 15_000);
    await submit(provider, "Coupon activated and vested credits claimed", await campaign.activate(buyer, receipt.utxo.input));
    await submit(provider, "Credit redemption", await campaign.redeem(buyer, 5_000_000n), [buyer, merchant]);
  }
  await show(campaign, buyerAddress);
}

async function run(command: string | undefined, args: string[]) {
  if (!command || command === "help" || command === "--help") {
    console.log(help);
    return;
  }
  const result = loadConnectionEnv();
  if (!result.ok) throw new Error(`Missing configuration: ${result.missing.join(", ")}`);
  const env: CardanoConnectionEnv = result.env;
  if (command === "demo" && (env.provider.kind !== "yaci" || !env.provider.adminUrl)) {
    throw new Error("Start the local devnet with just -f devnet/Justfile dev before running the demo");
  }
  const provider = createProvider(env.provider);
  const network = await resolveNetwork(env, provider);
  const connection = { provider, network };
  const wallet = (role: Role) => roleWallet(provider, env.provider.kind === "yaci" ? 0 : env.networkId, role);

  if (command === "seed-preprod" || command === "fund-preprod-merchant") {
    if (env.provider.kind === "yaci" || env.network !== "preprod") {
      throw new Error("This command requires the public Cardano Preprod network");
    }
    return command === "seed-preprod"
      ? seedPreprod(connection, provider, wallet, present(args[0], "seed path"), present(args[1], "deployments folder"))
      : fundPreprodMerchant(connection, provider, await wallet("platform"), await wallet("merchant"), integer(args[0], "amount"));
  }

  if (command === "demo" && args[0] === "web") {
    return demoWeb(connection, provider, present(args[1], "seed path"), present(args[2], "deployments folder"));
  }
  if (command === "demo") return demo(connection, provider, args[0] ?? "settle");
  if (command === "wallet") {
    const role = args[0] as Role;
    if (!roles.includes(role)) throw new Error("Expected platform, merchant or buyer");
    const address = await (await wallet(role)).getChangeAddress();
    if (args[1] && !(await topupOnDevnet(provider, address, args[1]))) {
      throw new Error("Wallet top-ups require the local Yaci faucet");
    }
    print({ role, address });
    return;
  }

  const file = present(args[0], "deployment path");
  if (command === "settings-init") {
    const platform = await wallet("platform");
    const started = await launchAdelantoSettings(connection, platform, {
      treasury: await platform.getChangeAddress(), paused: false,
      feeBps: integer(args[1], "fee bps"), maxBonusBps: integer(args[2], "max bonus bps"),
    }, args[3] ? number(args[3], "apply delay") : delay);
    save(file, started.deployment);
    return submit(provider, "Campaign Settings", started.built);
  }
  if (command === "prepare") {
    const [platform, merchant] = await Promise.all([wallet("platform"), wallet("merchant")]);
    const prepared = await prepareAdelantoCampaign(
      connection, load<SettingsDeployment>(file), platform, merchant,
      args[2] ? number(args[2], "upgrade delay") : delay,
    );
    save(present(args[1], "campaign deployment path"), prepared.campaign.deployment);
    return submit(provider, "Registry and delegate registration", prepared.built);
  }
  const config = load<Publication | AdelantoDeployment>(file);
  const campaign = new AdelantoCampaign(connection, "deployment" in config ? config.deployment : config);
  switch (command) {
    case "open": {
      const [merchant, platform] = await Promise.all([wallet("merchant"), wallet("platform")]);
      const terms = {
        payout: await merchant.getChangeAddress(),
        deadline: Date.parse(present(args[1], "ISO deadline")),
        target: integer(args[2], "target"),
        bonusBps: integer(args[3], "bonus bps"),
        vestingDurationMs: number(args[4], "vesting duration", 1000),
        vestingDelayMs: number(args[5], "vesting delay", 1000),
        cap: args[6] && args[6] !== "-" ? integer(args[6], "cap") : null,
        reserve: args[7] ? integer(args[7], "reserve") : reserve,
      };
      const built = await campaign.open(merchant, terms);
      print({ approval: { txHash: built.txHash, terms, requiredKeys: built.signers.keyHashes } });
      return submit(provider, "Campaign approved and opened", built, [merchant, platform]);
    }
    case "upgrade-status": {
      const { proposal, ...status } = await campaign.readUpgrade();
      return print({ ...status, proposal: proposal && {
        logicHash: proposal.logicHash, applyAt: new Date(proposal.applyAt).toISOString(),
      } });
    }
    case "upgrade-propose":
    case "upgrade-apply": {
      if (args.length > 2 || (args[1] !== undefined && args[1] !== "--dry-run")) {
        throw new Error("Expected only an optional --dry-run after the deployment path");
      }
      const platform = await wallet("platform");
      if (paymentKey(await platform.getChangeAddress()) !== campaign.deployment.registry.authKeyHash) {
        throw new Error("PLATFORM_MNEMONIC must match this campaign's registry authority");
      }
      const built = command === "upgrade-propose"
        ? await campaign.proposeUpgrade(platform)
        : await campaign.applyUpgrade(platform);
      if (args[1] === "--dry-run") return print({ operation: command, txHash: built.txHash, logicHash: campaign.logicHash });
      return submit(provider, command, built, [platform]);
    }
    case "show":
      return show(campaign, args[1]);
    case "contribute":
      return submit(provider, "Contribution", await campaign.contribute(await wallet("buyer"), integer(args[1], "principal")));
    case "settle":
      return submit(provider, "Settlement", await campaign.settle(await wallet("platform")));
    case "cancel":
      return submit(provider, "Cancellation", await campaign.cancel(await wallet("platform")));
    case "activate":
      return submit(provider, "Coupon activation and vested credit payout", await campaign.activate(await wallet("buyer"), parseRef(args[1])));
    case "refund":
      return submit(provider, "Refund", await campaign.refund(await wallet("buyer"), parseRef(args[1])));
    case "claim":
      return submit(provider, "Vested credits claimed", await campaign.claim(await wallet("buyer"), parseRef(args[1])));
    case "redeem": {
      const [buyer, merchant] = await Promise.all([wallet("buyer"), wallet("merchant")]);
      return submit(provider, "Redemption", await campaign.redeem(buyer, integer(args[1], "credits")), [buyer, merchant]);
    }
    case "transfer":
      return submit(provider, "Transfer", await campaign.transfer(
        await wallet("buyer"), present(args[1], "address"), integer(args[2], "credits"),
      ));
    case "list":
      return submit(provider, "Offer listed", await campaign.list(
        await wallet("buyer"), integer(args[1], "credits"), integer(args[2], "price"),
      ));
    case "buy-offer":
      return submit(provider, "Offer bought", await campaign.buyOffer(await wallet("buyer"), parseRef(args[1])));
    case "withdraw-offer":
      return submit(provider, "Offer withdrawn", await campaign.withdrawOffer(await wallet("buyer"), parseRef(args[1])));
    default:
      throw new Error(`Unknown command ${command}. Run with --help`);
  }
}

run(process.argv[2], process.argv.slice(3)).catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
