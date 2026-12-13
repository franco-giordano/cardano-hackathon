use aiken/crypto.{VerificationKeyHash}
use cardano/address.{Address}
use cardano/transaction.{OutputReference}

pub const state_token = "ADELANTO_STATE"

pub const receipt_token = "ADELANTO_RECEIPT"

pub const credit_token = "ADELANTO_CREDIT"

pub const basis_points = 10_000

pub type Terms {
  merchant: VerificationKeyHash,
  payout: Address,
  treasury: Address,
  target: Int,
  cap: Option<Int>,
  deadline: Int,
  bonus_bps: Int,
  fee_bps: Int,
  vesting_delay_ms: Int,
  vesting_duration_ms: Int,
  reserve: Int,
}

pub type Status {
  Fundraising
  Settled { at: Int }
  Cancelled
}

pub type CampaignDatum {
  terms: Terms,
  status: Status,
  raised: Int,
  escrow: Int,
  receipts: Int,
}

pub type Receipt {
  buyer: VerificationKeyHash,
  principal: Int,
}

pub type Listing {
  seller: VerificationKeyHash,
  price: Int,
}

pub type CampaignOutput {
  State(CampaignDatum)
  Contribution(Receipt)
  Offer(Listing)
}

pub type MintAction {
  Create
  UpdateSupply
}

pub type SpendAction {
  Contribute { buyer: VerificationKeyHash, principal: Int }
  Settle
  Cancel
  UseReceipt { campaign_ref: OutputReference }
  Redeem { holder: VerificationKeyHash, amount: Int }
  BuyOffer { buyer: VerificationKeyHash }
  WithdrawOffer
  RefundReceipt
  ActivateReceipt { campaign_ref: OutputReference }
  RedeemWallet { holders: List<VerificationKeyHash>, amount: Int }
}

pub type PaymentPurpose {
  Commission
  MerchantProceeds
  PrincipalRefund
  SalePayment
  SaleCredits
  ReturnedOffer
  ActivatedCredits
}

pub type PaymentTag {
  source: OutputReference,
  purpose: PaymentPurpose,
}
