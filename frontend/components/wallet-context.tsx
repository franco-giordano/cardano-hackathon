"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { BrowserWallet, Wallet } from "cardano-hackathon-off-chain";

import { adelantoApi, type AdelantoNetwork } from "@/lib/adelanto-live";

// Mesh is several megabytes, so it loads only here, after the page is up.
const loadMesh = () => import("cardano-hackathon-off-chain");

let localWalletLoad: Promise<void> | undefined;

async function loadLocalWallet(network: AdelantoNetwork | null) {
  const walletUrl = network?.localWallet;
  if (!walletUrl) return;
  localWalletLoad ??= new Promise<void>((resolve) => {
    const script = document.createElement("script");
    const finish = () => {
      clearTimeout(timeout);
      window.removeEventListener("yacidevkit:ready", finish);
      resolve();
    };
    const timeout = window.setTimeout(finish, 4_000);
    window.addEventListener("yacidevkit:ready", finish, { once: true });
    script.src = new URL("/wallet-sdk.js", walletUrl).href;
    script.onerror = finish;
    document.head.appendChild(script);
  });
  await localWalletLoad;
}

// The id of the wallet the person connected last, kept in this browser so a
// reload brings the connection back without asking again.
const REMEMBERED_KEY = "adelanto:billetera";

function readRemembered(): string | null {
  try {
    return window.localStorage.getItem(REMEMBERED_KEY);
  } catch {
    // Storage can be blocked (private mode); then nothing is remembered.
    return null;
  }
}

function remember(id: string | null) {
  try {
    if (id === null) window.localStorage.removeItem(REMEMBERED_KEY);
    else window.localStorage.setItem(REMEMBERED_KEY, id);
  } catch {
    // See readRemembered.
  }
}

// The remembered id never changes behind React's back, so there is nothing to
// subscribe to; the store only serves to read it after hydration.
const noSubscription = () => () => {};

export async function walletAddresses(wallet: BrowserWallet) {
  const [address, used, utxos] = await Promise.all([
    wallet.getChangeAddress(),
    wallet.getUsedAddresses(),
    wallet.getUtxos(),
  ]);
  const fundingAddresses = [...new Set(utxos.map(({ output }) => output.address))];
  return { address, addresses: [...new Set([...used, ...fundingAddresses])], fundingAddresses };
}

/** Opens the wallet and reads what the page shows about it. */
async function openWallet(chosen: Wallet): Promise<Connection> {
  const { BrowserWallet } = await loadMesh();
  const wallet = await BrowserWallet.enable(chosen.id);
  const [lovelace, address, networkId] = await Promise.all([
    wallet.getLovelace(),
    wallet.getChangeAddress(),
    wallet.getNetworkId(),
  ]);
  return {
    name: chosen.name,
    wallet,
    balance: BigInt(lovelace),
    address,
    isTestnet: networkId === 0,
  };
}

export type Connection = {
  name: string;
  /** The CIP-30 wallet; hand it to the off-chain builders as the payer. */
  wallet: BrowserWallet;
  /** Balance in lovelace. */
  balance: bigint;
  address: string;
  /** CIP-30 reports testnet as network ID 0. */
  isTestnet: boolean;
};

export type WalletState =
  | { step: "searching" }
  /** Mesh itself failed to load. */
  | { step: "offline" }
  /** No CIP-30 wallet extension in this browser. */
  | { step: "no-wallet" }
  | { step: "choose"; wallets: Wallet[]; error?: string }
  | { step: "connecting"; wallets: Wallet[]; name: string }
  | { step: "connected"; wallets: Wallet[]; connection: Connection };

type Context = {
  state: WalletState;
  /** The page just loaded and is bringing back the wallet connected last time. */
  reconnecting: boolean;
  network: AdelantoNetwork | null;
  connect: (wallet: Wallet) => Promise<void>;
  disconnect: () => void;
};

const WalletContext = createContext<Context | null>(null);

/** The wallet connection, shared by every page. */
export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<WalletState>({ step: "searching" });
  // The wallet extensions found in this browser; they do not change while the
  // page is open.
  const installed = useRef<Wallet[]>([]);
  const [network, setNetwork] = useState<AdelantoNetwork | null>(null);
  const hasRemembered = useSyncExternalStore(
    noSubscription,
    () => readRemembered() !== null,
    () => false,
  );

  useEffect(() => {
    let active = true;
    Promise.all([loadMesh(), adelantoApi<AdelantoNetwork>("?config").catch(() => null)])
      .then(async ([{ BrowserWallet }, configured]) => {
        if (!active) return;
        setNetwork(configured);
        await loadLocalWallet(configured);
        if (!active) return;
        const wallets = BrowserWallet.getInstalledWallets();
        installed.current = wallets;

        // Bring back the wallet connected last time. A wallet that still
        // trusts this site answers `enable` without showing anything; one
        // whose permission was revoked asks again. CIP-30 `isEnabled` cannot
        // tell the two apart beforehand: Lace answers false on every fresh
        // page load, until `enable` has run.
        const rememberedId = readRemembered();
        const remembered = wallets.find((w) => w.id === rememberedId);
        if (remembered) {
          try {
            const connection = await openWallet(remembered);
            if (active) setState({ step: "connected", wallets, connection });
            return;
          } catch {
            // Fall through: the person connects by hand.
          }
        }
        if (!active) return;
        if (rememberedId !== null) remember(null);
        setState(
          wallets.length === 0
            ? { step: "no-wallet" }
            : { step: "choose", wallets },
        );
      })
      .catch(() => {
        if (active) setState({ step: "offline" });
      });
    return () => {
      active = false;
    };
  }, []);

  const connect = useCallback(async (chosen: Wallet) => {
    const wallets = installed.current;
    setState({ step: "connecting", wallets, name: chosen.name });
    try {
      const connection = await openWallet(chosen);
      remember(chosen.id);
      setState({ step: "connected", wallets, connection });
    } catch {
      setState({
        step: "choose",
        wallets,
        error: `No se conectó ${chosen.name}. Abrila, aceptá el pedido de conexión y probá de nuevo.`,
      });
    }
  }, []);

  const disconnect = useCallback(() => {
    remember(null);
    setState({ step: "choose", wallets: installed.current });
  }, []);

  const reconnecting = state.step === "searching" && hasRemembered;
  const value = useMemo(
    () => ({ state, reconnecting, network, connect, disconnect }),
    [state, reconnecting, network, connect, disconnect],
  );
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): Context {
  const context = useContext(WalletContext);
  if (context === null) {
    throw new Error("useWallet must be used inside <WalletProvider>");
  }
  return context;
}
