use aiken/interval
use campaign
use campaign/types.{
  Activate, Active, Buy, CampaignDatum, ClaimVesting, Collect, Commission,
  Create, Failed, Freeze, Frozen, MarkFailed, MerchantProceeds, PaymentPurpose,
  PaymentTag, Raising, Redeem, Refund, RefundFailed, RefundFrozen, Register,
  SpendAction, Terms, UpdateSupply, credit_token, state_token, vesting_token,
}
use campaign/vesting
use cardano/address.{Script, from_script, from_verification_key}
use cardano/assets
use cardano/certificate.{RegisterCredential, UnregisterCredential}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Spend, Transaction,
  Withdraw, placeholder,
}
use contracts_library/settings/types as settings_types
use contracts_library/vesting/linear
use contracts_library/vesting/types as linear_types
use helpers.{
  mock_output_reference, test_policy_id, test_settings_policy,
  test_settings_token_name,
}
use protocol_settings.{CampaignSettings, Params}

const merchant = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const buyer = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const guardian = #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

const reserve = 3_000_000

const total = 10_000_000

const net = 9_600_000

const deadline = 1_000_000

const duration = 10_000

fn seed() -> OutputReference {
  mock_output_reference(0)
}

fn state_ref() -> OutputReference {
  mock_output_reference(1)
}

fn vesting_ref() -> OutputReference {
  mock_output_reference(2)
}

fn treasury() {
  from_verification_key(guardian)
}

fn initial() -> CampaignDatum {
  CampaignDatum {
    terms: Terms {
      merchant,
      payout: from_verification_key(merchant),
      goal: 8_000_000,
      deadline,
      bonus_bps: 2_500,
      vesting_duration: duration,
      reserve,
    },
    status: Raising,
    raised: 0,
    outstanding: 0,
    pool: 0,
    settled: False,
  }
}

fn funded() -> CampaignDatum {
  CampaignDatum { ..initial(), raised: total, outstanding: total }
}

