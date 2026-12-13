import {
  claimParts, delegateInvocationParts, launchParts, outputRefToData, readRegistry, registryApplyParts, registryProposeParts, registryToData,
  settingsScript, settingsScriptAddress, slotStart, vestedQuantity, type VestingDatum,
  vestingDatumToData, vestingScriptAddress,
} from "@contracts-library/meshjs";
import {
  applyParamsToScript, type BuiltTx, certificate, type Data, deserializeAddress, guard, type IFetcher,
  type ISubmitter, mConStr0, mConStr1, minCoin, mint, type NetworkInput, networkConfig, output, type PartEntry, type PayerSnapshot,
  type PlutusScript, pubKeyAddress, referenceInput, resolveScriptHash, serializeAddressObj, spend,
  toMeshUtxo, TxBuilder, type TxInput, type TxWallet, type UTxO, validity,
} from "@meshsdk/core";

import {
  type CampaignOffer, type CampaignReceipt, type CampaignSettings, type CampaignState,
  type CampaignTerms, creditFaceValue, creditToken, decodeCampaignSettings, decodeCreditVesting, decodeOffer,
  decodeReceipt, decodeRegistryProposal, decodeState, offerData, paymentTag, receiptData,
  receiptToken, settingsData, spendAction, stateData, stateToken,
} from "./adelanto-data.js";
import { bundledBlueprint, findValidator, LANGUAGE_VERSION } from "./blueprint.js";
import { BPS, merchantPayout, protocolFee } from "./math.js";
import {
  chainTime, findSettingsUtxo, isLogicRegistered, type SettingsDeployment, settingsParams, type SettingsRef, settingsRefFor,
  settingsScriptFor,
} from "./settings.js";

type AdelantoProvider = IFetcher & ISubmitter;
type AddressAwareWallet = TxWallet & { getUsedAddresses?(): Promise<readonly string[]> };

export type AdelantoConnection = { provider: AdelantoProvider; network: NetworkInput };
export type AdelantoDeployment = {
  campaignSettings: SettingsDeployment;
  registry: SettingsDeployment;
  merchantSeed: TxInput;
};

export type OpeningTerms = Omit<CampaignTerms, "merchant" | "treasury" | "feeBps">;
type ChainOutput<T> = { utxo: UTxO; datum: T };
type CreditVesting = ChainOutput<VestingDatum> & { remaining: bigint; claimable: bigint };
const validityMs = 180_000;
const settingsDeposit = 3_000_000n;

export function paymentKey(address: string): string {
  const key = deserializeAddress(address).pubKeyHash;
  if (!key) throw new Error("Expected an address with a payment key");
  return key;
}

function lovelace(utxo: UTxO, unit = "lovelace"): bigint {
  return BigInt(utxo.output.amount.find((asset) => asset.unit === unit)?.quantity ?? 0);
}

async function paymentAddresses(wallet: AddressAwareWallet, payer: PayerSnapshot) {
  const used = await wallet.getUsedAddresses?.() ?? [];
  const addresses = [payer.changeAddress, ...used, ...payer.utxos.map((utxo) => toMeshUtxo(utxo).output.address)];
  return new Map(addresses.reverse().map(address => [paymentKey(address), address]));
}

function sameRef(a: TxInput, b: TxInput): boolean {
  return a.txHash === b.txHash && a.outputIndex === b.outputIndex;
}

export function formatOutputRef(ref: TxInput): string {
  return `${ref.txHash}#${ref.outputIndex}`;
}

async function walletSeed(builder: TxBuilder, wallet: TxWallet): Promise<UTxO> {
  const { utxos } = await builder.readPayer(wallet);
  const ada = utxos.map(toMeshUtxo).filter((u) => u.output.amount.length === 1);
  const seed = ada.reduce<UTxO | undefined>(
    (largest, u) => !largest || lovelace(u) > lovelace(largest) ? u : largest,
    undefined,
  );
  if (!seed) throw new Error("The wallet needs a funded ADA-only output");
  return seed;
}

function settingsReference(script: PlutusScript, deployment: SettingsDeployment, networkId: number): SettingsRef {
  return {
    policyId: resolveScriptHash(script.code, script.version),
    tokenName: settingsParams(deployment).settingsTokenName,
    address: settingsScriptAddress(script, networkId),
  };
}

