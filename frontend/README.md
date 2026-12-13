# Yapa frontend

Next.js and MeshJS. The web app reads campaign state, receipts and balances
from Cardano. Next.js prepares transactions with the off-chain library, the
CIP-30 wallet signs in the browser and the server submits the transaction to
the configured indexer. The screens show ADA and credits.

## All local with Yaci DevKit

This is one of the [three ways to run Yapa](../README.md#run-it), and the
one with no public network involved.


From the repository root, use one terminal to start the devnet.

```sh
just build-on-chain
just -f devnet/Justfile dev
```

Start the local Supabase stack in a second terminal and put its API URL and
server secret key in `frontend/.env.local`.

```sh
cd frontend
npm ci
npx supabase start
```

Once Yaci Store is ready, open the sample campaigns and start Next.js from
the repository root.

```sh
just -f frontend/Justfile seed
just frontend
```

Open [Yapa](http://localhost:3000) and connect **Yaci DevKit**. If you
need funds, open the [devnet wallet](http://localhost:10000/wallet) and top up
test ADA in two operations, for example 100 ADA and 10 ADA. That gives you
separate UTxOs to pay with and to leave as collateral. The CIP-30 SDK bundled
with Yaci uses that wallet's active account. Reconnect after switching
accounts.

`seed` opens the campaigns in [`seed/campaigns.json`](seed/campaigns.json).
Each entry has the campaign `id`, what the web app shows about the shop
(`presentation`), the opening terms (`terms`, with amounts in ADA) and what a
test buyer contributes right after opening (`contributedAda`). To add or
change campaigns, edit the file and run `seed` again. Campaigns already open
on chain are not opened again. Only their `presentation` is updated.

**Café Lo de Marta** stays open for one day on the local chain, and
**Heladería Don Tito** closes after half an hour, to try settlement without
waiting. **Pizzería La Nonna** has already reached its contribution cap. Buy
credits and check the receipt in **Mis créditos** (My credits) after
confirmation. To create a new campaign, submit it from **Tu comercio**. The
request uses the same approval flow on devnet, Preview, and Preprod.

With the wallet connected, the campaign page shows in **Tu aporte** (Your
contribution) how much you put in, a chart of the credits you will have
vested at the end of each day, and the pace at which they arrive. If you
contributed more than once, everything is added up. The dates are estimates
until the campaign is settled.

Credits vest gradually, with linear vesting: nothing when the campaign is
settled, everything at the end of the period and a straight line in between.
When creating a campaign, the shop chooses how many weeks it lasts. In the
seed, each campaign sets it in `vestingDurationSeconds` and
`vestingDelaySeconds`. Four last 8 or 24 weeks. **Café Lo de Marta** and
**Heladería Don Tito** vest everything within seconds, to try claiming
without waiting: for them the chart rises in a single day. This version of
the contracts changes the campaign format. Campaigns you opened with the
previous one do not show up in the web app: start a fresh devnet and run
`seed` again.

When the deadline passes, **Liquidar campaña** (Settle campaign) releases
the net funds raised to the shop and starts the vesting schedule. In
**Mis créditos**, **Activar cupón** sends the credits already vested to the
buyer's wallet in the same transaction. Any remaining credits stay in
ContractsLibrary Linear Vesting on the original schedule. If all credits
have vested, activation also returns the receipt's ADA deposit. The campaign
moves to **Cerradas** (Closed) at settlement, in
**Explorar** (Explore) and in **Tu comercio**, together with the cancelled
ones.
**Mis créditos** summarizes each campaign in a few lines: how much you
contributed in total, how much is left to claim and how much you can claim
now. **Retirar** (Claim) moves credits that have vested since activation or
the last claim to your wallet and is
signed by the contributor. If you contributed more than once, it asks for one
signature per contribution, because each one has its own vesting output. With
the credits in the wallet, the customer signs the redemption and shares its
QR code or link with the shop for the second signature. The link lasts until
the transaction expires. The platform wallet can cancel a fundraising campaign from the campaign
page. Buyers can request their refunds in **Mis créditos** after cancellation.

## Run it on Preprod

The [project README](../README.md#run-it) has the two Preprod setups: with a
local database, and with the hosted one behind the public demo. Connect a
funded wallet on Preprod.

## Approve campaign requests

The merchant submits the form and signs the request with their wallet. The
confirmation page has a link they can revisit to check its status. Requests
live in Supabase and are scoped to the configured chain. They appear in the
public catalog after the opening transaction is confirmed.

Run the approval CLI against the same Supabase project and Cardano network
as the site. Configure the funded `PLATFORM_MNEMONIC` in the CLI environment
and use the JSON from `yapa settings-init` for that platform and chain.
From the repository root:

```sh
npm --prefix frontend run storage -- requests
npm --prefix frontend run storage -- approve-request REQUEST_ID /absolute/path/to/settings.json
```

Review the terms printed by `requests` before approving. The second command
registers the campaign and signs its opening as the platform. It prints the
merchant's status link. The merchant opens that link and signs with the same
wallet they used to submit the request. They need ADA for the transaction
and collateral. The approval is valid for up to 24 hours on public networks
and up to three minutes on the local devnet. To renew an expired
approval the merchant hasn't submitted, run the same command again. The
fundraising deadline is set when the platform approves the request. Once
published, the merchant can add photos from the campaign page.

Apply the Supabase migrations before using this flow on an existing
deployment. For CLI setup without an existing Settings JSON, see
[the off-chain guide](../off-chain/README.md).

## Storage

The server stores campaigns, transaction drafts, and submissions in
Supabase Postgres. Set `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in
`frontend/.env.local` or the server environment. Use
[the environment template](.env.example) and keep the key server-side.
The build also uses `SUPABASE_URL` to configure the image host in Next.js.

The storage settings are independent of the Cardano settings. Campaigns,
drafts, and submissions are scoped to the public network name or to
`devnet-<zeroTime>` for the running Yaci generation. Each new Yaci genesis
starts with a fresh catalog. Seed and import commands use deployment JSON
as an input. Serving the catalog requires Supabase.

### Campaign photos

Merchants can attach up to eight photos when requesting a campaign. They sign
the request and its photo list once with their wallet. The server stages the
uploads in the private `campaign-request-images` bucket and copies them to the
public `campaign-images` bucket when the merchant submits the approved opening.
The first image is the cover. Visitors can browse the gallery in Explore and
on the campaign page. Merchants can edit the gallery after publication by
signing each change with their wallet. JPEG, PNG, and WebP uploads are limited
to 4 MiB and are published as 960 × 640 WebP without source metadata. Each image
needs alt text.

Seeding or importing a campaign copies its existing demo photo from
`frontend/seed/shops/` into the bucket the first time. To migrate photos for
campaigns already in Postgres after applying the migration, run from
`frontend/`:

```sh
npm run storage -- migrate-images preprod
```

Use the matching chain name for another environment. This command can be
rerun and leaves merchant-edited galleries as saved.

### Import Preprod campaigns

The six demo shops come from [the same seed as Yaci](seed/campaigns.json).
The seed opens them on Cardano Preprod and adds the configured 838 tADA in
demo contributions. Configure `DEMETER_API_KEY` and distinct, funded
`PLATFORM_MNEMONIC`, `MERCHANT_MNEMONIC`, and `BUYER_MNEMONIC` wallets for the
off-chain CLI. From the repository root:

```sh
just build-on-chain
CARDANO_NETWORK=preprod INDEXER_URL='' just -f off-chain/Justfile yapa \
  seed-preprod ../frontend/seed/campaigns.json ../frontend/.yapa/preprod
```

Configure the hosted app and the importer with `SUPABASE_URL` and
`SUPABASE_SECRET_KEY`. Import the deployments and shop
descriptions into that Supabase project:

```sh
just -f frontend/Justfile seed-preprod --dry-run
just -f frontend/Justfile seed-preprod
```

The files in `frontend/.yapa/preprod/` are recovery records for the
seeder and inputs for the importer. The hosted app reads its catalogue
from Supabase. To import just one campaign, use
`just -f frontend/Justfile import-campaign cafe-lo-de-marta`.

Each run reports created, updated, skipped, and rejected records. A repeated
import skips identical campaigns and updates presentation changes. A
different deployment for the same chain and slug is rejected. Both commands
use the files as inputs and preserve them as backups. Imports perform no
Cardano writes.

### Maintain the database schema

The pinned CLI is installed with the frontend's development dependencies.
Use the local Supabase stack to develop and test schema changes. From
`frontend/`:

```sh
npm ci
npx supabase start
npx supabase migration new describe_the_change
npx supabase migration up --local
npm run storage:types
just test-storage-integration
```

Commit each SQL migration together with the generated types. Treat applied
migrations as immutable and make fixes in new migrations. Keep real campaign
records out of migrations and perform imports explicitly.

Use the native [Supabase GitHub integration](https://supabase.com/docs/guides/deployment/branching/github-integration)
on the Yapa Preprod project with these settings.

| Setting | Value |
| --- | --- |
| Repository | `franco-giordano/cardano-hackathon` |
| Working directory | `frontend` |
| Production branch | `main` |
| Deploy to production | Enabled |
| Automatic branching | Disabled |

GitHub Actions starts a clean local database, applies migrations, checks
SQL permissions and constraints, runs the storage contracts, and verifies
the generated TypeScript types. Merging into `main` triggers schema
deployment through Supabase. Keep schema changes in the migration files
so the dashboard and local development follow the same history.

### Cut over Preprod

1. Merge the migrations and verify their deployment in Supabase.
2. Run the Preprod importer with Supabase settings, first with `--dry-run`
   and then without it. Run `npm run storage -- migrate-images preprod`
   from `frontend/` for any campaigns already stored in Postgres.
3. Deploy the frontend and check the catalog, photo editing with the
   merchant wallet, and a Preprod contribution and redemption.

Use `just -f frontend/Justfile cleanup-drafts` periodically with the
frontend's environment. It uses the current chain time for expiry and
keeps submitted or interrupted drafts for at least 24 hours after their
last update. Submission history survives cleanup.

## Read cache

The server uses Next.js `"use cache"` to share indexer reads among visitors
and preserve the public provider quota.

| Data | Shared per | Revalidated after |
| --- | --- | --- |
| Network and chain time | Network | 5 s |
| Campaign state | Chain and campaign | 20 s |
| Receipts and vesting outputs | Chain and campaign | 20 s |
| Credit balance | Chain, campaign and address | 20 s |

When a status check observes a known transaction in a block, it records
the confirmation in storage. Subsequent reads on any frontend instance
use the new campaign cache key. Preparing and submitting a transaction
read the current chain directly.

To measure indexer calls, start the server with `YAPA_MEASURE=1`.

## Tasks

| Task | Result |
| --- | --- |
| `just frontend` | Builds the off-chain library and starts Next.js |
| `just preprod` | Serves the web app against Preprod with a local database: starts Supabase, imports the Preprod campaigns and starts Next.js |
| `just -f frontend/Justfile seed` | Opens Yaci demo campaigns and synchronizes the catalog |
| `just -f frontend/Justfile test` | Runs TypeScript, ESLint, and offline storage tests |
| `just -f frontend/Justfile test-storage-integration` | Tests a running local Supabase stack |
| `just -f frontend/Justfile build` | Builds the production frontend |
