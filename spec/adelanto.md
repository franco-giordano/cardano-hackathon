# Adelanto

Adelanto lets a merchant fund a campaign by selling prepaid credit. A buyer holds transferable Cardano native tokens. A funded campaign pays a protocol fee and releases the remainder to the merchant over time. An unsuccessful campaign returns principal to the current credit holders. If a funded campaign freezes, subsequent releases fund their refunds.

## Scripts and assets

Each campaign uses one instance of the Plutus V3 `campaign` validator. Its parameters, in order, are the merchant's seed `OutputReference`, the Settings NFT policy ID and the Settings NFT asset name. The `mint`, `spend`, `withdraw` and `publish` entries in `blueprint/plutus.json` use the same script. Apply the same three parameters to derive the campaign policy ID, enterprise payment address and reward address.

| Asset name under the campaign policy | Purpose |
| --- | --- |
| `ADELANTO_STATE` | One NFT, minted at creation. It stays at the campaign address with the inline `CampaignDatum`. |
| `ADELANTO_CREDIT` | One transferable atomic credit per lovelace of contribution. Burns reduce `outstanding`. |
| `ADELANTO_VESTING` | One NFT, minted at activation. It identifies the campaign's Linear Vesting UTxO and is burned on the final claim. |

Asset names are UTF-8 bytes. The bonus changes the consumption value displayed and honored by the merchant. For example, 40 ADA buys 40 million atomic credits and a bonus of 2,500 basis points gives them 50 ADA of consumption value. A failed campaign refunds one lovelace per atomic credit burned. The funds and amounts in this version are denominated in lovelace.

The campaign uses the `settings_typed` and Linear Vesting contracts from Input Output's Contracts Library. The project pins the Aiken library to `v0.1.0` and the precompiled MeshJS package to `0.2.0`. The official Linear Vesting payment credential is `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1`. Settings reads authenticate the reference input using the NFT fixed in the campaign's parameters. The `current` field is `CampaignSettings { params: Params }`, with `Params { fee_bps, treasury, guardian, paused, max_bonus_bps }` in that order. Configure the Settings apply delay at deployment.

## Campaign datum and validity

`CampaignDatum` has `terms`, `status`, `raised`, `outstanding`, `pool` and `settled` in that order. `Terms` has `merchant`, `payout`, `goal`, `deadline`, `bonus_bps`, `vesting_duration` and `reserve` in that order. `merchant` and `guardian` are payment key hashes. `payout` and `treasury` are full Cardano addresses. `deadline` and `vesting_duration` use POSIX milliseconds. `bonus_bps` encodes the increment above face value. `raised` is cumulative historical principal, `outstanding` is circulating credit, `pool` is the ADA available for frozen refunds, and `settled` records the final vesting claim.

The state UTxO holds the state NFT and exactly the following amount of lovelace. It has an inline datum and no reference script.

| State | State UTxO lovelace | Next status |
| --- | --- | --- |
| `Raising` | `reserve + raised` | `Active` or `Failed` after the deadline |
| `Active` | `reserve` | `Frozen` while the vesting remains open and credits are outstanding |
| `Failed` | `reserve + outstanding` | Terminal |
| `Frozen` | `reserve + pool` | Terminal |

Use a positive `reserve` large enough for the state and the partial Linear Vesting outputs under the network's minimum-ADA rules. At activation, the lock output holds `max(net, reserve)` lovelace. The activator supplies any top-up. The scheduled amount is `net`, partial outputs retain at least `reserve`, and the final claim routes all remaining lovelace, including any top-up, to the campaign's current destination. The state NFT, its reserve and the stake registration deposit persist after settlement.

Creation and purchases require that the entire validity range fall before the deadline. Activation and `MarkFailed` require a finite lower bound at or after the deadline. Activation additionally requires a finite upper bound within five minutes of the lower bound so the start cannot be backdated beyond that window. The vesting start is that lower bound, the end is start plus `vesting_duration`, and recovery is one millisecond after the end. Linear Vesting releases continuously and calculates the unlocked amount at the transaction's finite lower bound.

## Transaction contract

Required signers must appear in the script context's `extra_signatories`. Transaction inputs for fees, collateral and top-ups are funded separately from the funds each transition accounts for. A payment obligation uses one output with an inline `PaymentTag { source, purpose }` and at least the required lovelace. `source` is the consumed state reference for commission or refunds and the consumed vesting reference for merchant proceeds. `PaymentPurpose` constructors are `Commission`, `MerchantProceeds` and `Refund` in that order. A zero amount creates no payment obligation. Refund outputs use the holder's enterprise payment address.

