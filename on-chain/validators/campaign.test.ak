use aiken/collection/dict
use aiken/collection/list
use aiken/interval
use campaign
use campaign/rules
use campaign/types.{
  BuyOffer, CampaignDatum, Cancel, Cancelled, Commission, Contribute,
  Contribution, Create, CreditDelivery, Deliver, Fundraising, Listing,
  MerchantProceeds, Offer, PaymentTag, PrincipalRefund, Receipt, ReceiptDeposit,
  Redeem, ReturnedOffer, SaleCredits, SalePayment, Settle, Settled, State, Terms,
  UpdateSupply, UseReceipt, WithdrawOffer, credit_token, max_receipts,
  receipt_token, state_token,
}
use cardano/address.{Script, from_script, from_verification_key}
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, Mint, NoDatum, Output, Spend, Transaction, placeholder,
}
use contracts_library/settings/types as settings_types
use helpers.{
  mock_output_reference, test_policy_id, test_settings_policy,
  test_settings_token_name,
}
use protocol_settings.{CampaignSettings, Params}

const merchant = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const buyer = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const platform = #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

const other = #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd"

const reserve = 3_000_000

const target = 1_000_000_000

const principal = 800_000_000

const fee = 32_000_000

const face = 960_000_000

const first = 320_000_000

const deadline = 1_000_000

const period = 10_000

fn seed() {
  mock_output_reference(0)
}

fn state_ref() {
  mock_output_reference(1)
}

fn receipt_ref() {
  mock_output_reference(2)
}

fn offer_ref() {
  mock_output_reference(3)
}

fn original() -> CampaignDatum {
  CampaignDatum {
    terms: Terms {
      merchant,
      payout: from_verification_key(merchant),
      treasury: from_verification_key(platform),
      target,
      cap: Some(target),
      deadline,
      bonus_bps: 2_000,
      fee_bps: 400,
      installments: 3,
      interval_ms: period,
      first_delay_ms: 0,
      reserve,
    },
    status: Fundraising,
    raised: 0,
    escrow: 0,
    receipts: 0,
  }
}

fn raised() {
  CampaignDatum {
    ..original(),
    raised: principal,
    escrow: principal,
    receipts: 1,
  }
}

fn settled() {
  CampaignDatum { ..raised(), status: Settled { at: deadline }, escrow: 0 }
}

fn cancelled() {
  CampaignDatum { ..raised(), status: Cancelled, escrow: 0, receipts: 0 }
}

fn key_output(key, ada, token_amount) {
  Output {
    address: from_verification_key(key),
    value: assets.from_lovelace(ada)
      |> assets.add(test_policy_id, credit_token, token_amount),
    datum: NoDatum,
    reference_script: None,
  }
}

fn script_output(datum, value) {
  Output {
    address: from_script(test_policy_id),
    value,
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn state_output(datum: CampaignDatum) {
  script_output(
    State(datum),
    assets.from_lovelace(reserve + datum.escrow)
      |> assets.add(test_policy_id, state_token, 1),
  )
}

fn receipt_output(claimed) {
  script_output(
    Contribution(Receipt { buyer, principal, claimed }),
    assets.from_lovelace(reserve)
      |> assets.add(test_policy_id, receipt_token, 1),
  )
}

fn state_input(datum) {
  Input { output_reference: state_ref(), output: state_output(datum) }
}

fn receipt_input(claimed) {
  Input { output_reference: receipt_ref(), output: receipt_output(claimed) }
}

fn settings(paused: Bool) -> Input {
  let params = Params {
    fee_bps: 400,
    treasury: from_verification_key(platform),
    guardian: platform,
    paused,
    max_bonus_bps: 5_000,
  }
  let current: Data = CampaignSettings { params }
  Input {
    output_reference: mock_output_reference(4),
    output: Output {
      address: from_script(test_settings_policy),
      value: assets.from_lovelace(reserve)
        |> assets.add(test_settings_policy, test_settings_token_name, 1),
      datum: InlineDatum(
        settings_types.SettingsDatum { current, next: None, next_apply: None },
      ),
      reference_script: None,
    },
  }
}

fn payment(source, purpose, recipient, ada) {
  Output {
    ..key_output(recipient, ada, 0),
    datum: InlineDatum(PaymentTag { source, purpose }),
  }
}

fn mint(action, tx: Transaction) {
  rules.validate_mint(
    seed(),
    test_settings_policy,
    test_settings_token_name,
    action,
    test_policy_id,
    tx,
  )
}

fn spend(datum, action, ref, tx: Transaction) {
  rules.validate_spend(
    test_settings_policy,
    test_settings_token_name,
    Some(datum),
    action,
    ref,
    tx,
  )
}

fn create_tx() {
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: seed(),
        output: key_output(merchant, reserve, 0),
      },
    ],
    reference_inputs: [settings(False)],
    outputs: [state_output(original())],
    validity_range: interval.before(deadline - 1),
    extra_signatories: [merchant, platform],
    mint: assets.from_asset(test_policy_id, state_token, 1),
  }
}

