// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const dependencies = vi.hoisted(() => {
  const push = vi.fn();
  const replace = vi.fn();
  return {
    wallets: vi.fn(), enable: vi.fn(), signature: vi.fn(), params: {}, path: "/",
    push, replace, router: { push, replace }, decodeQr: vi.fn(),
  };
});
vi.mock("next/navigation", () => ({
  usePathname: () => dependencies.path, useParams: () => dependencies.params,
  useRouter: () => dependencies.router, useSearchParams: () => new URLSearchParams(),
  notFound: () => { throw new Error("not found"); },
}));
vi.mock("jsqr", () => ({ default: dependencies.decodeQr }));
vi.mock("next/image", async () => {
  const { createElement } = await import("react");
  return { default: ({ src, alt }) => createElement("img", { src, alt }) };
});
vi.mock("next/link", async () => {
  const { createElement } = await import("react");
  return { default: ({ href, children, className, ...props }) => createElement("a", {
    href, className, "aria-current": props["aria-current"], "aria-label": props["aria-label"],
  }, children) };
});
vi.mock("cardano-hackathon-off-chain", () => ({
  BrowserWallet: { getInstalledWallets: dependencies.wallets, enable: dependencies.enable },
  checkSignature: dependencies.signature,
}));

import Explore from "../app/page";
import Campaign from "../app/campana/[id]/page";
import Credits from "../app/mis-creditos/page";
import Redeem from "../app/canjear/[id]/page";
import ConfirmRedemption from "../app/comercio/canje/[id]/page";
import Shop from "../app/comercio/page";
import Verification from "../app/comercio/verificacion/page";
import { CampaignCover } from "../components/campaign-cover";
import { CampaignEditor } from "../components/campaign-editor";
import { CampaignForm } from "../components/campaign-form";
import { OpeningStatus } from "../components/campaign-request-status";
import { CreditsChart } from "../components/credits-chart";
import { PurchaseVoucher } from "../components/purchase-voucher";
import { RedemptionScanner } from "../components/redemption-scanner";
import { useTransaction } from "../components/chain-hooks";
import { signMessage, useWallet, WalletProvider } from "../components/wallet-context";

const network = { name: "preprod", networkId: 0, localWallet: null, transactionExplorer: "https://explorer.example/tx/" };
const walletExtension = { id: "lace", name: "Lace", icon: "/lace.png", version: "1" };
const ago = Date.now() - 86_400_000;
const campaign = {
  id: "cafe", shop: "Café", neighborhood: "Palermo", purpose: "Un horno",
  target: "10000000", raised: "4000000", bonusBps: "2500", feeBps: "400", receiptDeposit: "2000000", photos: [],
  deadline: ago + 172_800_000, now: ago, settledAt: null, status: "fundraising", canContribute: true,
  vesting: { start: ago, end: ago + 86_400_000 * 7 }, receipts: [], balance: "0", isMerchant: false, canCancel: false,
};

let container;
let root;
let wallet;
let fetch;
let context;
let tx;
function Probe({ refresh }) {
  context = useWallet();
  tx = useTransaction(refresh);
  return h("p", null, tx.notice ?? context.state.step);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback) { this.callback = callback; }
    observe() { this.callback([{ contentRect: { width: 400 } }]); }
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  window.localStorage.clear();
  dependencies.params = {};
  dependencies.path = "/";
  dependencies.wallets.mockReturnValue([walletExtension]);
  wallet = {
    getChangeAddress: vi.fn(async () => "addr_test1buyer"), getNetworkId: vi.fn(async () => 0),
    getLovelace: vi.fn(async () => "23000000"), getUsedAddresses: vi.fn(async () => ["addr_test1old"]),
    getUtxos: vi.fn(async () => [{ output: { address: "addr_test1funds" } }]),
    signTx: vi.fn(async () => "signed-witness"), signData: vi.fn(async () => ({ key: "ab", signature: "cd" })),
    _walletInstance: { signData: vi.fn(async () => ({ key: "12", signature: "34" })), getChangeAddress: vi.fn(async () => "raw") },
  };
  dependencies.enable.mockResolvedValue(wallet);
  fetch = vi.fn(async (url) => Response.json(url.endsWith("?config") ? network : { network, campaigns: [campaign] }));
  vi.stubGlobal("fetch", fetch);
  container = document.createElement("main");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function render(element, { connected = false } = {}) {
  if (connected) window.localStorage.setItem("yapa:billetera", walletExtension.id);
  await act(async () => { root.render(h(WalletProvider, null, element)); });
  if (connected) await vi.waitFor(() => expect(dependencies.enable).toHaveBeenCalledWith(walletExtension.id));
}

