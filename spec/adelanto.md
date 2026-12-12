# Adelanto protocol specification

Adelanto lets a merchant raise money by pre-selling credits for future
purchases at that merchant. The fundraising target is informational. The
merchant receives one payment at settlement, and customers can claim credits
as they vest linearly. This spec describes the Aiken validator and its web
flow.

## Actors and terms

The platform approves the merchant and campaign terms based on off-chain
merchant checks and reviews. The merchant and the platform sign to open a
campaign. The approved terms are immutable within this logic version and
include the merchant and payout addresses, treasury and fee, informational
target, optional contribution cap in ADA, deadline, credit bonus, reserve,
vesting duration, and the nonnegative delay before vesting starts. Later
reputation changes apply to future approvals.

An original buyer contributes ADA and receives a nontransferable receipt
containing the buyer's key hash and contribution principal.
The buyer signs to claim vested credits. Upon claiming, they receive
transferable credit tokens that only the issuing merchant can redeem. Other
holders may receive the credits by transfer or marketplace sale.

## Campaign lifecycle

| Operation | Conditions and result |
| --- | --- |
| Open | Approved by the merchant and platform while unpaused, before the deadline. The campaign enters Fundraising. |
| Contribute | A buyer signs and deposits principal into escrow before the deadline, while unpaused and within the campaign cap. One receipt is created per contribution. The validator allows at most eight contribution receipts per campaign so settlement or cancellation can consume them together. |
| Settle | Anyone may settle once at or after the deadline. The transaction pays the platform fee and all net proceeds to the merchant, even below the target. It consumes and burns all receipts and mints their full credit balances into separate ContractsLibrary Linear Vesting outputs. A zero-contribution campaign closes without a payout or credit issuance. |
| Cancel and refund | The platform signs while the campaign is still Fundraising, including after its deadline if settlement has not occurred. The same transaction spends and burns every receipt and pays its original buyer the full principal and receipt deposit. The platform keeps no fee. Buyers do not sign. An empty campaign needs no refund outputs. |
| Claim vested credits | The original buyer signs to withdraw up to the vested, unclaimed balance. The vesting contract keeps the unvested balance locked. After vesting ends, the buyer can withdraw the whole remainder at any time. |
| Transfer or resell | The holder can transfer issued credits or list them. A sale pays the seller and delivers the listed credits to the buyer in one transaction. |
| Redeem | The holder and issuing merchant authorize redemption. The redeemed tokens are burned, and the merchant provides goods or services off chain. |

Settlement and cancellation consume the same state. Once paid, the merchant
can no longer be subject to this campaign's cancellation or refund. The
platform may delist credits in its own marketplace and decline future
campaigns from a merchant who stops fulfilling credits.

## Credit schedule and payments

The campaign datum stores the schedule as `vesting_delay_ms` (zero or greater)
and `vesting_duration_ms` (strictly positive). Vesting starts at the settlement
time plus the delay and ends one duration later. The credit amount for each
receipt in atomic units is
`floor(principal × (10,000 + bonus_bps) / 10,000)`. At the start, zero is
claimable. During vesting, the cumulative vested amount is
`floor(face_value × elapsed / duration)`. At the end, the full face value
has vested. Each claim can withdraw what has vested minus what was already
claimed.

Settlement requires one distinct output per receipt at the Linear Vesting
script address, even for identical contributions by the same buyer. Each
output holds exactly the receipt's credit amount in campaign tokens and
carries at least the receipt deposit in ADA. The deposit follows the vesting
output and the buyer can take the remainder with the final claim. The buyer
is both beneficiary and locker. The library requires a recovery timestamp
after the end, so settlement sets it one millisecond later. Both spending
paths require the buyer's authorization, and the claim path remains available
after that timestamp.

Payout and commission outputs are tagged with the state input reference.
Refunds are tagged with their receipt input reference. The mint map must
match the selected transition exactly. A refund is available only in the
cancellation transaction, which accounts for all escrow and outstanding
receipts.

The deadline bounds contribution and settlement validity. Settlement uses
a finite validity window of up to five minutes and records its lower bound.
A claim uses its own finite lower bound to compute the vested balance. Fees,
collateral and minimum-ADA top-ups are funded separately from principal.

## ContractsLibrary composition and upgrades

The CIP-57 blueprint exposes three script purposes for Adelanto.

| Entry | Parameters in order | Responsibility |
| --- | --- | --- |
| `campaign.campaign.mint` | Registry Settings NFT policy, then asset name | Stable minting policy. Forwards to the registered version. |
| `campaign.campaign.spend` | Same as mint | Stable spending address. Forwards to the registered version. |
| `campaign.campaign_logic.withdraw` | Original merchant seed reference, campaign Settings NFT policy and asset name, registry Settings NFT policy and asset name | Versioned logic. A zero withdrawal validates every delegated spend and mint. |

