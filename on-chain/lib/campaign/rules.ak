use aiken/collection/list
use aiken/collection/pairs
use aiken/interval.{Finite, is_entirely_before}
use aiken/math.{min}
use campaign/marketplace
use campaign/state
use campaign/types.{
  BuyOffer, CampaignDatum, CampaignOutput, Cancel, Cancelled, Commission,
  Contribute, Contribution, Create, CreditDelivery, Deliver, Fundraising,
  MerchantProceeds, MintAction, Offer, PrincipalRefund, Receipt, ReceiptDeposit,
  Redeem, Settle, Settled, SpendAction, State, UpdateSupply, UseReceipt,
  WithdrawOffer, basis_points, credit_token, max_receipts, receipt_token,
  state_token,
}
use cardano/address.{Script, VerificationKey, from_verification_key}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Input, OutputReference, Spend, Transaction, find_input}
use protocol_settings

const settlement_window = 300_000

pub fn validate_mint(
  seed: OutputReference,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
  action: MintAction,
  policy: PolicyId,
  tx: Transaction,
) -> Bool {
  when action is {
    Create -> {
      expect Some(seed_input) = find_input(tx.inputs, seed)
      expect [output] = list.filter(
        tx.outputs,
        fn(out) { state.is_state(out, policy) },
      )
      expect State(datum) = state.read_output(output)
      let terms = datum.terms
      let params = protocol_settings.read_campaign(
        tx,
        settings_policy,
        settings_token_name,
      )
      and {
        seed_input.output.address.payment_credential == VerificationKey(
          terms.merchant,
        ),
        list.has(tx.extra_signatories, terms.merchant),
        list.has(tx.extra_signatories, params.guardian),
        !params.paused,
        is_entirely_before(tx.validity_range, terms.deadline),
        terms.target > 0,
        when terms.cap is {
          None -> True
          Some(cap) -> cap > 0
        },
        terms.installments > 0,
        terms.interval_ms > 0,
        terms.first_delay_ms >= 0,
        terms.reserve > 0,
        terms.bonus_bps >= 0 && terms.bonus_bps <= params.max_bonus_bps,
        terms.fee_bps == params.fee_bps && terms.fee_bps >= 0 && terms.fee_bps < basis_points,
        terms.treasury == params.treasury,
        datum.status == Fundraising,
        datum.raised == 0 && datum.escrow == 0 && datum.receipts == 0,
        state.check_transition(tx, policy, datum, [Pair(state_token, 1)]),
      }
    }
    UpdateSupply -> {
      expect [_input] = list.filter(
        tx.inputs,
        fn(input) { state.is_state(input.output, policy) },
      )
      True
    }
  }
}

pub fn validate_spend(
  settings_policy: PolicyId,
  settings_token_name: AssetName,
  datum: Option<CampaignOutput>,
  action: SpendAction,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  expect Some(current) = datum
  expect Some(input) = find_input(tx.inputs, own_ref)
  expect Script(policy) = input.output.address.payment_credential
  expect state.read_output(input.output) == current

  when current is {
    State(campaign_state) -> {
      expect state.check_state(input.output, policy, campaign_state)
      spend_state(
        campaign_state,
        action,
        input,
        policy,
        tx,
        settings_policy,
        settings_token_name,
      )
    }
    Contribution(_) -> {
      expect state.is_receipt(input.output, policy)
      expect UseReceipt { campaign_ref } = action
      expect Some(campaign_input) = find_input(tx.inputs, campaign_ref)
      expect state.is_state(campaign_input.output, policy)
      expect Some(raw) = pairs.get_first(tx.redeemers, Spend(campaign_ref))
      expect campaign_action: SpendAction = raw
      when campaign_action is {
        Deliver { receipt } -> receipt == own_ref
        Cancel -> True
        _ -> False
      }
    }
    Offer(listing) ->
      when action is {
        BuyOffer { buyer } ->
          marketplace.buy(tx, policy, own_ref, input.output, listing, buyer)
        WithdrawOffer ->
          marketplace.withdraw(tx, own_ref, input.output, listing)
        _ -> False
      }
  }
}

