import { type IFetcher, resolveScriptHash, serializeRewardAddress, type UTxO } from "@meshsdk/core";
import {
  SETTINGS_TOKEN_NAME,
  type SettingsParams,
  settingsScriptAddress,
  settingsTypedScript,
} from "@contracts-library/meshjs";

// Keep the Aiken and MeshJS contracts-library versions in sync.

/**
 * The chain's "now": the latest block's time (POSIX ms). Validity ranges built
 * from it never start ahead of the slot the node checks them against, as the
 * local clock can while the next block is pending.
 */
export async function chainTime(fetcher: IFetcher): Promise<number> {
  const block = await fetcher.get("blocks/latest");
  return Number(block.time) * 1000;
}

/**
 * Everything needed to re-derive a Settings instance: its one-shot seed UTxO,
 * the key that may propose and apply changes, and the apply delay.
 */
export type SettingsDeployment = {
  seedUtxo: { txHash: string; outputIndex: number };
  /** Payment key hash allowed to propose and apply changes. */
  authKeyHash: string;
  /** Minimum ms between a proposal's validity window and its apply. */
  applyDelay: number;
};

/** The contracts-library parameters of a deployment. */
export function settingsParams(deployment: SettingsDeployment): SettingsParams {
  const auth = { kind: "key", hash: deployment.authKeyHash } as const;
  return {
    seedUtxo: deployment.seedUtxo,
    proposeAuth: auth,
    applyAuth: auth,
    applyDelay: deployment.applyDelay,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  };
}

/**
 * The parameterised settings script. The typed variant only accepts values
 * shaped `Constr(0, [_])`.
 */
export function settingsScriptFor(deployment: SettingsDeployment) {
  return settingsTypedScript(settingsParams(deployment));
}

export type SettingsRef = {
  policyId: string;
  tokenName: string;
  address: string;
};

/** The Settings NFT and the address of its UTxO. */
export function settingsRefFor(
  deployment: SettingsDeployment,
  networkId: number,
): SettingsRef {
  const script = settingsScriptFor(deployment);
  return {
    policyId: resolveScriptHash(script.code, script.version),
    tokenName: SETTINGS_TOKEN_NAME,
    address: settingsScriptAddress(script, networkId),
  };
}

/** The UTxO holding the settings NFT, or undefined if it isn't on chain. */
export async function findSettingsUtxo(
  fetcher: IFetcher,
  settings: SettingsRef,
): Promise<UTxO | undefined> {
  const utxos = await fetcher.fetchAddressUTxOs(
    settings.address,
    settings.policyId + settings.tokenName,
  );
  return utxos.find((u) => u.output.plutusData !== undefined);
}

type StakeCertificate = { address: string; block_number: number; tx_index: number; cert_index: number };

function compareCertificates(a: StakeCertificate, b: StakeCertificate) {
  return a.block_number - b.block_number || a.tx_index - b.tx_index || a.cert_index - b.cert_index;
}

async function latestStakeCertificate(
  fetcher: Pick<IFetcher, "get">, address: string, kind: "registrations" | "deregistrations",
) {
  let latest: StakeCertificate | undefined;
  const count = 100;
  for (let page = 0; ; page++) {
    const rows: StakeCertificate[] = await fetcher.get(`stake/${kind}?page=${page}&count=${count}`);
    for (const row of rows) {
      if (row.address === address && (!latest || compareCertificates(row, latest) > 0)) latest = row;
    }
    if (rows.length < count) return latest;
  }
}

/** Undelegated scripts can have an inactive account while still registered. */
export async function isLogicRegistered(fetcher: Pick<IFetcher, "get">, hash: string, networkId: number): Promise<boolean> {
  const address = serializeRewardAddress(hash, true, networkId === 1 ? 1 : 0);
  let history: unknown;
  try {
    history = await fetcher.get(`accounts/${address}/registrations?count=1&order=desc`);
  } catch (error) {
    // Mesh's Blockfrost-compatible providers encode HTTP failures as JSON.
    let response: { status?: number; data?: { detail?: string } } | undefined;
    if (typeof error === "string") {
      try { response = JSON.parse(error); } catch { /* Unrecognized response. */ }
    }
    if (response?.status !== 404) throw error;
    if (!response.data?.detail?.startsWith("No endpoint GET ")) return false;

    // Indexers without per-account history can serve the certificates by type.
    const [registration, deregistration] = await Promise.all([
      latestStakeCertificate(fetcher, address, "registrations"),
      latestStakeCertificate(fetcher, address, "deregistrations"),
    ]);
    return registration !== undefined && (!deregistration || compareCertificates(registration, deregistration) > 0);
  }
  if (Array.isArray(history)) {
    if (history.length === 0) return false;
    if (history[0]?.action === "registered") return true;
    if (history[0]?.action === "deregistered") return false;
  }
  throw new Error("Invalid stake credential registration history");
}
