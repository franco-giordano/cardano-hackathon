# Adelanto

Adelanto helps local shops fund a project by pre-selling credits customers can
redeem at the shop. Customers contribute ADA to an on-chain escrow. When the
campaign ends, settlement pays the shop after the platform fee and issues credits
that vest over time. If the platform cancels before settlement, contributors get
their deposits back in the same transaction.

The project was scaffolded with [cardano-init](https://github.com/input-output-hk/cardano-init)
and uses [ContractsLibrary](https://github.com/input-output-hk/contracts-library)
for campaign settings, the version registry, and linear vesting. See the
[protocol specification](spec/adelanto.md) and the [web app guide](frontend/README.md).

## Team Penglins

- [Franco Giordano](https://github.com/franco-giordano)
- [Nicolás Ferraro](https://github.com/NicoJFerraro)

## Preprod deployment

**Taller del Sur** is a demo campaign for a carpentry workshop in Barracas. It
opened with a target of 104 tADA and a 14.72% credit bonus. Its
[public deployment record](frontend/.adelanto/preprod/taller-del-sur.json)
contains the parameters used to derive the campaign scripts.

| Script | Preprod address | Policy ID or script hash |
| --- | --- | --- |
| Adelanto campaign (spend and mint) | `addr_test1wrzawgft8hwe7hfqs0p32jmh0xxg5w8azwnuz4tgh099ggg0jvxfx` | Policy ID `c5d7212b3ddd9f5d2083c3154b77798c8a38fd13a7c15568bbca5421` |
| Adelanto campaign logic (withdrawal) | `stake_test17rd86vsc2zuhvyqw9ua444ghz4p85utndggvyzl2gxgy9lgygxtxv` | Script hash `da7d321850b976100e2f3b5ad51715427a71736a10c20bea419042fd` |
| ContractsLibrary campaign Settings | `addr_test1wzkv3s9sgd2yr5szvrudp42t27acssxn95ledsxxaz998csc9jc40` | Policy ID `acc8c0b0435441d20260f8d0d54b57bb8840d32d3f96c0c6e88a53e2` |
| ContractsLibrary version registry | `addr_test1wredupfhvlh7xrj8lwd5cprq8xv2ry0t3lq8qrqj3mp29sclndjxa` | Policy ID `f2de053767efe30e47fb9b4c04603998a191eb8fc0700c128ec2a2c3` |
| ContractsLibrary Linear Vesting (used at settlement) | `addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq` | Script hash `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |

The deployment transactions are available on Cardanoscan.
[Campaign Settings](https://preprod.cardanoscan.io/transaction/053b59adb1dd1a11a9253b3204941830ae164b67460c66532ab60017e0b8db1a) ·
[Registry and logic registration](https://preprod.cardanoscan.io/transaction/8ad58877020863817f10b96f752d5d38e3159d9851201d6d1c957bccb7ecbac8) ·
[Campaign opening](https://preprod.cardanoscan.io/transaction/684263a699c72d54abcb28d255f5661b7991fdbd013fad2c2edc7b83bda8cfbb)

### Run the frontend on Preprod

Provide your own Preprod `DEMETER_API_KEY` in `frontend/.env.local` or export it
in your shell. See [`.env.example`](.env.example) for the shared network settings.
Set the Supabase project credentials and apply the database migrations.
See the [frontend storage guide](frontend/README.md#storage). Then import the
demo and start the app from the repository root.

```bash
just -f frontend/Justfile seed-preprod
CARDANO_NETWORK=preprod INDEXER_URL='' just frontend
```

The demo route is [Taller del Sur](http://localhost:3000/campana/taller-del-sur).
The current frontend still calls the previous credit schedule API, so the route
returns an error with the current build. The campaign is live on Preprod and can
be inspected through the Cardanoscan links above.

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