fn spend_state(
  current: CampaignDatum,
  action: SpendAction,
  input: Input,
  policy: PolicyId,
  tx: Transaction,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) -> Bool {
  let own_ref = input.output_reference
  let terms = current.terms
  when action is {
    Contribute { buyer, principal } -> {
      expect current.status == Fundraising && principal > 0
      expect current.receipts < max_receipts
      expect is_entirely_before(tx.validity_range, terms.deadline)
      expect list.has(tx.extra_signatories, buyer)
      expect
        !protocol_settings.read_campaign(
          tx,
          settings_policy,
          settings_token_name,
        ).paused
      let raised = current.raised + principal
      expect
        when terms.cap is {
          None -> True
          Some(cap) -> raised <= cap
        }
      state.write_receipt(
        tx,
        policy,
        Receipt { buyer, principal, claimed: 0 },
        terms.reserve,
      ) && state.check_transition(
        tx,
        policy,
        CampaignDatum {
          ..current,
          raised,
          escrow: current.escrow + principal,
          receipts: current.receipts + 1,
        },
        [Pair(receipt_token, 1)],
      )
    }
    Settle -> {
      expect current.status == Fundraising
      expect Finite(lower) = tx.validity_range.lower_bound.bound_type
      expect Finite(upper) = tx.validity_range.upper_bound.bound_type
      expect lower >= terms.deadline && upper - lower <= settlement_window
      let fee = current.escrow * terms.fee_bps / basis_points
      state.check_payment(tx, own_ref, Commission, terms.treasury, fee) && state.check_payment(
        tx,
        own_ref,
        MerchantProceeds,
        terms.payout,
        current.escrow - fee,
      ) && state.check_transition(
        tx,
        policy,
        CampaignDatum { ..current, status: Settled { at: lower }, escrow: 0 },
        [],
      )
    }
    Cancel -> {
      expect current.status == Fundraising
      let platform = protocol_settings.read_campaign(
        tx,
        settings_policy,
        settings_token_name,
      ).guardian
      expect list.has(tx.extra_signatories, platform)
      let receipts = list.filter(
        tx.inputs,
        fn(item) { state.is_receipt(item.output, policy) },
      )
      expect list.length(receipts) == current.receipts
      let refunded = list.foldl(
        receipts,
        0,
        fn(item, total) {
          let (record, deposit) = state.linked_receipt(
            tx,
            policy,
            own_ref,
            item.output_reference,
          )
          expect record.claimed == 0
          expect
            state.check_payment(
              tx,
              item.output_reference,
              PrincipalRefund,
              from_verification_key(record.buyer),
              record.principal + deposit,
            )
          total + record.principal
        },
      )
      expect refunded == current.escrow
      let mint = if current.receipts == 0 {
        []
      } else {
        [Pair(receipt_token, -current.receipts)]
      }
      state.check_transition(
        tx,
        policy,
        CampaignDatum { ..current, status: Cancelled, escrow: 0, receipts: 0 },
        mint,
      )
    }
    Deliver { receipt } -> {
      expect Settled { at } = current.status
      expect Finite(lower) = tx.validity_range.lower_bound.bound_type
      let first_at = at + terms.first_delay_ms
      expect lower >= first_at
      let (record, deposit) = state.linked_receipt(tx, policy, own_ref, receipt)
      let face = record.principal * ( basis_points + terms.bonus_bps ) / basis_points
      let installments = min(
        terms.installments,
        1 + ( lower - first_at ) / terms.interval_ms,
      )
      let claimed = face * installments / terms.installments
      let amount = claimed - record.claimed
      expect amount > 0
      let delivery = state.tagged_output(tx, receipt, CreditDelivery)
      expect delivery.address == from_verification_key(record.buyer)
      expect assets.quantity_of(delivery.value, policy, credit_token) == amount
      if claimed == face {
        state.check_payment(
          tx,
          receipt,
          ReceiptDeposit,
          from_verification_key(record.buyer),
          deposit,
        ) && state.check_transition(
          tx,
          policy,
          CampaignDatum { ..current, receipts: current.receipts - 1 },
          [Pair(credit_token, amount), Pair(receipt_token, -1)],
        )
      } else {
        state.write_receipt(tx, policy, Receipt { ..record, claimed }, deposit) && state.check_transition(
          tx,
          policy,
          current,
          [Pair(credit_token, amount)],
        )
      }
    }
    Redeem { holder, amount } -> {
      expect Settled { .. } = current.status
      and {
        amount > 0,
        list.has(tx.extra_signatories, terms.merchant),
        list.has(tx.extra_signatories, holder),
        state.credit_delta(tx, policy, holder) == -amount,
        state.check_transition(
          tx,
          policy,
          current,
          [Pair(credit_token, -amount)],
        ),
      }
    }
    _ -> False
  }
}
