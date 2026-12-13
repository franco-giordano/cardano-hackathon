# Yapa

Yapa helps local shops fund a project by pre-selling credits customers can
redeem at the shop. Customers contribute ADA to an on-chain escrow. When the
campaign ends, settlement pays the shop after the platform fee and starts the
vesting schedule. Activating a receipt pays any vested credits to the buyer and
locks the remainder with ContractsLibrary Linear Vesting. If the
platform cancels before settlement, contributors can recover their principal
and receipt deposits through individual refunds.

The project was scaffolded with [cardano-init](https://github.com/input-output-hk/cardano-init)
and uses [ContractsLibrary](https://github.com/input-output-hk/contracts-library)
for campaign settings, the version registry, and linear vesting. See the
[protocol specification](spec/yapa.md) and the [web app guide](frontend/README.md).

## Team Penglins

- [Franco Giordano](https://github.com/franco-giordano)
- [Nicolás Ferraro](https://github.com/NicoJFerraro)

## Preprod demo

Open the [Yapa demo](https://yapa-hackathon.vercel.app) on Cardano Preprod.

The Preprod catalogue uses the example shops in
[`frontend/seed/campaigns.json`](frontend/seed/campaigns.json). The seed opens
real campaigns and submits the sample contributions on Cardano Preprod.
Their deployment references and shop descriptions are published in Supabase.

Each campaign has its own minting policy ID and script address on Preprod.
The address links open the full address in Cardanoscan.

| Campaign | Minting policy ID | Script address |
| --- | --- | --- |
| Café Lo de Marta | `47b1037d8d54fd59b2b4dbd40c599fe34411173abe5920709143b0a6` | [`addr_test1wprmzqma3…fsc6jnam`](https://preprod.cardanoscan.io/address/addr_test1wprmzqma34206kdjkndagrzenl35gygh82l9jgrsj9pmpfsc6jnam) |
| Panadería La Espiga | `9bcd664129540335b1a8ae6c0a22561114f0e1ef840b8f403b320cc2` | [`addr_test1wzdu6ejp9…ssc74c9g`](https://preprod.cardanoscan.io/address/addr_test1wzdu6ejp992qxdd34zhxcz3z2cg3fu8pa7zqhr6q8veqessc74c9g) |
| Gimnasio Barrio Fuerte | `793916cb989b06017a0155c8801119d63560aea4c94468a03f655b93` | [`addr_test1wpunj9ktn…ycn0k7yx`](https://preprod.cardanoscan.io/address/addr_test1wpunj9ktnzdsvqt6q92u3qq3r8tr2c9w5ny5g69q8aj4hycn0k7yx) |
| Librería El Gato Negro | `d5876af31471c01b5b4bb44e3a2b8111a67634a5bcdba2d9723c4d14` | [`addr_test1wr2cw6hnz…9qp59lxu`](https://preprod.cardanoscan.io/address/addr_test1wr2cw6hnz3cuqx6mfw6yuw3tsyg6va355k7dhgkewg7y69qp59lxu) |
| Pizzería La Nonna | `e85e31d27d766d656648fced462b1ca496704ae9307897babae5fec6` | [`addr_test1wr59uvwj0…3s7zhk8l`](https://preprod.cardanoscan.io/address/addr_test1wr59uvwj04mx6etxfr7w633trjjfvuz2ayc839a6htjla3s7zhk8l) |
| Heladería Don Tito | `3ece6199f362ca25067a4bfe1afc54dbe4c37d587ddf70f89fa64f17` | [`addr_test1wqlvucve7…9c74mpv9`](https://preprod.cardanoscan.io/address/addr_test1wqlvucve7d3v5fgx0f9luxhu2nd7fsmatp7a7u8cn7ny79c74mpv9) |

Follow the [Preprod seed and import instructions](frontend/README.md#import-preprod-campaigns).
The [storage guide](frontend/README.md#storage) covers the Supabase credentials and image migration.
For an existing campaign, use the
[registry upgrade commands](off-chain/README.md#upgrade-an-existing-campaign).

## Architecture

```
cardano-hackathon/
├── Justfile                    # Task orchestration
├── AGENTS.md                   # Guidance for AI coding agents (CLAUDE.md imports it)
├── on-chain/                   # Aiken
├── off-chain/                  # MeshJS (TypeScript)
├── infra/                      # Cardano Node API (cardano-up)
├── frontend/                   # Yapa web app (Next.js)
├── devnet/                     # Yaci DevKit (TypeScript)
├── blueprint/                  # CIP-57 Plutus blueprint (drop or build plutus.json here)
├── spec/                       # Protocol specification (plain Markdown)
└── README.md
```

## Quick Start

```bash
just build    # Build the contracts and off-chain library
just test     # Run Aiken, MeshJS, Next.js and devnet tests
just clean    # Remove build artifacts
```

## Development

`build`, `test`, and `clean` run from the top level. Some components also expose a long-running `dev` — a watch mode, a local devnet, or a REPL. Not every component has one (it's optional), so check with `just -f <dir>/Justfile --list` and run it directly, e.g. `just -f <dir>/Justfile dev`.

When a component provisions a local devnet, its `dev` writes the connection details into `.env` and the off-chain component connects to it automatically; with no local devnet it falls back to Demeter's Blockfrost-compatible API (needs `DEMETER_API_KEY`). You never wire this by hand — it follows the presence of `INDEXER_URL` in `.env`.

## On-chain: Aiken

The `on-chain/` directory contains the smart contract logic written in Aiken.

```bash
just build-on-chain
just test-on-chain
```

## Off-chain: MeshJS

The `off-chain/` directory contains the transaction building and submission logic written in TypeScript.

```bash
just build-off-chain
just test-off-chain
```

For the Yapa campaign CLI and a local end-to-end run, see the [off-chain guide](off-chain/README.md).

## Continuous integration

[GitHub Actions](.github/workflows/ci.yml) runs two independent checks on pushes to `main` and pull requests.

- **Aiken + CLI** checks that the CLI starts without a blueprint, checks Aiken formatting and tests, generates the CIP-57 blueprint, then tests and builds the off-chain library with it.
- **Next.js** runs unit tests, lint, type checking and the production build from a checkout without a blueprint.

Both checks run without Cardano credentials. Use `CARDANO_INIT_REQUIRE_DEVNET=1 just test-integration` for the live Yaci suite.

## Devnet: Yaci DevKit

The `devnet/` directory runs a local throwaway chain via Yaci DevKit. `just test-integration` spins it up, runs an integration smoke test, and tears it down; `just -f devnet/Justfile dev` starts a persistent devnet that off-chain components connect to automatically (via `.env`).

```bash
just test-integration
```

## Infrastructure

`infra/` uses Docker and `cardano-up` to run a Cardano node and expose its API
for the configured network. See the [infrastructure guide](infra/README.md).

## Network

For a fresh checkout, copy [`.env.example`](.env.example) to `.env`. Keep your
existing `.env` if you already have one. The template defaults to **preview**:

```bash
CARDANO_NETWORK=preview
```
To target a different network, edit that one line to `preview`, `preprod`, or `mainnet` and re-run your component's `just` task. Public networks also require a [Demeter](https://demeter.run) API key for that network (`DEMETER_API_KEY`) — set it in `off-chain/.env.local` or export it in your shell.
