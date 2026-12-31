# Truecaller (plugin de Kino)

Identifica quién está detrás de un número de teléfono con Truecaller, en una pantalla propia dentro de Kino.

## Uso

1. Instala el plugin en Kino: **Plugins ▸ Agregar plugins ▸ +** (en la TV, **Ajustes ▸ Plugins ▸ +**), y escribe
   `xuper-plugin/kino-plugin-truecaller`.
2. Abre la pantalla «Truecaller», elige el país, escribe el número y pulsa **Buscar**.

No hay nada que configurar: el token de Truecaller va sellado en el plugin.

El resultado muestra el nombre, el tipo de línea y el operador, la ubicación, los correos, las insignias
(verificado, premium), los avisos de spam o fraude y **cómo lo guardaron otras personas**. Toca un teléfono o un correo
para copiarlo, o usa **WhatsApp** para abrir el chat. Las búsquedas recientes quedan en el dispositivo; tócalas para
repetirlas.

El botón ⚙ abre los ajustes: país por defecto, renovar el token y borrar el historial.

## Notas

- `installationId` y `clientSecret` van sellados para este repositorio: solo se abren si el plugin se instala desde su
  rama por defecto en GitHub. Kino los pone en la petición al salir; el código del plugin nunca los ve.
- El token vale 72 h y **renovarlo lo extiende otras 72 h** (`credentials/exchange` responde `accepted` con el mismo
  token; no lo rota). Si una búsqueda da 401, el botón «Renovar y reintentar» lo extiende y repite la búsqueda.
- La búsqueda tiene límite por ventana: si da 429, espera un par de minutos.
- `kino.fetch` sale por el stack TLS de Android (igual que el APK), así que no hay bloqueo por huella TLS.

## Desarrollo

Para probar en local, crea `.kino-secrets.json` (está en `.gitignore`) con los valores sin sellar:

```json
{ "clientSecret": "<client secret>", "installationId": "<token>" }
```

```
node sdk/validate.mjs . --repo xuper-plugin/kino-plugin-truecaller
node sdk/run.mjs . screen
node sdk/run.mjs . screenEvent search --value '{"q":"3001234567","cc":"CO"}'
node sdk/run.mjs . screenEvent search 'CO|3001234567'
```

Para cambiar el token, séllalo de nuevo y reemplázalo en `kino-plugin.json`:

```
echo -n "<token>" | node sdk/seal.mjs --repo xuper-plugin/kino-plugin-truecaller --name installationId
```

Tras cualquier cambio a `plugin.js` o a la versión, firma de nuevo:

```
node sdk/seal.mjs --sign --repo xuper-plugin/kino-plugin-truecaller --key <kino-author-key.pem>
```
