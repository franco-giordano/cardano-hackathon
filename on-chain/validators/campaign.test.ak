use aiken/collection/dict
use aiken/collection/list
use aiken/interval
use campaign
use campaign/rules
use campaign/types.{
  BuyOffer, CampaignDatum, Cancel, Cancelled, Commission, Contribute,
  Contribution, Create, Fundraising, Listing, MerchantProceeds, Offer,
  PaymentTag, PrincipalRefund, Receipt, Redeem, ReturnedOffer, SaleCredits,
  SalePayment, Settle, Settled, State, Terms, UpdateSupply, UseReceipt,
  WithdrawOffer, credit_token, max_receipts, receipt_token, state_token,
}
use campaign/vesting
use cardano/address.{
  Script, VerificationKey, from_script, from_verification_key,
}
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, Mint, NoDatum, Output, Spend, Transaction, placeholder,
}
use contracts_library/settings/types as settings_types
use contracts_library/vesting/linear
use contracts_library/vesting/types as vesting_types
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

const credit_amount = 320_000_000

const deadline = 1_000_000

const vesting_duration = 30_000

const vesting_delay = 7_500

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
      vesting_delay_ms: 0,
      vesting_duration_ms: vesting_duration,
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
  CampaignDatum {
    ..raised(),
    status: Settled { at: deadline },
    escrow: 0,
    receipts: 0,
  }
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

fn receipt_output() {
  script_output(
    Contribution(Receipt { buyer, principal }),
    assets.from_lovelace(reserve)
      |> assets.add(test_policy_id, receipt_token, 1),
  )
}

fn state_input(datum) {
  Input { output_reference: state_ref(), output: state_output(datum) }
}

