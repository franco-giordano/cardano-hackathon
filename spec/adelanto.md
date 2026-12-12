# Adelanto protocol specification

Adelanto lets a merchant raise money by pre-selling credits for future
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
The buyer signs to claim vested credits. Upon claiming, they receive
transferable credit tokens that only the issuing merchant can redeem. Other
holders may receive the credits by transfer or marketplace sale.

## Campaign lifecycle

| Operation | Conditions and result |
| --- | --- |
| Open | Approved by the merchant and platform while unpaused, before the deadline. The campaign enters Fundraising. |
| Contribute | A buyer signs and deposits principal into escrow before the deadline, while unpaused and within the campaign cap. One receipt is created per contribution. The validator allows at most eight contribution receipts per campaign so settlement or cancellation can consume them together. |
| Settle | Anyone may settle once at or after the deadline. The transaction pays the platform fee and all net proceeds to the merchant, even below the target. It consumes and burns all receipts and mints their full credit balances into separate ContractsLibrary Linear Vesting outputs. A zero-contribution campaign closes without a payout or credit issuance. |
| Cancel and refund | The platform signs while the campaign is still Fundraising, including after its deadline if settlement has not occurred. The same transaction spends and burns every receipt and pays its original buyer the full principal and receipt deposit. The platform keeps no fee. Buyers do not sign. An empty campaign needs no refund outputs. |
| Claim vested credits | The original buyer signs to withdraw up to the vested, unclaimed balance. The vesting contract keeps the unvested balance locked. After vesting ends, the buyer can withdraw the whole remainder at any time. |
| Transfer or resell | The holder can transfer issued credits or list them. A sale pays the seller and delivers the listed credits to the buyer in one transaction. |
| Redeem | The holder and issuing merchant authorize redemption. The redeemed tokens are burned, and the merchant provides goods or services off chain. |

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

Settlement requires one distinct output per receipt at the Linear Vesting
script address, even for identical contributions by the same buyer. Each
output holds exactly the receipt's credit amount in campaign tokens and
carries at least the receipt deposit in ADA. The deposit follows the vesting
output and the buyer can take the remainder with the final claim. The buyer
is both beneficiary and locker. The library requires a recovery timestamp
after the end, so settlement sets it one millisecond later. Both spending
paths require the buyer's authorization, and the claim path remains available
after that timestamp.

Payout and commission outputs are tagged with the state input reference.
Refunds are tagged with their receipt input reference. The mint map must
match the selected transition exactly. A refund is available only in the
cancellation transaction, which accounts for all escrow and outstanding
receipts.

The deadline bounds contribution and settlement validity. Settlement uses
a finite validity window of up to five minutes and records its lower bound.
A claim uses its own finite lower bound to compute the vested balance. Fees,
collateral and minimum-ADA top-ups are funded separately from principal.

## ContractsLibrary composition and upgrades

The CIP-57 blueprint exposes three script purposes for Adelanto.

| Entry | Parameters in order | Responsibility |
| --- | --- | --- |
| `campaign.campaign.mint` | Registry Settings NFT policy, then asset name | Stable minting policy. Forwards to the registered version. |
| `campaign.campaign.spend` | Same as mint | Stable spending address. Forwards to the registered version. |
| `campaign.campaign_logic.withdraw` | Original merchant seed reference, campaign Settings NFT policy and asset name, registry Settings NFT policy and asset name | Versioned logic. A zero withdrawal validates every delegated spend and mint. |

Settlement uses the precompiled Linear Vesting validator bundled with
`@contracts-library/meshjs` 0.2.0 and the datum type from the pinned
ContractsLibrary Aiken package.

Use a separate ContractsLibrary Settings registry per campaign. Its
`current` value is a map with exactly one entry, from the stable campaign
script hash to the active logic's script hash. Deploy it with upgrade
authorization and a positive apply delay. Register each logic version's
reward credential before activating it. Configure the registry using
ContractsLibrary Settings propose/apply. Upgrading repoints the registry
after the delay, preserving the campaign address and all existing token
identities. A replacement must understand outstanding state, receipts and
offers, or validate their migration. Registry governance controls the rules
for existing funds, so its authority can replace the protections enforced by
the current logic. A previous deployment without this forwarder cannot be
upgraded through the registry.

This development version changes the encoding of campaign terms, contribution
receipts, spend redeemers, and payment tags. Use a fresh deployment for this
version.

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
and redemptions. Vesting claims spend the individual locks without consuming
campaign state. The [MeshJS CLI](../off-chain/README.md) can build and submit
linear-vesting settlement and claim transactions. The web app prepares the
same transactions for a CIP-30 wallet to sign.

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
settled. Afterwards they are exact: the start and end that settlement wrote
into each vesting output.

While the campaign is fundraising, the web app reads the wallet's
contributions from its receipts. After settlement it reads them from the
vesting outputs that name the wallet as beneficiary. Those outputs hold the
credits, not the contributed amount, which the web app recovers with
`ceil(credits × 10,000 / (10,000 + bonus_bps))`. The result is exact because
the bonus is never negative. An output leaves the chain once everything has
been claimed, so the web app stops showing that contribution.

A campaign can be settled from the web app once its deadline passes. In
**Mis créditos**, the holder sees how much they can claim and signs to move
that balance to their wallet. Claiming the vested credits of several
contributions takes one transaction and one signature per contribution. The
holder can request redemption of claimed credits. The redemption is submitted
once the holder and the merchant have signed the same transaction. The
platform still controls cancellation and refunds through the rules described
above.

On the local devnet, the opening approval is signed with a platform test
account. On public networks, the catalog includes the deployments approved
and opened by the platform and the merchant.
