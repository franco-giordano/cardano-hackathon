use aiken/collection/list
use campaign/state
use campaign/types.{CampaignDatum, basis_points, credit_token}
use cardano/address.{VerificationKey, from_script}
use cardano/assets.{PolicyId}
use cardano/transaction.{InlineDatum, OutputReference, Transaction}
use contracts_library/vesting/types as vesting_types

// Linear Vesting validator shipped by @contracts-library/meshjs 0.2.0.
pub const script_hash =
  #"22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1"

pub fn lock_receipts(
  tx: Transaction,
  policy: PolicyId,
  campaign_ref: OutputReference,
  current: CampaignDatum,
  settled_at: Int,
) -> Int {
  let receipts = list.filter(
    tx.inputs,
    fn(input) { state.is_receipt(input.output, policy) },
  )
  expect list.length(receipts) == current.receipts

  let address = from_script(script_hash)
  let locks = list.filter(tx.outputs, fn(out) { out.address == address })
  let terms = current.terms
  let start_time = settled_at + terms.vesting_delay_ms
  let end_time = start_time + terms.vesting_duration_ms
  expect start_time < end_time

  let (principal, credits, _) = list.foldl(
    receipts,
    (0, 0, locks),
    fn(input, totals) {
      let (principal, credits, remaining) = totals
      let (receipt, deposit) = state.linked_receipt(
        tx,
        policy,
        campaign_ref,
        input.output_reference,
      )
      let amount = receipt.principal * ( basis_points + terms.bonus_bps ) / basis_points
      let buyer = VerificationKey(receipt.buyer)
      // Both paths belong to the buyer. Recovery only opens after full vesting.
      let datum = InlineDatum(
        vesting_types.VestingDatum {
          beneficiary: buyer,
          locker: buyer,
          vesting: [
            vesting_types.VestedAsset {
              policy,
              name: credit_token,
              total: amount,
            },
          ],
          start_time,
          end_time,
          recovery_time: end_time + 1,
        },
      )
      let value = assets.from_asset(policy, credit_token, amount)
      expect Some(lock) = list.find(
        remaining,
        fn(out) {
          out.datum == datum && out.reference_script == None && assets.without_lovelace(
            out.value,
          ) == value && assets.lovelace_of(out.value) >= deposit
        },
      )
      // Identical contributions still require a separate lock per receipt.
      (
        principal + receipt.principal,
        credits + amount,
        list.expect_delete(remaining, lock),
      )
    },
  )
  expect principal == current.escrow
  credits
}
