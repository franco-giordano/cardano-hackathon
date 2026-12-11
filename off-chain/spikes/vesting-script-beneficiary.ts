// SPIKE, throwaway. Validates the riskiest assumption of the Adelanto design on
// a local devnet: a contracts-library vesting whose beneficiary (and locker) is
// a SCRIPT credential, claimed by running that script as a withdraw-0.
//
//   just -f devnet/Justfile dev          # in another terminal
//   cd off-chain && npx tsx spikes/vesting-script-beneficiary.ts
//
// The approving script is a dummy that always says yes (it stands in for the
// future `campaign` validator's `withdraw` and `publish` handlers):
//
//   validator dummy_beneficiary {
//     withdraw(_redeemer: Data, _account: Credential, _self: Transaction) { True }
//     publish(_redeemer: Data, _certificate: Certificate, _self: Transaction) { True }
//     else(_) { fail }
//   }
//
// compiled with Aiken v1.1.24 / stdlib v4.0.0 (Plutus V3).

import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import {
  applyCborEncoding,
  type BuiltTx,
  MeshWallet,
  output,
  resolveScriptHash,
  TxBuilder,
  YaciProvider,
} from "@meshsdk/core";
import {
  claimParts,
  lockParts,
  registerWithdrawalScript,
  requiredRemainder,
  slotStart,
  type VestingDatum,
  vestingScriptAddress,
} from "@contracts-library/meshjs";

import { resolveNetwork, waitForTx, waitUntil } from "../src/node.js";
import { chainTime } from "../src/settings.js";

const DUMMY_COMPILED_CODE =
  "587601010029800aba2aba1aab9eaab9dab9a48888966002646465300130053754003300700398038012444b30013370e9002001c4c928980518049baa0048acc004cdc3a400c00713233224a26eb4c02c004c02cc030004c024dd5002459007200e18031803800980300098019baa0068a4d13656400401";
const DUMMY_HASH = "83be0ce3987a6fc5d8119a2ec00d651b2ed4ec90e6e64bb01694b2be";

const TOTAL = 100_000_000n; // 100 ADA vested
const VEST_MS = 90_000; // "12 months" squeezed into 90 s

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function step(message: string): void {
  console.log(`\n▶ ${message}`);
}

async function newWallet(provider: YaciProvider): Promise<{
  wallet: MeshWallet;
  address: string;
  words: string[];
}> {
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  return { wallet, address: await wallet.getChangeAddress(), words };
}

