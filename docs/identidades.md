# Identidades y secretos de la factory

Qué credenciales existen, para qué sirven y cómo se crean y rotan. Este documento nunca contiene valores. Crear o rotar credenciales es siempre un paso manual de la persona operadora: ningún agente las crea ni las ve.

## Qué existe

Todo lo de esta tabla vive en el repositorio de la factory (`jordin-garcia/software-factory`), como secreto o variable de Actions. Las credenciales de cada proyecto con servidor están [más abajo](#proyectos-con-servidor).

| Nombre | Tipo | Qué puede hacer | Qué trabajos lo usan | Cómo se rota |
|---|---|---|---|---|
| `CLAUDE_CODE_OAUTH_TOKEN` | Secreto | Autentica las peticiones al modelo con la suscripción. No da acceso a GitHub. | Trabajos de agente (planificador, implementador, revisor). También se copia a los repos de producto. | Cada año: repetir `claude setup-token` y reemplazar el secreto. |
| `FACTORY_APP_PRIVATE_KEY` | Secreto | Firma el token de la aplicación de la factory (Contents, Issues, Pull requests, Checks y Commit statuses en lectura y escritura; Metadata y Actions en lectura). Sin Administration, sin Workflows. | Solo trabajos de publicación, la puerta, el verificador tras el merge (`post-merge`), la reconciliación (`reconciliar` y `reconciliar-puerta`) y, en la factory, `actualizar-despachador.yml` y `actualizar-claude-code.yml`. Nunca los de agente. Se copia a los repos de producto. | Generar una clave nueva en la aplicación, actualizar el secreto, borrar la clave vieja. |
| `FACTORY_ADMIN_TOKEN` | Secreto | PAT de grano fino de la cuenta personal: Administration, Contents, Issues, Pull requests, Secrets, Variables, Workflows y Pages en escritura; Metadata en lectura. Crea repositorios y sus entornos, protege ramas, escribe secretos, crea las etiquetas, abre el primer issue y crea la rama y el commit de los PR que actualizan el despachador (el PR lo abre la aplicación, para que una persona pueda aprobarlo). | `nuevo-proyecto.yml` y `actualizar-despachador.yml` (Tarea 7), y los experimentos de la Tarea 3. | **No caduca** (decisión de la persona operadora, 2026-11-26). Rotar a mano si se sospecha una filtración o se copió fuera de este repositorio: crear uno nuevo, reemplazar el secreto y revocar el viejo. |
| `FACTORY_TABLERO_TOKEN` | Secreto | PAT clásico solo con el alcance `project`. Sincroniza el tablero (Projects v2 de la cuenta). | `tablero.yml` (Tarea 8). | Elegir una caducidad al crearlo; renovarlo antes y reemplazar el secreto. |
| `FACTORY_APP_ID` | Variable | Identifica la aplicación. No es secreto. | Trabajos de publicación; repos de producto. | Solo cambia si se recrea la aplicación. |
| `FACTORY_APP_LOGIN` | Variable | Login del bot, formato `<slug>[bot]`. Se usa para comprobar el autor de los marcadores ocultos. | Todos los que leen marcadores; repos de producto. | Solo cambia si se recrea la aplicación. |
| `FACTORY_APP_CLIENT_ID` | Variable | Client ID de la aplicación (empieza por `Iv`). No es secreto. `actions/create-github-app-token` lo pide desde la v3.4.0 en lugar de `app-id`. | Todos los trabajos que generan el token de la aplicación; repos de producto. | Solo cambia si se recrea la aplicación. |
| `FACTORY_ACTIVA` | Variable | Interruptor general: `true` o `false`. También vive en cada repo de producto, donde la leen sus flujos. | Todos los flujos. En cada producto, la cambian `encender` y `apagar` (Tarea 18c). | No rota. Valor inicial `true`. |
| `FACTORY_HORARIO` | Variable | Franja horaria de trabajo. | Planificación y reconciliación. | No rota. Valor inicial `00-24`. |
| `FACTORY_ZONA_HORARIA` | Variable | Zona de `FACTORY_HORARIO`. | Igual que la anterior. | No rota. Valor inicial `UTC`. |
| `CLOUDFLARE_ACCOUNT_ID` | Variable | Identificador de la cuenta de Cloudflare: 32 caracteres hexadecimales. No es secreto. | `nuevo-proyecto.yml`, que la copia a los proyectos con servidor; allí, sus flujos de despliegue. | Solo cambia si se cambia de cuenta. |
| `CLOUDFLARE_SUBDOMINIO` | Variable | El subdominio de la cuenta en `workers.dev`, sin `.workers.dev`. No es secreto. | Igual que la anterior. | No se cambia: está en la dirección de cada proyecto. |

Fuera de Actions, en la máquina de la persona operadora:

| Nombre | Tipo | Qué puede hacer | Qué lo usa | Cómo se rota |
|---|---|---|---|---|
| Sesión de `gh` de la persona operadora, o `GH_TOKEN` | Token de la propia cuenta (no se guarda en ningún repositorio) | Lo que pueda la cuenta. `encender` y `apagar` solo escriben la variable `FACTORY_ACTIVA` de un proyecto de `proyectos.json` y lanzan su `factory.yml`: necesitan Variables y Actions en escritura (en un token clásico o de `gh`, el alcance `repo`). | `scripts/cli/encender.ts` y `scripts/cli/apagar.ts` (Tarea 18c). Nunca un flujo. | El de `gh`, con `gh auth refresh` o `gh auth login`. |

Referencias adelantadas, aún sin crear:

- `FACTORY_TABLERO`: número del proyecto (tablero). Se fija en la Tarea 8. Mientras esté vacía, `tablero.yml` no hace nada.

`FACTORY_APROBACION_DELEGADA` es una variable de cada repo de producto, que la Tarea 7 crea con `false`. Solo la activa el valor exacto `true`; cualquier otro la deja desactivada. Cómo y cuándo activarla está en [operacion.md](operacion.md#aprobación-delegada).

### Proyectos con servidor

Cada proyecto de la plantilla `web-servidor` tiene además estas. Las crea la persona operadora, y ni la factory ni ningún agente las reciben. Crearlas, paso a paso: [operacion.md](operacion.md#preparar-un-proyecto-con-servidor). Rotarlas y revocarlas: [operacion.md](operacion.md#en-los-proyectos-con-servidor).

| Nombre | Dónde vive | Qué puede hacer | Qué lo usa |
|---|---|---|---|
| `CLOUDFLARE_API_TOKEN` | Secreto del entorno `produccion` | Rol `Editor` solo sobre el Worker `<proyecto>`: publicar y volver atrás. No puede crear Workers. | `desplegar` y `revertir` |
| `BASE_MIGRACION_URL` | Secreto del entorno `produccion` | Conexión directa con la base de producción, con su usuario dueño: lo puede todo en ella. | `desplegar`, para migrar |
| `CLOUDFLARE_API_TOKEN` | Secreto del entorno `vista-previa` | Rol `Editor` solo sobre el Worker `<proyecto>-pruebas`. Es otro token. | `vista-previa` y `limpiar-vistas-previas` |
| `NEON_API_KEY` | Secreto del entorno `vista-previa` | Clave de Neon limitada al proyecto `<proyecto>-pruebas`: crear y borrar ramas. No llega a producción. | `vista-previa` y `limpiar-vistas-previas` |
| `NEON_PROYECTO_PRUEBAS` | Variable del entorno `vista-previa` | Identificador del proyecto de Neon de las pruebas. No es secreto. | `vista-previa` y `limpiar-vistas-previas` |
| `BASE_URL` | Secreto del Worker `<proyecto>`, en Cloudflare. No está en GitHub | Conexión con la base de producción con el usuario `aplicacion`: lee y escribe datos, pero no cambia el esquema. | La aplicación publicada |

El entorno `produccion` solo se usa desde `main`. `vista-previa`, desde `main` y desde los PR del propio repositorio. Las variables se ven en el registro público de cada ejecución.

## Cómo crear cada credencial

Prerrequisitos: `gh` instalado y con sesión iniciada (`gh auth status`) como `jordin-garcia`. En los comandos `gh secret set NOMBRE -R ...` sin `--body`, `gh` muestra un aviso con la entrada enmascarada: pega el valor y pulsa Enter. No pegues valores en el comando ni en el historial. También puedes usar la web: repositorio → Settings → Secrets and variables → Actions → New repository secret.

### 1. Aplicación de GitHub (`FACTORY_APP_ID`, `FACTORY_APP_LOGIN`, `FACTORY_APP_PRIVATE_KEY`)

1. Settings (de tu cuenta) → Developer settings → GitHub Apps → New GitHub App.
2. Nombre: elige uno único (su slug será el login). Homepage URL: la URL del repo de la factory.
3. Webhook: desmarca Active (sin webhooks).
4. Repository permissions: Contents, Issues, Pull requests, Checks y Commit statuses en Read and write; Metadata y Actions en Read-only. Deja todo lo demás en No access (en especial Administration y Workflows). No pidas permisos de cuenta ni de organización.
5. Where can this GitHub App be installed: Only on this account. Create GitHub App.
6. En la página de la aplicación: copia el App ID y el Client ID. El slug aparece en la URL pública (`github.com/apps/<slug>`); el login es `<slug>[bot]`.
7. Install App (menú lateral) → tu cuenta → All repositories → Install.
8. De vuelta en la aplicación: Private keys → Generate a private key. Se descarga un `.pem`.
9. Guarda los cuatro valores:
   ```
   gh variable set FACTORY_APP_ID -R jordin-garcia/software-factory
   gh variable set FACTORY_APP_CLIENT_ID -R jordin-garcia/software-factory
   gh variable set FACTORY_APP_LOGIN -R jordin-garcia/software-factory
   ```
   La clave privada, en PowerShell:
   ```
   Get-Content -Raw ruta\al\archivo.pem | gh secret set FACTORY_APP_PRIVATE_KEY -R jordin-garcia/software-factory
   ```
   (Solo en bash: `gh secret set FACTORY_APP_PRIVATE_KEY -R jordin-garcia/software-factory < ruta/al/archivo.pem`.)
   (Sin `--body`, `gh variable set` pide el valor por consola.)
10. Borra el `.pem` del disco cuando el secreto esté guardado.

### 2. `CLAUDE_CODE_OAUTH_TOKEN`

1. En tu máquina local, con tu suscripción activa, ejecuta `claude setup-token` y sigue el flujo del navegador. Imprime un token de un año.
2. `gh secret set CLAUDE_CODE_OAUTH_TOKEN -R jordin-garcia/software-factory` y pega el token.

Avisos documentados:

- Autentica solo las peticiones al modelo, y funciona con Pro.
- Si `ANTHROPIC_API_KEY` existe en el entorno, tiene prioridad sobre el token. No la definas nunca, ni como secreto ni como variable.
- El modo `--bare` no lee el token OAuth: no se usa en los flujos.

### 3. `FACTORY_ADMIN_TOKEN` (grano fino)

1. Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token.
2. Resource owner: tu cuenta personal. Expiration: la que decida la persona operadora (hoy, sin caducidad; ver la tabla). Si eliges una fecha, anótala.
3. Repository access: All repositories (un repo creado después debe quedar cubierto).
4. Repository permissions, en Read and write: Administration, Contents, Issues, Pull requests, Secrets, Variables, Workflows, Pages. Metadata en Read-only. Si aparece el permiso de crear repositorios, concédelo. Issues hace falta para crear las etiquetas y el primer issue de cada proyecto (lo descubrió la primera ejecución de `nuevo-proyecto`, el 2026-11-26). Pull requests hacía falta para abrir los PR de `actualizar-despachador` (lo descubrió su primera ejecución, el 2026-11-30); desde la Tarea 16 los abre la aplicación, y este token solo los busca.
   Crear los entornos de un proyecto y sus reglas de rama pide Administration en escritura, que este token ya tiene. Leerlos pide Actions en lectura, salvo en un repositorio público, como son todos los de la factory. No hace falta ampliarlo.
   Si `crear-proyecto.ts` no puede activar Pages antes del primer push, lanza `desplegar.yml` a mano, y eso necesita además Actions en Read and write. Hasta ahora no ha hecho falta: no se concede.
5. Generate token y guárdalo: `gh secret set FACTORY_ADMIN_TOKEN -R jordin-garcia/software-factory`.

### 4. `FACTORY_TABLERO_TOKEN` (clásico, solo `project`)

Motivo: según la documentación de GitHub, los tokens de grano fino no acceden a Projects v2 de una cuenta personal, y las GitHub Apps solo tienen el permiso `organization_projects`. Por eso este token es aparte y mínimo.

1. Settings → Developer settings → Personal access tokens → Tokens (classic) → Generate new token (classic).
2. Marca únicamente el alcance `project`. Elige una caducidad y anótala.
3. `gh secret set FACTORY_TABLERO_TOKEN -R jordin-garcia/software-factory`.

### 5. Variables de control

```
gh variable set FACTORY_ACTIVA -R jordin-garcia/software-factory --body true
gh variable set FACTORY_HORARIO -R jordin-garcia/software-factory --body 00-24
gh variable set FACTORY_ZONA_HORARIA -R jordin-garcia/software-factory --body UTC
```

Para los proyectos con servidor, también `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_SUBDOMINIO`: ver [operacion.md](operacion.md#1-las-cuentas-y-la-factory-una-sola-vez).

### 6. Comprobar

`gh secret list -R jordin-garcia/software-factory` y `gh variable list -R jordin-garcia/software-factory` muestran nombres, nunca valores. Deben aparecer los de la tabla.

## Reglas

- Ninguna credencial se imprime en los logs: ni secretos, ni variables de entorno, ni salidas completas.
- Ningún trabajo de agente recibe `FACTORY_ADMIN_TOKEN` ni `FACTORY_TABLERO_TOKEN`, ni un token de GitHub con escritura. Estos dos viven solo en el repo de la factory y no salen de él.
- De las credenciales e identificadores de la factory, los repos de producto reciben únicamente `CLAUDE_CODE_OAUTH_TOKEN`, `FACTORY_APP_PRIVATE_KEY`, `FACTORY_APP_ID`, `FACTORY_APP_CLIENT_ID` y `FACTORY_APP_LOGIN`; los que tienen servidor, además, `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_SUBDOMINIO`.
- La aplicación no tiene Workflows a propósito: los agentes no pueden cambiar `.github/**`.
- Calendario de rotación: el token del tablero caduca en su fecha y `claude setup-token` caduca al año; anota las dos fechas al crearlos y renueva antes. El token de grano fino no caduca: se rota a mano (ver la tabla).
- Nunca se escribe un valor real en este documento, en issues ni en commits.
