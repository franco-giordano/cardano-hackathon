# Yapa protocol specification

Yapa lets a merchant raise money by pre-selling credits for future
purchases at that merchant. The fundraising target is informational. The
merchant receives one payment at settlement, and customers can claim credits
as they vest linearly. This spec describes the Aiken validator and its web
flow.

## Actors and terms

The platform approves the merchant and campaign terms based on off-chain
merchant checks and reviews. The merchant and the platform sign to open a
campaign. The approved terms are immutable within this logic version and
include the merchant and payout addresses, treasury and fee, informational
target, optional contribution cap in ADA, deadline, credit bonus, reserve,
vesting duration, and the nonnegative delay before vesting starts. Later
reputation changes apply to future approvals.

An original buyer contributes ADA and receives a nontransferable receipt
containing the buyer's key hash and contribution principal.
The key recorded on the receipt authorizes activation and later claims. The
wallet may use a different key it controls for fees and change. Upon claiming,
the buyer receives transferable credit tokens that only the issuing merchant
can redeem. Other holders may receive the credits by transfer or marketplace
sale.

## Campaign lifecycle

From the web, the merchant signs a request with the proposed terms and keeps
a link to its status. The request stays off chain and outside the public
catalog. After review, the platform uses the CLI to prepare and sign the
opening, setting the deadline from the requested fundraising duration.
The merchant signs the same transaction from the status page. The campaign
appears in the catalog once the opening is confirmed on chain.

| Operation | Conditions and result |
| --- | --- |
| Open | Approved by the merchant and platform while unpaused, before the deadline. The campaign enters Fundraising. |
| Contribute | A buyer signs and deposits principal into escrow before the deadline, while unpaused and within the optional ADA cap. Each contribution creates an authenticated receipt. The campaign has no receipt-count limit. |
| Settle | Anyone may settle once at or after the deadline. The transaction pays the platform fee and all net proceeds to the merchant, even below the target. It records the settlement time and clears escrow without spending receipts or issuing credits. A zero-contribution campaign closes without a payout. |
| Activate receipt | The original buyer signs to spend one receipt per campaign in a transaction that references the authenticated Settled state. The transaction burns the receipt token, mints exactly the receipt's full credit balance, pays the vested portion to the buyer, and locks the rest with ContractsLibrary Linear Vesting. |
| Cancel | The platform signs while the campaign is still Fundraising, including after the deadline if settlement has not occurred. Cancellation changes the status to Cancelled and preserves the escrow and receipts. |
| Refund receipt | Anyone may process one outstanding receipt per campaign in a transaction spending the Cancelled state. It burns the receipt token, pays its original buyer the full principal and receipt deposit, and subtracts that principal and one receipt from the continuing state. The platform collects no fee and the buyer need not sign. |
| Claim vested credits | The original buyer signs to withdraw up to the vested, unclaimed balance. The vesting contract keeps the unvested balance locked. After vesting ends, the buyer can withdraw the whole remainder at any time. |
| Transfer or resell | The holder can transfer issued credits or list them. A sale pays the seller and delivers the listed credits to the buyer in one transaction. |
| Redeem | The issuing merchant and every holder key used for the redemption authorize it. The redeemed tokens are burned, and the merchant provides goods or services off chain. |

Settlement and cancellation consume the same state. Once paid, the merchant
can no longer be subject to this campaign's cancellation or refund. The
platform may delist credits in its own marketplace and decline future
campaigns from a merchant who stops fulfilling credits.

## Credit schedule and payments

The campaign datum stores the schedule as `vesting_delay_ms` (zero or greater)
and `vesting_duration_ms` (strictly positive). Vesting starts at the settlement
time plus the delay and ends one duration later. The credit amount for each
receipt in atomic units is
`floor(principal × (10,000 + bonus_bps) / 10,000)`. At the start, zero is
claimable. During vesting, the cumulative vested amount is
`floor(face_value × elapsed / duration)`. At the end, the full face value
has vested. Each claim can withdraw what has vested minus what was already
claimed.

Activation calculates the vested amount using the finite lower bound of its
validity interval. When that amount is positive, it goes to the buyer in an
output tagged with the receipt input reference. If any credits remain
unvested, a distinct Linear Vesting output holds exactly that amount and at
least the receipt deposit in ADA. Its datum records the original total and
schedule so future claims account for credits already paid. Activation
cannot share this output with a claim from an existing lock at the same
address with an identical datum. If the full balance has vested, the buyer
receives the receipt deposit with the credits.

The buyer is both beneficiary and locker. The library requires a recovery
timestamp after the end, so activation sets it one millisecond later.
Both spending paths require the buyer's authorization, and the claim path
remains available after that timestamp. The buyer can recover the deposit
with the final claim.

Payout and commission outputs are tagged with the state input reference.
Refunds are tagged with their receipt input reference. The mint map must
match the selected transition exactly. A refund is available only after
cancellation. The remaining escrow and count always account for all
unrefunded receipts. The state count tracks receipts during fundraising and
after cancellation. Settlement resets the count as the outstanding receipts
can be activated independently using the same state reference.

The approved reserve is a floor. Every campaign state output holds at
least the reserve plus escrow. A state transition preserves the full
non-escrow balance of the previous state output and can add ADA to meet the
ledger minimum. A receipt deposit can also exceed the approved reserve.
Refunds and activation account for the actual ADA held in the receipt.

The deadline bounds contribution and settlement validity. Settlement uses
a finite validity window of up to five minutes and records its lower bound.
A claim uses its own finite lower bound to compute the vested balance. Fees,
collateral and minimum-ADA top-ups are funded separately from principal.
Before signing a settlement, the web app shows the network fee and the
additional ADA needed across the state and payout outputs.

