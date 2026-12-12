# Frontend de Adelanto

Next.js y MeshJS. La web lee el estado de las campañas, los recibos y los
saldos desde Cardano. Next.js prepara las transacciones con la biblioteca
off-chain, la billetera CIP-30 firma en el navegador y el servidor envía la
transacción al indexador configurado. Las pantallas muestran ADA y créditos.

## Probar con Yaci DevKit

Desde la raíz del repositorio, usá una terminal para levantar el devnet.

```sh
just build-on-chain
just -f devnet/Justfile dev
```

Cuando Yaci Store esté listo, usá otra terminal para abrir las campañas de ejemplo y arrancar Next.js.

```sh
just -f frontend/Justfile seed
just frontend
```

Abrí [Adelanto](http://localhost:3000) y conectá **Yaci DevKit**. Si necesitás
fondos, abrí la [billetera del devnet](http://localhost:10000/wallet) y cargá
ADA de prueba en dos operaciones, por ejemplo 100 ADA y 10 ADA. Así tenés
UTxOs separados para pagar y dejar colateral. El SDK CIP-30 que incluye Yaci
usa la cuenta activa de esa billetera. Volvé a conectar después de cambiar de
cuenta.

`seed` abre las campañas de [`seed/campanas.json`](seed/campanas.json). Cada
entrada tiene el `id` de la campaña, lo que la web muestra del comercio
(`presentacion`), los términos de la apertura (`terms`, con montos en ADA) y
lo que aporta un comprador de prueba apenas abre (`contributedAda`). Para
sumar o cambiar campañas, editá el archivo y corré `seed` de nuevo. Las que
ya están abiertas en la cadena no se vuelven a abrir. Solo se actualiza su
`presentacion`.

**Café Lo de Marta** abre durante un día en la cadena local, y **Heladería
Don Tito** cierra a la media hora, para probar la liquidación sin esperar.
**Pizzería La Nonna** ya alcanzó su máximo de aportes. Comprá créditos
y revisá el recibo en **Mis créditos** después de la confirmación. También
podés publicar una campaña desde **Tu comercio**. En el devnet, la plataforma
de prueba prepara y aprueba esa apertura con una billetera efímera. La
billetera del comercio firma la misma transacción antes de que se envíe.

Con la billetera conectada, la página de la campaña muestra en **Tu aporte**
cuánto pusiste, un gráfico de los créditos que vas a tener habilitados al
final de cada día y a qué ritmo llegan. Si aportaste más de una vez, todo se
suma. Las fechas son estimadas hasta que la campaña se liquida.

Los créditos se habilitan de a poco, con vesting lineal: nada al liquidarse
la campaña, todo al final del plazo y una línea recta entre los dos. Al crear
una campaña, el comercio elige durante cuántas semanas. En el seed, cada
campaña lo indica en `vestingDurationSeconds` y `vestingDelaySeconds`. Cuatro
duran 8 o 24 semanas. **Café Lo de Marta** y **Heladería Don Tito** habilitan
todo en segundos, para probar el retiro sin esperar: en ellas el gráfico sube
en un solo día. Esta versión de los contratos cambia el formato de las
campañas. Las que abriste con la anterior no aparecen en la web: empezá con
un devnet nuevo y corré `seed` otra vez.

Al cerrar el plazo, **Liquidar campaña** libera lo recaudado al comercio y
deja los créditos de cada aporte bloqueados en el contrato de vesting. La
campaña pasa entonces a **Cerradas**, en **Explorar** y en **Tu comercio**,
junto con las canceladas.
**Mis créditos** resume cada campaña en pocas líneas: cuánto aportaste en
total, cuánto falta retirar y cuánto podés retirar ya. **Retirar** lleva a tu
billetera lo habilitado hasta ese momento y la firma quien aportó. Si
aportaste más de una vez, pide una firma por cada aporte, porque cada uno
tiene su propia salida de vesting. Con
los créditos en la billetera, el cliente firma el canje y comparte su QR o enlace
con el comercio para la segunda firma. El enlace dura hasta el vencimiento
de la transacción. La cancelación y el reembolso atómico requieren a la
plataforma y se ejecutan desde la [CLI](../off-chain/README.md).

## Usar Preview o Preprod

Con los endpoints locales en blanco, configurá `CARDANO_NETWORK` y
`DEMETER_API_KEY` según la [guía off-chain](../off-chain/README.md). Guardá la clave en `frontend/.env.local` o en el entorno del servidor. Conectá una billetera con fondos en la misma
red que el indexador.

La plataforma abre la campaña con la CLI y coloca el JSON público que generó
`prepare` en `frontend/.adelanto/preview/<id>.json` o
`frontend/.adelanto/preprod/<id>.json`, según la red. El nombre del archivo
se usa en la URL. La campaña aparece cuando el indexador encuentra su estado
en cadena. Se puede acompañar el despliegue con un objeto
`{ "deployment": ..., "presentacion": ... }` cuyos campos de presentación
son `comercio`, `barrio`, `proposito`, `foto` y `fotoAlt`.

## Caché de las lecturas

En una red pública, cada consulta al indexador gasta la cuota de una sola
`DEMETER_API_KEY`, la misma para todos los visitantes. Por eso el servidor
guarda en memoria lo que lee de la cadena, con `"use cache"` de Next.js, y
todos los visitantes comparten la respuesta.

| Dato | Se comparte por | Se guarda |
| --- | --- | --- |
| Red y hora de la cadena | red | 5 s |
| Estado de la campaña | campaña | 20 s |
| Recibos y salidas de vesting | campaña | 20 s |
| Saldo de créditos | campaña y dirección | 20 s |

Cuando una transacción enviada desde la web entra en un bloque, lo guardado
de su campaña se descarta en el momento. Quien aportó ve el cambio apenas se
confirma. Los demás lo ven, como mucho, 20 segundos después. Preparar y
enviar una transacción nunca usan el caché: leen la cadena en el momento.

El caché vive en la memoria del proceso. Sirve con un solo servidor, que es
lo que ya necesita `frontend/.adelanto/`. Con varias instancias cada una
tendría el suyo y habría que configurar otro `cacheHandlers` en Next.js.

En `next dev`, Next.js responde una vez más con lo guardado cuando ya venció
y lo renueva por detrás, así que la primera recarga después de un rato puede
mostrar datos viejos. `next start` espera la lectura nueva.

Para ver cuánto le cuesta cada pedido al indexador, arrancá el servidor con
`ADELANTO_MEDIR=1`. Registra cada consulta que sale hacia el indexador y,
al terminar cada pedido a `/api/adelanto`, cuántas hizo.

```sh
ADELANTO_MEDIR=1 npm run start
```

## Tareas

| Tarea | Resultado |
| --- | --- |
| `just frontend` | Construye la biblioteca off-chain y arranca Next.js |
| `just -f frontend/Justfile seed` | Abre en el devnet las campañas de `seed/campanas.json` |
| `just -f frontend/Justfile test` | Ejecuta TypeScript y ESLint |
| `just -f frontend/Justfile build` | Compila el frontend de producción |
