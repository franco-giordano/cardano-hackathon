use aiken/collection/dict
use aiken/collection/list
use aiken/collection/pairs
use campaign/rules
use campaign/types.{CampaignOutput, MintAction, SpendAction}
use cardano/address.{Credential, Script}
use cardano/assets.{AssetName, PolicyId}
use cardano/script_context.{Minting, Spending}
use cardano/transaction.{InlineDatum, Mint, OutputReference, Transaction}
use contracts_library/upgradeability/delegate.{delegated_items, spend_redeemer}
use contracts_library/upgradeability/forward.{validate_forward}
use contracts_library/upgradeability/registry.{get_registry}

/// Stable minting policy and spending address. The registry selects the logic.
validator campaign(registry_policy: PolicyId, registry_name: AssetName) {
  mint(_action: Data, policy: PolicyId, tx: Transaction) {
    validate_forward(registry_policy, registry_name, Minting(policy), tx)
  }

  spend(
    datum: Option<Data>,
    _action: Data,
    ref: OutputReference,
    tx: Transaction,
  ) {
    validate_forward(
      registry_policy,
      registry_name,
      Spending { output: ref, datum },
      tx,
    )
  }

  else(_) {
    fail
  }
}

/// Versioned campaign logic. The registry is a timelocked ContractsLibrary
/// Settings instance dedicated to one campaign. Use the same original seed
/// for all versions of a campaign's logic.
validator campaign_logic(
  seed: OutputReference,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
  registry_policy: PolicyId,
  registry_name: AssetName,
) {
  withdraw(_action: Data, account: Credential, tx: Transaction) {
    expect Script(logic) = account
    expect pairs.get_first(tx.withdrawals, account) == Some(0)
    let registry = get_registry(tx, registry_policy, registry_name)
    // A dedicated registry bounds lookup work during atomic cancellation.
    expect dict.size(registry) == 1
    let items = delegated_items(tx, registry, logic)
    expect items.inputs != [] || items.mints != []
    expect
      items.withdrawals == [] && items.certificates == [] && items.votes == []
    and {
      list.all(
        items.inputs,
        fn(input) {
          expect Some(data) = spend_redeemer(tx, input.output_reference)
          expect action: SpendAction = data
          expect InlineDatum(raw) = input.output.datum
          expect datum: CampaignOutput = raw
          rules.validate_spend(
            settings_policy,
            settings_token_name,
            Some(datum),
            action,
            input.output_reference,
            tx,
          )
        },
      ),
      list.all(
        items.mints,
        fn(policy) {
          expect Some(data) = pairs.get_first(tx.redeemers, Mint(policy))
          expect action: MintAction = data
          rules.validate_mint(
            seed,
            settings_policy,
            settings_token_name,
            action,
            policy,
            tx,
          )
        },
      ),
    }
  }

  else(_) {
    fail
  }
}