Settlement uses the precompiled Linear Vesting validator bundled with
`@contracts-library/meshjs` 0.2.0 and the datum type from the pinned
ContractsLibrary Aiken package.

Use a separate ContractsLibrary Settings registry per campaign. Its
`current` value is a map with exactly one entry, from the stable campaign
script hash to the active logic's script hash. Deploy it with upgrade
authorization and a positive apply delay. Register each logic version's
reward credential before activating it. Configure the registry using
ContractsLibrary Settings propose/apply. Upgrading repoints the registry
after the delay, preserving the campaign address and all existing token
identities. A replacement must understand outstanding state, receipts and
offers, or validate their migration. Registry governance controls the rules
for existing funds, so its authority can replace the protections enforced by
the current logic. A previous deployment without this forwarder cannot be
upgraded through the registry.

This development version changes the encoding of campaign terms, contribution
receipts, spend redeemers, and payment tags. Use a fresh deployment for this
version.

A separate campaign Settings reference supplies the fee, treasury, current
platform key, pause flag and bonus ceiling when relevant. Creation consumes
the original seed. The fee and treasury fixed at creation are used for
settlement. The current platform key authorizes cancellation. Pausing gates
openings and contributions.

The campaign address holds the state NFT with the reserve and escrow, receipt
tokens with their separate deposits, and marketplace offers with listed
credits and their listing deposits. Buying an offer pays the asking price
and returns the listing deposit to the seller. Withdrawing an offer requires
the seller's signature and returns its value. A marketplace delisting does
not spend the listing.

Campaign state updates serialize contributions, settlement, cancellation,
and redemptions. Vesting claims spend the individual locks without consuming
campaign state. The [MeshJS CLI](../off-chain/README.md) can build and submit
linear-vesting settlement and claim transactions. The web app prepares the
same transactions for a CIP-30 wallet to sign.

## Flujo web

La web carga el catálogo a partir de despliegues registrados para la red
configurada y consulta su estado en el indexador. Las descripciones de comercios
se guardan fuera de la cadena. El formulario de aporte muestra ADA y usa las
condiciones que figuran en el estado on-chain. El titular firma en su billetera
CIP-30. El recibo aparece en Mis créditos después de la confirmación.

Explorar separa las campañas abiertas de las cerradas. Una campaña sigue
abierta hasta que se liquida o se cancela, aunque haya vencido su plazo. Las
cerradas se ordenan de la más reciente a la más antigua: por el momento de la
liquidación o, si se canceló, por su plazo, porque la cancelación no registra
fecha.

La web calcula cuántos créditos lleva habilitados un aporte con la misma
cuenta que valida el contrato de vesting
(`floor(total × (ahora − inicio) / (fin − inicio))`), y siempre lo dice por
día: cuánto vas a tener al final de cada día. En la página de la campaña, los
aportes de una misma billetera se suman en un solo gráfico, con el ritmo en
una frase ("unos 2 créditos por día, del 12/12 al 5/2"). Mis créditos resume
cada campaña con los totales de todos los aportes de la billetera.

Las campañas que abre la web piden una duración en semanas y se abren con esa
duración de vesting y sin demora inicial. Antes de la liquidación las fechas
son estimadas y se cuentan desde el plazo, que es el momento más temprano en
que la campaña puede liquidarse. Después son exactas: el inicio y el fin que
la liquidación escribió en cada salida de vesting.

Mientras la campaña recauda, la web lee los aportes de la billetera en sus
recibos. Después de la liquidación los lee en las salidas de vesting que la
tienen como beneficiaria. Esas salidas guardan los créditos y no el monto
aportado, que la web recupera con `ceil(créditos × 10.000 / (10.000 +
bonus_bps))`. La cuenta es exacta porque el extra nunca es negativo. La
salida sale de la cadena cuando se retiró todo, así que la web deja de
mostrar ese aporte.

Una campaña puede liquidarse desde la web al vencer su plazo. En Mis
créditos, el titular ve cuánto puede retirar y firma para llevar ese saldo a
su billetera. Retirar lo habilitado de varios aportes requiere una
transacción y una firma por aporte. Puede solicitar el canje de los créditos
retirados. El canje se envía cuando el titular y el comercio han firmado la
misma transacción. La plataforma sigue controlando la cancelación y los
reembolsos mediante las reglas descritas arriba.

En el devnet local la aprobación de apertura se firma con una cuenta de prueba
de la plataforma. En las redes públicas, el catálogo incorpora los despliegues
aprobados y abiertos por la plataforma y el comercio.
