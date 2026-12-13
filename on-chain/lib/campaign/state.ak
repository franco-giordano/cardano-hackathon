use aiken/collection/dict
use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto.{VerificationKeyHash}
use campaign/types.{
  CampaignDatum, CampaignOutput, Contribution, PaymentPurpose, PaymentTag,
  Receipt, State, UseReceipt, credit_token, receipt_token, state_token,
}
use cardano/address.{Address, VerificationKey, from_script}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Spend, Transaction, find_input,
}

pub fn is_state(output: Output, policy: PolicyId) -> Bool {
  output.address == from_script(policy) && assets.has_nft_strict(
    output.value,
    policy,
    state_token,
  )
}

pub fn is_receipt(output: Output, policy: PolicyId) -> Bool {
  output.address == from_script(policy) && assets.has_nft_strict(
    output.value,
    policy,
    receipt_token,
  )
}

pub fn read_output(output: Output) -> CampaignOutput {
  expect InlineDatum(raw) = output.datum
  expect datum: CampaignOutput = raw
  datum
}

pub fn check_state(
  output: Output,
  policy: PolicyId,
  datum: CampaignDatum,
) -> Bool {
  is_state(output, policy) && output.reference_script == None && output.datum == InlineDatum(
    State(datum),
  ) && assets.lovelace_of(output.value) >= datum.terms.reserve + datum.escrow
}

pub fn check_transition(
  tx: Transaction,
  policy: PolicyId,
  next: CampaignDatum,
  minimum_reserve: Int,
  mint: Pairs<AssetName, Int>,
) -> Bool {
  expect [output] = list.filter(tx.outputs, fn(out) { is_state(out, policy) })
  dict.to_pairs(assets.tokens(tx.mint, policy)) == mint && check_state(
    output,
    policy,
    next,
  ) && assets.lovelace_of(output.value) >= minimum_reserve + next.escrow
}

pub fn linked_receipt(
  tx: Transaction,
  policy: PolicyId,
  campaign_ref: OutputReference,
  receipt: OutputReference,
) -> (Receipt, Int) {
  expect Some(input) = find_input(tx.inputs, receipt)
  expect is_receipt(input.output, policy)
  let action: Data = UseReceipt { campaign_ref }
  expect pairs.get_first(tx.redeemers, Spend(receipt)) == Some(action)
  expect Contribution(datum) = read_output(input.output)
  (datum, assets.lovelace_of(input.output.value))
}

pub fn write_receipt(
  tx: Transaction,
  policy: PolicyId,
  receipt: Receipt,
  deposit: Int,
) -> Bool {
  expect [out] = list.filter(tx.outputs, fn(out) { is_receipt(out, policy) })
  out.datum == InlineDatum(Contribution(receipt)) && out.reference_script == None && assets.lovelace_of(
    out.value,
  ) >= deposit
}

pub fn tagged_output(
  tx: Transaction,
  source: OutputReference,
  purpose: PaymentPurpose,
) -> Output {
  let tag = InlineDatum(PaymentTag { source, purpose })
  expect [out] = list.filter(tx.outputs, fn(out) { out.datum == tag })
  out
}

pub fn check_payment(
  tx: Transaction,
  source: OutputReference,
  purpose: PaymentPurpose,
  recipient: Address,
  amount: Int,
) -> Bool {
  if amount == 0 {
    True
  } else {
    let out = tagged_output(tx, source, purpose)
    out.address == recipient && assets.lovelace_of(out.value) >= amount
  }
}

pub fn credit_delta(
  tx: Transaction,
  policy: PolicyId,
  holders: List<VerificationKeyHash>,
) -> Int {
  let quantity = fn(out: Output) {
    when out.address.payment_credential is {
      VerificationKey(key) ->
        if list.has(holders, key) {
          assets.quantity_of(out.value, policy, credit_token)
        } else {
          0
        }
      _ -> 0
    }
  }
  let sent = list.foldl(
    tx.inputs,
    0,
    fn(input, sum) { sum + quantity(input.output) },
  )
  list.foldl(tx.outputs, 0, fn(out, sum) { sum + quantity(out) }) - sent
}