function campaignValidator(title: string, params: Data[]): PlutusScript {
  if (!bundledBlueprint) {
    throw new Error("Build the on-chain blueprint and rebuild off-chain before using Adelanto");
  }
  const compiled = findValidator(bundledBlueprint, title);
  return { code: applyParamsToScript(compiled, params, "Mesh"), version: LANGUAGE_VERSION };
}

async function settingsOutput(provider: AdelantoProvider, ref: SettingsRef): Promise<UTxO> {
  const utxo = await findSettingsUtxo(provider, ref);
  if (!utxo) throw new Error(`Settings output not found for ${ref.policyId}`);
  return utxo;
}

/** Create the platform-controlled Settings used by campaigns. */
export async function launchAdelantoSettings(
  connection: AdelantoConnection,
  platformWallet: TxWallet,
  settings: Omit<CampaignSettings, "platform">,
  applyDelay: number,
): Promise<{ built: BuiltTx; deployment: SettingsDeployment }> {
  if (
    settings.feeBps < 0n || settings.feeBps >= BPS || settings.maxBonusBps < 0n ||
    !Number.isSafeInteger(applyDelay) || applyDelay <= 0
  ) throw new Error("Invalid campaign Settings or apply delay");
  const builder = new TxBuilder(connection);
  const seed = await walletSeed(builder, platformWallet);
  const platform = paymentKey(seed.output.address);
  const deployment = { seedUtxo: seed.input, authKeyHash: platform, applyDelay };
  const parts = launchParts({
    script: settingsScriptFor(deployment),
    seedUtxo: seed,
    datum: { current: settingsData({ ...settings, platform }), next: null, nextApply: null },
    applyAuth: { kind: "key", hash: platform },
    minUtxoLovelace: settingsDeposit,
    networkId: builder.network.networkId === 1 ? 1 : 0,
  });
  return { built: await builder.build(parts, { payer: platformWallet }), deployment };
}

/** Bootstrap the campaign registry with its first delegate and register the reward credential. */
export async function prepareAdelantoCampaign(
  connection: AdelantoConnection,
  campaignSettings: SettingsDeployment,
  platformWallet: TxWallet,
  merchantWallet: TxWallet,
  applyDelay: number,
): Promise<{ built: BuiltTx; campaign: AdelantoCampaign }> {
  if (!Number.isSafeInteger(applyDelay) || applyDelay <= 0) throw new Error("Registry delay must be positive");
  const builder = new TxBuilder(connection);
  const [registrySeed, merchantSeed] = await Promise.all([
    walletSeed(builder, platformWallet), walletSeed(builder, merchantWallet),
  ]);
  const platform = paymentKey(registrySeed.output.address);
  const merchant = paymentKey(merchantSeed.output.address);
  const cfg = decodeCampaignSettings(
    await settingsOutput(connection.provider, settingsRefFor(campaignSettings, builder.network.networkId)),
    builder.network.networkId,
  );
  if (platform !== cfg.platform) throw new Error("The registry must be prepared by the platform wallet");
  if (platform === merchant) throw new Error("The platform and merchant must use distinct payment keys");

  const registry = { seedUtxo: registrySeed.input, authKeyHash: platform, applyDelay };
  const campaign = new AdelantoCampaign(connection, {
    campaignSettings, registry, merchantSeed: merchantSeed.input,
  });
  const parts: PartEntry[] = launchParts({
    script: settingsScript(settingsParams(registry)),
    seedUtxo: registrySeed,
    datum: {
      current: registryToData(new Map([[campaign.policyId, campaign.logicHash]])),
      next: null, nextApply: null,
    },
    applyAuth: { kind: "key", hash: platform },
    minUtxoLovelace: settingsDeposit,
    networkId: builder.network.networkId === 1 ? 1 : 0,
  });
  // The current delegate only implements withdraw. Conway certificate 0
  // registers it without invoking a publish handler.
  parts.push(certificate.legacyStakeRegistration({ stake: { type: "SCRIPT", value: campaign.logicHash } }));
  return { built: await builder.build(parts, { payer: platformWallet }), campaign };
}

/** MeshJS builders for the registered Adelanto logic. All builds return unsigned transactions. */
export class AdelantoCampaign {
  readonly policyId: string;
  readonly logicHash: string;
  readonly address: string;
  readonly creditUnit: string;
  readonly registry: SettingsRef;
  readonly settings: SettingsRef;

