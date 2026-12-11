use aiken/crypto.{VerificationKeyHash}
use cardano/address.{Address}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Transaction}
use contracts_library/settings/utils.{get_settings_datum}

pub type CampaignSettings {
  params: Params,
}

pub type Params {
  fee_bps: Int,
  treasury: Address,
  guardian: VerificationKeyHash,
  paused: Bool,
  max_bonus_bps: Int,
}

pub fn read_campaign(
  tx: Transaction,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) -> Params {
  let datum = get_settings_datum(tx, settings_policy, settings_token_name)
  expect settings: CampaignSettings = datum.current
  settings.params
}