function button(text) {
  const result = [...container.querySelectorAll("button")].find(item => item.textContent.trim() === text);
  if (!result) throw new Error("Button not found: " + text);
  return result;
}

async function click(target) {
  await act(async () => { target.click(); });
}

async function type(selector, text) {
  const field = container.querySelector(selector);
  const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set;
  await act(async () => {
    set.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("lets a customer cycle photos in both directions and announces the selected photo", async () => {
  const photos = ["Entrada", "Mostrador"].map((alt, i) => ({ alt, path: String(i), url: "/photo-" + i + ".webp" }));
  await render(h(CampaignCover, { photos, shop: "Café", sizes: "100vw" }));
  const previous = container.querySelector('[aria-label="Foto anterior"]');
  const next = container.querySelector('[aria-label="Foto siguiente"]');
  await click(previous);
  expect(container.querySelector("[aria-live]").textContent).toContain("Foto 2 de 2. Mostrador");
  await click(next);
  expect(container.querySelector("img[alt=Entrada]")).not.toBeNull();
  expect(container.querySelector("[aria-live]").textContent).toContain("Foto 1 de 2. Entrada");
});

it("lets a keyboard and a pointer inspect vested credits by day", async () => {
  const days = [0n, 1_000_000n, 3_000_000n].map((credits, i) => ({
    from: ago + 86_400_000 * i, to: ago + 86_400_000 * (i + 1), credits,
  }));
  await render(h(CreditsChart, { days, now: days[1].from }));
  const chart = container.querySelector("svg[role=group]");
  const current = container.querySelector("[aria-live]");
  expect(current.textContent).toContain("Al final de hoy");
  await act(async () => chart.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
  expect(current.textContent).toContain("3 créditos");
  await act(async () => chart.dispatchEvent(new PointerEvent("pointermove", { clientX: 0, bubbles: true })));
  expect(current.textContent).toContain("0 créditos");
  await act(async () => chart.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
  expect(current.textContent).toContain("1 créditos");
});

it("persists a wallet connection, reports a rejected extension and allows disconnection", async () => {
  await render(h(Probe));
  await vi.waitFor(() => expect(context.state.step).toBe("choose"));
  dependencies.enable.mockRejectedValueOnce(new Error("denied"));
  await act(async () => { await context.connect(walletExtension); });
  expect(context.state.error).toContain("No se conectó Lace");
  await act(async () => { await context.connect(walletExtension); });
  expect(context.state).toMatchObject({ step: "connected", connection: { balance: 23000000n, isTestnet: true } });
  expect(window.localStorage.getItem("yapa:billetera")).toBe("lace");
  await act(async () => context.disconnect());
  expect(context.state.step).toBe("choose");
  expect(window.localStorage.getItem("yapa:billetera")).toBeNull();
});

it("clears a stale remembered wallet and falls back to manual selection when reconnection fails", async () => {
  dependencies.enable.mockRejectedValueOnce(new Error("permission revoked"));
  await render(h(Probe), { connected: true });
  await vi.waitFor(() => expect(context.state.step).toBe("choose"));
  expect(window.localStorage.getItem("yapa:billetera")).toBeNull();
});

it("shows the absence of an extension and uses the local signing compatibility path only when required", async () => {
  dependencies.wallets.mockReturnValue([]);
  await render(h(Probe));
  await vi.waitFor(() => expect(context.state.step).toBe("no-wallet"));
  const proof = { key: "ab", signature: "cd" };
  expect(await signMessage({ wallet, id: "lace" }, "café", "addr_test1buyer")).toEqual(proof);
  expect(dependencies.signature).not.toHaveBeenCalled();
  const local = { wallet, id: "yacidevkit", address: "addr_test1buyer" };
  dependencies.signature.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  expect(await signMessage(local, "café", local.address)).toEqual(proof);
  expect(await signMessage(local, "café", local.address)).toEqual({ key: "12", signature: "34" });
  expect(wallet._walletInstance.signData).toHaveBeenCalledWith("636166c3a9", "raw");
});

it("shows coupon estimates for quick amounts and blocks purchase without a connected wallet", async () => {
  await render(h(PurchaseVoucher, { campaign, refresh: vi.fn() }));
  await click(button("20 ADA"));
  expect(container.querySelector("input").value).toBe("20");
  expect(container.textContent).toContain("25 % más");
  expect(container.querySelector("[aria-live]").textContent).toContain("25");
  await click(button("Comprar créditos"));
  expect(container.querySelector('[role="status"]').textContent).toContain("Conectá tu billetera");
  expect(fetch.mock.calls.some(([, options]) => options?.method === "POST")).toBe(false);
});

it("requires review of settlement costs and refreshes only after polling for confirmation", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const refresh = vi.fn();
  const signRequest = { id: "draft", cbor: "tx", network, settlementCost: { fee: "1", topUp: "2" } };
  fetch.mockImplementation(async (url, init) => {
    if (url.endsWith("?config")) return Response.json(network);
    if (url.includes("?tx=")) return Response.json({ status: "included" });
    if (JSON.parse(init.body).draft) return Response.json({ status: "submitted", hash: "hash", campaign: "cafe" });
    return Response.json(signRequest);
  });
  await render(h(Probe, { refresh }), { connected: true });
  expect(context.state.step).toBe("connected");
  await act(async () => { await tx.start("cafe", "settle"); });
  expect(tx.settlementReview).toEqual(signRequest);
  expect(wallet.signTx).not.toHaveBeenCalled();
  await act(async () => {
    const confirmation = tx.confirmSettlement();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await confirmation).toBe(true);
  });
  expect(wallet.signTx).toHaveBeenCalledWith("tx", true, false);
  expect(tx).toMatchObject({ published: "cafe", notice: "Confirmada en Cardano.", busy: false });
  expect(refresh).toHaveBeenCalledOnce();
});

it("rejects a mismatched network and exposes the redemption draft after the buyer signs", async () => {
  await render(h(Probe, { refresh: vi.fn() }), { connected: true });
  await act(async () => { await tx.accept({ id: "draft", cbor: "tx", network: { ...network, networkId: 1 } }); });
  expect(tx.notice).toContain("Seleccioná preprod");
  expect(wallet.signTx).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce(Response.json({ status: "awaiting-merchant", hash: "hash" }));
  await act(async () => { await tx.accept({ id: "draft", cbor: "tx", network }); });
  expect(tx.redemption).toBe("draft");
  expect(tx.notice).toContain("Compartí el enlace");
});

it("puts only closed campaigns on the closed tab and links to the selected campaign", async () => {
  fetch.mockImplementation(async (url) => Response.json(url.endsWith("?config") ? network : {
    network, campaigns: [campaign, { ...campaign, id: "closed", shop: "Librería", status: "settled", canContribute: false }],
  }));
  await render(h(Explore));
  expect(container.querySelector('a[href="/campana/cafe"]')).not.toBeNull();
  expect(container.querySelector('a[href="/campana/closed"]')).toBeNull();
  const closed = [...container.querySelectorAll("button")].find(node => node.textContent.includes("Cerradas"));
  expect(closed).toBeDefined();
  await click(closed);
  expect(container.querySelector('a[href="/campana/closed"]')).not.toBeNull();
  expect(container.querySelector('a[href="/campana/cafe"]')).toBeNull();
});

it("shows the campaign voucher, and an unavailable campaign instead of a stale voucher", async () => {
  dependencies.params = { id: "cafe" };
  await render(h(Campaign));
  expect(container.querySelector("h1").textContent).toBe("Café");
  expect(button("Comprar créditos")).toBeDefined();
  dependencies.params = { id: "missing" };
  fetch.mockResolvedValueOnce(Response.json({ error: "Campaña no disponible" }, { status: 404 }));
  await render(h(Campaign));
  expect(container.textContent).toContain("Campaña no disponible");
  expect(container.querySelector('section[aria-label="Comprar créditos"]')).toBeNull();
});

it("shows the wallet totals for owned credits and hides campaigns with no holdings", async () => {
  const holding = {
    ...campaign, status: "settled", settledAt: ago, balance: "13000000", canContribute: false,
    receipts: [{ kind: "vesting", ref: "hash#0", principal: "1000000", credits: "1250000", pending: "1000000", claimed: "250000", available: "700000" }],
  };
  fetch.mockImplementation(async (url) => Response.json(url.endsWith("?config") ? network : {
    network, campaigns: [holding, { ...campaign, id: "empty", shop: "Librería vacía" }],
  }));
  dependencies.path = "/mis-creditos";
  await render(h(Credits), { connected: true });
  expect(container.textContent).toContain("13 créditos");
  expect(container.textContent).not.toContain("Librería vacía");
  expect(fetch.mock.calls.some(([, options]) => options?.body?.includes("addr_test1funds"))).toBe(true);
});

it("validates an opening request, exposes locked bonuses, and sends the signed terms", async () => {
  fetch.mockImplementation(async (url, init) => {
    if (url.endsWith("?config")) return Response.json(network);
    const body = JSON.parse(init.body);
    return Response.json(body.proof ? { id: body.id } : { expires: 1000, message: "Aprobar términos" });
  });
  await render(h(CampaignForm, { checks: [] }), { connected: true });
  expect(button("10 %").disabled).toBe(true);
  await click(button("Enviar campaña a revisión"));
  expect(container.querySelector('[role="alert"]').textContent).toContain("nombre");
  await type('[autocomplete="organization"]', "Café Lo de Marta");
  await type('input[placeholder="Palermo"]', "Palermo");
  await type("textarea", "Comprar un horno");
  await type('input[inputmode="numeric"]', "1.234");
  await click(button("Agregar foto"));
  await click(button("Enviar campaña a revisión"));
  expect(container.querySelector('[role="alert"]').textContent).toContain("Elegí un archivo");
  await click(button("Quitar foto"));
  await click(button("Enviar campaña a revisión"));
  const [challenge, signed] = fetch.mock.calls.filter(([, init]) => init?.body).map(([, init]) => JSON.parse(init.body));
  expect(challenge).toMatchObject({ operation: "request-opening", shop: "Café Lo de Marta", amount: "1234000000", bonus: 2500, address: "addr_test1buyer" });
  expect(signed).toEqual({ ...challenge, expires: 1000, proof: { key: "ab", signature: "cd" } });
  expect(wallet.signData).toHaveBeenCalledWith("Aprobar términos", "addr_test1buyer");
  expect(dependencies.replace).toHaveBeenCalledWith("/comercio/crear?solicitud=" + challenge.id);
});

it("keeps the same request id after retrying unchanged terms when wallet signing was cancelled", async () => {
  fetch.mockImplementation(async (url, init) => {
    if (url.endsWith("?config")) return Response.json(network);
    const body = JSON.parse(init.body);
    return Response.json(body.proof ? { id: body.id } : { expires: 1000, message: "Firma" });
  });
  wallet.signData.mockRejectedValueOnce({ code: 2 });
  await render(h(CampaignForm, { checks: [] }), { connected: true });
  await type('[autocomplete="organization"]', "Café");
  await type('input[placeholder="Palermo"]', "Palermo");
  await type("textarea", "Horno");
  await click(button("Enviar campaña a revisión"));
  expect(container.querySelector('[role="alert"]').textContent).toContain("canceló la firma");
  await click(button("Enviar campaña a revisión"));
  const attempts = fetch.mock.calls.filter(([, init]) => init?.body).map(([, init]) => JSON.parse(init.body));
  expect(attempts).toHaveLength(3);
  expect(new Set(attempts.map(attempt => attempt.id)).size).toBe(1);
});

it("signs gallery edits as the merchant and surfaces a conflicting update", async () => {
  const refresh = vi.fn();
  const photos = ["Mostrador", "Entrada"].map((alt, index) => ({ alt, url: "/photo.webp", path: "preprod/cafe/" + index + ".webp" }));
  fetch.mockImplementation(async (url, init) => {
    if (url.endsWith("?config")) return Response.json(network);
    if (typeof init.body === "string") return Response.json({ revision: null, expires: 1000, message: "Editar" });
    return Response.json({ saved: true });
  });
  await render(h(CampaignEditor, { campaign: { ...campaign, merchantAddress: "addr_test1buyer", photos }, refresh }), { connected: true });
  await click(button("Usar como portada"));
  const edits = fetch.mock.calls.filter(([url]) => url.endsWith("/media")).map(([, init]) => init.body);
  expect(JSON.parse(edits[0])).toMatchObject({ edit: { kind: "cover", path: photos[1].path } });
  expect(JSON.parse(edits[1].get("payload"))).toMatchObject({ proof: { signature: "cd" }, expires: 1000 });
  expect(container.textContent).toContain("Presentación guardada");
  expect(refresh).toHaveBeenCalledOnce();
  fetch.mockResolvedValueOnce(Response.json({ error: "Cambió la revisión" }, { status: 409 }));
  await click(button("Usar como portada"));
  expect(container.querySelector('[role="alert"]').textContent).toContain("Cambió la revisión");
});

it("refreshes opening status and links to the published campaign", async () => {
  let current = { status: "pending", shop: "Café" };
  fetch.mockImplementation(async url => Response.json(url.endsWith("?config") ? network : current));
  await render(h(OpeningStatus, { id: "cafe" }));
  expect(container.textContent).toContain("pendiente de aprobación");
  current = { status: "published", shop: "Café", hash: "confirmed" };
  await click(button("Actualizar estado"));
  expect(container.querySelector('a[href="/campana/cafe"]').textContent).toBe("Ver campaña");
  expect(container.querySelector('a[href="https://explorer.example/tx/confirmed"]')).not.toBeNull();
});

it("displays only campaigns belonging to the merchant's wallet", async () => {
  const mine = { ...campaign, isMerchant: true, status: "settled", settledAt: ago, canContribute: false };
  fetch.mockImplementation(async url => Response.json(url.endsWith("?config") ? network : {
    network, campaigns: [mine, { ...campaign, id: "other", shop: "Otro comercio" }],
  }));
  dependencies.path = "/comercio";
  await render(h(Shop), { connected: true });
  expect(container.textContent).toContain("No tenés campañas abiertas");
  const closed = [...container.querySelectorAll("button")].find(node => node.textContent.includes("Cerradas"));
  await click(closed);
  expect(container.querySelector('a[href="/campana/cafe"]').textContent).toBe("Café");
  expect(container.textContent).toContain("Se liquidó");
  expect(container.textContent).not.toContain("Otro comercio");
});

it("shows the requirements and current level in the merchant verification screen", async () => {
  await render(h(Verification));
  expect(container.querySelector("h1").textContent).toContain("Tu reputación");
  const levels = container.querySelector('[aria-label="Niveles"]');
  expect(levels.querySelectorAll("h2")).toHaveLength(3);
  expect(levels.textContent).toContain("Tu nivel");
  expect(container.textContent).toContain("Tus verificaciones");
});

it("creates a merchant confirmation QR only after the customer's redemption witness", async () => {
  const id = "123e4567-e89b-42d3-a456-426614174000";
  dependencies.params = { id: "cafe" };
  fetch.mockImplementation(async (url, init) => {
    if (url.endsWith("?config")) return Response.json(network);
    const body = init?.body ? JSON.parse(init.body) : null;
    if (body?.operation === "redeem") return Response.json({ id, cbor: "tx", network });
    if (body?.draft) return Response.json({ status: "awaiting-merchant", hash: "hash" });
    return Response.json({ network, campaigns: [{ ...campaign, status: "settled", balance: "700000" }] });
  });
  await render(h(Redeem), { connected: true });
  expect(container.querySelector('svg[role="img"]')).toBeNull();
  await type("#redeem-amount", "1");
  expect(button("Firmar canje").disabled).toBe(true);
  await type("#redeem-amount", "0,6");
  await click(button("Firmar canje"));
  expect(container.querySelector('svg[aria-label="Código de confirmación para el comercio"] path')).not.toBeNull();
  expect(container.querySelector("a[href$='/comercio/canje/" + id + "']")).not.toBeNull();
});

it("reads the merchant confirmation draft and prevents signing while disconnected", async () => {
  dependencies.params = { id: "pending" };
  fetch.mockImplementation(async url => Response.json(url.endsWith("?config") ? network : {
    id: "pending", shop: "Café", amount: "2500000", cbor: "tx", network,
  }));
  await render(h(ConfirmRedemption));
  expect(container.textContent).toContain("2,5 créditos");
  await click(button("Firmar y confirmar el canje"));
  expect(container.textContent).toContain("Conectá tu billetera");
  expect(wallet.signTx).not.toHaveBeenCalled();
});

it("reports denied camera access and closes the camera panel", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({});
  const current = navigator.mediaDevices;
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
    getUserMedia: vi.fn().mockRejectedValue(new DOMException("denied", "NotAllowedError")),
  } });
  try {
    await render(h(RedemptionScanner));
    await click(button("Escanear código QR"));
    expect(container.querySelector('[role="alert"]').textContent).toContain("Permití el acceso");
    await click(button("Cerrar cámara"));
    expect(container.querySelector("video")).toBeNull();
  } finally {
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: current });
  }
});

