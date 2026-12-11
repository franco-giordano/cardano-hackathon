use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use campaign/state
use campaign/types.{
  Listing, ReturnedOffer, SaleCredits, SalePayment, credit_token,
}
use cardano/address.{from_verification_key}
use cardano/assets.{PolicyId}
use cardano/transaction.{Output, OutputReference, Transaction}

pub fn buy(
  tx: Transaction,
  policy: PolicyId,
  source: OutputReference,
  input: Output,
  listing: Listing,
  buyer: VerificationKeyHash,
) -> Bool {
  let amount = assets.quantity_of(input.value, policy, credit_token)
  expect amount > 0 && listing.price > 0
  // Limit a listing to the advertised credit and its ADA deposit.
  let listed_value = assets.from_lovelace(assets.lovelace_of(input.value))
    |> assets.add(policy, credit_token, amount)
  expect input.value == listed_value
  let delivery = state.tagged_output(tx, source, SaleCredits)
  list.has(tx.extra_signatories, buyer) && delivery.address == from_verification_key(
    buyer,
  ) && assets.quantity_of(delivery.value, policy, credit_token) == amount && state.check_payment(
    tx,
    source,
    SalePayment,
    from_verification_key(listing.seller),
    listing.price + assets.lovelace_of(input.value),
  )
}

pub fn withdraw(
  tx: Transaction,
  source: OutputReference,
  input: Output,
  listing: Listing,
) -> Bool {
  let returned = state.tagged_output(tx, source, ReturnedOffer)
  list.has(tx.extra_signatories, listing.seller) && returned.address == from_verification_key(
    listing.seller,
  ) && assets.without_lovelace(returned.value) == assets.without_lovelace(
    input.value,
  ) && assets.lovelace_of(returned.value) >= assets.lovelace_of(input.value)
}
