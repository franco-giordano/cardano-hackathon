use aiken/crypto.{VerificationKeyHash}
use cardano/address.{Address}
use cardano/transaction.{OutputReference}

pub const state_token = "ADELANTO_STATE"

pub const credit_token = "ADELANTO_CREDIT"

pub const vesting_token = "ADELANTO_VESTING"

pub const basis_points = 10_000

pub type Terms {
  merchant: VerificationKeyHash,
  payout: Address,
  goal: Int,
  deadline: Int,
  bonus_bps: Int,
  vesting_duration: Int,
  reserve: Int,
}

pub type Status {
  Raising
  Active
  Failed
  Frozen
}

pub type CampaignDatum {
  terms: Terms,
  status: Status,
  raised: Int,
  outstanding: Int,
  pool: Int,
  settled: Bool,
}

pub type MintAction {
  Create
  UpdateSupply
}

pub type SpendAction {
  Buy { buyer: VerificationKeyHash, amount: Int }
  Activate
  MarkFailed
  RefundFailed { holder: VerificationKeyHash, amount: Int }
  Redeem { holder: VerificationKeyHash, amount: Int }
  Freeze
  Collect { vesting_ref: OutputReference, amount: Int, final: Bool }
  RefundFrozen { holder: VerificationKeyHash, amount: Int }
}

pub type WithdrawAction {
  ClaimVesting { vesting_ref: OutputReference }
}

pub type PublishAction {
  Register
}

pub type PaymentPurpose {
  Commission
  MerchantProceeds
  Refund
}

pub type PaymentTag {
  source: OutputReference,
  purpose: PaymentPurpose,
}
