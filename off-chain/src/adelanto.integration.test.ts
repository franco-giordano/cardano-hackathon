import { config as loadDotenv } from "dotenv";
import { type BuiltTx, MeshWallet, YaciProvider } from "@meshsdk/core";
import { expect, it } from "vitest";

import { launchAdelantoSettings, paymentKey, prepareAdelantoCampaign } from "./adelanto.js";
import { hasBundledBlueprint } from "./blueprint.js";
import { createProvider, resolveNetwork, waitForTx, waitUntil } from "./node.js";
import { chainTime, isLogicRegistered } from "./settings.js";

loadDotenv({ path: "../.env" });
const url = process.env.INDEXER_URL?.trim();
const required = Boolean(process.env.CARDANO_INIT_REQUIRE_DEVNET?.trim());
const live = required || Boolean(url && hasBundledBlueprint());

it.runIf(live)("settles, activates coupons, claims, sells, redeems and refunds Adelanto campaigns on Yaci", async () => {
  if (!hasBundledBlueprint()) throw new Error("Build the on-chain blueprint before running the Adelanto integration test");
  if (!url) throw new Error("The Adelanto integration test needs the Yaci indexer in INDEXER_URL");
  const adminUrl = process.env.YACI_ADMIN_URL?.trim();
  if (!adminUrl) throw new Error("The Adelanto integration test needs the Yaci faucet in YACI_ADMIN_URL");
  const provider = createProvider({ kind: "yaci", url, adminUrl });
  if (!(provider instanceof YaciProvider)) throw new Error("Expected the local provider");
  const createWallet = async () => {
    const wallet = new MeshWallet({
      networkId: 0, fetcher: provider, submitter: provider,
      key: { type: "mnemonic", words: MeshWallet.brew() as string[] },
    });
    await wallet.init();
    const address = await wallet.getChangeAddress();
    await provider.addressTopup(address, "10");
    await provider.addressTopup(address, "500");
    return { wallet, address, key: paymentKey(address) };
  };
  // Serialize faucet transactions against its shared funds.
  const platform = await createWallet();
  const merchant = await createWallet();
  const buyer = await createWallet();
  const secondBuyer = await createWallet();
  // The original address still controls the receipt after the wallet starts
  // using another payment address for change and transaction fees.
  const rotatedWallet = {
    getChangeAddress: async () => secondBuyer.address,
    getUsedAddresses: async () => [buyer.address, secondBuyer.address],
    getUtxos: () => secondBuyer.wallet.getUtxos(),
  };
  const network = await resolveNetwork({
    network: "preview", networkId: 0,
    provider: { kind: "yaci", url, adminUrl },
  }, provider);
  const connection = { provider, network };

  async function submit(built: BuiltTx, signers?: MeshWallet[]): Promise<void> {
    await built.sign(signers ? { signers } : undefined);
    await built.submit();
    await waitForTx(provider, built.txHash);
  }

  const settings = await launchAdelantoSettings(connection, platform.wallet, {
    feeBps: 400n, maxBonusBps: 5000n, paused: false, treasury: platform.address,
  }, 60_000);
  await submit(settings.built);

  async function open(vestingDurationMs: number, closesIn: number, reserve = 3_000_000n) {
    const { built, campaign } = await prepareAdelantoCampaign(
      connection, settings.deployment, platform.wallet, merchant.wallet, 60_000,
    );
    await submit(built);
    const deadline = await chainTime(provider) + closesIn;
    const opening = await campaign.open(merchant.wallet, {
      payout: merchant.address, target: 100_000_000n, cap: null, deadline,
      bonusBps: 2500n, vestingDurationMs, vestingDelayMs: 5_000, reserve,
    });
    await opening.sign({ signers: merchant.wallet });
    expect(opening.missing.map((k) => k.keyHash)).toEqual([platform.key]);
    expect(opening.signedTx).toBeUndefined();
    await submit(opening, [platform.wallet]);
    return { campaign, deadline };
  }

  const { campaign, deadline } = await open(60_000, 65_000);
  expect(await isLogicRegistered(provider, campaign.logicHash, 0)).toBe(true);
  await submit(await campaign.contribute(buyer.wallet, 20_000_000n));
  await submit(await campaign.contribute(secondBuyer.wallet, 4_000_000n));
  expect(await campaign.readCreditBalance(buyer.address)).toBe(0n);
  expect((await campaign.readState())?.datum.escrow).toBe(24_000_000n);
  expect((await campaign.readReceipts()).find(({ datum }) => datum.buyer === buyer.key)?.datum).toEqual({
    buyer: buyer.key, principal: 20_000_000n,
  });
  await expect(campaign.settle(platform.wallet)).rejects.toThrow("deadline");
  await waitUntil(provider, deadline);
  const { built: settlement, topUp } = await campaign.prepareSettlement(platform.wallet);
  await submit(settlement);
  const settlementUtxos = await provider.fetchUTxOs(settlement.txHash);
  expect(settlementUtxos).toEqual(expect.arrayContaining([
    expect.objectContaining({ output: expect.objectContaining({
      address: merchant.address, amount: [expect.objectContaining({ unit: "lovelace", quantity: "23040000" })],
    }) }),
  ]));
  const treasury = settlementUtxos.find(({ output }) =>
    output.address === platform.address && output.plutusData !== undefined);
  const commission = BigInt(treasury!.output.amount.find(({ unit }) => unit === "lovelace")!.quantity);
  expect(topUp).toBe(commission - 960_000n);
  expect(topUp).toBeGreaterThan(0n);
  const state = (await campaign.readState())!.datum;
  if (state.status.kind !== "settled") throw new Error("Expected a settled campaign");
  const receiptsToActivate = await campaign.readReceipts();
  const receipt = receiptsToActivate.find(({ datum }) => datum.buyer === buyer.key)!;
  const fullReceipt = receiptsToActivate.find(({ datum }) => datum.buyer === secondBuyer.key)!;
  expect(await campaign.readVestings()).toHaveLength(0);
  expect(await campaign.readCreditBalance(buyer.address)).toBe(0n);
  await expect(campaign.activate(platform.wallet, receipt.utxo.input)).rejects.toThrow("buyer wallet");
  const start = state.status.at + 5_000;
  await waitUntil(provider, start + 12_000);
  await submit(await campaign.activate(rotatedWallet, receipt.utxo.input), [buyer.wallet, secondBuyer.wallet]);
  expect(await campaign.readReceipts()).toHaveLength(1);
  const [lock] = await campaign.readVestings();
  const activated = await campaign.readCreditBalance(buyer.address);
  expect(activated).toBeGreaterThan(0n);
  expect(lock.remaining).toBe(25_000_000n - activated);
  expect(lock.datum.vesting[0].total).toBe(25_000_000n);
  expect(lock.datum.beneficiary).toEqual({ kind: "key", hash: buyer.key });
  expect(lock.datum.startTime).toBe(start);
  expect(lock.datum.endTime - lock.datum.startTime).toBe(60_000);
  await expect(campaign.claim(platform.wallet, lock.utxo.input)).rejects.toThrow("beneficiary wallet");
  await waitUntil(provider, start + 30_000);
  await submit(await campaign.claim(rotatedWallet, lock.utxo.input), [buyer.wallet, secondBuyer.wallet]);
  const [remaining] = await campaign.readVestings();
  const paidToChange = await campaign.readCreditBalance(secondBuyer.address);
  expect(paidToChange).toBeGreaterThan(0n);
  const claimed = await campaign.readCreditBalance(buyer.address) + paidToChange;
  expect(claimed).toBeGreaterThan(activated);
  expect(remaining.remaining).toBe(25_000_000n - claimed);
  await expect(campaign.claim(buyer.wallet, lock.utxo.input)).rejects.toThrow("current reference");
  await waitUntil(provider, lock.datum.endTime);
  await submit(await campaign.claim(buyer.wallet, remaining.utxo.input));
  await submit(await campaign.transfer(secondBuyer.wallet, buyer.address, paidToChange));
  expect(await campaign.readVestings()).toHaveLength(0);
  expect(await campaign.readCreditBalance(buyer.address)).toBe(25_000_000n);
  const fullActivation = await campaign.activate(secondBuyer.wallet, fullReceipt.utxo.input);
  await submit(fullActivation);
  expect(await campaign.readReceipts()).toHaveLength(0);
  expect(await campaign.readVestings()).toHaveLength(0);
  expect(await campaign.readCreditBalance(secondBuyer.address)).toBe(5_000_000n);
  expect(await provider.fetchUTxOs(fullActivation.txHash)).toEqual(expect.arrayContaining([
    expect.objectContaining({ output: expect.objectContaining({
      address: secondBuyer.address, amount: expect.arrayContaining([
        expect.objectContaining({ unit: "lovelace", quantity: "3000000" }),
        expect.objectContaining({ unit: campaign.creditUnit, quantity: "5000000" }),
      ]),
    }) }),
  ]));
  await submit(await campaign.transfer(buyer.wallet, secondBuyer.address, 1_000_000n));
  await submit(await campaign.list(buyer.wallet, 3_000_000n, 2_000_000n));
  const [{ utxo: offer }] = await campaign.readOffers();
  await submit(await campaign.buyOffer(secondBuyer.wallet, offer.input));
  await submit(await campaign.list(buyer.wallet, 2_000_000n, 1_000_000n));
  const [{ utxo: toWithdraw }] = await campaign.readOffers();
  await submit(await campaign.withdrawOffer(buyer.wallet, toWithdraw.input));
  const redemption = await campaign.redeem(secondBuyer.wallet, 4_000_000n);
  await redemption.sign({ signers: secondBuyer.wallet });
  expect(redemption.missing.map((k) => k.keyHash)).toEqual([merchant.key]);
  await submit(redemption, [merchant.wallet]);
  expect(await campaign.readOffers()).toHaveLength(0);
  expect(await campaign.readCreditBalance(secondBuyer.address)).toBe(5_000_000n);

  const combined = {
    ...rotatedWallet,
    getUtxos: async () => (await Promise.all([buyer.wallet.getUtxos(), secondBuyer.wallet.getUtxos()])).flat(),
  };
  const aggregate = await campaign.redeem(combined, 22_000_000n);
  await aggregate.sign({ signers: [buyer.wallet, secondBuyer.wallet] });
  expect(aggregate.missing.map((k) => k.keyHash)).toEqual([merchant.key]);
  await submit(aggregate, [merchant.wallet]);
  expect(await campaign.readCreditBalance(buyer.address) + await campaign.readCreditBalance(secondBuyer.address)).toBe(4_000_000n);
  const holderAddresses = new Set([
    buyer.address, secondBuyer.address, campaign.creditAddress(buyer.key), campaign.creditAddress(secondBuyer.key),
  ]);
  const holders = await campaign.readCreditHolders();
  expect(holders.filter(({ address }) => holderAddresses.has(address))
    .reduce((total, { quantity }) => total + BigInt(quantity), 0n)).toBe(4_000_000n);

  // A separate ADA-only UTxO keeps the repeated spends funded while the
  // builder reserves collateral from the wallets used in the prior flow.
  await provider.addressTopup(buyer.address, "100");
  await provider.addressTopup(secondBuyer.address, "100");
  const { campaign: cancelled } = await open(15_000, 150_000, 1n);
  const openingState = (await cancelled.readState())!;
  const ada = (utxo: typeof openingState.utxo) => BigInt(utxo.output.amount.find(({ unit }) => unit === "lovelace")!.quantity);
  expect(ada(openingState.utxo)).toBeGreaterThan(1n);
  const contributions = Array.from({ length: 10 }, (_, index) => ({
    holder: index % 2 === 0 ? buyer : secondBuyer,
    principal: BigInt(7 + index) * 1_000_000n,
  }));
  for (const { holder, principal } of contributions) {
    await submit(await cancelled.contribute(holder.wallet, principal));
  }
  await submit(await cancelled.cancel(platform.wallet));
  const cancelledState = (await cancelled.readState())!.datum;
  expect(cancelledState.status.kind).toBe("cancelled");
  expect(cancelledState.receipts).toBe(contributions.length);

  const receipts = await cancelled.readReceipts();
  expect(receipts).toHaveLength(contributions.length);
  let escrow = contributions.reduce((sum, { principal }) => sum + principal, 0n);
  expect(cancelledState.escrow).toBe(escrow);
  for (const [index, receipt] of receipts.entries()) {
    const { buyer, principal } = receipt.datum;
    expect(ada(receipt.utxo)).toBeGreaterThan(1n);
    const refund = await cancelled.refund(platform.wallet, receipt.utxo.input);
    await submit(refund);
    expect(await provider.fetchUTxOs(refund.txHash)).toEqual(expect.arrayContaining([
      expect.objectContaining({ output: expect.objectContaining({
        address: cancelled.creditAddress(buyer),
        amount: [expect.objectContaining({ unit: "lovelace", quantity: String(principal + ada(receipt.utxo)) })],
      }) }),
    ]));
    escrow -= principal;
    expect((await cancelled.readState())!.datum).toMatchObject({
      escrow, receipts: receipts.length - index - 1,
    });
  }
  expect(await cancelled.readReceipts()).toHaveLength(0);
  expect(ada((await cancelled.readState())!.utxo)).toBeGreaterThan(ada(openingState.utxo));
}, 420_000);
