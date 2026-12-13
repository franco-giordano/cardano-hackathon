# Adelanto CLI

The CLI reads and submits Adelanto transactions through MeshJS. It uses the
CIP-57 blueprint built from the Aiken contracts and queries the configured
indexer for live campaign state, receipts, vesting outputs, offers and credit
balances.

## Run it on a local chain

From the repository root, build the blueprint and start Yaci DevKit:

```sh
just build-on-chain
just -f devnet/Justfile dev
```

In another terminal, run either flow:

```sh
just -f off-chain/Justfile adelanto demo settle
just -f off-chain/Justfile adelanto demo cancel
```

Each run generates distinct platform, merchant and buyer wallets and funds
them with the devnet faucet. The commands submit actual transactions to the
local Cardano node and print their transaction hashes. The settlement flow
raises 20 ADA against a 100 ADA target, waits for the deadline, pays the
merchant, activates the receipt partway through the schedule to receive the
vested credits, and redeems some of those credits. The
cancellation flow returns the buyer's principal and receipt deposit.

`adelanto demo web <seed.json> <folder>` opens the campaigns listed in a seed
file and writes one `<id>.json` per campaign into the folder, for a web app
to read. Seed terms accept `vestingDurationSeconds` and `vestingDelaySeconds`.
Existing seeds derive their duration from `installments × intervalSeconds`
with zero delay. The web app's own `seed` task runs this command.
On Preprod, use `adelanto seed-preprod <seed.json> <folder>` with the configured
platform, merchant and buyer wallets. This records the deployment before
opening each campaign so a retry can continue from the same registry. It
tops up the campaign's raised amount to the seed value if it is below it.
See the [frontend guide](../frontend/README.md).

The devnet task writes the connection into the root `.env`. With
`INDEXER_URL` blank, manual commands use the configured public provider and
network. For Preview, set `CARDANO_NETWORK=preview` and `DEMETER_API_KEY`, and
use Preview-funded wallets.

## Run each transaction yourself

For manual transactions, supply `PLATFORM_MNEMONIC`, `MERCHANT_MNEMONIC`
and `BUYER_MNEMONIC` through the shell or `off-chain/.env.local` as needed.
The local wallet command can fund each address through Yaci's faucet. Give
each wallet at least two ADA UTxOs so it can pay and provide collateral.

```sh
just -f off-chain/Justfile adelanto wallet platform 100
just -f off-chain/Justfile adelanto wallet platform 10
just -f off-chain/Justfile adelanto wallet merchant 100
just -f off-chain/Justfile adelanto wallet merchant 10
just -f off-chain/Justfile adelanto wallet buyer 100
just -f off-chain/Justfile adelanto wallet buyer 10

just -f off-chain/Justfile adelanto settings-init /tmp/adelanto-settings.json 400 5000
just -f off-chain/Justfile adelanto prepare /tmp/adelanto-settings.json /tmp/adelanto-campaign.json
just -f off-chain/Justfile adelanto open /tmp/adelanto-campaign.json '<future UTC ISO timestamp>' 100000000 2500 120 0
just -f off-chain/Justfile adelanto contribute /tmp/adelanto-campaign.json 20000000
just -f off-chain/Justfile adelanto show /tmp/adelanto-campaign.json
```

The opening example vests credits over 120 seconds with zero start delay.
The duration and delay arguments are both in seconds. At the deadline, use
`settle` to pay the merchant and start the vesting schedule. Use `activate`
with the original buyer's wallet to receive the credits vested so far and
lock the remainder in ContractsLibrary Linear Vesting on the original schedule.
If all credits have vested, activation also returns the receipt's ADA deposit.
Use `show` to see each vesting output's `remaining` and `claimable` balances.
It accepts a payment address to filter receipts and vesting outputs and show
that wallet's issued balance.

```sh
just -f off-chain/Justfile adelanto settle /tmp/adelanto-campaign.json
just -f off-chain/Justfile adelanto show /tmp/adelanto-campaign.json '<buyer address>'
just -f off-chain/Justfile adelanto activate /tmp/adelanto-campaign.json '<receipt txhash#index>'
just -f off-chain/Justfile adelanto claim /tmp/adelanto-campaign.json '<vesting txhash#index>'
```

Use the current vesting `ref` from `show`. After a partial claim, `show`
returns the new reference for the remaining balance. A buyer can also wait
until the full balance has vested and receive it in a single activation. Use `cancel`
before settlement, then use `refund <campaign.json> <receipt txhash#index>`
to return each buyer’s principal and deposit. See `adelanto --help` for redemption,
transfers and marketplace commands. Amounts are in lovelace and atomic credit
units. For a tagged payment below the ledger's minimum output value, the
transaction payer covers the difference in ADA. Deployment files hold public
output references and are specific to a chain. Open the prepared campaign
before spending its selected merchant input in another transaction.

The platform approves the final campaign terms by signing the same opening
transaction as the merchant. For local manual testing, the single `open`
command has access to both role wallets. The library returns an unsigned
transaction for deployments that collect the signatures separately. Merchant
reputation checks and any bonus floor belong to the platform's approval
process. The contract's Settings still supplies the fee, treasury and bonus
ceiling. The CLI uses the platform wallet to pay for settlement and the
beneficiary's buyer wallet to sign and pay for claims.

## Upgrade an existing campaign

Build the blueprint and use the campaign's deployment JSON. The CLI also
accepts the web catalog file with its `deployment` wrapper. Use
`PLATFORM_MNEMONIC` for the registry authority. The example below targets
a seeded campaign in Preprod.

```sh
just build-on-chain
export CARDANO_NETWORK=preprod
export INDEXER_URL=''
campaign=../frontend/.adelanto/preprod/cafe-lo-de-marta.json

just -f off-chain/Justfile adelanto upgrade-status "$campaign"
just -f off-chain/Justfile adelanto upgrade-propose "$campaign" --dry-run
just -f off-chain/Justfile adelanto upgrade-propose "$campaign"
just -f off-chain/Justfile adelanto upgrade-status "$campaign"
```

The proposal registers the compiled logic's reward credential if needed and
submits the registry update together. A rollback to a previously registered
logic uses the existing credential. Once the chain reaches the reported
`proposal.applyAt`, activate the proposal and confirm `active` matches
`compiled`.

```sh
just -f off-chain/Justfile adelanto upgrade-apply "$campaign"
just -f off-chain/Justfile adelanto upgrade-status "$campaign"
```

A dry run builds the transaction without signing or submitting it.

Run the integration suite on a fresh Yaci chain with:

```sh
just build-on-chain
CARDANO_INIT_REQUIRE_DEVNET=1 just test-integration
```
