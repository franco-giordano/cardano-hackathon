# Frontend — Adelanto

The product page: Next.js (App Router) and TypeScript. It connects a CIP-30
browser wallet (Lace, Eternl) and uses the off-chain library, imported as the
linked package `cardano-hackathon-off-chain` (`file:../off-chain`).

```bash
just frontend                      # from the repository root
just -f frontend/Justfile dev      # the same, from anywhere
```

Both build the off-chain library first, install dependencies when needed and
serve the page at http://localhost:3000. Needs Node 22 or newer.

| Target | What it does |
| --- | --- |
| `dev` | Serve the page with live reload |
| `build` | Production build |
| `test` | Type-check and lint |
| `clean` | Remove `node_modules` and `.next` |

## Screens

| Address | Screen | Who uses it |
| --- | --- | --- |
| `/` | Explorar: the open campaigns | Buyer |
| `/campana/[id]` | A campaign: goal, bonus, buy credits, how they are delivered, the shop's reputation | Buyer |
| `/mis-creditos` | The buyer's credits per shop: what can be spent today and what is still to come; redeem or get a refund | Buyer |
| `/canjear/[id]` | The code the shop scans to confirm a purchase | Buyer |
| `/comercio` | The shop's panel: what it received, the credits it owes, confirm redemptions | Shop |
| `/comercio/verificacion` | The shop's reputation: its level and the checks it has passed | Shop |
| `/comercio/crear` | Set up a campaign in four steps | Shop |

The interface is in Argentine Spanish and avoids chain vocabulary on purpose:
people buy "créditos" with "plata", they never see a token or an address.

## Layout

- `app/` — one folder per screen, the root layout and `globals.css`, which
  declares the design tokens (colours, type scale, spacing).
- `components/` — shared pieces. `billetera-contexto.tsx` holds the wallet
  connection for every screen; `accion.tsx` is the button behind every
  transaction; `vale-*.tsx` are the yellow voucher forms.
- `lib/campanas.ts` — **demo data**. The screens read campaigns and the buyer's
  credits from here until the off-chain library reads them from chain; its
  shapes follow the campaign datum.
- `lib/reputacion.ts` — the reputation levels, the checks behind them and the
  least extra each level has to give. The checks every demo shop has passed
  are made up; nothing verifies them yet.
- `lib/formato.ts` — how amounts are written on screen.

Every amount on screen comes from `cardano-hackathon-off-chain/math`, the same
arithmetic the validator checks. Mesh is several megabytes, so only the wallet
connection loads it, with a dynamic `import()` after the page is up.

## What is not wired yet

The buttons that send a transaction (buy, redeem, refund, publish) go through
`BotonAccion` and, for now, only explain that the action is not live. Each becomes a call to the matching builder of the off-chain library.

## Working on it

- After changing `off-chain/src`, rebuild it (`just -f off-chain/Justfile
  build`); the page picks up the new `dist/` on reload.
- Under WSL with the repository on a Windows drive (`/mnt/c/...`), edits made
  from Windows raise no file events inside Linux, so the dev server does not
  reload on its own. Keep the repository in the Linux filesystem, or `touch`
  the changed files from WSL.
- The screens were designed in Google Stitch (design system "Talonario
  Porteño"); `globals.css` keeps the same token names, so a Stitch screen's
  markup ports over with its classes unchanged.
