use aiken/collection/list
use aiken/collection/pairs
use aiken/interval.{Finite, is_entirely_before}
use aiken/math.{max}
use campaign/state
use campaign/types.{
  Activate, Active, Buy, CampaignDatum, ClaimVesting, Collect, Commission,
  Create, Failed, Freeze, Frozen, MarkFailed, MerchantProceeds, MintAction,
  PublishAction, Raising, Redeem, Refund, RefundFailed, RefundFrozen,
  SpendAction, UpdateSupply, WithdrawAction, basis_points, credit_token,
  state_token, vesting_token,
}
use campaign/vesting
use cardano/address.{Credential, Script, VerificationKey, from_verification_key}
use cardano/assets.{AssetName, PolicyId}
use cardano/certificate.{Certificate}
use cardano/transaction.{
  OutputReference, Spend, Transaction, Withdraw, find_input,
}
use contracts_library/withdraw_zero
use protocol_settings

const activation_window = 300_000

validator campaign(
  seed: OutputReference,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) {
  mint(action: MintAction, policy: PolicyId, tx: Transaction) {
    when action is {
      Create -> {
        expect Some(seed_input) = find_input(tx.inputs, seed)
        expect [output] = list.filter(
          tx.outputs,
          fn(out) { state.is_state(out, policy) },
        )
        let datum = state.read_state(output)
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
          !params.paused,
          is_entirely_before(tx.validity_range, terms.deadline),
          terms.goal > 0,
          terms.vesting_duration > 0,
          terms.reserve > 0,
          terms.bonus_bps >= 0 && terms.bonus_bps <= params.max_bonus_bps,
          datum.status == Raising,
          datum.raised == 0 && datum.outstanding == 0 && datum.pool == 0,
          !datum.settled,
          state.check_transition(tx, policy, datum, [Pair(state_token, 1)]),
        }
      }
      UpdateSupply -> {
        // The authenticated state's spend handler checks the entire mint under
        // this policy, alongside the value and datum for the chosen transition.
        expect [_input] = state.state_inputs(tx.inputs, policy)
        True
      }
    }
  }

  spend(
    datum: Option<CampaignDatum>,
    action: SpendAction,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(current) = datum
    expect Some(input) = find_input(tx.inputs, own_ref)
    expect Script(policy) = input.output.address.payment_credential
    expect state.is_state(input.output, policy)
    expect state.read_state(input.output) == current
    expect state.check_state_value(current, input.output)
    let terms = current.terms

    when action is {
      Buy { buyer, amount } -> {
        expect current.status == Raising
        expect is_entirely_before(tx.validity_range, terms.deadline)
        expect amount > 0 && list.has(tx.extra_signatories, buyer)
        expect state.credit_delta(tx, policy, buyer) == amount
        expect
          !protocol_settings.read_campaign(
            tx,
            settings_policy,
            settings_token_name,
          ).paused
        state.check_transition(
          tx,
          policy,
          CampaignDatum {
            ..current,
            raised: current.raised + amount,
            outstanding: current.outstanding + amount,
          },
          [Pair(credit_token, amount)],
        )
      }
      Activate -> {
        expect current.status == Raising && current.raised >= terms.goal
        expect Finite(lower) = tx.validity_range.lower_bound.bound_type
        expect Finite(upper) = tx.validity_range.upper_bound.bound_type
        expect lower >= terms.deadline && upper - lower <= activation_window
        let params = protocol_settings.read_campaign(
          tx,
          settings_policy,
          settings_token_name,
        )
        expect params.fee_bps >= 0 && params.fee_bps < basis_points
        let fee = current.raised * params.fee_bps / basis_points
        let net = current.raised - fee
        let lock = vesting.lock_datum(
          policy,
          net,
          lower,
          terms.vesting_duration,
        )
        state.check_payment(tx, own_ref, Commission, params.treasury, fee) && vesting.check_lock(
          tx,
          policy,
          lock,
          max(net, terms.reserve),
        ) && state.check_transition(
          tx,
          policy,
          CampaignDatum { ..current, status: Active },
          [Pair(vesting_token, 1)],
        )
      }
      MarkFailed -> {
        expect Finite(lower) = tx.validity_range.lower_bound.bound_type
        current.status == Raising && lower >= terms.deadline && current.raised < terms.goal && state.check_transition(
          tx,
          policy,
          CampaignDatum { ..current, status: Failed },
          [],
        )
      }
      RefundFailed { holder, amount } -> {
        expect current.status == Failed
        expect amount > 0 && amount <= current.outstanding
        expect list.has(tx.extra_signatories, holder)
        expect state.credit_delta(tx, policy, holder) == -amount
        state.check_payment(
          tx,
          own_ref,
          Refund,
          from_verification_key(holder),
          amount,
        ) && state.check_transition(
          tx,
          policy,
          CampaignDatum { ..current, outstanding: current.outstanding - amount },
          [Pair(credit_token, -amount)],
        )
      }
      Redeem { holder, amount } -> {
        expect current.status == Active
        expect amount > 0 && amount <= current.outstanding
        expect list.has(tx.extra_signatories, terms.merchant)
        expect list.has(tx.extra_signatories, holder)
        expect state.credit_delta(tx, policy, holder) == -amount
        state.check_transition(
          tx,
          policy,
          CampaignDatum { ..current, outstanding: current.outstanding - amount },
          [Pair(credit_token, -amount)],
        )
      }
      Freeze -> {
        expect
          current.status == Active && !current.settled && current.outstanding > 0
        expect
          list.has(tx.extra_signatories, terms.merchant) || list.has(
            tx.extra_signatories,
            protocol_settings.read_campaign(
              tx,
              settings_policy,
              settings_token_name,
            ).guardian,
          )
        state.check_transition(
          tx,
          policy,
          CampaignDatum { ..current, status: Frozen },
          [],
        )
      }
      Collect { vesting_ref, amount, final } -> {
        expect !current.settled && amount > 0
        expect current.status == Frozen || current.status == Active && final
        expect pairs.get_first(tx.withdrawals, Script(policy)) == Some(0)
        let expected: Data = ClaimVesting { vesting_ref }
        expect
          pairs.get_first(tx.redeemers, Withdraw(Script(policy))) == Some(
            expected,
          )
        let pool = if current.status == Frozen {
          current.pool + amount
        } else {
          0
        }
        let mint = if final {
          [Pair(vesting_token, -1)]
        } else {
          []
        }
        state.check_transition(
          tx,
          policy,
          CampaignDatum { ..current, pool, settled: final },
          mint,
        )
      }
      RefundFrozen { holder, amount } -> {
        expect current.status == Frozen && current.settled
        expect amount > 0 && amount <= current.outstanding
        expect list.has(tx.extra_signatories, holder)
        expect state.credit_delta(tx, policy, holder) == -amount
        let refund = amount * current.pool / current.outstanding
        state.check_payment(
          tx,
          own_ref,
          Refund,
          from_verification_key(holder),
          refund,
        ) && state.check_transition(
          tx,
          policy,
          CampaignDatum {
            ..current,
            pool: current.pool - refund,
            outstanding: current.outstanding - amount,
          },
          [Pair(credit_token, -amount)],
        )
      }
    }
  }

  withdraw(action: WithdrawAction, credential: Credential, tx: Transaction) {
    expect Script(policy) = credential
    expect pairs.get_first(tx.withdrawals, credential) == Some(0)
    let ClaimVesting { vesting_ref } = action
    when state.state_inputs(tx.inputs, policy) is {
      [] -> {
        expect [reference] = state.state_inputs(tx.reference_inputs, policy)
        let current = state.read_state(reference.output)
        expect current.status == Active && !current.settled
        let (amount, final) = vesting.claim_amount(
          tx,
          policy,
          vesting_ref,
          current.terms.reserve,
        )
        !final && state.check_payment(
          tx,
          vesting_ref,
          MerchantProceeds,
          current.terms.payout,
          amount,
        )
      }
      [input] -> {
        let current = state.read_state(input.output)
        let (amount, final) = vesting.claim_amount(
          tx,
          policy,
          vesting_ref,
          current.terms.reserve,
        )
        let expected: Data = Collect { vesting_ref, amount, final }
        expect
          pairs.get_first(tx.redeemers, Spend(input.output_reference)) == Some(
            expected,
          )
        // The matching Collect spend enforces the frozen pool or final state.
        current.status == Frozen || current.status == Active && final && state.check_payment(
          tx,
          vesting_ref,
          MerchantProceeds,
          current.terms.payout,
          amount,
        )
      }
      _ -> False
    }
  }

  publish(_action: PublishAction, certificate: Certificate, _tx: Transaction) {
    withdraw_zero.accept_registration(certificate)
  }

  else(_) {
    fail
  }
}
