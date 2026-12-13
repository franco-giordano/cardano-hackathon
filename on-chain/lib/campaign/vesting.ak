use aiken/collection/list
use campaign/types.{CampaignDatum, Receipt, basis_points, credit_token}
use cardano/address.{VerificationKey, from_script}
use cardano/assets.{PolicyId}
use cardano/transaction.{InlineDatum, Transaction}
use contracts_library/vesting/types as vesting_types

// Linear Vesting validator shipped by @contracts-library/meshjs 0.2.0.
pub const script_hash =
  #"22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1"

pub fn lock_receipt(
  tx: Transaction,
  policy: PolicyId,
  current: CampaignDatum,
  settled_at: Int,
  receipt: Receipt,
  deposit: Int,
) -> Int {
  let terms = current.terms
  let start_time = settled_at + terms.vesting_delay_ms
  let end_time = start_time + terms.vesting_duration_ms
  let amount = receipt.principal * ( basis_points + terms.bonus_bps ) / basis_points
  let buyer = VerificationKey(receipt.buyer)
  let datum = InlineDatum(
    vesting_types.VestingDatum {
      beneficiary: buyer,
      locker: buyer,
      vesting: [
        vesting_types.VestedAsset { policy, name: credit_token, total: amount },
      ],
      start_time,
      end_time,
      recovery_time: end_time + 1,
    },
  )
  let value = assets.from_asset(policy, credit_token, amount)
  let address = from_script(script_hash)
  expect
    list.any(
      tx.outputs,
      fn(out) {
        out.address == address && out.datum == datum && out.reference_script == None && assets.without_lovelace(
          out.value,
        ) == value && assets.lovelace_of(out.value) >= deposit
      },
    )
  amount
}
