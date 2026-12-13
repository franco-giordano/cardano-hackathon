import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  AdelantoCampaign, chainTime, prepareAdelantoCampaign, type SettingsDeployment,
} from "cardano-hackathon-off-chain";
import {
  createProvider, resolveNetwork, waitForTx, walletFromMnemonic, type CardanoConnectionEnv,
} from "cardano-hackathon-off-chain/node";
import { chainOf, storageFor } from "../lib/storage";
import { StorageUnavailable } from "../lib/storage/types";
import { openingPhotos } from "../lib/campaign-request";
import { z } from "zod";

const day = 86_400_000;

export async function campaignRequests(env: CardanoConnectionEnv, args: string[]) {
  const [command, id, settingsFile] = args;
  const provider = createProvider(env.provider);
  const network = await resolveNetwork(env, provider);
  const chain = chainOf(network);
  const storage = storageFor(chain);
  if (command === "requests" && args.length === 1) {
    let after = "00000000-0000-0000-0000-000000000000";
    for (;;) {
      const rows = await storage.requests.list(after);
      if (!rows.length) return;
      for (const row of rows) console.log(JSON.stringify(row));
      after = rows.at(-1)!.request.id;
    }
  }
  if (command !== "approve-request" || args.length !== 3 || !z.uuid().safeParse(id).success) {
    throw new StorageUnavailable("Usage: storage requests | approve-request REQUEST_ID SETTINGS_JSON");
  }
  const saved = await storage.requests.get(id);
  if (!saved) throw new StorageUnavailable("No request with that ID on this chain.");
  const { request, draftId } = saved;
  const previous = draftId ? await storage.drafts.get(draftId) : null;
  const now = await chainTime(provider);
  if (previous && (previous.stage !== "payer" || previous.expires > now)) {
    throw new StorageUnavailable("This request already has an active or submitted approval.");
  }
  if (await storage.campaigns.get(id)) throw new StorageUnavailable("This campaign already has an opening submission.");

  const phrase = process.env.PLATFORM_MNEMONIC?.trim();
  if (!phrase) throw new StorageUnavailable("Configure PLATFORM_MNEMONIC for these Settings.");
  const platform = await walletFromMnemonic(provider, env.provider.kind === "yaci" ? 0 : env.networkId, phrase.split(/\s+/));
  const utxos = await provider.fetchAddressUTxOs(request.address);
  if (!utxos.length) throw new StorageUnavailable("The merchant wallet needs ADA on this chain.");
  const merchant = { getChangeAddress: async () => request.address, getUtxos: async () => utxos };
  const connection = { network, provider };
  const settings = JSON.parse(await readFile(settingsFile, "utf8")) as SettingsDeployment;
  const { shop, neighborhood, purpose, address, days, weeks, amount, bonus } = request;
  const deployment = previous?.publication?.deployment;
  const canReuse = deployment && utxos.some(({ input }) =>
    input.txHash === deployment.merchantSeed.txHash && input.outputIndex === deployment.merchantSeed.outputIndex);
  let campaign: AdelantoCampaign;
  if (canReuse) {
    campaign = new AdelantoCampaign(connection, deployment);
  } else {
    const prepared = await prepareAdelantoCampaign(connection, settings, platform, merchant, 60_000);
    campaign = prepared.campaign;
    await prepared.built.sign();
    await prepared.built.submit();
    await waitForTx(provider, prepared.built.txHash);
  }
  // Yaci uses the default opening window because its slot forecast is shorter.
  const signingWindow = env.provider.kind === "yaci" ? undefined : day;
  const opening = await campaign.open(merchant, {
    payout: address, target: BigInt(amount), bonusBps: BigInt(bonus), cap: null,
    deadline: await chainTime(provider) + days * day, vestingDelayMs: 0, vestingDurationMs: weeks * 7 * day,
    reserve: 3_000_000n,
  }, signingWindow);
  await opening.sign({ signers: platform });
  if (opening.missing.length !== 1) throw new StorageUnavailable("The opening must still require the merchant signature.");
  const approval = randomUUID();
  const expires = opening.validity?.until;
  if (!expires) throw new StorageUnavailable("The opening transaction has no expiration.");
  await storage.drafts.create({
    chain, id: approval, campaign: id, operation: "open", stage: "payer", merchant: shop,
    expires, version: 0, updated: Date.now(), tx: opening.toJSON(),
    publication: {
      deployment: campaign.deployment, openingPhotos: openingPhotos(chain, request),
      presentation: { shop, neighborhood, purpose, photo: null, photoAlt: "" },
    },
  });
  await storage.requests.approve(id, draftId, approval);
  console.log(JSON.stringify({ request: id, expires: new Date(expires).toISOString(), path: `/comercio/crear?solicitud=${id}` }));
}