fn state_output(datum: CampaignDatum, funds: Int) -> Output {
  Output {
    address: from_script(test_policy_id),
    value: assets.from_lovelace(reserve + funds)
      |> assets.add(test_policy_id, state_token, 1),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn state_input(datum: CampaignDatum, funds: Int) -> Input {
  Input { output_reference: state_ref(), output: state_output(datum, funds) }
}

fn settings(paused: Bool) -> Input {
  let params = Params {
    fee_bps: 400,
    treasury: treasury(),
    guardian,
    paused,
    max_bonus_bps: 5_000,
  }
  let current: Data = CampaignSettings { params }
  Input {
    output_reference: mock_output_reference(3),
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

fn buyer_credits(amount: Int) -> Output {
  Output {
    address: from_verification_key(buyer),
    value: assets.from_lovelace(reserve)
      |> assets.add(test_policy_id, credit_token, amount),
    datum: NoDatum,
    reference_script: None,
  }
}

fn credit_input(amount: Int) -> Input {
  Input {
    output_reference: mock_output_reference(4),
    output: buyer_credits(amount),
  }
}

fn payment(
  source: OutputReference,
  purpose: PaymentPurpose,
  recipient,
  amount: Int,
) -> Output {
  Output {
    address: recipient,
    value: assets.from_lovelace(amount),
    datum: InlineDatum(PaymentTag { source, purpose }),
    reference_script: None,
  }
}

fn locked(balance: Int) -> Output {
  Output {
    address: from_script(vesting.vesting_hash),
    value: assets.from_lovelace(balance)
      |> assets.add(test_policy_id, vesting_token, 1),
    datum: InlineDatum(
      vesting.lock_datum(test_policy_id, net, deadline, duration),
    ),
    reference_script: None,
  }
}

fn mint_tx(action, tx: Transaction) -> Bool {
  campaign.campaign.mint(
    seed(),
    test_settings_policy,
    test_settings_token_name,
    action,
    test_policy_id,
    tx,
  )
}

fn spend_tx(
  current: CampaignDatum,
  action: SpendAction,
  tx: Transaction,
) -> Bool {
  campaign.campaign.spend(
    seed(),
    test_settings_policy,
    test_settings_token_name,
    Some(current),
    action,
    state_ref(),
    tx,
  )
}

fn withdraw_tx(tx: Transaction) -> Bool {
  campaign.campaign.withdraw(
    seed(),
    test_settings_policy,
    test_settings_token_name,
    ClaimVesting { vesting_ref: vesting_ref() },
    Script(test_policy_id),
    tx,
  )
}

fn check_library_claim(tx: Transaction, input: Output) -> Bool {
  linear.validate_claim(
    vesting.lock_datum(test_policy_id, net, deadline, duration),
    input,
    tx,
  )
}

test create_and_register() {
  let seed_output = Output {
    ..buyer_credits(0),
    address: from_verification_key(merchant),
  }
  let certificate = RegisterCredential {
    credential: Script(test_policy_id),
    deposit: Never,
  }
  let tx = Transaction {
    ..placeholder,
    inputs: [Input { output_reference: seed(), output: seed_output }],
    reference_inputs: [settings(False)],
    outputs: [state_output(initial(), 0)],
    mint: assets.from_asset(test_policy_id, state_token, 1),
    extra_signatories: [merchant],
    validity_range: interval.before(deadline - 1),
    certificates: [certificate],
  }
  mint_tx(Create, tx) && campaign.campaign.publish(
    seed(),
    test_settings_policy,
    test_settings_token_name,
    Register,
    certificate,
    tx,
  )
}

test refuse_deregistration() {
  let certificate = UnregisterCredential {
    credential: Script(test_policy_id),
    refund: Never,
  }
  !campaign.campaign.publish(
    seed(),
    test_settings_policy,
    test_settings_token_name,
    Register,
    certificate,
    placeholder,
  )
}

fn buy_tx() -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [state_input(initial(), 0)],
    reference_inputs: [settings(False)],
    outputs: [state_output(funded(), total), buyer_credits(total)],
    mint: assets.from_asset(test_policy_id, credit_token, total),
    extra_signatories: [buyer],
    validity_range: interval.before(deadline - 1),
  }
}

test buy_matches_escrow_and_credit_supply() {
  let tx = buy_tx()
  mint_tx(UpdateSupply, tx) && spend_tx(
    initial(),
    Buy { buyer, amount: total },
    tx,
  )
}

test reject_late_purchase() fail {
  let tx = Transaction {
    ..buy_tx(),
    validity_range: interval.before(deadline + 1),
  }
  spend_tx(initial(), Buy { buyer, amount: total }, tx)
}

test reject_purchase_during_pause() fail {
  let tx = Transaction { ..buy_tx(), reference_inputs: [settings(True)] }
  spend_tx(initial(), Buy { buyer, amount: total }, tx)
}

test reject_purchase_with_short_deposit() {
  let tx = Transaction {
    ..buy_tx(),
    outputs: [state_output(funded(), total - 1), buyer_credits(total)],
  }
  !spend_tx(initial(), Buy { buyer, amount: total }, tx)
}

fn activate_tx(current: CampaignDatum) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [state_input(current, total)],
    reference_inputs: [settings(True)],
    outputs: [
      state_output(CampaignDatum { ..current, status: Active }, 0),
      locked(net),
      payment(state_ref(), Commission, treasury(), total - net),
    ],
    mint: assets.from_asset(test_policy_id, vesting_token, 1),
    validity_range: interval.between(deadline, deadline + 1_000),
  }
}

test activate_above_goal_even_during_pause() {
  let tx = activate_tx(funded())
  mint_tx(UpdateSupply, tx) && spend_tx(funded(), Activate, tx)
}

test reject_activation_below_goal() fail {
  let terms = Terms { ..funded().terms, goal: total + 1 }
  let current = CampaignDatum { ..funded(), terms }
  spend_tx(current, Activate, activate_tx(current))
}

test failed_campaign_returns_exact_principal_during_pause() {
  let terms = Terms { ..funded().terms, goal: total + 1 }
  let current = CampaignDatum { ..funded(), terms }
  let failed = CampaignDatum { ..current, status: Failed }
  let mark_tx = Transaction {
    ..placeholder,
    inputs: [state_input(current, total)],
    outputs: [state_output(failed, total)],
    validity_range: interval.after(deadline),
  }
  let burn = 2_000_000
  let refund_tx = Transaction {
    ..placeholder,
    inputs: [state_input(failed, total), credit_input(burn)],
    reference_inputs: [settings(True)],
    outputs: [
      state_output(
        CampaignDatum { ..failed, outstanding: total - burn },
        total - burn,
      ),
      payment(state_ref(), Refund, from_verification_key(buyer), burn),
    ],
    mint: assets.from_asset(test_policy_id, credit_token, -burn),
    extra_signatories: [buyer],
  }
  spend_tx(current, MarkFailed, mark_tx) && mint_tx(UpdateSupply, refund_tx) && spend_tx(
    failed,
    RefundFailed { holder: buyer, amount: burn },
    refund_tx,
  )
}