test opens_with_merchant_and_platform_approval() {
  mint(Create, create_tx())
}

test rejects_open_without_platform_approval() fail {
  mint(Create, Transaction { ..create_tx(), extra_signatories: [merchant] })
}

fn contribution_tx() {
  Transaction {
    ..placeholder,
    inputs: [state_input(original())],
    reference_inputs: [settings(False)],
    outputs: [state_output(raised()), receipt_output(0)],
    validity_range: interval.before(deadline - 1),
    extra_signatories: [buyer],
    mint: assets.from_asset(test_policy_id, receipt_token, 1),
  }
}

test contribution_escrows_principal_and_issues_receipt_only() {
  let tx = contribution_tx()
  mint(UpdateSupply, tx) && spend(
    State(original()),
    Contribute { buyer, principal },
    state_ref(),
    tx,
  )
}

test rejects_contribution_after_deadline() fail {
  spend(
    State(original()),
    Contribute { buyer, principal },
    state_ref(),
    Transaction {
      ..contribution_tx(),
      validity_range: interval.after(deadline),
    },
  )
}

test rejects_contribution_while_paused() fail {
  spend(
    State(original()),
    Contribute { buyer, principal },
    state_ref(),
    Transaction { ..contribution_tx(), reference_inputs: [settings(True)] },
  )
}

test rejects_contribution_above_approved_cap() fail {
  let datum = original()
  let limited = CampaignDatum {
    ..datum,
    terms: Terms { ..datum.terms, cap: Some(principal - 1) },
  }
  spend(
    State(limited),
    Contribute { buyer, principal },
    state_ref(),
    Transaction { ..contribution_tx(), inputs: [state_input(limited)] },
  )
}

test rejects_unlocked_credit_at_contribution() fail {
  let tx = contribution_tx()
  spend(
    State(original()),
    Contribute { buyer, principal },
    state_ref(),
    Transaction {
      ..tx,
      mint: tx.mint |> assets.add(test_policy_id, credit_token, face),
    },
  )
}

fn settlement_tx() {
  Transaction {
    ..placeholder,
    inputs: [state_input(raised())],
    outputs: [
      state_output(settled()),
      payment(state_ref(), Commission, platform, fee),
      payment(state_ref(), MerchantProceeds, merchant, principal - fee),
    ],
    validity_range: interval.between(deadline, deadline + 100),
  }
}

test settles_below_target_in_one_payment() {
  spend(State(raised()), Settle, state_ref(), settlement_tx())
}

test settles_empty_campaign_without_fee_or_payout() {
  let empty = CampaignDatum { ..original(), status: Settled { at: deadline } }
  spend(
    State(original()),
    Settle,
    state_ref(),
    Transaction {
      ..settlement_tx(),
      inputs: [state_input(original())],
      outputs: [state_output(empty)],
    },
  )
}