| Transaction | Script inputs and reference inputs | Outputs, mint and authorization |
| --- | --- | --- |
| Create | Merchant's seed is spent and Settings is referenced. | `mint Create` mints one state NFT. The merchant signs and creates `Raising` with `raised`, `outstanding` and `pool` at zero, `settled = False` and terms within Settings bounds. |
| Register | The campaign credential is registered using the Conway stake registration certificate. | `publish Register` accepts the registration. The wallet may include it in Create or submit it separately before the first vesting claim. |
| Buy | Spend `Raising` and reference Settings. | `spend Buy { buyer, amount }` and `mint UpdateSupply` increase both the principal and the buyer's net credit balance by `amount`. The buyer signs. |
| Activate | Spend funded `Raising` and reference Settings. | `spend Activate` and `mint UpdateSupply` create the `Active` state, pay `floor(raised × fee_bps / 10_000)` and mint the vesting NFT into the official Linear Vesting output. The datum has `campaign` as beneficiary and locker, and the ordered bundle contains the ADA principal and the vesting NFT. Anyone can submit. |
| Mark failed | Spend `Raising` below its goal after the deadline. | `spend MarkFailed` moves to `Failed` with the full principal still in the state. Anyone can submit. |
| Refund failed | Spend `Failed` and the holder's credits. | `spend RefundFailed { holder, amount }` and `mint UpdateSupply` burn the signed holder's credits, pay their principal and reduce `outstanding`. |
| Release active, partial | Spend Linear Vesting with `Claim`. Reference `Active`. Add a zero-lovelace withdrawal for the campaign's stake credential. | `withdraw ClaimVesting { vesting_ref }` authorizes the library claim. Recreate the lock with the same datum and vesting NFT. Send the actual ADA delta to `payout`, using a payment tag. Anyone can submit. |
| Redeem | Spend `Active` and the holder's credits. | `spend Redeem { holder, amount }` and `mint UpdateSupply` burn credit with both the merchant's and holder's signatures. The merchant fulfills the purchase off-chain. |
| Freeze | Spend unsettled `Active` with positive `outstanding`. Guardian authorization references Settings. | `spend Freeze` changes the status to `Frozen` while preserving balances. The merchant or guardian signs. |
| Release frozen, partial | Spend Linear Vesting with `Claim` and the `Frozen` state. Add the zero withdrawal. | `withdraw ClaimVesting { vesting_ref }` and `spend Collect { vesting_ref, amount, final: False }` add the actual ADA delta to the state and its `pool`. Recreate the lock with its datum and NFT. |
| Final release | Spend Linear Vesting with `Claim` at or after its end and spend the `Active` or `Frozen` state. Add the zero withdrawal. | `withdraw ClaimVesting { vesting_ref }`, `spend Collect { vesting_ref, amount, final: True }` and `mint UpdateSupply` set `settled`, burn the vesting NFT and route the full remaining ADA to `payout` or to the pool. |
| Refund frozen | Spend settled `Frozen` and the holder's credits. | `spend RefundFrozen { holder, amount }` and `mint UpdateSupply` burn the signed holder's credits and pay `floor(amount × pool / outstanding)`. Reduce `pool` by the payment amount and `outstanding` by the credit burn. The last holder takes the remaining lovelace. |

## Invariants

- The seed is consumed once. Every transition authenticates the state NFT and recreates the state at the canonical address with the expected datum and value. The terms and asset names are immutable.
- Every post-creation mint or burn requires a spend of the NFT-bearing state. The spend validates the complete mint map under the campaign policy and the signed user's net credit change for purchases, redemptions and refunds.
- Only the official Linear Vesting script can hold the vesting NFT between activation and final claim. Its schedule protects unvested funds. The authorization handler accepts the library's `Claim` path and checks the destination or matching `Collect` transition. A partial claim must release positive ADA. Any amount left unclaimed at freezing flows to the pool on later claims.
- The payment tag binds each payment to its specific consumed input and obligation, including when different campaigns share a recipient.
- `paused` gates Create and Buy. Activation still reads the commission, and guardian authorization reads the guardian key. Claims, redemptions and refunds do not read Settings.
- Frozen refunds open after the final vesting claim, so credit holders keep their shares through all releases. Integer division retains any rounding remainder in the pool until later refunds.