fn active() -> CampaignDatum {
  CampaignDatum { ..funded(), status: Active }
}

fn freeze_tx(signer) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [state_input(active(), 0)],
    reference_inputs: [settings(True)],
    outputs: [state_output(CampaignDatum { ..active(), status: Frozen }, 0)],
    extra_signatories: [signer],
  }
}

test guardian_or_merchant_can_freeze() {
  let merchant_tx = Transaction { ..freeze_tx(merchant), reference_inputs: [] }
  spend_tx(active(), Freeze, freeze_tx(guardian)) && spend_tx(
    active(),
    Freeze,
    merchant_tx,
  )
}

test refuse_freeze_from_unrelated_holder() fail {
  spend_tx(active(), Freeze, freeze_tx(buyer))
}

fn active_claim() -> Transaction {
  let vesting_action: Data = linear_types.Claim
  Transaction {
    ..placeholder,
    inputs: [Input { output_reference: vesting_ref(), output: locked(net) }],
    reference_inputs: [state_input(active(), 0)],
    outputs: [
      locked(net / 2),
      payment(
        vesting_ref(),
        MerchantProceeds,
        from_verification_key(merchant),
        net / 2,
      ),
    ],
    redeemers: [Pair(Spend(vesting_ref()), vesting_action)],
    withdrawals: [Pair(Script(test_policy_id), 0)],
    validity_range: interval.after(deadline + duration / 2),
  }
}

test release_to_merchant_while_active() {
  let tx = active_claim()
  check_library_claim(tx, locked(net)) && withdraw_tx(tx)
}

test final_active_release_pays_merchant_and_settles_state() {
  let collect = Collect { vesting_ref: vesting_ref(), amount: net, final: True }
  let state_action: Data = collect
  let vesting_action: Data = linear_types.Claim
  let withdraw_action: Data = ClaimVesting { vesting_ref: vesting_ref() }
  let tx = Transaction {
    ..active_claim(),
    inputs: [
      state_input(active(), 0),
      Input { output_reference: vesting_ref(), output: locked(net) },
    ],
    reference_inputs: [],
    outputs: [
      state_output(CampaignDatum { ..active(), settled: True }, 0),
      payment(
        vesting_ref(),
        MerchantProceeds,
        from_verification_key(merchant),
        net,
      ),
    ],
    redeemers: [
      Pair(Spend(state_ref()), state_action),
      Pair(Spend(vesting_ref()), vesting_action),
      Pair(Withdraw(Script(test_policy_id)), withdraw_action),
    ],
    mint: assets.from_asset(test_policy_id, vesting_token, -1),
    validity_range: interval.after(deadline + duration),
  }
  and {
    check_library_claim(tx, locked(net)),
    withdraw_tx(tx),
    spend_tx(active(), collect, tx),
    mint_tx(UpdateSupply, tx),
  }
}

test reject_release_to_the_wrong_recipient() {
  let tx = Transaction {
    ..active_claim(),
    outputs: [
      locked(net / 2),
      payment(vesting_ref(), MerchantProceeds, treasury(), net / 2),
    ],
  }
  !withdraw_tx(tx)
}

test reject_release_with_payment_tag_for_another_input() fail {
  let tx = Transaction {
    ..active_claim(),
    outputs: [
      locked(net / 2),
      payment(
        state_ref(),
        MerchantProceeds,
        from_verification_key(merchant),
        net / 2,
      ),
    ],
  }
  withdraw_tx(tx)
}

test reject_vesting_cancel() fail {
  let action: Data = linear_types.Cancel
  let tx = Transaction {
    ..active_claim(),
    redeemers: [Pair(Spend(vesting_ref()), action)],
  }
  withdraw_tx(tx)
}

fn frozen_claim(current: CampaignDatum, final: Bool) -> Transaction {
  let amount = net / 2
  let vesting_action: Data = linear_types.Claim
  let claim: Data = ClaimVesting { vesting_ref: vesting_ref() }
  let collect: Data = Collect { vesting_ref: vesting_ref(), amount, final }
  let previous = if final {
    amount
  } else {
    net
  }
  let next = CampaignDatum {
    ..current,
    pool: current.pool + amount,
    settled: final,
  }
  let outputs = if final {
    [state_output(next, next.pool)]
  } else {
    [state_output(next, next.pool), locked(amount)]
  }
  let mint = if final {
    assets.from_asset(test_policy_id, vesting_token, -1)
  } else {
    assets.zero
  }
  let now = if final {
    deadline + duration
  } else {
    deadline + duration / 2
  }
  Transaction {
    ..placeholder,
    inputs: [
      state_input(current, current.pool),
      Input { output_reference: vesting_ref(), output: locked(previous) },
    ],
    outputs,
    mint,
    validity_range: interval.after(now),
    redeemers: [
      Pair(Spend(state_ref()), collect),
      Pair(Spend(vesting_ref()), vesting_action),
      Pair(Withdraw(Script(test_policy_id)), claim),
    ],
    withdrawals: [Pair(Script(test_policy_id), 0)],
  }
}