test rejects_settlement_before_deadline() fail {
  spend(
    State(raised()),
    Settle,
    state_ref(),
    Transaction {
      ..settlement_tx(),
      validity_range: interval.between(deadline - 1, deadline + 100),
    },
  )
}

test rejects_incomplete_merchant_payout() fail {
  spend(
    State(raised()),
    Settle,
    state_ref(),
    Transaction {
      ..settlement_tx(),
      outputs: [
        state_output(settled()),
        payment(state_ref(), Commission, platform, fee),
      ],
    },
  )
}

fn receipt_tx(current, claimed, action) {
  let use_receipt: Data = UseReceipt { campaign_ref: state_ref() }
  let campaign_action: Data = action
  Transaction {
    ..placeholder,
    inputs: [state_input(current), receipt_input(claimed)],
    redeemers: [
      Pair(Spend(state_ref()), campaign_action),
      Pair(Spend(receipt_ref()), use_receipt),
    ],
  }
}

fn cancellation_tx() {
  Transaction {
    ..receipt_tx(raised(), 0, Cancel),
    reference_inputs: [settings(True)],
    outputs: [
      state_output(cancelled()),
      payment(receipt_ref(), PrincipalRefund, buyer, principal + reserve),
    ],
    validity_range: interval.after(deadline),
    extra_signatories: [platform],
    mint: assets.from_asset(test_policy_id, receipt_token, -1),
  }
}

test platform_cancels_and_refunds_without_buyers_signature() {
  let tx = cancellation_tx()
  mint(UpdateSupply, tx) && spend(State(raised()), Cancel, state_ref(), tx) && spend(
    Contribution(Receipt { buyer, principal, claimed: 0 }),
    UseReceipt { campaign_ref: state_ref() },
    receipt_ref(),
    tx,
  )
}

test cancellation_cannot_skip_a_receipt() fail {
  spend(
    State(raised()),
    Cancel,
    state_ref(),
    Transaction { ..cancellation_tx(), inputs: [state_input(raised())] },
  )
}

test cancellation_cannot_skip_payment() fail {
  spend(
    State(raised()),
    Cancel,
    state_ref(),
    Transaction { ..cancellation_tx(), outputs: [state_output(cancelled())] },
  )
}

test cancellation_cannot_pay_the_wrong_buyer() fail {
  spend(
    State(raised()),
    Cancel,
    state_ref(),
    Transaction {
      ..cancellation_tx(),
      outputs: [
        state_output(cancelled()),
        payment(receipt_ref(), PrincipalRefund, other, principal + reserve),
      ],
    },
  )
}

test merchant_cannot_cancel_unilaterally() fail {
  spend(
    State(raised()),
    Cancel,
    state_ref(),
    Transaction { ..cancellation_tx(), extra_signatories: [merchant] },
  )
}

test cannot_cancel_after_payout() fail {
  spend(
    State(settled()),
    Cancel,
    state_ref(),
    Transaction { ..cancellation_tx(), inputs: [state_input(settled())] },
  )
}

test campaign_rejects_receipts_past_atomic_cancellation_cap() fail {
  let full = CampaignDatum { ..original(), receipts: max_receipts }
  spend(
    State(full),
    Contribute { buyer, principal },
    state_ref(),
    Transaction { ..contribution_tx(), inputs: [state_input(full)] },
  )
}

fn delivery_tx(current, already_delivered, amount, time) {
  let action = Deliver { receipt: receipt_ref() }
  let mint_credit = assets.from_asset(test_policy_id, credit_token, amount)
  let claimed = already_delivered + amount
  let (next, replacement, mint) = if claimed == face {
    (
      CampaignDatum { ..current, receipts: current.receipts - 1 },
      payment(receipt_ref(), ReceiptDeposit, buyer, reserve),
      mint_credit |> assets.add(test_policy_id, receipt_token, -1),
    )
  } else {
    (current, receipt_output(claimed), mint_credit)
  }
  let delivery = Output {
    ..key_output(buyer, reserve, amount),
    datum: InlineDatum(
      PaymentTag { source: receipt_ref(), purpose: CreditDelivery },
    ),
  }
  Transaction {
    ..receipt_tx(current, already_delivered, action),
    outputs: [state_output(next), replacement, delivery],
    mint,
    validity_range: interval.between(time, time + 100),
  }
}