it("opens a same-origin redemption QR and stops the camera stream", async () => {
  const id = "123e4567-e89b-42d3-a456-426614174000";
  const path = "/comercio/canje/" + id;
  const track = { addEventListener: vi.fn(), stop: vi.fn() };
  const stream = Object.assign(new MediaStream(), {
    getTracks: () => [track], getVideoTracks: () => [track],
  });
  const current = navigator.mediaDevices;
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => stream } });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function () {
    return { canvas: this, drawImage: vi.fn(), getImageData: () => ({ data: new Uint8ClampedArray(4) }) };
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async function () {
    Object.defineProperties(this, { readyState: { value: 4 }, videoWidth: { value: 640 }, videoHeight: { value: 480 } });
  });
  vi.stubGlobal("HTMLMediaElement", class extends HTMLMediaElement { static HAVE_CURRENT_DATA = 2; });
  dependencies.decodeQr.mockReturnValue({ data: window.location.origin + path });
  try {
    await render(h(RedemptionScanner));
    await click(button("Escanear código QR"));
    await vi.waitFor(() => expect(dependencies.decodeQr, container.textContent).toHaveBeenCalled());
    await vi.waitFor(() => expect(dependencies.push).toHaveBeenCalledWith(path));
    expect(track.stop).toHaveBeenCalled();
    expect(container.querySelector("video").srcObject).toBeNull();
  } finally {
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: current });
  }
});
