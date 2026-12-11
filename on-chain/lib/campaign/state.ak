use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use campaign/types.{
  Active, CampaignDatum, Failed, Frozen, PaymentPurpose, PaymentTag, Raising,
  credit_token, state_token,
}
use cardano/address.{Address, VerificationKey, from_script}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}

pub fn is_state(output: Output, policy: PolicyId) -> Bool {
  output.address == from_script(policy) && assets.has_nft_strict(
    output.value,
    policy,
    state_token,
  )
}

pub fn state_inputs(inputs: List<Input>, policy: PolicyId) -> List<Input> {
  list.filter(inputs, fn(input) { is_state(input.output, policy) })
}

pub fn read_state(output: Output) -> CampaignDatum {
  expect InlineDatum(raw) = output.datum
  expect datum: CampaignDatum = raw
  datum
}

pub fn check_state_value(datum: CampaignDatum, output: Output) -> Bool {
  let funds = when datum.status is {
    Raising -> datum.raised
    Active -> 0
    Failed -> datum.outstanding
    Frozen -> datum.pool
  }
  output.reference_script == None && assets.lovelace_of(output.value) == datum.terms.reserve + funds
}

pub fn check_transition(
  tx: Transaction,
  policy: PolicyId,
  next: CampaignDatum,
  mint: Pairs<AssetName, Int>,
) -> Bool {
  expect [output] = list.filter(tx.outputs, fn(out) { is_state(out, policy) })
  expect dict.to_pairs(assets.tokens(tx.mint, policy)) == mint
  read_state(output) == next && check_state_value(next, output)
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
    let tag = InlineDatum(PaymentTag { source, purpose })
    expect [out] = list.filter(tx.outputs, fn(out) { out.datum == tag })
    out.address == recipient && assets.lovelace_of(out.value) >= amount
  }
}

/// A customer's net credit balance across this transaction's inputs and outputs.
pub fn credit_delta(
  tx: Transaction,
  policy: PolicyId,
  customer: VerificationKeyHash,
) -> Int {
  let quantity = fn(out: Output) {
    if out.address.payment_credential == VerificationKey(customer) {
      assets.quantity_of(out.value, policy, credit_token)
    } else {
      0
    }
  }
  let sent = list.foldl(
    tx.inputs,
    0,
    fn(input, sum) { sum + quantity(input.output) },
  )
  list.foldl(tx.outputs, 0, fn(out, sum) { sum + quantity(out) }) - sent
}