test anyone_can_deliver_first_installment_at_settlement() {
  let action = Deliver { receipt: receipt_ref() }
  let tx = delivery_tx(settled(), 0, first, deadline)
  mint(UpdateSupply, tx) && spend(State(settled()), action, state_ref(), tx) && spend(
    Contribution(Receipt { buyer, principal, claimed: 0 }),
    UseReceipt { campaign_ref: state_ref() },
    receipt_ref(),
    tx,
  )
}

test cannot_deliver_a_partial_unlocked_balance() fail {
  spend(
    State(settled()),
    Deliver { receipt: receipt_ref() },
    state_ref(),
    delivery_tx(settled(), 0, first - 1, deadline),
  )
}

test cannot_deliver_future_installments() fail {
  spend(
    State(settled()),
    Deliver { receipt: receipt_ref() },
    state_ref(),
    delivery_tx(settled(), 0, first + 1, deadline + period - 1),
  )
}

test cannot_deliver_an_installment_twice() fail {
  spend(
    State(settled()),
    Deliver { receipt: receipt_ref() },
    state_ref(),
    delivery_tx(settled(), first, 1, deadline),
  )
}

test combined_delivery_closes_receipt_and_returns_deposit() {
  spend(
    State(settled()),
    Deliver { receipt: receipt_ref() },
    state_ref(),
    delivery_tx(settled(), first, face - first, deadline + 2 * period),
  )
}

fn delayed() {
  let current = settled()
  CampaignDatum {
    ..current,
    terms: Terms { ..current.terms, first_delay_ms: 3 * period },
  }
}

test first_installment_is_blocked_before_configured_delay() fail {
  spend(
    State(delayed()),
    Deliver { receipt: receipt_ref() },
    state_ref(),
    delivery_tx(delayed(), 0, first, deadline + 3 * period - 1),
  )
}

test first_installment_is_delivered_after_configured_delay() {
  spend(
    State(delayed()),
    Deliver { receipt: receipt_ref() },
    state_ref(),
    delivery_tx(delayed(), 0, first, deadline + 3 * period),
  )
}

test cannot_deliver_to_another_wallet() fail {
  let tx = delivery_tx(settled(), 0, first, deadline)
  expect [output_state, output_receipt, delivery] = tx.outputs
  spend(
    State(settled()),
    Deliver { receipt: receipt_ref() },
    state_ref(),
    Transaction {
      ..tx,
      outputs: [
        output_state,
        output_receipt,
        Output { ..delivery, address: from_verification_key(other) },
      ],
    },
  )
}

test cannot_deliver_against_an_unauthenticated_receipt() fail {
  let tx = delivery_tx(settled(), 0, first, deadline)
  let fake = Input {
    ..receipt_input(0),
    output: script_output(
      Contribution(Receipt { buyer, principal, claimed: 0 }),
      assets.from_lovelace(reserve),
    ),
  }
  spend(
    State(settled()),
    Deliver { receipt: receipt_ref() },
    state_ref(),
    Transaction { ..tx, inputs: [state_input(settled()), fake] },
  )
}

const registry_policy =
  #"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"

const registry_name = "campaign_registry"

const version_one = #"51515151515151515151515151515151515151515151515151515151"

const version_two = #"52525252525252525252525252525252525252525252525252525252"

fn registry(logic) {
  let entries = dict.from_pairs([Pair(test_policy_id, logic)])
  Input {
    output_reference: mock_output_reference(12),
    output: Output {
      address: from_script(registry_policy),
      value: assets.from_lovelace(reserve)
        |> assets.add(registry_policy, registry_name, 1),
      datum: InlineDatum(
        settings_types.SettingsDatum {
          current: entries,
          next: None,
          next_apply: None,
        },
      ),
      reference_script: None,
    },
  }
}