  private readonly builder: TxBuilder;
  private readonly provider: AdelantoProvider;
  private readonly script: PlutusScript;
  private readonly logic: PlutusScript;
  private readonly networkId: number;
  private readonly stateUnit: string;
  private readonly receiptUnit: string;

  constructor(connection: AdelantoConnection, readonly deployment: AdelantoDeployment) {
    this.builder = new TxBuilder(connection);
    this.provider = connection.provider;
    this.networkId = networkConfig(connection.network).networkId;
    this.settings = settingsRefFor(deployment.campaignSettings, this.networkId);
    const registry = settingsScript(settingsParams(deployment.registry));
    this.registry = settingsReference(registry, deployment.registry, this.networkId);
    const registryParams = [this.registry.policyId, this.registry.tokenName];
    this.script = campaignValidator("campaign.campaign.spend", registryParams);
    const mintScript = campaignValidator("campaign.campaign.mint", registryParams);
    this.policyId = resolveScriptHash(this.script.code, this.script.version);
    if (this.policyId !== resolveScriptHash(mintScript.code, mintScript.version)) {
      throw new Error("Adelanto mint and spend entries must share the stable policy");
    }
    this.logic = campaignValidator("campaign.campaign_logic.withdraw", [
      outputRefToData(deployment.merchantSeed), this.settings.policyId, this.settings.tokenName,
      ...registryParams,
    ]);
    this.logicHash = resolveScriptHash(this.logic.code, this.logic.version);
    this.address = this.builder.scriptAddress(this.script);
    this.stateUnit = this.policyId + stateToken;
    this.receiptUnit = this.policyId + receiptToken;
    this.creditUnit = this.policyId + creditToken;
  }

  creditAddress(keyHash: string): string {
    return serializeAddressObj(pubKeyAddress(keyHash), this.networkId);
  }

  async readUpgrade() {
    const { active, proposal } = await this.upgradeRegistry();
    return { policyId: this.policyId, active, compiled: this.logicHash, proposal };
  }

  async proposeUpgrade(wallet: TxWallet): Promise<BuiltTx> {
    const [{ utxo, active, proposal }, now, current] = await Promise.all([
      this.upgradeRegistry(), this.now(), this.readState(),
    ]);
    if (!current) throw new Error("Campaign state not found");
    if (active === this.logicHash) throw new Error("The compiled logic is already active");
    if (proposal) throw new Error("The registry already has a pending proposal");
    const params = settingsParams(this.deployment.registry);
    const registered = await isLogicRegistered(this.provider, this.logicHash, this.networkId);
    return this.builder.build([
      registered ? [] : certificate.legacyStakeRegistration({ stake: { type: "SCRIPT", value: this.logicHash } }),
      ...registryProposeParts({
        script: settingsScript(params),
        settingsUtxo: utxo,
        datum: { current: registryToData(new Map([[this.policyId, active]])), next: null, nextApply: null },
        registry: new Map([[this.policyId, this.logicHash]]),
        validFrom: now,
        proposeAuth: params.proposeAuth,
        applyDelay: params.applyDelay,
        ttlMs: 90_000,
      }),
    ], { payer: wallet });
  }

  async applyUpgrade(wallet: TxWallet): Promise<BuiltTx> {
    const [{ utxo, active, proposal }, now] = await Promise.all([this.upgradeRegistry(), this.now()]);
    if (proposal?.logicHash !== this.logicHash) throw new Error("The registry has no proposal for the compiled logic");
    if (now < proposal.applyAt) {
      throw new Error(`The proposal can be applied from ${new Date(proposal.applyAt).toISOString()}, once the chain reaches that time`);
    }
    const params = settingsParams(this.deployment.registry);
    return this.builder.build(registryApplyParts({
      script: settingsScript(params),
      settingsUtxo: utxo,
      datum: {
        current: registryToData(new Map([[this.policyId, active]])),
        next: registryToData(new Map([[this.policyId, proposal.logicHash]])),
        nextApply: proposal.applyAt,
      },
      validFrom: now,
      applyAuth: params.applyAuth,
    }), { payer: wallet });
  }

  async readSettings(): Promise<CampaignSettings> {
    return decodeCampaignSettings(await settingsOutput(this.provider, this.settings), this.networkId);
  }

  async readState(): Promise<ChainOutput<CampaignState> | null> {
    const [utxo] = await this.provider.fetchAddressUTxOs(this.address, this.stateUnit);
    return utxo ? { utxo, datum: decodeState(utxo, this.networkId) } : null;
  }