async function lovelaceAt(provider: YaciProvider, address: string): Promise<bigint> {
  const utxos = await provider.fetchAddressUTxOs(address);
  return utxos.reduce(
    (sum, u) =>
      sum + BigInt(u.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0"),
    0n,
  );
}

async function main(): Promise<void> {
  const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
  const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
  if (!indexerUrl) {
    throw new Error("No devnet: start one with `just -f devnet/Justfile dev`.");
  }
  // One provider object shared by wallet and builder (see ../Justfile).
  const provider = new YaciProvider(indexerUrl, adminUrl);

  const script = { code: applyCborEncoding(DUMMY_COMPILED_CODE), version: "V3" as const };
  const hash = resolveScriptHash(script.code, script.version);
  if (hash !== DUMMY_HASH) throw new Error(`dummy hash mismatch: ${hash}`);
  const campaign = { kind: "script", hash } as const;

  step("Wallets: a payer (the crank) and a payout address (the merchant)");
  const payer = await newWallet(provider);
  const merchant = await newWallet(provider);
  await provider.addressTopup(payer.address, "10"); // collateral
  await provider.addressTopup(payer.address, "10000");
  await provider.addressTopup(payer.address, "10000");
  for (let i = 0; (await provider.fetchAddressUTxOs(payer.address)).length < 3; i++) {
    if (i > 60) throw new Error("faucet funds never arrived");
    await wait(1000);
  }

  const network = await resolveNetwork(
    {
      network: "preview",
      networkId: 0,
      provider: { kind: "yaci", url: indexerUrl, adminUrl },
      mnemonic: payer.words,
    },
    provider,
  );
  const builder = new TxBuilder({ network, provider });
  const send = async (label: string, built: BuiltTx): Promise<string> => {
    await built.sign();
    await built.submit();
    await waitForTx(provider, built.txHash, payer.address);
    console.log(`  ${label}: ${built.txHash}`);
    return built.txHash;
  };

  step("1. Register the script's stake credential (runs its `publish` handler)");
  await send(
    "register",
    await builder.build([registerWithdrawalScript(script)], { payer: payer.wallet }),
  );

  step("2. Lock 100 ADA in the library vesting, beneficiary = locker = Script(dummy)");
  const start = slotStart(builder, await chainTime(provider));
  const datum: VestingDatum = {
    beneficiary: campaign,
    locker: campaign,
    vesting: [{ policyId: "", assetName: "", total: TOTAL }],
    startTime: start,
    endTime: start + VEST_MS,
    recoveryTime: start + VEST_MS + 60_000,
  };
  const lockTx = await send(
    "lock",
    await builder.build(lockParts({ datum, networkId: 0 }), { payer: payer.wallet }),
  );
  const vestingAddress = vestingScriptAddress(0);
  const findVesting = async (txHash: string) => {
    const utxo = (await provider.fetchUTxOs(txHash)).find(
      (u) => u.output.address === vestingAddress,
    );
    if (!utxo) throw new Error(`no vesting UTxO in ${txHash}`);
    return utxo;
  };

  step("3. Partial claim at ~1/3 of the schedule, authorized by withdraw-0");
  await waitUntil(provider, start + VEST_MS / 3);
  let vestingUtxo = await findVesting(lockTx);
  let validFrom = slotStart(builder, await chainTime(provider));
  const remainder = requiredRemainder(datum, validFrom)[0]?.total ?? 0n;
  const claimed = TOTAL - remainder;
  console.log(`  vested so far: ${claimed} lovelace; stays locked: ${remainder}`);
  const partialTx = await send(
    "claim",
    await builder.build(
      [
        claimParts({
          vestingUtxo,
          datum,
          validFrom,
          authorizer: { scriptCbor: script.code },
        }),
        // What "Liberar" will do: the claimed amount goes to the merchant's
        // payout address, not to whoever cranked the transaction.
        output({ address: merchant.address, value: { lovelace: claimed } }),
      ],
      { payer: payer.wallet },
    ),
  );
  const afterPartial = await lovelaceAt(provider, merchant.address);
  console.log(`  merchant payout now holds: ${afterPartial} lovelace`);
  if (afterPartial !== claimed) throw new Error("payout does not match the claim");

  step("4. Final claim after endTime: everything left, no continuing output");
  await waitUntil(provider, datum.endTime + 2000);
  vestingUtxo = await findVesting(partialTx);
  validFrom = slotStart(builder, await chainTime(provider));
  if (requiredRemainder(datum, validFrom).length > 0) {
    throw new Error("expected the schedule to be fully vested");
  }
  await send(
    "claim",
    await builder.build(
      [
        claimParts({
          vestingUtxo,
          datum,
          validFrom,
          authorizer: { scriptCbor: script.code },
        }),
        output({ address: merchant.address, value: { lovelace: remainder } }),
      ],
      { payer: payer.wallet },
    ),
  );
  const total = await lovelaceAt(provider, merchant.address);
  console.log(`  merchant payout now holds: ${total} lovelace`);
  if (total !== TOTAL) throw new Error("merchant did not end up with the full amount");

  step("5. Negative check: the same claim without the withdraw-0 must not build");
  // Nothing is left to claim, so lock a second vesting and try to take it with
  // a key signature only.
  const start2 = slotStart(builder, await chainTime(provider));
  const datum2: VestingDatum = {
    ...datum,
    startTime: start2,
    endTime: start2 + 10_000,
    recoveryTime: start2 + 20_000,
  };
  const lock2 = await send(
    "lock",
    await builder.build(lockParts({ datum: datum2, networkId: 0 }), {
      payer: payer.wallet,
    }),
  );
  await waitUntil(provider, datum2.endTime + 2000);
  const vesting2 = await findVesting(lock2);
  const validFrom2 = slotStart(builder, await chainTime(provider));
  try {
    await builder.build(
      claimParts({
        vestingUtxo: vesting2,
        datum: datum2,
        validFrom: validFrom2,
        authorizer: { manual: true }, // wire no withdrawal at all
      }),
      { payer: payer.wallet },
    );
    throw new Error("UNEXPECTED: claimed a script-beneficiary vesting with no withdraw-0");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.startsWith("UNEXPECTED")) throw err;
    console.log(`  rejected, as it should be: ${message.split("\n")[0]?.slice(0, 160)}`);
  }

  console.log("\n✓ Design validated: script beneficiary + withdraw-0 works on devnet.");
}

main().catch((err) => {
  console.error("\n✗ Spike failed:");
  console.error(err);
  process.exit(1);
});