fn with_delegate(tx: Transaction, logic) {
  Transaction {
    ..tx,
    reference_inputs: [registry(logic), ..tx.reference_inputs],
    withdrawals: [Pair(Script(logic), 0)],
  }
}

fn logic_spend(tx, logic) {
  let action: Data = 0
  campaign.campaign_logic.withdraw(
    seed(),
    test_settings_policy,
    test_settings_token_name,
    registry_policy,
    registry_name,
    action,
    Script(logic),
    tx,
  )
}

test registry_switches_logic_without_changing_the_campaign_address() {
  let action: Data = Settle
  let datum: Data = State(raised())
  let tx = Transaction {
    ..settlement_tx(),
    redeemers: [Pair(Spend(state_ref()), action)],
  }
  let old = with_delegate(tx, version_one)
  let new = with_delegate(tx, version_two)
  and {
    campaign.campaign.spend(
      registry_policy,
      registry_name,
      Some(datum),
      action,
      state_ref(),
      old,
    ),
    logic_spend(old, version_one),
    campaign.campaign.spend(
      registry_policy,
      registry_name,
      Some(datum),
      action,
      state_ref(),
      new,
    ),
    logic_spend(new, version_two),
  }
}

test forwarder_rejects_the_previous_delegate_after_upgrade() fail {
  let action: Data = Settle
  let datum: Data = State(raised())
  let tx = Transaction {
    ..settlement_tx(),
    reference_inputs: [registry(version_two)],
    withdrawals: [Pair(Script(version_one), 0)],
  }
  campaign.campaign.spend(
    registry_policy,
    registry_name,
    Some(datum),
    action,
    state_ref(),
    tx,
  )
}

test delegate_checks_both_state_and_receipt_spends_and_mint() {
  let tx = cancellation_tx()
  let update: Data = UpdateSupply
  let with_mint = Transaction {
    ..tx,
    redeemers: [Pair(Mint(test_policy_id), update), ..tx.redeemers],
  }
  let forwarded = with_delegate(with_mint, version_one)
  logic_spend(forwarded, version_one)
}

test delegate_rejects_an_extra_forwarded_input() fail {
  let tx = cancellation_tx()
  let extra = Input {
    output_reference: mock_output_reference(45),
    output: receipt_output(0),
  }
  logic_spend(
    with_delegate(
      Transaction { ..tx, inputs: [extra, ..tx.inputs] },
      version_one,
    ),
    version_one,
  )
}

fn redeem_tx() {
  Transaction {
    ..placeholder,
    inputs: [
      state_input(settled()),
      Input {
        output_reference: mock_output_reference(5),
        output: key_output(other, reserve, first),
      },
    ],
    outputs: [state_output(settled())],
    mint: assets.from_asset(test_policy_id, credit_token, -first),
    extra_signatories: [merchant, other],
  }
}

test recipient_can_redeem_after_transfer() {
  let tx = redeem_tx()
  mint(UpdateSupply, tx) && spend(
    State(settled()),
    Redeem { holder: other, amount: first },
    state_ref(),
    tx,
  )
}

test wrong_merchant_cannot_redeem() fail {
  spend(
    State(settled()),
    Redeem { holder: other, amount: first },
    state_ref(),
    Transaction { ..redeem_tx(), extra_signatories: [other, platform] },
  )
}

fn offer() {
  Offer(Listing { seller: buyer, price: 200_000_000 })
}

fn offer_input() {
  Input {
    output_reference: offer_ref(),
    output: script_output(
      offer(),
      assets.from_lovelace(reserve)
        |> assets.add(test_policy_id, credit_token, first),
    ),
  }
}