  async readReceipts(): Promise<ChainOutput<CampaignReceipt>[]> {
    const utxos = await this.provider.fetchAddressUTxOs(this.address, this.receiptUnit);
    return utxos.map((utxo) => ({ utxo, datum: decodeReceipt(utxo) }));
  }

  async readVestings(at?: number): Promise<CreditVesting[]> {
    const address = vestingScriptAddress(this.networkId);
    const [utxos, now] = await Promise.all([
      this.provider.fetchAddressUTxOs(address, this.creditUnit), at ?? this.now(),
    ]);
    const vestings: CreditVesting[] = [];
    for (const utxo of utxos) {
      const remaining = lovelace(utxo, this.creditUnit);
      if (utxo.output.address !== address || utxo.output.amount.length !== 2 || remaining <= 0n) continue;
      try {
        const datum = decodeCreditVesting(utxo, this.policyId);
        const { total } = datum.vesting[0];
        if (remaining > total) continue;
        const available = remaining - (total - vestedQuantity(total, datum.startTime, datum.endTime, now));
        vestings.push({ utxo, datum, remaining, claimable: available > 0n ? available : 0n });
      } catch {
        // The shared vesting address can contain unrelated outputs.
      }
    }
    return vestings;
  }

  async readOffers(): Promise<ChainOutput<CampaignOffer>[]> {
    const utxos = await this.provider.fetchAddressUTxOs(this.address, this.creditUnit);
    const offers: ChainOutput<CampaignOffer>[] = [];
    for (const utxo of utxos) {
      if (utxo.output.amount.length !== 2 || lovelace(utxo, this.creditUnit) <= 0n) continue;
      try {
        const datum = decodeOffer(utxo);
        if (datum.price > 0n) offers.push({ utxo, datum });
      } catch {
        // Anyone may send credits to this address with a different datum.
      }
    }
    return offers;
  }

  async readCreditHolders(): Promise<{ address: string; quantity: string }[]> {
    return this.provider.fetchAssetAddresses(this.creditUnit);
  }

  async readCreditBalance(address: string): Promise<bigint> {
    const addresses = new Set([address, this.creditAddress(paymentKey(address))]);
    const funds = await Promise.all(
      [...addresses].map((addr) => this.provider.fetchAddressUTxOs(addr, this.creditUnit)),
    );
    return funds.flat().reduce((sum, utxo) => sum + lovelace(utxo, this.creditUnit), 0n);
  }

  async open(merchantWallet: TxWallet, terms: OpeningTerms, signingWindowMs = validityMs): Promise<BuiltTx> {
    if (!Number.isSafeInteger(signingWindowMs) || signingWindowMs <= 0) throw new Error("Invalid opening signing window");
    const [settingsUtxo, now, payer] = await Promise.all([
      settingsOutput(this.provider, this.settings), this.now(), this.builder.readPayer(merchantWallet),
    ]);
    const seed = payer.utxos.map(toMeshUtxo).find((u) => sameRef(u.input, this.deployment.merchantSeed));
    if (!seed) throw new Error("The prepared merchant seed is unavailable in the merchant wallet");
    const settings = decodeCampaignSettings(settingsUtxo, this.networkId);
    if (
      settings.paused || terms.target <= 0n || (terms.cap !== null && terms.cap <= 0n) ||
      !Number.isSafeInteger(terms.deadline) || terms.deadline <= now ||
      !Number.isSafeInteger(terms.vestingDelayMs) || terms.vestingDelayMs < 0 ||
      !Number.isSafeInteger(terms.vestingDurationMs) || terms.vestingDurationMs <= 0 ||
      !Number.isSafeInteger(terms.deadline + terms.vestingDelayMs + terms.vestingDurationMs + 1) ||
      terms.reserve <= 0n || terms.bonusBps < 0n || terms.bonusBps > settings.maxBonusBps
    ) throw new Error("Campaign terms do not satisfy the current Settings or opening rules");

    const merchant = paymentKey(seed.output.address);
    const state: CampaignState = {
      terms: { ...terms, merchant, treasury: settings.treasury, feeBps: settings.feeBps },
      status: { kind: "fundraising" }, raised: 0n, escrow: 0n, receipts: 0,
    };
    return this.build(merchantWallet, [
      spend.pubKey({ utxo: seed }),
      guard.pubKey({ keyHash: merchant }),
      guard.pubKey({ keyHash: settings.platform }),
      referenceInput({ utxo: settingsUtxo }),
      validity({ from: now, until: Math.min(terms.deadline, now + signingWindowMs) }),
      this.mint(mConStr0([]), { [stateToken]: 1n }),
      await this.stateOutput(state),
    ]);
  }