fn receipt_input() {
  Input { output_reference: receipt_ref(), output: receipt_output() }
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

fn open_with_vesting_schedule(delay, duration) {
  let campaign = original()
  let terms = Terms {
    ..campaign.terms,
    vesting_delay_ms: delay,
    vesting_duration_ms: duration,
  }
  let state = state_output(CampaignDatum { ..campaign, terms })
  mint(Create, Transaction { ..create_tx(), outputs: [state] })
}

test rejects_open_with_negative_vesting_delay() fail {
  open_with_vesting_schedule(-1, vesting_duration)
}

test rejects_open_with_zero_vesting_duration() fail {
  open_with_vesting_schedule(0, 0)
}

fn contribution_tx() {
  Transaction {
    ..placeholder,
    inputs: [state_input(original())],
    reference_inputs: [settings(False)],
    outputs: [state_output(raised()), receipt_output()],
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

test accepts_contribution_with_exclusive_deadline() {
  spend(
    State(original()),
    Contribute { buyer, principal },
    state_ref(),
    Transaction {
      ..contribution_tx(),
      validity_range: interval.entirely_before(deadline),
    },
  )
}

test rejects_contribution_with_inclusive_deadline() fail {
  spend(
    State(original()),
    Contribute { buyer, principal },
    state_ref(),
    Transaction {
      ..contribution_tx(),
      validity_range: interval.before(deadline),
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

fn receipt_tx(current, action) {
  let use_receipt: Data = UseReceipt { campaign_ref: state_ref() }
  let campaign_action: Data = action
  Transaction {
    ..placeholder,
    inputs: [state_input(current), receipt_input()],
    redeemers: [
      Pair(Spend(state_ref()), campaign_action),
      Pair(Spend(receipt_ref()), use_receipt),
    ],
  }
}

fn vesting_datum(start_time) {
  let end_time = start_time + vesting_duration
  vesting_types.VestingDatum {
    beneficiary: VerificationKey(buyer),
    locker: VerificationKey(buyer),
    vesting: [
      vesting_types.VestedAsset {
        policy: test_policy_id,
        name: credit_token,
        total: face,
      },
    ],
    start_time,
    end_time,
    recovery_time: end_time + 1,
  }
}

fn vesting_output(datum, amount) {
  Output {
    address: from_script(vesting.script_hash),
    datum: InlineDatum(datum),
    value: assets.from_lovelace(reserve)
      |> assets.add(test_policy_id, credit_token, amount),
    reference_script: None,
  }
}

fn settlement_tx() {
  let update: Data = UpdateSupply
  let base = receipt_tx(raised(), Settle)
  Transaction {
    ..base,
    outputs: [
      state_output(settled()),
      payment(state_ref(), Commission, platform, fee),
      payment(state_ref(), MerchantProceeds, merchant, principal - fee),
      vesting_output(vesting_datum(deadline), face),
    ],
    validity_range: interval.between(deadline, deadline + 100),
    mint: assets.from_asset(test_policy_id, credit_token, face)
      |> assets.add(test_policy_id, receipt_token, -1),
    redeemers: [Pair(Mint(test_policy_id), update), ..base.redeemers],
  }
}

test settles_below_target_and_funds_vesting_without_buyer_signature() {
  let tx = with_delegate(settlement_tx(), version_one)
  logic_spend(tx, version_one)
}

test accepts_settlement_at_maximum_validity_window() {
  spend(
    State(raised()),
    Settle,
    state_ref(),
    Transaction {
      ..settlement_tx(),
      validity_range: interval.between(deadline, deadline + 300_000),
    },
  )
}

test rejects_settlement_above_maximum_validity_window() fail {
  spend(
    State(raised()),
    Settle,
    state_ref(),
    Transaction {
      ..settlement_tx(),
      validity_range: interval.between(deadline, deadline + 300_001),
    },
  )
}

test settles_empty_campaign_without_fee_or_payout() {
  let empty = CampaignDatum { ..original(), status: Settled { at: deadline } }
  spend(
    State(original()),
    Settle,
    state_ref(),
    Transaction {
      ..placeholder,
      inputs: [state_input(original())],
      outputs: [state_output(empty)],
      validity_range: interval.between(deadline, deadline + 100),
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
  let tx = settlement_tx()
  expect [campaign_state, commission, _, lock] = tx.outputs
  spend(
    State(raised()),
    Settle,
    state_ref(),
    Transaction { ..tx, outputs: [campaign_state, commission, lock] },
  )
}

fn settle_with_lock(lock) {
  let tx = settlement_tx()
  expect [campaign_state, commission, payout, _] = tx.outputs
  spend(
    State(raised()),
    Settle,
    state_ref(),
    Transaction { ..tx, outputs: [campaign_state, commission, payout, lock] },
  )
}

test settlement_rejects_credits_sent_directly_to_buyer() fail {
  settle_with_lock(key_output(buyer, reserve, face))
}

test settlement_rejects_wrong_beneficiary() fail {
  let datum = vesting_types.VestingDatum {
    ..vesting_datum(deadline),
    beneficiary: VerificationKey(other),
  }
  settle_with_lock(vesting_output(datum, face))
}

test settlement_rejects_a_third_party_locker() fail {
  let datum = vesting_types.VestingDatum {
    ..vesting_datum(deadline),
    locker: VerificationKey(merchant),
  }
  settle_with_lock(vesting_output(datum, face))
}

test settlement_rejects_wrong_start_time() fail {
  settle_with_lock(vesting_output(vesting_datum(deadline - 1), face))
}

test settlement_rejects_wrong_end_time() fail {
  let expected = vesting_datum(deadline)
  let datum = vesting_types.VestingDatum {
    ..expected,
    end_time: expected.end_time + 1,
    recovery_time: expected.recovery_time + 1,
  }
  settle_with_lock(vesting_output(datum, face))
}

test settlement_rejects_an_underfunded_lock() fail {
  settle_with_lock(vesting_output(vesting_datum(deadline), face - 1))
}

test settlement_uses_the_configured_delay_and_duration() {
  let tx = settlement_tx()
  let current = raised()
  let duration = vesting_duration + 17
  let terms = Terms {
    ..current.terms,
    vesting_delay_ms: vesting_delay,
    vesting_duration_ms: duration,
  }
  let delayed = CampaignDatum { ..current, terms }
  expect [_, commission, payout, _] = tx.outputs
  let next = CampaignDatum { ..settled(), terms }
  let start_time = deadline + vesting_delay
  let end_time = start_time + duration
  let datum = vesting_types.VestingDatum {
    ..vesting_datum(start_time),
    end_time,
    recovery_time: end_time + 1,
  }
  spend(
    State(delayed),
    Settle,
    state_ref(),
    Transaction {
      ..tx,
      inputs: [state_input(delayed), receipt_input()],
      outputs: [
        state_output(next),
        commission,
        payout,
        vesting_output(datum, face),
      ],
    },
  )
}

test settlement_rejects_a_lock_missing_the_receipt_deposit() fail {
  let lock = vesting_output(vesting_datum(deadline), face)
  settle_with_lock(
    Output { ..lock, value: assets.add(lock.value, #"", #"", -1) },
  )
}

fn identical_receipts_settlement(receipt_count, lock_count) {
  let tx = settlement_tx()
  let base = raised()
  let terms = Terms { ..base.terms, cap: None }
  let total_principal = receipt_count * principal
  let current = CampaignDatum {
    ..base,
    terms,
    raised: total_principal,
    escrow: total_principal,
    receipts: receipt_count,
  }
  let receipts = list.map(
    list.range(1, receipt_count),
    fn(index) {
      Input {
        output_reference: mock_output_reference(20 + index),
        output: receipt_output(),
      }
    },
  )
  let use_receipt: Data = UseReceipt { campaign_ref: state_ref() }
  let settle: Data = Settle
  let update: Data = UpdateSupply
  let lock = vesting_output(vesting_datum(deadline), face)
  let receipt_redeemers = list.map(
    receipts,
    fn(input) { Pair(Spend(input.output_reference), use_receipt) },
  )
  let next = CampaignDatum { ..settled(), terms, raised: total_principal }
  let settlement = Transaction {
    ..tx,
    inputs: [state_input(current), ..receipts],
    redeemers: [
      Pair(Mint(test_policy_id), update),
      Pair(Spend(state_ref()), settle),
      ..receipt_redeemers
    ],
    outputs: [
      state_output(next),
      payment(state_ref(), Commission, platform, receipt_count * fee),
      payment(
        state_ref(),
        MerchantProceeds,
        merchant,
        receipt_count * ( principal - fee ),
      ),
      ..list.repeat(lock, lock_count)
    ],
    mint: assets.from_asset(test_policy_id, credit_token, receipt_count * face)
      |> assets.add(test_policy_id, receipt_token, -receipt_count),
  }
  forward_campaign_update(
    with_delegate(settlement, version_one),
    current,
    settle,
    receipts,
    Receipt { buyer, principal },
  )
}

test settles_a_full_campaign_with_separate_locks_for_identical_receipts() {
  identical_receipts_settlement(max_receipts, max_receipts)
}

test one_lock_cannot_satisfy_two_receipts() fail {
  identical_receipts_settlement(2, 1)
}

fn vesting_claim_tx(time, signers, claim_amount, remainder) {
  let datum = vesting_datum(deadline)
  let lock = vesting_output(datum, claim_amount + remainder)
  let claim = key_output(buyer, reserve, claim_amount)
  let outputs = if remainder == 0 {
    [claim]
  } else {
    [claim, vesting_output(datum, remainder)]
  }
  Transaction {
    ..placeholder,
    inputs: [Input { output_reference: receipt_ref(), output: lock }],
    outputs,
    validity_range: interval.after(time),
    extra_signatories: signers,
  }
}

fn claim_vested(tx: Transaction) {
  expect [input] = tx.inputs
  linear.validate_claim(vesting_datum(deadline), input.output, tx)
}

test buyer_can_claim_partway_through_vesting() {
  let unlocked = face / 6
  claim_vested(
    vesting_claim_tx(
      deadline + vesting_duration / 6,
      [buyer],
      unlocked,
      face - unlocked,
    ),
  )
}

test buyer_can_claim_accumulated_balance_after_an_earlier_claim() {
  let earlier_claim = face / 6
  let unlocked = face / 2
  claim_vested(
    vesting_claim_tx(
      deadline + vesting_duration / 2,
      [buyer],
      unlocked - earlier_claim,
      face - unlocked,
    ),
  )
}

test buyer_cannot_claim_more_than_elapsed_time_allows() fail {
  let unlocked = face / 6
  claim_vested(
    vesting_claim_tx(
      deadline + vesting_duration / 6,
      [buyer],
      unlocked + 1,
      face - unlocked - 1,
    ),
  )
}

test credit_claim_requires_buyer_signature() fail {
  claim_vested(
    vesting_claim_tx(deadline + vesting_duration, [merchant], face, 0),
  )
}

test buyer_can_claim_full_balance_after_recovery_time() {
  claim_vested(
    vesting_claim_tx(deadline + 10 * vesting_duration, [buyer], face, 0),
  )
}

test merchant_cannot_recover_unclaimed_credits() fail {
  let tx = vesting_claim_tx(
    deadline + 10 * vesting_duration,
    [merchant],
    face,
    0,
  )
  linear.validate_cancel(vesting_datum(deadline), tx)
}

fn cancellation_tx() {
  Transaction {
    ..receipt_tx(raised(), Cancel),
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
    Contribution(Receipt { buyer, principal }),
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

test campaign_rejects_receipts_past_campaign_cap() fail {
  let full = CampaignDatum { ..original(), receipts: max_receipts }
  spend(
    State(full),
    Contribute { buyer, principal },
    state_ref(),
    Transaction { ..contribution_tx(), inputs: [state_input(full)] },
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
  let tx = settlement_tx()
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
    output: receipt_output(),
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
        output: key_output(other, reserve, credit_amount),
      },
    ],
    outputs: [state_output(settled())],
    mint: assets.from_asset(test_policy_id, credit_token, -credit_amount),
    extra_signatories: [merchant, other],
  }
}

test recipient_can_redeem_after_transfer() {
  let tx = redeem_tx()
  mint(UpdateSupply, tx) && spend(
    State(settled()),
    Redeem { holder: other, amount: credit_amount },
    state_ref(),
    tx,
  )
}

test wrong_merchant_cannot_redeem() fail {
  spend(
    State(settled()),
    Redeem { holder: other, amount: credit_amount },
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
        |> assets.add(test_policy_id, credit_token, credit_amount),
    ),
  }
}

fn offer_sale() {
  let delivery = Output {
    ..key_output(other, reserve, credit_amount),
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
    ..key_output(buyer, reserve, credit_amount),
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
  let record = Receipt { buyer, principal: each }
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
  forward_campaign_update(tx, current, cancel, inputs, record)
}

fn forward_campaign_update(
  tx: Transaction,
  current: CampaignDatum,
  action: Data,
  receipts: List<Input>,
  receipt: Receipt,
) -> Bool {
  let datum: Data = State(current)
  let receipt_datum: Data = Contribution(receipt)
  let use_receipt: Data = UseReceipt { campaign_ref: state_ref() }
  let update: Data = UpdateSupply
  and {
    campaign.campaign.spend(
      registry_policy,
      registry_name,
      Some(datum),
      action,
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
      receipts,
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
