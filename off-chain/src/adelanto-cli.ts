import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

import { type BuiltTx, MeshWallet, type TxInput } from "@meshsdk/core";

import { creditSchedule } from "./adelanto-data.js";
import {
  type AdelantoConnection, AdelantoCampaign, type AdelantoDeployment, formatOutputRef,
  launchAdelantoSettings, paymentKey, prepareAdelantoCampaign,
} from "./adelanto.js";
import {
  type CardanoConnectionEnv, type ChainProvider, createProvider, loadConnectionEnv, resolveNetwork,
  topupOnDevnet, waitForTx, waitUntil, walletFromMnemonic,
} from "./node.js";
import { chainTime, type SettingsDeployment } from "./settings.js";

const help = `Adelanto on Cardano (amounts in lovelace or credit units)

  demo [settle|cancel|web <deployment>]    Local Yaci only, ephemeral funded wallets
  wallet <platform|merchant|buyer> [ada]   Read a role address, optionally top it up on Yaci
  settings-init <settings.json> <fee-bps> <max-bonus-bps> [upgrade-delay-ms]
  prepare <settings.json> <campaign.json> [upgrade-delay-ms]
  open <campaign.json> <ISO-deadline> <target> <bonus-bps> <installments> <interval-sec> <first-delay-sec> [cap|-] [reserve]
  show <campaign.json> [payment-address]
  contribute <campaign.json> <principal>
  settle <campaign.json>
  cancel <campaign.json>
  deliver <campaign.json> <txhash#index>
  redeem <campaign.json> <credits>
  transfer <campaign.json> <address> <credits>
  list <campaign.json> <credits> <price>
  buy-offer <campaign.json> <txhash#index>
  withdraw-offer <campaign.json> <txhash#index>`;

const roles = ["platform", "merchant", "buyer"] as const;
type Role = typeof roles[number];
const delay = 60_000;
const reserve = 3_000_000n;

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

async function show(campaign: AdelantoCampaign, provider: ChainProvider, walletAddress?: string) {
  const [state, receipts, offers, at] = await Promise.all([
    campaign.readState(), campaign.readReceipts(), campaign.readOffers(), chainTime(provider),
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
      schedule: state ? creditSchedule(state.datum, datum, at) : null,
    })),
    offers: offers.map(({ datum, utxo }) => ({
      ref: formatOutputRef(utxo.input), ...datum,
      credits: utxo.output.amount.find((asset) => asset.unit === campaign.creditUnit)?.quantity,
    })),
    issuedBalance: walletAddress ? await campaign.readCreditBalance(walletAddress) : undefined,
  });
}

async function demo(connection: AdelantoConnection, provider: ChainProvider, mode: string, file?: string) {
  if (mode !== "settle" && mode !== "cancel" && mode !== "web") throw new Error("Expected demo settle, cancel or web");
  const webFile = mode === "web" ? present(file, "deployment path") : undefined;
  const replace = webFile !== undefined && existsSync(webFile);
  if (replace) {
    const existing = new AdelantoCampaign(connection, load<AdelantoDeployment>(webFile));
    if (await existing.readState()) {
      console.log(`Web campaign already registered at ${webFile}`);
      return;
    }
  }
  const wallets = [];
  for (const role of mode === "web" ? roles.slice(0, 2) : roles) {
    const wallet = await walletFromMnemonic(provider, 0, MeshWallet.brew() as string[]);
    const address = await wallet.getChangeAddress();
    if (!(await topupOnDevnet(provider, address, "10"))) throw new Error("The demo requires a local Yaci faucet");
    await topupOnDevnet(provider, address, "250");
    console.log(`${role} ${address}`);
    wallets.push(wallet);
  }
  const [platform, merchant, buyer] = wallets;
  const treasury = await platform.getChangeAddress();
  const payout = await merchant.getChangeAddress();
  const settings = await launchAdelantoSettings(connection, platform, {
    treasury, feeBps: 400n, maxBonusBps: 5000n, paused: false,
  }, delay);
  await submit(provider, "Campaign Settings", settings.built);
  const { built, campaign } = await prepareAdelantoCampaign(connection, settings.deployment, platform, merchant, delay);
  await submit(provider, "Registry and delegate registration", built);

  const deadline = await chainTime(provider) + (mode === "web" ? 86_400_000 : 30_000);
  const opening = await campaign.open(merchant, {
    payout, target: 100_000_000n, cap: null, bonusBps: 2500n,
    deadline, installments: 2, intervalMs: 15_000, firstDelayMs: 0, reserve,
  });
  await submit(provider, "Campaign approved and opened", opening, [merchant, platform]);
  if (webFile) {
    if (replace) {
      const temp = `${webFile}.${process.pid}.tmp`;
      save(temp, campaign.deployment);
      renameSync(temp, webFile);
    } else {
      save(webFile, campaign.deployment);
    }
    console.log(`Web campaign ready at ${webFile}`);
    return;
  }
  const buyerAddress = await buyer.getChangeAddress();
  await submit(provider, "Contribution", await campaign.contribute(buyer, 20_000_000n));
  if (mode === "cancel") {
    await submit(provider, "Atomic cancellation and refund", await campaign.cancel(platform));
  } else {
    console.log("Waiting for the on-chain deadline to settle below target.");
    await waitUntil(provider, deadline);
    await submit(provider, "Settlement", await campaign.settle(platform));
    const [receipt] = await campaign.readReceipts();
    await submit(provider, "Credit delivery", await campaign.deliver(platform, receipt.utxo.input));
    await submit(provider, "Credit redemption", await campaign.redeem(buyer, 5_000_000n), [buyer, merchant]);
  }
  await show(campaign, provider, buyerAddress);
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

  if (command === "demo") return demo(connection, provider, args[0] ?? "settle", args[1]);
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
  const campaign = new AdelantoCampaign(connection, load<AdelantoDeployment>(file));
  switch (command) {
    case "open": {
      const [merchant, platform] = await Promise.all([wallet("merchant"), wallet("platform")]);
      const terms = {
        payout: await merchant.getChangeAddress(),
        deadline: Date.parse(present(args[1], "ISO deadline")),
        target: integer(args[2], "target"),
        bonusBps: integer(args[3], "bonus bps"),
        installments: number(args[4], "installments"),
        intervalMs: number(args[5], "interval", 1000),
        firstDelayMs: number(args[6], "first delay", 1000),
        cap: args[7] && args[7] !== "-" ? integer(args[7], "cap") : null,
        reserve: args[8] ? integer(args[8], "reserve") : reserve,
      };
      const built = await campaign.open(merchant, terms);
      print({ approval: { txHash: built.txHash, terms, requiredKeys: built.signers.keyHashes } });
      return submit(provider, "Campaign approved and opened", built, [merchant, platform]);
    }
    case "show":
      return show(campaign, provider, args[1]);
    case "contribute":
      return submit(provider, "Contribution", await campaign.contribute(await wallet("buyer"), integer(args[1], "principal")));
    case "settle":
      return submit(provider, "Settlement", await campaign.settle(await wallet("platform")));
    case "cancel":
      return submit(provider, "Cancellation", await campaign.cancel(await wallet("platform")));
    case "deliver":
      return submit(provider, "Delivery", await campaign.deliver(await wallet("platform"), parseRef(args[1])));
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
