use aiken/collection/dict
use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto.{VerificationKeyHash}
use aiken/interval.{Finite, is_entirely_before}
use campaign/marketplace
use campaign/state
use campaign/types.{
  ActivateReceipt, BuyOffer, CampaignDatum, CampaignOutput, Cancel, Cancelled,
  Commission, Contribute, Contribution, Create, Fundraising, MerchantProceeds,
  MintAction, Offer, PrincipalRefund, Receipt, Redeem, RedeemWallet,
  RefundReceipt, Settle, Settled, SpendAction, State, UpdateSupply, UseReceipt,
  WithdrawOffer, basis_points, credit_token, receipt_token, state_token,
}
use campaign/vesting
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
        terms.vesting_delay_ms >= 0,
        terms.vesting_duration_ms > 0,
        terms.reserve > 0,
        terms.bonus_bps >= 0 && terms.bonus_bps <= params.max_bonus_bps,
        terms.fee_bps == params.fee_bps && terms.fee_bps >= 0 && terms.fee_bps < basis_points,
        terms.treasury == params.treasury,
        datum.status == Fundraising,
        datum.raised == 0 && datum.escrow == 0 && datum.receipts == 0,
        state.check_transition(
          tx,
          policy,
          datum,
          terms.reserve,
          [Pair(state_token, 1)],
        ),
      }
    }
    UpdateSupply ->
      when
        list.filter(
          tx.inputs,
          fn(input) { state.is_state(input.output, policy) },
        )
      is {
        [_] -> True
        [] -> validate_activation(tx, policy)
        _ -> False
      }
  }
}

fn validate_activation(tx: Transaction, policy: PolicyId) -> Bool {
  expect [input] = list.filter(
    tx.inputs,
    fn(item) { state.is_receipt(item.output, policy) },
  )
  expect Some(raw) = pairs.get_first(
    tx.redeemers,
    Spend(input.output_reference),
  )
  expect ActivateReceipt { campaign_ref }: SpendAction = raw
  expect Some(campaign) = find_input(tx.reference_inputs, campaign_ref)
  expect state.is_state(campaign.output, policy)
  expect State(current) = state.read_output(campaign.output)
  expect state.check_state(campaign.output, policy, current)
  expect Settled { at } = current.status
  expect Contribution(receipt) = state.read_output(input.output)
  let credits = vesting.activate_receipt(
    tx,
    policy,
    current,
    at,
    receipt,
    input.output_reference,
    assets.lovelace_of(input.output.value),
  )
  dict.to_pairs(assets.tokens(tx.mint, policy)) == [
    Pair(credit_token, credits),
    Pair(receipt_token, -1),
  ]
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
      when action is {
        UseReceipt { campaign_ref } -> {
          expect Some(campaign) = find_input(tx.inputs, campaign_ref)
          expect state.is_state(campaign.output, policy)
          let refund: Data = RefundReceipt
          pairs.get_first(tx.redeemers, Spend(campaign_ref)) == Some(refund)
        }
        ActivateReceipt { .. } ->
          assets.quantity_of(tx.mint, policy, receipt_token) == -1 && !list.any(
            tx.inputs,
            fn(item) { state.is_state(item.output, policy) },
          )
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
  let reserve = assets.lovelace_of(input.output.value) - current.escrow
  when action is {
    Contribute { buyer, principal } -> {
      expect current.status == Fundraising && principal > 0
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
        Receipt { buyer, principal },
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
        reserve,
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
        CampaignDatum {
          ..current,
          status: Settled { at: lower },
          escrow: 0,
          receipts: 0,
        },
        reserve,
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
      state.check_transition(
        tx,
        policy,
        CampaignDatum { ..current, status: Cancelled },
        reserve,
        [],
      )
    }
    RefundReceipt -> {
      expect current.status == Cancelled && current.receipts > 0
      expect [receipt] = list.filter(
        tx.inputs,
        fn(item) { state.is_receipt(item.output, policy) },
      )
      let (record, deposit) = state.linked_receipt(
        tx,
        policy,
        own_ref,
        receipt.output_reference,
      )
      expect record.principal <= current.escrow
      state.check_payment(
        tx,
        receipt.output_reference,
        PrincipalRefund,
        from_verification_key(record.buyer),
        record.principal + deposit,
      ) && state.check_transition(
        tx,
        policy,
        CampaignDatum {
          ..current,
          escrow: current.escrow - record.principal,
          receipts: current.receipts - 1,
        },
        reserve,
        [Pair(receipt_token, -1)],
      )
    }
    Redeem { holder, amount } ->
      redeem(tx, policy, current, reserve, [holder], amount)
    RedeemWallet { holders, amount } ->
      redeem(tx, policy, current, reserve, holders, amount)
    _ -> False
  }
}

fn redeem(
  tx: Transaction,
  policy: PolicyId,
  current: CampaignDatum,
  reserve: Int,
  holders: List<VerificationKeyHash>,
  amount: Int,
) -> Bool {
  expect Settled { .. } = current.status
  and {
    amount > 0,
    list.has(tx.extra_signatories, current.terms.merchant),
    list.all(holders, fn(holder) { list.has(tx.extra_signatories, holder) }),
    state.credit_delta(tx, policy, holders) == -amount,
    state.check_transition(
      tx,
      policy,
      current,
      reserve,
      [Pair(credit_token, -amount)],
    ),
  }
}