fn offer_sale() {
  let delivery = Output {
    ..key_output(other, reserve, first),
    datum: InlineDatum(PaymentTag { source: offer_ref(), purpose: SaleCredits }),
  }
  Transaction {
    ..placeholder,
    inputs: [offer_input()],
    outputs: [
      delivery,
      payment(offer_ref(), SalePayment, buyer, 200_000_000 + reserve),
    ],
    extra_signatories: [other],
  }
}

test marketplace_sale_delivers_credits_and_pays_seller() {
  spend(offer(), BuyOffer { buyer: other }, offer_ref(), offer_sale())
}

test marketplace_rejects_sale_without_seller_payment() fail {
  let tx = offer_sale()
  expect [delivery, _] = tx.outputs
  spend(
    offer(),
    BuyOffer { buyer: other },
    offer_ref(),
    Transaction { ..tx, outputs: [delivery] },
  )
}

test owner_can_withdraw_listing_and_reclaim_deposit() {
  let returned = Output {
    ..key_output(buyer, reserve, first),
    datum: InlineDatum(
      PaymentTag { source: offer_ref(), purpose: ReturnedOffer },
    ),
  }
  spend(
    offer(),
    WithdrawOffer,
    offer_ref(),
    Transaction {
      ..placeholder,
      inputs: [offer_input()],
      outputs: [returned],
      extra_signatories: [buyer],
    },
  )
}

test cancel_at_receipt_limit_with_all_forwarders() {
  let count = max_receipts
  let each = principal / count
  let current = CampaignDatum { ..raised(), receipts: count }
  let cancel: Data = Cancel
  let use_receipt: Data = UseReceipt { campaign_ref: state_ref() }
  let update: Data = UpdateSupply
  let record = Receipt { buyer, principal: each, claimed: 0 }
  let indices = list.range(20, 19 + count)
  let inputs = list.map(
    indices,
    fn(index) {
      Input {
        output_reference: mock_output_reference(index),
        output: script_output(
          Contribution(record),
          assets.from_lovelace(reserve)
            |> assets.add(test_policy_id, receipt_token, 1),
        ),
      }
    },
  )
  let outputs = list.map(
    inputs,
    fn(input) {
      payment(input.output_reference, PrincipalRefund, buyer, each + reserve)
    },
  )
  let redeemers = list.map(
    inputs,
    fn(input) { Pair(Spend(input.output_reference), use_receipt) },
  )
  let tx = with_delegate(
    Transaction {
      ..placeholder,
      inputs: [state_input(current), ..inputs],
      outputs: [state_output(cancelled()), ..outputs],
      reference_inputs: [settings(False)],
      extra_signatories: [platform],
      redeemers: [
        Pair(Spend(state_ref()), cancel),
        Pair(Mint(test_policy_id), update),
        ..redeemers
      ],
      mint: assets.from_asset(test_policy_id, receipt_token, -count),
    },
    version_one,
  )
  let datum: Data = State(current)
  let receipt_datum: Data = Contribution(record)
  and {
    campaign.campaign.spend(
      registry_policy,
      registry_name,
      Some(datum),
      cancel,
      state_ref(),
      tx,
    ),
    campaign.campaign.mint(
      registry_policy,
      registry_name,
      update,
      test_policy_id,
      tx,
    ),
    list.all(
      inputs,
      fn(input) {
        campaign.campaign.spend(
          registry_policy,
          registry_name,
          Some(receipt_datum),
          use_receipt,
          input.output_reference,
          tx,
        )
      },
    ),
    logic_spend(tx, version_one),
  }
}

test empty_campaign_cancellation_needs_no_refunds() {
  let empty_cancelled = CampaignDatum { ..original(), status: Cancelled }
  spend(
    State(original()),
    Cancel,
    state_ref(),
    Transaction {
      ..placeholder,
      inputs: [state_input(original())],
      outputs: [state_output(empty_cancelled)],
      extra_signatories: [platform],
      reference_inputs: [settings(False)],
    },
  )
}