  async contribute(wallet: TxWallet, principal: bigint): Promise<BuiltTx> {
    const [current, settings, now, payer] = await Promise.all([
      this.current(), settingsOutput(this.provider, this.settings), this.now(), this.builder.readPayer(wallet),
    ]);
    const { datum, utxo } = current;
    const buyer = paymentKey(payer.changeAddress);
    const raised = datum.raised + principal;
    if (
      principal <= 0n || datum.status.kind !== "fundraising" || now >= datum.terms.deadline ||
      (datum.terms.cap !== null && raised > datum.terms.cap)
    ) throw new Error("Campaign cannot accept this contribution");
    if (decodeCampaignSettings(settings, this.networkId).paused) throw new Error("Contributions are paused");
    return this.build(wallet, [
      this.spend(utxo, spendAction.contribute(buyer, principal)),
      guard.pubKey({ keyHash: buyer }),
      referenceInput({ utxo: settings }),
      validity({ from: now, until: Math.min(datum.terms.deadline, now + validityMs) }),
      this.mint(mConStr1([]), { [receiptToken]: 1n }),
      await this.receiptOutput({ buyer, principal }, datum.terms.reserve),
      await this.stateOutput({ ...datum, raised, escrow: datum.escrow + principal, receipts: datum.receipts + 1 }, lovelace(utxo) - datum.escrow),
    ]);
  }

  async settle(wallet: TxWallet): Promise<BuiltTx> {
    return (await this.prepareSettlement(wallet)).built;
  }

  async prepareSettlement(wallet: TxWallet) {
    const [{ datum, utxo }, now] = await Promise.all([this.current(), this.now()]);
    if (datum.status.kind !== "fundraising" || now < datum.terms.deadline) {
      throw new Error("Settlement requires a fundraising campaign at or after its deadline");
    }
    const { terms, escrow } = datum;
    if (!Number.isSafeInteger(now + terms.vestingDelayMs + terms.vestingDurationMs + 1)) {
      throw new Error("Vesting schedule is out of range");
    }
    const built = await this.build(wallet, [
      this.spend(utxo, spendAction.settle),
      validity({ from: now, until: now + validityMs }),
      await this.payAda(utxo, "commission", terms.treasury, protocolFee(escrow, terms.feeBps)),
      await this.payAda(utxo, "merchantProceeds", terms.payout, merchantPayout(escrow, terms.feeBps)),
      await this.stateOutput({ ...datum, status: { kind: "settled", at: now }, escrow: 0n, receipts: 0 }, lovelace(utxo) - escrow),
    ]);
    const committed = built.outputs
      .filter(({ label }) => label === "campaign" || label === "commission" || label === "merchantProceeds")
      .reduce((sum, out) => sum + lovelace(toMeshUtxo(out)), 0n);
    return { built, topUp: committed - lovelace(utxo) };
  }

