use aiken/collection/list
use aiken/interval.{Finite}
use campaign/state
use campaign/types.{
  ActivatedCredits, CampaignDatum, Receipt, basis_points, credit_token,
}
use cardano/address.{VerificationKey, from_script}
use cardano/assets.{PolicyId}
use cardano/transaction.{InlineDatum, OutputReference, Transaction}
use contracts_library/vesting/linear
use contracts_library/vesting/types as vesting_types

// Linear Vesting validator shipped by @contracts-library/meshjs 0.2.0.
pub const script_hash =
  #"22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1"

pub fn activate_receipt(
  tx: Transaction,
  policy: PolicyId,
  current: CampaignDatum,
  settled_at: Int,
  receipt: Receipt,
  receipt_ref: OutputReference,
  deposit: Int,
) -> Int {
  expect list.has(tx.extra_signatories, receipt.buyer)
  expect Finite(now) = tx.validity_range.lower_bound.bound_type
  let terms = current.terms
  let start_time = settled_at + terms.vesting_delay_ms
  let end_time = start_time + terms.vesting_duration_ms
  let amount = receipt.principal * ( basis_points + terms.bonus_bps ) / basis_points
  let vested = linear.vested_quantity(amount, start_time, end_time, now)
  let remaining = amount - vested
  expect
    if vested > 0 {
      let payout = state.tagged_output(tx, receipt_ref, ActivatedCredits)
      and {
        payout.address.payment_credential == VerificationKey(receipt.buyer),
        assets.quantity_of(payout.value, policy, credit_token) == vested,
        remaining > 0 || assets.lovelace_of(payout.value) >= deposit,
      }
    } else {
      True
    }
  expect
    remaining == 0 || lock_remainder(
      tx,
      policy,
      receipt,
      start_time,
      end_time,
      amount,
      remaining,
      deposit,
    )
  amount
}

fn lock_remainder(
  tx: Transaction,
  policy: PolicyId,
  receipt: Receipt,
  start_time: Int,
  end_time: Int,
  amount: Int,
  remaining: Int,
  deposit: Int,
) -> Bool {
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
  let value = assets.from_asset(policy, credit_token, remaining)
  let address = from_script(script_hash)
  // An existing claim with this address and datum needs its own continuation.
  expect
    !list.any(
      tx.inputs,
      fn(input) {
        input.output.address == address && input.output.datum == datum
      },
    )
  list.any(
    tx.outputs,
    fn(out) {
      out.address == address && out.datum == datum && out.reference_script == None && assets.without_lovelace(
        out.value,
      ) == value && assets.lovelace_of(out.value) >= deposit
    },
  )
}
