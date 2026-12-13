# Adelanto

Adelanto helps local shops fund a project by pre-selling credits customers can
redeem at the shop. Customers contribute ADA to an on-chain escrow. When the
campaign ends, settlement pays the shop after the platform fee and starts the
vesting schedule. Activating a receipt pays any vested credits to the buyer and
locks the remainder with ContractsLibrary Linear Vesting. If the
platform cancels before settlement, contributors can recover their principal
and receipt deposits through individual refunds.

The project was scaffolded with [cardano-init](https://github.com/input-output-hk/cardano-init)
and uses [ContractsLibrary](https://github.com/input-output-hk/contracts-library)
for campaign settings, the version registry, and linear vesting. See the
[protocol specification](spec/adelanto.md) and the [web app guide](frontend/README.md).

## Team Penglins

- [Franco Giordano](https://github.com/franco-giordano)
- [Nicolás Ferraro](https://github.com/NicoJFerraro)

## Preprod demo

The Preprod catalogue uses the example shops in
[`frontend/seed/campaigns.json`](frontend/seed/campaigns.json). The seed opens
real campaigns and submits the sample contributions on Cardano Preprod.
Their deployment references and shop descriptions are published in Supabase.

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
├── frontend/                   # Adelanto web app (Next.js)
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

For the Adelanto campaign CLI and a local end-to-end run, see the [off-chain guide](off-chain/README.md).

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
