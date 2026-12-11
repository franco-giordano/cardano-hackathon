# Adelanto product and technical design

This document describes the approved product direction. The [protocol
specification](spec/adelanto.md) defines the behavior enforced by the campaign
validator. Open the [flow tester](adelanto-flow.html) to step
through it with a simulated clock and wallets. The original wallet demo
predates this protocol.

## How it works

A shop raises money by selling customers more spending credit than they pay
for. Once the campaign closes and settles, the shop receives the net proceeds
in one payment. Customers can use all of their credit over time at the shop
they backed.

Suppose Marta's café sets a target of 1,000 ADA and raises 800 ADA. The campaign
settles normally. With an illustrative fee of 4%, Adelanto receives 32 ADA and
Marta receives 768 ADA in one payment. Anyone who contributed 100 ADA with a
20% bonus earns 120 ADA in spending credit. With three equal installments, they
can receive 40 ADA in credit when the first installment unlocks and another
40 ADA on each of the next two dates. The campaign can set a delay before that
first installment. Anyone may submit delivery for the original buyer, and any
missed installments arrive together with the next delivery.

A customer who can no longer use their balance can give it to someone else or
list it for sale. For example, they can sell 40 ADA in café credit for 30 ADA.
The buyer pays the seller and receives credit for Marta's café. The café does
not receive the resale payment. A listing can only sell unlocked credits and
requires a willing buyer. The marketplace makes existing token transfers easier
by helping customers discover offers and complete the exchange in the app.

## Merchant review and cancellation

Adelanto reviews merchants before approving campaigns. The assessment combines
reviews and platform checks. It can reject merchants or constrain the campaign
terms, including the maximum raise, credit schedule and allowed bonus. Customers
see the final terms before contributing. Reputation changes inform future
approvals and do not rewrite an open campaign.

The platform can cancel fundraising before the payout if it discovers fraud or
learns that a merchant cannot fulfill credits. The cancellation transaction
refunds every original buyer in full and returns their receipt deposits without
requiring them to sign. This version accepts at most eight contributions per
campaign to bound the size of that transaction. Raising less than the target
is a normal outcome and does not cause refunds. Once the merchant has been paid, the campaign has no refund
reserve. If the merchant can no longer honor credits, customers bear that loss.
Adelanto can remove marketplace listings and reject new campaigns from that
merchant.

## Product surfaces

| Surface | What it shows or lets people do |
| --- | --- |
| Campaign | Informational target, amount raised, deadline, merchant reputation, bonus and credit schedule. |
| Customer wallet | Pending and unlocked balances by merchant, next unlock date, delivery status, transfers and redemptions. |
| Marketplace | Offers by merchant with the credit face value and asking price. Buyers see where they can spend the credit before confirming. |
| Merchant dashboard | Campaign status, expected net payout and a way to confirm redemptions. |
| Platform dashboard | Merchant review, approval of campaign terms and authorized cancellation before payout. |

## Implementation and verification

Campaign contracts enforce escrow, settlement, atomic cancellation refunds,
credit issuance and redemptions. A timelocked ContractsLibrary Settings registry
lets the platform upgrade campaign logic while keeping the same address and
tokens. The platform handles merchant checks, reviews and offer discovery off
chain. A future scheduled job can submit deliveries for buyers. The marketplace should settle payment and token transfer
together. The frontend should show credits as shop-specific balances throughout
the purchase, delivery and resale flows.

Run `just test-on-chain` for the validator scenarios. In the flow tester, use
**Load 800 of 1,000** to settle below the target and unlock the first installment.
Use **Load cancelled campaign** to see the completed atomic refund. Actions stay
visible with an explanation when blocked. The simulator works without a wallet
or a running devnet.

[NuMarket's merchant guide](https://guide.numarket.co/numarket-overview) is the
closest product reference for upfront merchant funding without a minimum target.
The in-app resale market is a separate product decision.