  async activate(wallet: AddressAwareWallet, ref: TxInput): Promise<BuiltTx> {
    const [{ datum, utxo }, receipt, now, payer, { params }] = await Promise.all([
      this.current(), this.receipt(ref), this.now(), this.builder.readPayer(wallet), this.builder.chain(),
    ]);
    if (datum.status.kind !== "settled") throw new Error("Coupons can only be activated after settlement");
    const buyer = receipt.datum.buyer;
    const buyerAddress = (await paymentAddresses(wallet, payer)).get(buyer);
    if (!buyerAddress) throw new Error("Activation requires the buyer wallet");
    const { terms } = datum;
    const startTime = datum.status.at + terms.vestingDelayMs;
    const endTime = startTime + terms.vestingDurationMs;
    const recoveryTime = endTime + 1;
    if (!Number.isSafeInteger(recoveryTime)) throw new Error("Vesting schedule is out of range");

    const face = creditFaceValue(receipt.datum.principal, terms.bonusBps);
    const vested = vestedQuantity(face, startTime, endTime, now);
    const remaining = face - vested;
    const deposit = lovelace(receipt.utxo);
    const parts: PartEntry[] = [
      referenceInput({ utxo }),
      this.spend(receipt.utxo, spendAction.activateReceipt(utxo.input)),
      guard.pubKey({ keyHash: buyer }),
      validity({ from: now, until: now + validityMs }),
      this.mint(mConStr1([]), { [creditToken]: face, [receiptToken]: -1n }),
    ];
    if (vested > 0n) {
      parts.push(await this.tagged(receipt.utxo, "activatedCredits", buyerAddress, {
        ...(remaining === 0n ? { lovelace: deposit } : {}),
        [this.creditUnit]: vested,
      }));
    }
    if (remaining > 0n) {
      const key = { kind: "key" as const, hash: buyer };
      const vesting: VestingDatum = {
        beneficiary: key, locker: key, startTime, endTime, recoveryTime,
        vesting: [{ policyId: this.policyId, assetName: creditToken, total: face }],
      };
      const lock = {
        address: vestingScriptAddress(this.networkId),
        value: { lovelace: deposit, [this.creditUnit]: remaining },
        datum: { type: "inline" as const, data: vestingDatumToData(vesting) },
      };
      const part = output(lock);
      const minimum = minCoin(part, params);
      parts.push(minimum > deposit ? output({ ...lock, value: { ...lock.value, lovelace: minimum } }) : part);
    }
    return this.build(wallet, parts);
  }

  async cancel(platformWallet: AddressAwareWallet): Promise<BuiltTx> {
    const [{ datum, utxo }, settings, now] = await Promise.all([
      this.current(), settingsOutput(this.provider, this.settings), this.now(),
    ]);
    if (datum.status.kind !== "fundraising") throw new Error("Cancellation requires a fundraising campaign");
    const { platform } = decodeCampaignSettings(settings, this.networkId);
    if (!(await paymentAddresses(platformWallet, await this.builder.readPayer(platformWallet))).has(platform)) {
      throw new Error("Cancellation requires the platform wallet");
    }
    return this.build(platformWallet, [
      this.spend(utxo, spendAction.cancel),
      guard.pubKey({ keyHash: platform }),
      referenceInput({ utxo: settings }),
      validity({ until: now + validityMs }),
      await this.stateOutput({ ...datum, status: { kind: "cancelled" } }, lovelace(utxo) - datum.escrow),
    ]);
  }

  async refund(wallet: TxWallet, ref: TxInput): Promise<BuiltTx> {
    const [{ datum, utxo }, receipt] = await Promise.all([this.current(), this.receipt(ref)]);
    if (datum.status.kind !== "cancelled" || datum.receipts <= 0 || receipt.datum.principal > datum.escrow) {
      throw new Error("Refunds require a cancelled campaign with outstanding escrow");
    }
    return this.build(wallet, [
      this.spend(utxo, spendAction.refundReceipt),
      this.spend(receipt.utxo, spendAction.useReceipt(utxo.input)),
      await this.payAda(
        receipt.utxo, "principalRefund", this.creditAddress(receipt.datum.buyer),
        receipt.datum.principal + lovelace(receipt.utxo),
      ),
      this.mint(mConStr1([]), { [receiptToken]: -1n }),
      await this.stateOutput({ ...datum, escrow: datum.escrow - receipt.datum.principal, receipts: datum.receipts - 1 }, lovelace(utxo) - datum.escrow),
    ]);
  }

  async claim(wallet: AddressAwareWallet, ref: TxInput): Promise<BuiltTx> {
    const [now, payer] = await Promise.all([this.now(), this.builder.readPayer(wallet)]);
    const lock = (await this.readVestings(now)).find(({ utxo }) => sameRef(utxo.input, ref));
    if (!lock) throw new Error(`Live vesting output ${formatOutputRef(ref)} not found. Run show for its current reference`);
    const { utxo, datum, claimable } = lock;
    if (!(await paymentAddresses(wallet, payer)).has(datum.beneficiary.hash)) {
      throw new Error("Claiming requires the beneficiary wallet");
    }
    if (claimable <= 0n) throw new Error("The vesting output has no credits available to claim");
    return this.builder.build(
      claimParts({ vestingUtxo: utxo, datum, validFrom: now, minUtxoLovelace: lovelace(utxo) }),
      { payer: wallet },
    );
  }

