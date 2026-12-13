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
Their [deployment records](frontend/.yapa/preprod/) hold the parameters every
address and policy ID below derives from.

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

Each campaign also has a logic script, which runs as a withdrawal, and a
ContractsLibrary version registry that names the logic in force. All six
share one campaign Settings instance and the Linear Vesting script.

| Campaign | Logic script (withdrawal) | Logic script hash | Version registry address | Registry policy ID |
| --- | --- | --- | --- | --- |
| Café Lo de Marta | `stake_test17qum6kgrkuylj8l7z76pvxwzu27lhnkerrmee48v3t462cgey6470` | `39bd5903b709f91ffe17b41619c2e2bdfbced918f79cd4ec8aeba561` | [`addr_test1wq40265sfa8l5qkwhwnyg3fa4jnz7ve6xz0ftnrmxx7whtqrsmvgn`](https://preprod.cardanoscan.io/address/addr_test1wq40265sfa8l5qkwhwnyg3fa4jnz7ve6xz0ftnrmxx7whtqrsmvgn) | [`2af56a904f4ffa02cebba644453daca62f333a309e95cc7b31bcebac`](https://preprod.cardanoscan.io/tokenPolicy/2af56a904f4ffa02cebba644453daca62f333a309e95cc7b31bcebac) |
| Gimnasio Barrio Fuerte | `stake_test17qxpfvjcs4d2kf3wjcmqtu5nkxmj883jrcut5kxwlljwcks5lr7cj` | `0c14b258855aab262e963605f293b1b7239e321e38ba58ceffe4ec5a` | [`addr_test1wrswf8xus80qr6c9nv5g48dqn6q5z2788znm6dem2zcpl5gs25hj8`](https://preprod.cardanoscan.io/address/addr_test1wrswf8xus80qr6c9nv5g48dqn6q5z2788znm6dem2zcpl5gs25hj8) | [`e0e49cdc81de01eb059b288a9da09e81412bc738a7bd373b50b01fd1`](https://preprod.cardanoscan.io/tokenPolicy/e0e49cdc81de01eb059b288a9da09e81412bc738a7bd373b50b01fd1) |
| Heladería Don Tito | `stake_test17pl5ys4zphgw52wal6s6txy4vp7ej3p2t5ngan2e7apdsrsdulxxx` | `7f4242a20dd0ea29ddfea1a59895607d99442a5d268ecd59f742d80e` | [`addr_test1wz607t8mgxtmtradntpmhw33pryy5nnwp2kquz06y8umw7cxsdxdp`](https://preprod.cardanoscan.io/address/addr_test1wz607t8mgxtmtradntpmhw33pryy5nnwp2kquz06y8umw7cxsdxdp) | [`b4ff2cfb4197b58fad9ac3bbba3108c84a4e6e0aac0e09fa21f9b77b`](https://preprod.cardanoscan.io/tokenPolicy/b4ff2cfb4197b58fad9ac3bbba3108c84a4e6e0aac0e09fa21f9b77b) |
| Librería El Gato Negro | `stake_test17pwyuxwa769g8v8ppte2nsa007pcjgqpd2a4m52t88ww8esakd6tt` | `5c4e19ddf68a83b0e10af2a9c3af7f838920016abb5dd14b39dce3e6` | [`addr_test1wpgqql837p6x6kdczd03w88p5xlw4cde948gh859wkx2rcg8umj0t`](https://preprod.cardanoscan.io/address/addr_test1wpgqql837p6x6kdczd03w88p5xlw4cde948gh859wkx2rcg8umj0t) | [`50007cf1f0746d59b8135f171ce1a1beeae1b92d4e8b9e85758ca1e1`](https://preprod.cardanoscan.io/tokenPolicy/50007cf1f0746d59b8135f171ce1a1beeae1b92d4e8b9e85758ca1e1) |
| Panadería La Espiga | `stake_test17q3xxys7kcgmx226vrcl7dlapdl55tuaavtzdytd5kp25xcekrypl` | `2263121eb611b3295a60f1ff37fd0b7f4a2f9deb1626916da582aa1b` | [`addr_test1wz230hc873ffpdnu59cm29q89aueuqfd2z0cu8x2w8fl94qx3zlt8`](https://preprod.cardanoscan.io/address/addr_test1wz230hc873ffpdnu59cm29q89aueuqfd2z0cu8x2w8fl94qx3zlt8) | [`9517df07f45290b67ca171b514072f799e012d509f8e1cca71d3f2d4`](https://preprod.cardanoscan.io/tokenPolicy/9517df07f45290b67ca171b514072f799e012d509f8e1cca71d3f2d4) |
| Pizzería La Nonna | `stake_test17rrh6wfprgeehys60e57cqwuhmrqvkxpjh0dq7hu22jffgsrjk7g3` | `c77d39211a339b921a7e69ec01dcbec60658c195ded07afc52a494a2` | [`addr_test1wpdja7lu0wq3tr7wn3ae5pzzg0tudndwjn2l97sqck2qc3supnld8`](https://preprod.cardanoscan.io/address/addr_test1wpdja7lu0wq3tr7wn3ae5pzzg0tudndwjn2l97sqck2qc3supnld8) | [`5b2efbfc7b81158fce9c7b9a044243d7c6cdae94d5f2fa00c5940c46`](https://preprod.cardanoscan.io/tokenPolicy/5b2efbfc7b81158fce9c7b9a044243d7c6cdae94d5f2fa00c5940c46) |

| Shared script | Address | Policy ID or script hash |
| --- | --- | --- |
| ContractsLibrary campaign Settings | [`addr_test1wrpaphvyqknyxewyc8hfvwsz2msxxq6uvrxk943x6dpkulg8tag94`](https://preprod.cardanoscan.io/address/addr_test1wrpaphvyqknyxewyc8hfvwsz2msxxq6uvrxk943x6dpkulg8tag94) | Policy ID [`c3d0dd8405a64365c4c1ee963a0256e063035c60cd62d626d3436e7d`](https://preprod.cardanoscan.io/tokenPolicy/c3d0dd8405a64365c4c1ee963a0256e063035c60cd62d626d3436e7d) |
| ContractsLibrary Linear Vesting | [`addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq`](https://preprod.cardanoscan.io/address/addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq) | Script hash `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |

### Run the frontend on Preprod

You need a Preprod provider key of your own and a Supabase project, which
stores the catalogue, the photos and the transactions waiting for a second
signature. The local Supabase stack runs on Docker.

1. Build the contracts and the off-chain library.

   ```bash
   just build
   ```

2. Copy [`.env.example`](.env.example) to `.env` and set
   `CARDANO_NETWORK=preprod`. Leave `INDEXER_URL` blank.

3. Start Supabase and note the API URL and the secret key it prints. The
   first start downloads its images and takes a few minutes.

   ```bash
   cd frontend
   npm ci
   npx supabase start
   ```

4. Create `frontend/.env.local` with the three values.

   ```bash
   DEMETER_API_KEY=your_preprod_key
   SUPABASE_URL=http://127.0.0.1:54321
   SUPABASE_SECRET_KEY=the_secret_key_supabase_printed
   ```

   `DEMETER_API_KEY` is a [Demeter](https://demeter.run) key for its
   Blockfrost-compatible Preprod API.

5. From the repository root, import the deployment records into Supabase and
   start the web app.

   ```bash
   just -f frontend/Justfile seed-preprod
   just frontend
   ```

Open <http://localhost:3000> and connect a Preprod wallet such as Lace. The
import reads the committed records and writes no transactions. To deploy
campaigns of your own instead, follow the
[Preprod seed and import instructions](frontend/README.md#import-preprod-campaigns).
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
just frontend # Serve the web app at http://localhost:3000
```

`just frontend` needs a chain and a Supabase project to read from. See
[Run the frontend on Preprod](#run-the-frontend-on-preprod), or the
[frontend guide](frontend/README.md) for a local devnet.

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
