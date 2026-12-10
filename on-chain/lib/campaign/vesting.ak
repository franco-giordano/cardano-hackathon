use aiken/collection/list
use aiken/collection/pairs
use aiken/interval.{Finite}
use campaign/types.{vesting_token}
use cardano/address.{Script, from_script}
use cardano/assets.{PolicyId}
use cardano/transaction.{
  InlineDatum, Output, OutputReference, Spend, Transaction, find_input,
}
use contracts_library/vesting/types as linear_types

/// Payment credential of Linear Vesting shipped by @contracts-library/meshjs 0.2.0.
pub const vesting_hash =
  #"22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1"

pub fn lock_datum(
  policy: PolicyId,
  total: Int,
  start: Int,
  duration: Int,
) -> linear_types.VestingDatum {
  let end = start + duration
  linear_types.VestingDatum {
    beneficiary: Script(policy),
    locker: Script(policy),
    vesting: [
      linear_types.VestedAsset {
        policy: assets.ada_policy_id,
        name: assets.ada_asset_name,
        total,
      },
      linear_types.VestedAsset { policy, name: vesting_token, total: 1 },
    ],
    start_time: start,
    end_time: end,
    recovery_time: end + 1,
  }
}

fn is_vesting(output: Output, policy: PolicyId) -> Bool {
  output.address == from_script(vesting_hash) && output.reference_script == None && assets.has_nft_strict(
    output.value,
    policy,
    vesting_token,
  )
}

pub fn check_lock(
  tx: Transaction,
  policy: PolicyId,
  datum: linear_types.VestingDatum,
  lovelace: Int,
) -> Bool {
  expect [locked] = list.filter(tx.outputs, fn(out) { is_vesting(out, policy) })
  locked.datum == InlineDatum(datum) && assets.lovelace_of(locked.value) == lovelace
}

/// The library protects the unvested principal. This function authenticates
/// the specific lock, pins the action to Claim, and reads the actual ADA delta.
pub fn claim_amount(
  tx: Transaction,
  policy: PolicyId,
  vesting_ref: OutputReference,
  reserve: Int,
) -> (Int, Bool) {
  expect Some(input) = find_input(tx.inputs, vesting_ref)
  let locked = input.output
  expect is_vesting(locked, policy)
  expect Some(raw_action) = pairs.get_first(tx.redeemers, Spend(vesting_ref))
  expect action: linear_types.VestingRedeemer = raw_action
  expect action == linear_types.Claim
  expect InlineDatum(raw_datum) = locked.datum
  expect datum: linear_types.VestingDatum = raw_datum
  expect Finite(lower) = tx.validity_range.lower_bound.bound_type
  let input_lovelace = assets.lovelace_of(locked.value)
  if lower >= datum.end_time {
    (input_lovelace, True)
  } else {
    expect [remainder] = list.filter(
      tx.outputs,
      fn(out) { is_vesting(out, policy) },
    )
    let remainder_lovelace = assets.lovelace_of(remainder.value)
    expect remainder.datum == locked.datum
    expect remainder_lovelace >= reserve
    expect input_lovelace > remainder_lovelace
    (input_lovelace - remainder_lovelace, False)
  }
}