## Token identity and existing campaigns

New campaigns use the asset names `YAPA_STATE`, `YAPA_RECEIPT`, and
`YAPA_CREDIT`. These bytes are part of the on-chain asset identity. Campaigns
created with the previous asset names cannot be operated by these builders or
made equivalent by changing a label or republishing. Preserve the previous
application and deployment records for existing funds, receipts, and credits;
open new campaigns separately after planning their lifecycle. A logic upgrade
requires explicit compatibility or migration of every outstanding asset.

## ContractsLibrary composition and upgrades

The CIP-57 blueprint exposes three script purposes for Yapa.

| Entry | Parameters in order | Responsibility |
| --- | --- | --- |
| `campaign.campaign.mint` | Registry Settings NFT policy, then asset name | Stable minting policy. Forwards to the registered version. |
| `campaign.campaign.spend` | Same as mint | Stable spending address. Forwards to the registered version. |
| `campaign.campaign_logic.withdraw` | Original merchant seed reference, campaign Settings NFT policy and asset name, registry Settings NFT policy and asset name | Versioned logic. A zero withdrawal validates every delegated spend and mint. |

Receipt activation uses the precompiled Linear Vesting validator bundled with
`@contracts-library/meshjs` 0.2.0 and the datum type from the pinned
ContractsLibrary Aiken package.

Use a separate ContractsLibrary Settings registry per campaign. Its
`current` value is a map with exactly one entry, from the stable campaign
script hash to the active logic's script hash. Deploy it with upgrade
authorization and a positive apply delay. Register each logic version's
reward credential before activating it. The CLI checks the latest registration
certificate and can propose a previously registered logic without registering
it again. Configure the registry using
ContractsLibrary Settings propose/apply. Upgrading repoints the registry
after the delay, preserving the campaign address and all existing token
identities. A replacement must understand outstanding state, receipts and
offers, or validate their migration. Registry governance controls the rules
for existing funds, so its authority can replace the protections enforced by
the current logic. A previous deployment without this forwarder cannot be
upgraded through the registry.

Deployments with the version registry and the receipt format documented here
can enable activation with payout by upgrading the registered logic.
Existing receipts and vesting outputs remain valid. Deploy the new builder
with the new logic. Older deployments that use incompatible encodings for
campaign terms, receipts, or redeemers need a fresh deployment.

A separate campaign Settings reference supplies the fee, treasury, current
platform key, pause flag and bonus ceiling when relevant. Creation consumes
the original seed. The fee and treasury fixed at creation are used for
settlement. The current platform key authorizes cancellation. Pausing gates
openings and contributions.

The campaign address holds the state NFT with the reserve and escrow, receipt
tokens with their separate deposits, and marketplace offers with listed
credits and their listing deposits. Buying an offer pays the asking price
and returns the listing deposit to the seller. Withdrawing an offer requires
the seller's signature and returns its value. A marketplace delisting does
not spend the listing.

Campaign state updates serialize contributions, settlement, cancellation,
refunds, and redemptions. Concurrent refunds must use the latest escrow
state before submitting. Receipt activation reads the settled state as a
reference input, so different receipts can activate concurrently. Vesting
claims spend individual locks. The [MeshJS CLI](../off-chain/README.md) can
build and submit these transactions. The web app prepares them for a CIP-30
wallet to sign.

## Web flow

The web app loads the catalog from the deployments registered for the
configured network and queries their state from the indexer. Merchant
descriptions are stored off chain. The contribution form shows ADA and uses
the terms recorded in the on-chain state. The holder signs in their CIP-30
wallet. The receipt appears in **Mis créditos** (My credits) after
confirmation.

**Explorar** (Explore) separates open campaigns from closed ones. A campaign
stays open until it is settled or cancelled, even after its deadline. Closed
campaigns are sorted from most to least recent: by settlement time or, if
cancelled, by deadline, because cancellation records no date.

The web app computes how many credits a contribution has vested with the same
formula the vesting contract validates
(`floor(total × (now − start) / (end − start))`), and always reports it by
day: how much the holder will have at the end of each day. On the campaign
page, the contributions of one wallet are added up in a single chart, with
the pace in one sentence ("unos 2 créditos por día, del 12/12 al 5/2", about
2 credits a day, from 12/12 to 5/2). **Mis créditos** summarizes each campaign
with the totals of all the wallet's contributions.

Campaigns opened from the web app ask for a duration in weeks and open with
that vesting duration and no initial delay. Before settlement the dates are
estimates counted from the deadline, the earliest moment the campaign can be
settled. Afterwards the exact dates come from the recorded settlement time
and are written into a vesting output if activation leaves unvested credits.

The web app finds outstanding receipts and vesting outputs across the payment
keys controlled by the connected wallet. The wallet's current change address
can differ from the key that owns a receipt or vesting output. Vesting outputs hold the pending balance. The web app recovers the
original contribution with `ceil(credits × 10,000 / (10,000 + bonus_bps))`.
The result is exact because the bonus is never negative. Once the buyer has
received the full balance, the contribution drops out of the pending balance.

A campaign can be settled from the web app once its deadline passes. In
**Mis créditos**, the buyer can activate each receipt and receive the credits
already vested in the same transaction. The buyer can withdraw credits that
vest later or request a refund for each cancelled receipt. A wallet that
submits these transactions pays the network fee. The holder can request
redemption of claimed credits. The redemption is submitted once the holder
and the merchant have signed the same transaction. The platform wallet can
cancel a fundraising campaign from its campaign page.

On the local devnet, the opening approval is signed with a platform test
account. On public networks, the catalog includes the deployments approved
and opened by the platform and the merchant.