  async redeem(holderWallet: AddressAwareWallet, amount: bigint): Promise<BuiltTx> {
    const [{ datum, utxo }, payer, now] = await Promise.all([
      this.current(), this.builder.readPayer(holderWallet), this.now(),
    ]);
    if (datum.status.kind !== "settled" || amount <= 0n) throw new Error("Can only redeem issued credits on a settled campaign");
    const additional = await this.additionalCreditInputs(holderWallet, payer, amount);
    const holders = [...new Set([
      paymentKey(payer.changeAddress),
      ...[...payer.utxos.map(toMeshUtxo), ...additional]
        .filter((input) => lovelace(input, this.creditUnit) > 0n)
        .map((input) => paymentKey(input.output.address)),
    ])];
    const redeem = holders.length === 1
      ? spendAction.redeem(holders[0], amount)
      : spendAction.redeemWallet(holders, amount);
    return this.build(holderWallet, [
      this.spend(utxo, redeem),
      ...holders.map(keyHash => guard.pubKey({ keyHash })),
      guard.pubKey({ keyHash: datum.terms.merchant }),
      validity({ until: now + validityMs }),
      ...additional.map(utxo => spend.pubKey({ utxo })),
      this.mint(mConStr1([]), { [creditToken]: -amount }),
      await this.stateOutput(datum, lovelace(utxo) - datum.escrow),
    ]);
  }

  async transfer(wallet: AddressAwareWallet, recipient: string, amount: bigint): Promise<BuiltTx> {
    if (amount <= 0n) throw new Error("Transfer amount must be positive");
    const payer = await this.builder.readPayer(wallet);
    return this.builder.build([
      ...(await this.additionalCreditInputs(wallet, payer, amount)).map(utxo => spend.pubKey({ utxo })),
      output({ address: recipient, value: { [this.creditUnit]: amount } }),
    ], { payer: wallet });
  }

  async list(wallet: AddressAwareWallet, amount: bigint, price: bigint): Promise<BuiltTx> {
    if (amount <= 0n || price <= 0n) throw new Error("Offer amount and price must be positive");
    const payer = await this.builder.readPayer(wallet);
    const seller = paymentKey(payer.changeAddress);
    return this.builder.build([
      ...(await this.additionalCreditInputs(wallet, payer, amount)).map(utxo => spend.pubKey({ utxo })),
      output({
        address: this.address, value: { [this.creditUnit]: amount },
        datum: { type: "inline", data: offerData({ seller, price }) },
        label: "offer",
      }),
    ], { payer: wallet });
  }

  async buyOffer(wallet: TxWallet, ref: TxInput): Promise<BuiltTx> {
    const [{ utxo, datum }, payer, now] = await Promise.all([
      this.offer(ref), this.builder.readPayer(wallet), this.now(),
    ]);
    const buyer = paymentKey(payer.changeAddress);
    return this.build(wallet, [
      this.spend(utxo, spendAction.buyOffer(buyer)),
      guard.pubKey({ keyHash: buyer }),
      validity({ until: now + validityMs }),
      await this.tagged(utxo, "saleCredits", this.creditAddress(buyer), { [this.creditUnit]: lovelace(utxo, this.creditUnit) }),
      await this.payAda(utxo, "salePayment", this.creditAddress(datum.seller), datum.price + lovelace(utxo)),
    ]);
  }

  async withdrawOffer(wallet: TxWallet, ref: TxInput): Promise<BuiltTx> {
    const [{ utxo, datum }, payer, now] = await Promise.all([
      this.offer(ref), this.builder.readPayer(wallet), this.now(),
    ]);
    const seller = paymentKey(payer.changeAddress);
    if (seller !== datum.seller) throw new Error("Withdrawing an offer requires the seller wallet");
    return this.build(wallet, [
      this.spend(utxo, spendAction.withdrawOffer),
      guard.pubKey({ keyHash: seller }),
      validity({ until: now + validityMs }),
      await this.tagged(utxo, "returnedOffer", this.creditAddress(seller), {
        lovelace: lovelace(utxo), [this.creditUnit]: lovelace(utxo, this.creditUnit),
      }),
    ]);
  }

