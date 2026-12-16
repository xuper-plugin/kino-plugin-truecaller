# Truecaller (plugin de Kino)

Busca el nombre de un número de teléfono con Truecaller, en una pantalla propia dentro de Kino.

## Uso

1. Instala el plugin en Kino (Ajustes ▸ Plugins ▸ `xuper-plugin/kino-plugin-truecaller`).
2. En los ajustes del plugin, pon tu **Installation ID** (el Bearer token del APK de Truecaller) y el país por defecto.
3. Abre la pantalla «Truecaller», escribe un número y pulsa **Buscar**.

El resultado muestra el nombre, los teléfonos con su operador, la ubicación, correos y etiquetas.

## Notas

- El Installation ID se rota al re-registrar el dispositivo. Si una búsqueda da 401, pulsa **Renovar ID**: usa el `clientSecret` sellado para pedir uno nuevo (`credentials/exchange`) y lo guarda.
- La búsqueda tiene límite por ventana: si da 429, espera unos minutos.
- `kino.fetch` sale por el stack TLS de Android (igual que el APK), así que no hay bloqueo por huella TLS.

## Desarrollo

```
node sdk/validate.mjs . --repo xuper-plugin/kino-plugin-truecaller
node sdk/run.mjs . screen --config installationId=<token>
node sdk/run.mjs . screenEvent search --value '{"q":"3154645234","cc":"CO"}' --config installationId=<token>
```

Tras cualquier cambio a `plugin.js` o a la versión, firma de nuevo:

```
node sdk/seal.mjs --sign --repo xuper-plugin/kino-plugin-truecaller --key <kino-author-key.pem>
```