test frozen_release_credits_pool_and_ends_vesting_on_final_claim() {
  let frozen = CampaignDatum { ..funded(), status: Frozen }
  let partial_tx = frozen_claim(frozen, False)
  let partial_action = Collect {
    vesting_ref: vesting_ref(),
    amount: net / 2,
    final: False,
  }
  let partial = CampaignDatum { ..frozen, pool: net / 2 }
  let final_tx = frozen_claim(partial, True)
  let final_action = Collect {
    vesting_ref: vesting_ref(),
    amount: net / 2,
    final: True,
  }
  and {
    check_library_claim(partial_tx, locked(net)),
    withdraw_tx(partial_tx),
    spend_tx(frozen, partial_action, partial_tx),
    check_library_claim(final_tx, locked(net / 2)),
    withdraw_tx(final_tx),
    spend_tx(partial, final_action, final_tx),
    mint_tx(UpdateSupply, final_tx),
  }
}

test frozen_claim_requires_the_matching_state_redeemer() fail {
  let frozen = CampaignDatum { ..funded(), status: Frozen }
  let claim: Data = linear_types.Claim
  let tx = Transaction {
    ..frozen_claim(frozen, False),
    redeemers: [Pair(Spend(vesting_ref()), claim)],
  }
  withdraw_tx(tx)
}

test reject_frozen_refund_before_settlement() fail {
  let frozen = CampaignDatum { ..funded(), status: Frozen }
  let tx = Transaction { ..placeholder, inputs: [state_input(frozen, 0)] }
  spend_tx(frozen, RefundFrozen { holder: buyer, amount: total }, tx)
}

fn frozen_refund(current: CampaignDatum, amount: Int, paid: Int) -> Transaction {
  let next = CampaignDatum {
    ..current,
    pool: current.pool - paid,
    outstanding: current.outstanding - amount,
  }
  Transaction {
    ..placeholder,
    inputs: [state_input(current, current.pool), credit_input(amount)],
    outputs: [
      state_output(next, next.pool),
      payment(state_ref(), Refund, from_verification_key(buyer), paid),
    ],
    extra_signatories: [buyer],
    mint: assets.from_asset(test_policy_id, credit_token, -amount),
  }
}

test frozen_refund_uses_pro_rata_and_last_holder_gets_remainder() {
  let frozen = CampaignDatum {
    ..funded(),
    status: Frozen,
    settled: True,
    pool: net,
  }
  let amount = 2_500_001
  let paid = 2_400_000
  let remaining = CampaignDatum {
    ..frozen,
    pool: net - paid,
    outstanding: total - amount,
  }
  and {
    spend_tx(
      frozen,
      RefundFrozen { holder: buyer, amount },
      frozen_refund(frozen, amount, paid),
    ),
    spend_tx(
      remaining,
      RefundFrozen { holder: buyer, amount: remaining.outstanding },
      frozen_refund(remaining, remaining.outstanding, remaining.pool),
    ),
  }
}

test reject_refund_that_depletes_more_than_its_share() {
  let frozen = CampaignDatum {
    ..funded(),
    status: Frozen,
    settled: True,
    pool: net,
  }
  !spend_tx(
    frozen,
    RefundFrozen { holder: buyer, amount: total / 2 },
    frozen_refund(frozen, total / 2, net / 2 + 1),
  )
}

fn redeem_tx(extra_signatories) -> Transaction {
  let next = CampaignDatum { ..active(), outstanding: 0 }
  Transaction {
    ..placeholder,
    inputs: [state_input(active(), 0), credit_input(total)],
    outputs: [state_output(next, 0)],
    mint: assets.from_asset(test_policy_id, credit_token, -total),
    extra_signatories,
  }
}

test merchant_and_holder_sign_the_redemption() {
  spend_tx(
    active(),
    Redeem { holder: buyer, amount: total },
    redeem_tx([merchant, buyer]),
  )
}

test reject_redemption_without_merchant() fail {
  spend_tx(
    active(),
    Redeem { holder: buyer, amount: total },
    redeem_tx([buyer]),
  )
}
