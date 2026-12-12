# Adelanto protocol specification

Adelanto lets a merchant raise money by pre-selling credits for future
purchases at that merchant. The fundraising target is informational. The
merchant receives one payment at settlement, and customers receive their credits
in installments. This spec describes the Aiken validator and its web flow.

## Actors and terms

The platform approves the merchant and campaign terms based on off-chain
merchant checks and reviews. The merchant and the platform sign to open a
campaign. The approved terms are immutable within this logic version and
include the merchant and payout addresses, treasury and fee, informational
target, optional contribution cap in ADA, deadline, credit bonus, reserve,
installment count and interval, and the nonnegative delay before the first
installment. Later reputation changes apply to future approvals.

An original buyer contributes ADA and receives a nontransferable receipt.
Anyone may submit delivery after credits unlock, with fees and collateral
funded by the submitter. The recipient receives transferable credit tokens
that only the issuing merchant can redeem. Other holders may receive the
credits by transfer or marketplace sale.

## Campaign lifecycle

| Operation | Conditions and result |
| --- | --- |
| Open | Approved by the merchant and platform while unpaused, before the deadline. The campaign enters Fundraising. |
| Contribute | A buyer signs and deposits principal into escrow before the deadline, while unpaused and within the campaign cap. One receipt is created per contribution. The validator allows at most eight contribution receipts per campaign so all refund outputs can be handled together in a cancellation. |
| Settle | Anyone may settle once at or after the deadline. The transaction pays the platform fee and all net proceeds to the merchant, even below the target. A zero-contribution campaign closes without a payout. Settlement records its time and leaves credit deliveries to later transactions. |
| Cancel and refund | The platform signs while the campaign is still Fundraising, including after its deadline if settlement has not occurred. The same transaction spends and burns every receipt and pays its original buyer the full principal and receipt deposit. The platform keeps no fee. Buyers do not sign. An empty campaign needs no refund outputs. |
| Deliver credits | After settlement, any submitter may deliver the entire unlocked and undelivered balance of one receipt. The output goes to the buyer recorded on the receipt. No buyer signature is required. |
| Transfer or resell | The holder can transfer issued credits or list them. A sale pays the seller and delivers the listed credits to the buyer in one transaction. |
| Redeem | The holder and issuing merchant authorize redemption. The redeemed tokens are burned, and the merchant provides goods or services off chain. |

Settlement and cancellation consume the same state. Once paid, the merchant
can no longer be subject to this campaign's cancellation or refund. The
platform may delist credits in its own marketplace and decline future
campaigns from a merchant who stops fulfilling credits.

## Credit schedule and payments

The first installment unlocks at settlement time plus the approved first
delay, which may be zero. Later installments unlock at the approved
interval. The schedule applies to principal and bonus. The receipted
face value in atomic units is
`floor(principal × (10,000 + bonus_bps) / 10,000)`. After `k` of `n`
installments unlock, the cumulative amount is
`floor(face_value × k / n)`. Delivery issues that cumulative amount minus the
amount previously delivered. The final installment absorbs rounding, and
missed installments accumulate.

No token is issued before it can be used. A successful delivery consumes
the receipt and recreates it with the updated amount, or burns it and returns
its deposit when complete. Changing the wallet balance by trading or redeeming
credits has no effect on the amount previously issued.

Payout and commission outputs are tagged with the state input reference.
Each refund, credit delivery and receipt deposit is tagged with its own
receipt input reference and payment purpose. Thus one output cannot satisfy
two buyers' claims, even when their receipts belong to the same wallet.
The mint map must match the selected transition exactly. A refund is
available only in the cancellation transaction, and cancellation must account
for the entire escrow and every outstanding receipt.

The deadline bounds contribution and settlement validity. Settlement uses
a finite validity window of up to five minutes and records its lower bound.
A delivery uses its own finite lower bound to check unlock dates. Fees,
collateral and minimum-ADA top-ups are funded separately from principal.

## ContractsLibrary composition and upgrades

The CIP-57 blueprint exposes three script purposes for Adelanto.

| Entry | Parameters in order | Responsibility |
| --- | --- | --- |
| `campaign.campaign.mint` | Registry Settings NFT policy, then asset name | Stable minting policy. Forwards to the registered version. |
| `campaign.campaign.spend` | Same as mint | Stable spending address. Forwards to the registered version. |
| `campaign.campaign_logic.withdraw` | Original merchant seed reference, campaign Settings NFT policy and asset name, registry Settings NFT policy and asset name | Versioned logic. A zero withdrawal validates every delegated spend and mint. |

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
deliveries and redemptions. The [MeshJS CLI](../off-chain/README.md)
constructs and submits these transactions. Delivery is initiated manually in
the CLI. A scheduled delivery job and its retry policy are deferred.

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
cuenta que valida el contrato, y siempre lo dice por día: cuánto vas a tener
al final de cada día. En la página de la campaña, los aportes de una misma
billetera se suman en un solo gráfico, con el ritmo en una frase ("unos 2
créditos por día, del 12/12 al 5/2"). Mis créditos resume cada campaña con
los totales de todos los recibos de la billetera. Recibir lo habilitado de
varios recibos requiere una transacción y una firma por recibo.

El contrato pasa de entregas a vesting lineal. La web ya trata la liberación
como un cronograma que puede ser de las dos clases: entregas, con la regla
Deliver de hoy, o lineal, con la cuenta del vesting de la Contracts Library
(`floor(total × (ahora − inicio) / (fin − inicio))`). Hasta que el contrato
cambie, las campañas que abre la web piden una duración en semanas y se abren
con una entrega por día durante ese plazo y sin demora inicial. Al final de
cada día eso habilita lo mismo que un vesting lineal sobre las mismas semanas.

Antes de la liquidación las fechas son estimadas y se cuentan desde el plazo,
que es el momento más temprano en que la campaña puede liquidarse. Después
son exactas. El recibo sale de la cadena cuando se entregó todo, así que la
web deja de mostrar ese aporte.

Una campaña puede liquidarse desde la web al vencer su plazo. El titular puede
emitir las entregas habilitadas de sus recibos y solicitar el canje de créditos
emitidos. El canje se envía cuando el titular y el comercio han firmado la
misma transacción. La plataforma sigue controlando la cancelación y los
reembolsos mediante las reglas descritas arriba.

En el devnet local la aprobación de apertura se firma con una cuenta de prueba
de la plataforma. En las redes públicas, el catálogo incorpora los despliegues
aprobados y abiertos por la plataforma y el comercio.