  // Marketplace outputs use the holder's enterprise address. MeshWallet's
  // default UTxO view only includes its base address.
  private async additionalCreditInputs(wallet: AddressAwareWallet, payer: PayerSnapshot, amount: bigint) {
    const known = payer.utxos.map(toMeshUtxo);
    let missing = amount - known.reduce((sum, utxo) => sum + lovelace(utxo, this.creditUnit), 0n);
    if (missing <= 0n) return [];
    const inputs: UTxO[] = [];
    const addresses = await paymentAddresses(wallet, payer);
    for (const key of addresses.keys()) {
      const enterprise = await this.provider.fetchAddressUTxOs(this.creditAddress(key), this.creditUnit);
      for (const utxo of enterprise) {
        if (known.some(entry => sameRef(entry.input, utxo.input))) continue;
        inputs.push(utxo);
        missing -= lovelace(utxo, this.creditUnit);
        if (missing <= 0n) return inputs;
      }
    }
    throw new Error("The holder has insufficient issued campaign credits");
  }

  private async upgradeRegistry() {
    const utxo = await settingsOutput(this.provider, this.registry);
    const registry = readRegistry(utxo);
    const active = registry.get(this.policyId);
    if (!active || registry.size !== 1) throw new Error("Expected a registry dedicated to this campaign");
    return { utxo, active, proposal: decodeRegistryProposal(utxo, this.policyId) };
  }

  private async current(): Promise<ChainOutput<CampaignState>> {
    const current = await this.readState();
    if (!current) throw new Error("Campaign state not found. Open the campaign first");
    return current;
  }

  private async receipt(ref: TxInput): Promise<ChainOutput<CampaignReceipt>> {
    const utxo = (await this.provider.fetchUTxOs(ref.txHash, ref.outputIndex)).find((output) => sameRef(output.input, ref));
    if (!utxo || utxo.output.address !== this.address ||
        utxo.output.amount.length !== 2 || lovelace(utxo, this.receiptUnit) !== 1n) {
      throw new Error(`Campaign receipt ${formatOutputRef(ref)} not found`);
    }
    return { utxo, datum: decodeReceipt(utxo) };
  }

  private async offer(ref: TxInput): Promise<ChainOutput<CampaignOffer>> {
    const offer = (await this.readOffers()).find((o) => sameRef(o.utxo.input, ref));
    if (!offer) throw new Error(`Live offer ${formatOutputRef(ref)} not found`);
    return offer;
  }

  private async now(): Promise<number> {
    return slotStart(this.builder, await chainTime(this.provider));
  }

  private async build(wallet: TxWallet, parts: PartEntry[]): Promise<BuiltTx> {
    const utxo = await settingsOutput(this.provider, this.registry);
    return this.builder.build([
      ...delegateInvocationParts({
        ownHash: this.policyId, settingsUtxo: utxo, delegateAuthorizer: { scriptCbor: this.logic.code },
      }),
      ...parts,
    ], { payer: wallet });
  }

  private mint(data: Data, assets: Record<string, bigint>) {
    return mint.plutus({ script: this.script, redeemer: { data }, assets });
  }

  private spend(utxo: UTxO, data: Data) {
    return spend.plutus({ utxo, script: this.script, redeemer: { data } });
  }

  private stateOutput(datum: CampaignState, reserve = datum.terms.reserve) {
    return this.fundOutput({
      address: this.address, value: { lovelace: reserve + datum.escrow, [this.stateUnit]: 1n },
      datum: { type: "inline", data: stateData(datum) }, label: "campaign",
    });
  }

  private receiptOutput(datum: CampaignReceipt, deposit: bigint) {
    return this.fundOutput({
      address: this.address, value: { lovelace: deposit, [this.receiptUnit]: 1n },
      datum: { type: "inline", data: receiptData(datum) }, label: "receipt",
    });
  }

  private payAda(utxo: UTxO, purpose: Parameters<typeof paymentTag>[1], address: string, amount: bigint) {
    return amount === 0n ? [] : this.tagged(utxo, purpose, address, { lovelace: amount });
  }

  private async tagged(
    utxo: UTxO, purpose: Parameters<typeof paymentTag>[1], address: string, value: Record<string, bigint>,
  ) {
    const datum = { type: "inline" as const, data: paymentTag(utxo.input, purpose) };
    return this.fundOutput({ address, value, datum, label: purpose });
  }

  private async fundOutput(params: Parameters<typeof output>[0] & { value: Record<string, bigint> }) {
    const part = output(params);
    const ada = params.value.lovelace;
    if (ada === undefined) return part;
    const minimum = minCoin(part, (await this.builder.chain()).params);
    return ada >= minimum ? part : output({ ...params, value: { ...params.value, lovelace: minimum } });
  }
}
