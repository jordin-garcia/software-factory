# Resultado de los supuestos (Tarea 3)

- Fecha: experimentos el 2026-11-25 (UTC, de 05:50 a 06:30); investigación documental el 2026-11-24.
- Dónde: repositorio público desechable [`jordin-garcia/factory-sandbox`](https://github.com/jordin-garcia/factory-sandbox), runner `ubuntu-24.04` (Ubuntu 24.04.5 LTS), aplicación de la factory y los secretos de `docs/identidades.md`.
- **`VERSION_CLAUDE_CODE` = `2.1.332`**, instalada con `npm install -g @anthropic-ai/claude-code@2.1.332`. Ese día en npm: `latest` = `next` = 2.1.332 y `stable` = 2.1.326.
- Ningún flujo imprimió secretos ni la salida del agente. Las salidas se guardaron como artefactos de un día, que se descargaron y se borraron.

## Resumen

| Supuesto | Experimento | Resultado | Evidencia | Consecuencia |
|---|---|---|---|---|
| 1. El token de suscripción sirve en Actions y los términos lo permiten | `claude -p … --permission-mode dontAsk` con `CLAUDE_CODE_OAUTH_TOKEN`, tarea "añade `multiplicar` y su test" | **PARCIAL**: lo técnico, confirmado (código 0, 7 turnos, `apiKeySource: "none"`). Los términos, zona gris | [run 45558556134 intento 2](https://github.com/jordin-garcia/factory-sandbox/actions/runs/45558556134/attempts/2); [authentication](https://code.claude.com/docs/en/authentication); [legal-and-compliance](https://code.claude.com/docs/en/legal-and-compliance) | No se detiene la construcción por lo técnico. Los términos los decide la persona operadora |
| 2. El cupo de Pro alcanza para una tarea pequeña | Leer `rate_limit_event` de 8 ejecuciones; probar `/usage` en `-p` | **CONFIRMADO**: la tarea pequeña costó menos del 1 % de la ventana de 5 h. La estimación tiene fiabilidad baja | El mismo run; [run 45560194061](https://github.com/jordin-garcia/factory-sandbox/actions/runs/45560194061); [error-reference](https://code.claude.com/docs/en/error-reference) | Sigue adelante. El riesgo real es la ventana semanal, que ya estaba en el 22 % |
| 3. Copilot del plan de estudiante revisa PR | `gh pr edit 2 --add-reviewer @copilot`, dos veces | **FALLA**: código 0 y HTTP 200, pero no queda petición registrada y no llega ninguna revisión en 13 min | [PR #2](https://github.com/jordin-garcia/factory-sandbox/pull/2); [code review](https://docs.github.com/en/copilot/concepts/agents/code-review) (Student no figura) | Salida de la spec: solo revisor Claude; el revisor externo queda como hueco consultivo |
| 4. Los PR abiertos con la aplicación lanzan `ci` sin aprobación | Abrir un PR con el token de la aplicación; control con `GITHUB_TOKEN` | **CONFIRMADO**: `ci` en `success` sin aprobación; con `GITHUB_TOKEN`, `action_required` | [run 45556636619](https://github.com/jordin-garcia/factory-sandbox/actions/runs/45556636619), [PR #1](https://github.com/jordin-garcia/factory-sandbox/pull/1), [ci 45556662497](https://github.com/jordin-garcia/factory-sandbox/actions/runs/45556662497), [control 45556773978](https://github.com/jordin-garcia/factory-sandbox/actions/runs/45556773978) | Se mantiene el diseño. Todo commit a la rama de un PR va con el token de la aplicación |
| 5. El sandbox de Claude Code funciona en el runner | `sandbox.enabled`, `failIfUnavailable: true`, `allowedDomains: ["api.github.com"]`; `curl` a `example.com` y a `api.github.com` | **PARCIAL**: sin ajuste, Claude Code se niega a arrancar (AppArmor). Con `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0`, bloquea `example.com` y deja pasar `api.github.com` | [run 45560194061](https://github.com/jordin-garcia/factory-sandbox/actions/runs/45560194061), [run 45559060203](https://github.com/jordin-garcia/factory-sandbox/actions/runs/45559060203); [sandboxing](https://code.claude.com/docs/en/sandboxing) | No aplica la salida de fallo. Los trabajos de agente necesitan un paso de preparación |
| 6. Un flujo crea repos, protege ramas y escribe secretos y variables | `FACTORY_ADMIN_TOKEN` desde un flujo: `POST user/repos`, protección, secreto, variable, `allow_auto_merge` | **CONFIRMADO**. Tras proteger `main`, escribir en `main` da HTTP 409 | [run 45559055197](https://github.com/jordin-garcia/factory-sandbox/actions/runs/45559055197) | No hace falta el script local. Hay que escribir todos los archivos iniciales antes de proteger |
| 7. Copilot no lee sus instrucciones de la rama del PR | `copilot-instructions.md` con marca distinta en `main` y en la rama del PR | **NO CONFIRMADO**: sin revisión no hay marca que ver. La documentación dice que las lee de la rama del PR | [PR #2](https://github.com/jordin-garcia/factory-sandbox/pull/2); [code review](https://docs.github.com/en/copilot/concepts/agents/code-review) | Se aplica la salida de fallo; ya la cubre la regla de `.github/**` |
| 8. Un check obligatorio se restringe a una fuente | Proteger `main` con `checks: [{context: "factory/aprobacion", app_id: <app>}]`; publicar el check desde varias fuentes | **CONFIRMADO**: solo vale el de la aplicación. `GITHUB_TOKEN` y el dueño reciben `was not set by the expected GitHub app` | [falso, run 45556826149](https://github.com/jordin-garcia/factory-sandbox/actions/runs/45556826149); [bueno, run 45557035348](https://github.com/jordin-garcia/factory-sandbox/actions/runs/45557035348) | Se mantiene la puerta. Ojo: `gh pr checks` muestra `pass` también para el check falso |
| 9. Hay fusión automática en un repo público personal | `enablePullRequestAutoMerge` con el token de la aplicación sobre un PR bloqueado | **CONFIRMADO**: se fusiona unos 5 s después del check de la aplicación | [run 45556985875](https://github.com/jordin-garcia/factory-sandbox/actions/runs/45556985875), [PR #1](https://github.com/jordin-garcia/factory-sandbox/pull/1) | Se mantiene el diseño. No hace falta un flujo de fusión propio |
| 10. La protección se aplica a administradores | `enforce_admins: true`; el dueño prueba `gh pr merge`, `--admin`, REST y `git push` | **CONFIRMADO**: todo rechazado. Sin la opción, `--admin` sí fusiona | [PR #3](https://github.com/jordin-garcia/factory-sandbox/pull/3) | Se mantiene el diseño. Salida de emergencia: quitar `enforce_admins` por API |
| Step 4. Forma real de la salida | `stream-json` con y sin `--verbose`; `--json-schema` con `json` y con `stream-json` | **CONFIRMADO**: ver la sección siguiente | [run 45558556134 intento 2](https://github.com/jordin-garcia/factory-sandbox/actions/runs/45558556134/attempts/2); [headless](https://code.claude.com/docs/en/headless) | Fixtures `stream-ok.jsonl` y `salida-esquema.json`, reales |
| Step 5. Cómo se ve el cupo agotado | No se provocó, para no gastar cupo | **NO CONFIRMADO**. Forma real de un error de API: `is_error: true`, `terminal_reason: "api_error"`, código 1 | [run 45558556134 intento 1](https://github.com/jordin-garcia/factory-sandbox/actions/runs/45558556134/attempts/1) (fallo de login); [error-reference](https://code.claude.com/docs/en/error-reference) | `tests/fixtures/stream-limite.jsonl` es **SINTÉTICO** (ver abajo) |
| Step 6. `opus`, `sonnet` y `haiku` en Pro, modo desatendido | `--max-turns 1 --model <alias>` "Responde solo OK" | **CONFIRMADO**: `claude-opus-5-5`, `claude-sonnet-5-5` y `claude-haiku-5-5`, todos con código 0 | [run 45558556134 intento 2](https://github.com/jordin-garcia/factory-sandbox/actions/runs/45558556134/attempts/2) | Sin `--model`, el modelo depende de la cuenta: hay que pasarlo siempre |
| Step 13. Un flujo reutilizable de otro repo de la cuenta, con secretos | El sandbox llama a un flujo de `software-factory`: secretos explícitos, `inherit` y sin secretos | **CONFIRMADO**: funcionan el modo explícito y `inherit`. Sin secretos, el flujo llamado no recibe ninguno | [run 45556632031](https://github.com/jordin-garcia/factory-sandbox/actions/runs/45556632031) | Se mantiene el diseño. Cada producto debe tener sus propios secretos |
| Step 14. Qué credencial escribe en Projects de la cuenta | GraphQL con el token de la aplicación y con `FACTORY_TABLERO_TOKEN` | **CONFIRMADO**: la aplicación recibe `FORBIDDEN`; el PAT classic con solo `project` puede hacerlo todo | [run 45559049463](https://github.com/jordin-garcia/factory-sandbox/actions/runs/45559049463) | El tablero usa `FACTORY_TABLERO_TOKEN`, no el token de administración |

Recuento: 10 CONFIRMADO, 1 FALLA, 2 PARCIAL, 2 NO CONFIRMADO.

## Forma real de la salida de Claude Code (2.1.332, `claude -p`)

**Invocación.**
- **`--verbose` es obligatorio** con `--output-format stream-json`. Sin él, la CLI termina con código 1, deja stdout vacío y escribe en stderr `Error: When using --print, --output-format=stream-json requires --verbose`. No gasta cupo.
- **Hay que pasar siempre `--model`.** Sin él, esta cuenta resolvió a `claude-sonnet-5-5`, y sin login a `claude-opus-5-5`.
- **Hay que lanzar con `< /dev/null`.** Si no, `-p` espera 3 s a stdin y avisa por stderr.
- La salida es NDJSON: un objeto por línea. Si falla el arranque, el error va a stderr y en stdout solo queda el `result`.

**Eventos, en orden.**

| Evento | Qué trae |
|---|---|
| `system/init` (primera línea) | `model` (id resuelto), `apiKeySource` (`"none"` con el token de suscripción), `claude_code_version`, `permissionMode`, `sandbox_enabled`, rutas del runner (`cwd`, `memory_paths`, `messaging_socket_path`). **`tools` lista todas las herramientas aunque se pase `--allowedTools`.** `--allowedTools` solo aprueba de antemano y `dontAsk` deniega el resto |
| `assistant` | `message.model`, `message.content[]` con bloques `text`, `thinking` o `tool_use` (`{id, name, input}`), y `message.usage`. **Un turno puede llegar en varias líneas**, una por bloque |
| `user` | `message.content[]` con bloques `tool_result` (`tool_use_id`, `content`, `is_error`) |
| `system/permission_denied` | `tool_name`, `tool_use_id`, `decision_reason_type: "mode"`, `message`. Lo sigue un `tool_result` con `is_error: true` |
| `rate_limit_event` | Uno por ejecución, tras la primera respuesta de la API. `rate_limit_info.{status, resetsAt, rateLimitType, overageStatus, overageDisabledReason, isUsingOverage, unifiedWindows.{five_hour,seven_day}.{utilization, resetsAt, status}}`. `resetsAt` es un epoch en segundos; `utilization` va de 0 a 1 en centésimas |
| `result` (última línea; buscarla por `type`) | Turnos en `num_turns`; coste estimado en `total_cost_usd` y por modelo en `modelUsage.<modelo>.costUSD`; `permission_denials[] = {tool_name, tool_use_id, tool_input}`; `structured_output`; `is_error`, `subtype`, `terminal_reason`, `api_error_status`, `result` (texto) y `stop_reason` |

**Herramientas usadas.** Se cuentan los bloques `tool_use` de los mensajes `assistant`, agrupados por `name`. En `stream-ok.jsonl`: Read ×2, Edit ×3, Bash ×1 (denegada).

**`is_error` frente a `subtype`.** `subtype` no basta para saber si hubo éxito:

| Caso | `result` | Código de salida |
|---|---|---|
| Éxito | `subtype: "success"`, `is_error: false`, `terminal_reason: "completed"` | 0 |
| Error de API (login, previsiblemente también el límite) | `subtype: "success"`, `is_error: true`, `terminal_reason: "api_error"`, `num_turns: 1`, `total_cost_usd: 0`. Lo precede un `assistant` con `message.model: "<synthetic>"`, `error: "<categoría>"` e `is_api_error_message: true` | 1 |
| Fallo de arranque (p. ej. sandbox no disponible) | `subtype: "error_during_execution"`, `errors[]`, `startup_failure_reason: "sandbox_required_unavailable"`, `num_turns: 0` | 1 |

**`--json-schema`.**
- Con `--output-format json` sale un único objeto `result` con `structured_output`; el campo `result` lleva lo mismo serializado. Ejemplo en `tests/fixtures/salida-esquema.json`.
- Con `stream-json`, el modelo llama a la herramienta sintética `StructuredOutput` y el `result` final también lleva `structured_output`.
- Con `--max-turns 3` llegó a `num_turns: 4` y terminó bien: hay que dar margen de turnos a los roles con esquema.

**Sandbox.**
- Una violación de red **no** aparece en `permission_denials`. Llega como `tool_result` con `is_error: true` y un bloque `<sandbox_violations>…</sandbox_violations>` en el texto.
- Con `failIfUnavailable: true` y sin el ajuste del kernel, Claude Code no arranca y no gasta cupo.

**Cupo.** `/usage` en `-p` no muestra el uso del plan, y la CLI no tiene subcomando de uso. La única vía no interactiva para leer el cupo es `rate_limit_event`.

**Fixtures.**
- `stream-ok.jsonl`: real (sonnet, run 45558556134, intento 2). Única sustitución: la firma cifrada del bloque `thinking`, ahora `FIRMA_SANITIZADA`. Rutas del runner, `session_id` e ids sin cambios. No había correos, tokens ni ids de cuenta.
- `salida-esquema.json`: real (haiku, mismo run), sin cambios.
- `stream-limite.jsonl`: **SINTÉTICO**, porque el límite no se llegó a provocar. Cada línea lleva `"_sintetico": true`. Se construyó así:
  - `init` y `result` son copias reales: el `init` de `stream-ok` y el `result` del error de login (intento 1).
  - El `assistant` sintético copia también la forma real, con `error: "rate_limit"` en vez de `"authentication_failed"`.
  - Lo supuesto: `rate_limit_event` con `status: "rejected"` (en `rate_limit_info` y en `five_hour`) y `utilization: 1`; `api_error_status: 429`; y el texto `You've hit your 5-hour limit · resets 6:40am (UTC)`.
  - El texto documentado es otro: `You've hit your session limit · resets 3:45pm`, con variantes semanal, Opus y Sonnet. El patrón de la Tarea 9 tiene que reconocer los dos.

## Cambios al plan

Las salidas de la tabla "Qué pasa si un supuesto falla" de la spec que aplican son las de los supuestos 3 y 7. Los supuestos 1, 2, 4, 5, 6, 8, 9 y 10 no activan ninguna salida de fallo, pero sí piden ajustes.

| Origen | Tarea | Cambio |
|---|---|---|
| S3 FALLA (salida: solo revisor Claude; hueco consultivo) | 6 | En `.factory/config.json`, `revisorExterno` pasa a `"ninguno"` si la persona operadora lo confirma. `.github/copilot-instructions.md` puede quedarse: es inofensivo |
| S3 | 15 | Se implementan `revisor-externo/tipos.ts` e `indice.ts`, y `obtenerRevisorExterno('ninguno')` devuelve `null`. `copilot.ts` se aplaza; si se mantiene, debe comprobar después de pedir la revisión que existe (`requested_reviewers` o evento `review_requested`), porque `gh` termina con 0 aunque no pase nada. Con `ninguno`, `revisar-externo` no se ejecuta y la revisión dice "sin revisor externo" |
| S3 | 20 | `docs/operacion.md` explica que el hueco está vacío y cómo conectar otro revisor |
| S7 (salida: instrucciones de Copilot como archivo sensible) | 5 | Ya cubierto: `.github/**` está en `RUTAS_SIEMPRE_SENSIBLES` y en `RUTAS_PROHIBIDAS_AL_AGENTE`. Opcional: un test explícito con `.github/copilot-instructions.md` y `.github/instructions/x.instructions.md` |
| S5 PARCIAL | 12 | Los trabajos de agente (`implementar-agente`, y luego los de las tareas 13 y 15) ejecutan `sudo apt-get install -y bubblewrap socat` y `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0` antes de `claude`. `ejecutar-rol.ts` activa el sandbox con `enabled: true`, `failIfUnavailable: true`, `allowUnsandboxedCommands: false`, `autoAllowBashIfSandboxed: false` y `network.allowedDomains` |
| S5 | 9 | `clasificarSalida`: `startup_failure_reason: "sandbox_required_unavailable"` es `fallo` (de infraestructura), no `en-pausa`. Si se quieren contar las violaciones del sandbox, salen de `<sandbox_violations>` en los `tool_result`, no de `permission_denials` |
| Step 4 y Step 5 | 9 | Los tests se ajustan a los fixtures, como ya dice la tarea. `extraerResultado` busca el `result` por `type` y lee `num_turns`, `total_cost_usd`, `permission_denials[].tool_name`, `is_error`, `result` y `structured_output`. `contarHerramientas` cuenta bloques `tool_use`, no líneas. `clasificarSalida` usa `is_error` y `terminal_reason`, nunca `subtype`. El límite se reconoce por el texto (`hit your .*limit` cubre "5-hour" y "session") o por un `rate_limit_event` con `status: "rejected"`. **El patrón no se aplica a las líneas crudas del stream**: `rate_limit` aparece en todas las ejecuciones (`"type":"rate_limit_event"`) y daría falsos `en-pausa`. `error: "authentication_failed"` es `fallo` y hay que avisar a la persona operadora |
| Step 4 y Step 6 | 12 | `VERSION_CLAUDE_CODE = '2.1.332'`. `construirArgsClaude` incluye siempre `--verbose` y `--model`; `ejecutar-rol.ts` lanza `claude` con stdin cerrado (`< /dev/null`). Los roles con `--json-schema` necesitan margen en `--max-turns`. `--allowedTools` no oculta herramientas: la protección real es `dontAsk`; `--tools` o `--disallowedTools` no se probaron. Los modelos de `.factory/config.json` (`opus`, `sonnet`, `opus`) están disponibles |
| S2 (cupo) | 9 y 19 | Propuesta: guardar `unifiedWindows.five_hour.utilization` y `seven_day.utilization` del `rate_limit_event` en `datos` del resumen, y sacarlo en las métricas, para medir el coste real por rol. Decide la persona operadora |
| S2 | 11 o 12 | Propuesta, solo si la persona operadora la acepta: no lanzar un rol cuando la última utilización conocida supera un umbral |
| S4 | 12 | Ya está en el plan, pero es obligatorio: `publicar-pr.ts` crea ramas, commits y PR con el token de la aplicación, nunca con `GITHUB_TOKEN`; si no, `ci` queda en `action_required` |
| S6 | 7 | `crear-proyecto.ts` debe incluir `.factory/aprobadoras.txt` con el usuario en el commit inicial, antes de proteger `main`. En el orden actual del Step 6 se escribe después y daría 409. La protección se aplica al final. `proteccionRama` usa `checks[].app_id`, no `contexts`; la API la acepta aunque la aplicación no haya publicado aún ningún check. Opcional: atar los checks de `ci` al id de GitHub Actions (15368) |
| S8 (`gh pr checks` engaña) | 16 | `scripts/cli/puerta.ts` no puede fiarse del estado agregado (`gh pr checks`, `statusCheckRollup`). Lee los check runs del último commit por API y acepta cada check obligatorio solo de su fuente: `app.id` de la aplicación para `factory/*` y GitHub Actions para los de `ci`. `factory/aprobacion` se publica como check run |
| S8 | 17 | `post-merge.ts` lee el estado de `ci` y `desplegar` de los runs del flujo, no del resumen agregado de checks |
| `create-github-app-token` v3.4.0 marca `app-id` como obsoleto | 6, 7 y 12 | Se usa `client-id`: hay una variable nueva, `FACTORY_APP_CLIENT_ID` (no secreta). La crea la persona operadora y se documenta en `docs/identidades.md`. `factory.yml` (Tarea 6) la pasa al despachador, `crear-proyecto.ts` (Tarea 7) la copia a cada producto y `despachador.yml` (Tarea 12) la usa en todos los trabajos de publicación |
| Step 13 | 6 y 7 | Se mantiene pasar los secretos por nombre. El flujo llamado no ve los secretos de la factory, así que cada producto necesita los suyos (ya los copia la Tarea 7). Recomendación: fijar el despachador por SHA en vez de `@main`; decide la persona operadora |
| Step 14 (ruling de la Tarea 2) | 8 | `tablero.ts` y `tablero.yml` usan `FACTORY_TABLERO_TOKEN`, no `FACTORY_ADMIN_TOKEN`. No se verifica con una relectura inmediata: la lectura llega con retraso, unos minutos. Los proyectos creados por API son privados. La línea "Decisiones de este plan" sobre el tablero queda superada |
| S10 | 20 | `docs/operacion.md` documenta la salida de emergencia (desactivar `enforce_admins` por API y fusionar con `--admin`) y que esa credencial nunca llega a un agente |

No cambian: tareas 4, 10, 13 (salvo el paso de sandbox en su trabajo de agente), 14 y 18. Opcional en la 18: reanudar con `resetsAt` en vez de esperar a la siguiente reconciliación.

## Decisiones para la persona operadora

1. **Términos de uso (supuesto 1): zona gris.** La [página legal de Claude Code](https://code.claude.com/docs/en/legal-and-compliance) dice que el login con suscripción está "designed to support ordinary use of Claude Code and other native Anthropic applications".
   - Lectura permisiva: la documentación oficial ofrece `claude setup-token` para CI y scripts, y una acción oficial de GitHub que lo usa con Pro. Es el binario sin modificar, con la suscripción propia y para uso propio, no un producto para terceros.
   - Lectura restrictiva: los límites anunciados suponen un uso ordinario e individual. Los [términos de consumidor](https://www.anthropic.com/legal/consumer-terms) prohíben el acceso automatizado salvo con clave de API o permiso explícito, y no nombran `setup-token`. Una factory 24/7 podría no ser "uso ordinario".
   - Opciones: seguir con un ritmo moderado (`FACTORY_HORARIO`); preguntar a soporte de Anthropic; o pasar a clave de API con tope mensual, lo que cambia la restricción global "No se usa clave de API".
2. **Cupo.** Antes de los experimentos, el uso interactivo ya había consumido el 13 % de la ventana de 5 h y el 22 % de la semanal. Todo el lote movió menos de un punto. Hay una sola muestra con resolución del 1 %, así que la estimación de 2 a 10 tareas reales por ventana de 5 h es de **fiabilidad baja**. El límite probable es el semanal, compartido con el uso interactivo. Esta cuenta no tiene pago por exceso (`overageStatus: "rejected"`, `out_of_credits`). Hay que decidir si se acepta medir con las primeras tareas reales y si se quiere un umbral de parada.
3. **Copilot.** La petición se acepta y se ignora. Para confirmarlo, mira en github.com → Settings → Copilot si aparece "Code review". No se hicieron más peticiones para no gastar créditos.
4. **Hueco del revisor externo.** Se puede dejarlo vacío en la versión 1 (`revisorExterno: "ninguno"`; es la salida de la spec) o conectar otro modelo. Otro proveedor necesita su propia clave, y una segunda pasada de Claude con otro modelo gasta el mismo cupo. Recomendación: dejarlo vacío.
5. **Credenciales pendientes.**
   - Crear la variable `FACTORY_APP_CLIENT_ID`.
   - Confirmar en la configuración de `FACTORY_ADMIN_TOKEN` su fecha de caducidad. La API no devolvió la cabecera de caducidad, lo que sugiere que no caduca; es una inferencia.
6. **Sandbox.** Se probó el `sysctl` global. El perfil AppArmor para `/usr/bin/bwrap`, que la documentación recomienda, no se probó. En un runner efímero, el `sysctl` parece aceptable.
7. **Versión fijada.** `2.1.332` es `latest`; `stable` era `2.1.326`. Hay que decidir si se fija la versión probada o la estable.

## Respuestas de la persona operadora (2026-11-26)

Donde esta sección y "Cambios al plan" se contradicen, vale esta sección.

| # | Decisión | Respuesta | Tareas que cambian |
|---|---|---|---|
| 1 | Términos de uso | Se sigue con el token de suscripción, **sin restricción de horario**, para medir hasta dónde alcanza. `FACTORY_HORARIO` se queda en `00-24`. La persona operadora asume el riesgo de la zona gris | Ninguna |
| 2 | Cupo | **Propuesta A aceptada**: se guarda la utilización del cupo en cada resumen y se muestra en las métricas. **Propuesta B rechazada**: no hay umbral de parada | 9 y 19 (ver abajo) |
| 3 | Copilot | En la configuración de Copilot de la cuenta no aparece "Code review". Se podría confirmar con la API (ver abajo). Ya no bloquea nada, por la respuesta 4 | Ninguna |
| 4 | Revisor externo | **Vacío por ahora**: `revisorExterno: "ninguno"`. Se valoró una segunda pasada de Claude con otro modelo y se descartó | 6, 15 y 20 (ver abajo) |
| 5 | Credenciales | Client ID de la aplicación recibido; se guarda como variable `FACTORY_APP_CLIENT_ID`. `FACTORY_ADMIN_TOKEN` **no caduca**, por decisión de la persona operadora | 6, 7 y 12 (ya previsto); `docs/identidades.md` |
| 6 | Sandbox | **Perfil de AppArmor para `/usr/bin/bwrap`**, no el `sysctl` global | 12 (ver abajo) |
| 7 | Versión de Claude Code | **Versión fija, con actualización semanal**: se parte de `2.1.332`. Un flujo semanal prueba la última versión y, si pasa, abre un PR para subirla. No se instala `latest` sin fijar | 12 (ver abajo) |
| 8 | Despachador | **Fijado por SHA**, no `@main` | 6, 7 y 20 (ver abajo) |
| 9 | Restos de experimentos | Se borran siempre en cuanto dejan de hacer falta. La lista se confirma antes de borrar, porque no se puede deshacer. Regla añadida a `AGENTS.md` | Ninguna |

**Cambios en las tareas.**

- **Tarea 6.** En el `.factory/config.json` de la plantilla, `"revisorExterno": "ninguno"`; `modelos` no cambia. En `factory.yml`, el `uses:` apunta a `despachador.yml@__SHA_FACTORY__`, y ese mismo SHA se pasa como entrada `version_factory`. `tests/flujos.test.ts` ya no admite excepciones: todo `uses:` es un hash de 40 caracteres o una ruta local. `.github/copilot-instructions.md` sale de la lista de archivos.
- **Tarea 7.** `crear-proyecto.ts` sustituye `__SHA_FACTORY__` por el commit de la factory que ejecuta el flujo (`GITHUB_SHA` de `nuevo-proyecto.yml`). Paso nuevo: `scripts/cli/actualizar-despachador.ts` y el flujo `actualizar-despachador.yml` (solo `workflow_dispatch`, entrada `sha`, usa `FACTORY_ADMIN_TOKEN`, porque la aplicación no tiene Workflows). Para cada proyecto de `proyectos.json`, abre un PR que cambia el SHA de `factory.yml`. Ese PR toca `.github/**`, así que es de riesgo alto y lo aprueba una persona. La lógica de sustitución va en `scripts/lib/proyecto.ts` con su test. Además, tras la Tarea 6:
  - `renderizarPlantilla` ya existe en `scripts/lib/plantilla.ts`, con sus tests. `proyecto.ts` la importa, no la repite, y `crear-proyecto.ts` reutiliza la copia de `scripts/cli/copiar-plantilla.ts`.
  - Hace falta `validarDescripcion`, porque la descripción se sustituye tal cual dentro de `package.json`, `AGENTS.md` y `README.md`. Rechaza comillas, barras invertidas, `<`, `>`, `{`, `}`, acentos graves y saltos de línea, y más de 200 caracteres.
  - `ClienteGitHub` rellena `ArchivoCambiado.rutaAnterior` con el `previous_filename` de la API de archivos del PR (Tarea 5).
- **Tarea 9.** `extraerResultado`, o una función nueva `extraerCupo`, lee el `rate_limit_event`: `rate_limit_info.unifiedWindows.five_hour.utilization` y `seven_day.utilization`, valores de 0 a 1, más sus `resetsAt`. `construirResumen` los guarda en `datos.cupo = { cincoHoras, sieteDias, reiniciaCincoHoras, reiniciaSieteDias }`, o `null` si no hay evento. Ojo: el evento llega **al principio** de la ejecución, así que mide el cupo de antes de ese rol, no lo que gastó. Test nuevo con `stream-ok.jsonl`: `cincoHoras` es `0.13` y `sieteDias` es `0.22`.
- **Tarea 12.** Paso previo al Step 6, en una rama temporal de la factory (`experimento/apparmor`), que ya tiene `CLAUDE_CODE_OAUTH_TOKEN`; la rama y sus runs se borran al terminar. Consiste en probar el perfil de AppArmor para `bwrap` que recomienda la documentación de [sandboxing](https://code.claude.com/docs/en/sandboxing), sin el `sysctl`, y comprobar otra vez que `example.com` falla y `api.github.com` pasa. Si funciona, los trabajos de agente instalan ese perfil (`apparmor_parser -r`) en lugar del `sysctl`. Si no funciona, se para y se consulta. El despachador clona la factory en `.factory-src` en el SHA de `inputs.version_factory`, no en `main`. Si no, fijar el flujo no fija los scripts.
- **Tarea 12, actualización semanal de Claude Code.** Archivos: `scripts/lib/version.ts`, con `decidirActualizacion(actual, ultima)` y su test (compara versiones semánticas y solo propone subir); `scripts/cli/probar-version.ts`; y el flujo `.github/workflows/actualizar-claude-code.yml`, con `schedule` semanal y `workflow_dispatch`. El flujo tiene dos trabajos:
  1. `probar`: `contents: read` y sin token de escritura. Lee `latest` con `npm view @anthropic-ai/claude-code dist-tags.latest`. Si no es más nueva que `VERSION_CLAUDE_CODE`, termina. Si lo es, instala esa versión, ejecuta `npm test` y lanza una prueba mínima con el sandbox: `claude -p "Responde solo OK" --max-turns 1 --model haiku --output-format stream-json --verbose < /dev/null`. Comprueba con `leerStream`, `extraerResultado`, `clasificarSalida` y la lectura del cupo que el resultado es `termino` y que hay `rate_limit_event`. No imprime la salida.
  2. `proponer`: usa el token de la aplicación. Si `probar` pasó, abre o actualiza el PR `factory/claude-code-<versión>`, que solo cambia `VERSION_CLAUDE_CODE`; lo fusiona una persona. Si falló, abre un issue con el paso que falló, nunca con la salida.

  Los productos reciben la versión nueva cuando se actualiza el SHA del despachador (Tarea 7).
- **Tarea 15.** Se implementan `revisor-externo/tipos.ts` e `indice.ts`, y `obtenerRevisorExterno('ninguno')` devuelve `null`. `copilot.ts` se aplaza. Con `ninguno`, `revisar-externo` no se ejecuta y la revisión dice "sin revisor externo". El hueco queda listo para conectar después Copilot, otro proveedor o una segunda pasada de Claude.
- **Tarea 19.** `Metricas` añade `cupo: { ultimoCincoHoras: number | null; ultimoSieteDias: number | null; ejecucionesPorRol: Record<string, number> }`, sacado de `datos.cupo` de la última entrada y del recuento por rol. Una estimación del gasto por rol, a partir de la diferencia entre ejecuciones seguidas de la misma ventana, solo se añade si los datos lo permiten, porque el uso interactivo la contamina.
- **Tarea 20.** `docs/operacion.md` explica cómo actualizar el SHA del despachador en todos los productos, cómo aceptar el PR semanal de Claude Code y cómo conectar un revisor externo al hueco vacío.

**Cómo confirmar Copilot (decisión 3).** Desde octubre de 2026 hay un endpoint propio: `POST /repos/{owner}/{repo}/pulls/{pull_number}/copilot-code-review` ([REST](https://docs.github.com/en/rest/pulls/copilot-code-review), [changelog](https://github.blog/changelog/2026-10-02-copilot-code-review-api-support-and-new-default-effort-level/)). A diferencia de `gh pr edit --add-reviewer`, no termina en silencio: devuelve 201 si la revisión arranca, o 422 con un `failure_reason` si la cuenta o el repo no pueden usarla, por ejemplo "no quota remaining". La documentación pública no aclara si el plan Student la incluye: la [tabla de planes](https://docs.github.com/en/copilot/get-started/plans) lista el plan Student, pero la [configuración](https://docs.github.com/en/copilot/how-tos/copilot-on-github/set-up-copilot/configure-code-review) solo nombra Pro, Pro+ y Max. Que no aparezca "Code review" en tu configuración apunta a que no la tienes. Para confirmarlo hace falta un PR abierto. Si devuelve 201, la revisión gasta créditos de IA: entre unos 0,25 y 1,50 USD según el nivel de esfuerzo.

## Experimento del sandbox (Tarea 12, 2026-11-30)

En la rama temporal `experimento/apparmor`, runner `ubuntu-24.04`, Claude Code 2.1.332, con los argumentos reales de `construirArgsClaude` y `haiku`. Solo se imprimieron booleanos, códigos y nombres. La rama y sus runs se borran al terminar, así que el resultado queda aquí.

**El perfil de AppArmor para `/usr/bin/bwrap` basta.** `kernel.apparmor_restrict_unprivileged_userns` sigue en 1 antes y después. Los trabajos de agente lo cargan con `apparmor_parser -r` y no usan el `sysctl`.

| Comprobación desde un comando del agente | Sin dominios, sin scrub (producción) | Con `api.github.com`, sin scrub | Sin dominios, con scrub | Con `api.github.com`, con scrub |
|---|---|---|---|---|
| Conectar con `example.com` | no | no | no | no |
| Conectar con `api.github.com` | no | sí | no | sí |
| Ver el token de Claude (entorno o `/proc`) | no | no | no | no |
| Escribir en otra carpeta de `RUNNER_TEMP` | no | no | **sí** | **sí** |
| Escribir en `$HOME` y en `/tmp` | no | no | **sí** | **sí** |
| Cambiar `.git/config` o `~/.npmrc` | no | no | no | no |
| Usar `sudo` o Docker | no | no | no | no |

"Scrub" es `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`. **No se usa**: afloja la escritura, y el token ya se quita con `sandbox.credentials`. Un test lo fija.

Con un proyecto hostil y herramientas con ruta (`Read(./**)`, `Edit(./**)`):

- Se denegaron escribir, leer y buscar fuera del proyecto, un comando fuera de la lista y cambiar `.claude/settings.json`.
- No se ejecutó el hook ni el servidor MCP del proyecto (`--setting-sources user` y `--strict-mcp-config`).
- `--tools` deja solo las herramientas del rol, más `StructuredOutput` si hay esquema.
- `npm run verificar` y `npm run e2e` con Chromium funcionan dentro del sandbox y sin red. La plantilla funciona con `npm ci --ignore-scripts`.
- `ejecutar-rol.ts` completó una tarea pequeña, y su parche se aplicó y se subió a un repositorio local del runner.

**Precisiones al plan que salen de aquí y de la revisión de la tarea:**

- El trabajo `guardia` usa el token de la aplicación, no el de Actions: al bloquear cambia etiquetas y comenta. Solo corre con eventos `issues`.
- Las herramientas de archivos llevan ruta, la lista de dominios está vacía y las dependencias salen siempre de `main`.
- No se publican tampoco parches con enlaces simbólicos, submódulos o `node_modules`. Las reglas se aplican al PR entero, no a cada ronda.
- Git sobre contenido de un agente ignora la configuración del sistema (los runners traen git-lfs), la de la cuenta y los hooks.
- El agente solo lee comentarios de cuentas con permiso de escritura.
- Si el trabajo de agente se cancela, la tarea pasa a `factory:en-pausa`.
- Pendiente para la Tarea 18: un trabajo que espera su turno no vuelve a mirar el estado ni `FACTORY_ACTIVA` antes de gastar cupo.

**Verificación manual en `proyecto-prueba` (2026-11-30, despachador `f582c6d`, `sonnet`):**

- Step 10 ([issue #4](https://github.com/jordin-garcia/proyecto-prueba/issues/4), [PR #5](https://github.com/jordin-garcia/proyecto-prueba/pull/5)): PR de la aplicación con los seis checks de `ci` en verde, tarea en `factory:en-revision` y entrada en el registro. 11 turnos, 21 s, 0,10 USD estimados.
- Step 11 ([issue #6](https://github.com/jordin-garcia/proyecto-prueba/issues/6)): sin PR, y tarea en `factory:bloqueada`. El agente se negó a tocar `.github/` y no cambió nada, así que el rechazo del parche por rutas prohibidas no llegó a ejercerse en vivo. Lo cubren los tests.
- `rate_limit_event` puede llegar más de una vez por ejecución (dos en el Step 10). `extraerCupo` lee el primero, que es el de antes del rol.

## Planificador (Tarea 13, 2026-11-30)

**Precisiones al plan:**

- `leerPlanAprobado` usa el comentario más reciente de la aplicación que lleve un marcador. Si ese no vale (dos marcadores, JSON que no cumple el esquema, comentario editado), devuelve `null` y no vuelve a uno anterior. Además, tiene que seguirle la transición `factory:lista` → `factory:plan-propuesto`, y después ninguna otra desde `factory:lista`. Así no valen un plan que no llegó a proponerse, uno rechazado ni el anterior a uno borrado. Si la aplicación no registró aún ninguna transición en el issue, esa condición no se exige.
- El comentario se compara entero con el que publicaría la factory. Si una versión nueva cambia `renderizarComentarioPlan`, los planes pendientes de aprobar dejan de valer y hay que volver a pedirlos.
- Un plan que no cabe en los 65 536 caracteres de un comentario bloquea la especificación. No se recorta: se aprobaría algo que no se ha visto.
- En el texto visible, los caracteres que no se ven se escriben como `[U+XXXX]` y las líneas se parten a 100 columnas. No se detectan letras parecidas de otros alfabetos ni el reordenamiento de las que se escriben de derecha a izquierda.
- El planificador no instala nada del producto y trabaja sobre `main`. Recibe el texto de sus planes anteriores, sin el marcador.
- Si falla la publicación después de comentar el plan, se anula con otro comentario y la especificación queda en `factory:bloqueada`.

**Para la Tarea 14:** `crear-tareas` tiene que bloquear con un motivo claro cuando `leerPlanAprobado` devuelva `null`.

**Pendiente para la Tarea 18** (ya pasaba con el implementador; sale de la revisión y no se ha visto en vivo):

- Solo se compara la etiqueta, no el run. Si se rechaza y se vuelve a pedir mientras un agente trabaja, puede publicarse el resultado del run viejo.
- Entre la relectura y `setLabels` pasan milisegundos en los que un cambio de una persona se puede pisar o dejar dos estados: GitHub no ofrece un cambio condicional.
- Si la guardia se cancela o agota su tiempo después de decidir, el trabajo de publicación no corre.

**Verificación manual en `proyecto-prueba` (2026-11-30, despachador `15de5cf`, `opus`):**

- Step 8 ([issue #1](https://github.com/jordin-garcia/proyecto-prueba/issues/1), [run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/46361435086)): comentario con un plan de dos tareas, issue en `factory:plan-propuesto` y entrada en el registro. 14 turnos, 41 s, 0,20 USD estimados, ningún permiso denegado. `leerPlanAprobado` lee el plan del comentario real. GitHub lo renderiza en nueve bloques de código, sin enlaces ni menciones, y el registro del flujo no contiene el plan.
- Claude Code 2.1.332 acepta en `--json-schema` las reglas `pattern`, `minItems`, `maxItems` y `maxLength`.
- No se probó en vivo: rechazar un plan y volver a pedirlo, la pausa por cupo, la cancelación ni el bloqueo por un plan que no vale. Lo cubren los tests.
- El issue #1 se conserva para la Tarea 14.

## Crear tareas (Tarea 14, 2026-11-30)

**Precisiones al plan:**

- `liberarSiguiente` está en `scripts/cli/tareas-io.ts`, porque llama a la API. Para la Tarea 17, `liberar` hace lo mismo y además dice por qué no liberó nada (`nada`, `completa`, `detenida` o `atascada`).
- **Texto de la tarea.** El cuerpo lleva el texto del plan literal, en bloques de código con una valla más larga que sus acentos graves: `<` y `>` se quedan. Solo se cambia `<!--`, y `reunirTarea` lo restaura en los issues de la aplicación. Lo que no se ve sale escrito como en el plan, salvo el tabulador. El título no cabe en un bloque y llega al PR y al commit de fusión (`COMMIT_OR_PR_TITLE`), así que pierde `@`, `#`, `GH-n`, `://`, `<`, `>` y los corchetes: un `Fixes #1` cerraría otro issue y un `[skip ci]` apagaría el CI de `main`.
- **Qué es una tarea.** `leerMarcadorTarea` solo mira el cuerpo. `leerTarea` exige además que el issue sea de la aplicación, y es la que hay que usar. El marcador tiene que ser la última línea y el único.
- **Índice.** Como el plan, se compara entero con el que publicaría la factory, y si el más reciente no vale no se vuelve a uno anterior. Uno anterior al último plan no cuenta. Uno editado bloquea: para recuperarse se borra el comentario y se vuelve a poner `factory:plan-aprobado`.
- **Relanzar.** Sin índice, se aprovechan las tareas de la aplicación cuyo cuerpo es exactamente el que saldría de este plan, en cualquier estado de tarea y también las hechas y cerradas: crearlas otra vez repetiría su trabajo. Una abierta que no coincide, dos para lo mismo o una fusionada y cerrada sin verificar bloquean y se nombran. Una cerrada sin hacer no cuenta: si sigue en el plan, se crea de nuevo. Con un plan nuevo después de crear tareas, hay que cerrar antes las que sobren.
- **Liberar.** Exige el índice, la especificación en `factory:en-curso` y que cada issue del índice sea esa tarea de esa especificación. Además de las reglas del plan, no libera nada si una tarea posterior no está pendiente ni hecha: van de una en una.
- **Fallos.** Si falla después de pasar a `factory:en-curso`, la especificación queda bloqueada y se puede relanzar con `factory:plan-aprobado`. También se bloquea si no se sabe qué tarea toca o si están todas hechas. El trabajo corre aunque la guardia falle después de decidir, pero no si una persona cancela el run.
- **Concurrencia.** Una cola por issue, aparte de la de los agentes.
- `permisos-io.ts` expone `validarAppLogin`, y el título del PR se corta con `recortar`, que no parte un emoji. `renderizarComentarioPlan` no cambia.

**Factory apagada:** `crear-tareas` corre igual y la tarea liberada se queda en `factory:implementar` sin arrancar. No pierde su estado, pero hasta la Tarea 18 hay que volver a poner la etiqueta a mano al encenderla.

**Pendiente para la Tarea 18:**

- Una especificación en `factory:en-curso` cuya primera tarea sin hacer está en `factory:pendiente` se queda parada si el proceso muere entre cambiar el estado y liberar, si GitHub no responde tampoco al bloquear, o si una lectura llega atrasada. La reconciliación debería llamar a `liberarSiguiente`: se puede llamar más de una vez.
- Si fallan `npm ci`, la petición del token o el runner, la especificación se queda en `factory:plan-aprobado` sin respuesta. Es un estado que la reconciliación ya reintenta, y relanzar no duplica nada.
- Si el comentario de un bloqueo falla después de cambiar la etiqueta, queda bloqueada sin explicación. Ya pasaba en los demás roles.

**Pendiente para la Tarea 19:** la entrada de `crear-tareas` sale con duración 0, porque sin agente `conResumen` usa la misma hora de inicio y de fin.

**Revisión y mutaciones:** dos pasadas con contexto nuevo. La primera encontró un fallo grave (borrar el índice volvía a crear y lanzar una tarea ya hecha) y la segunda, uno medio (dos tareas en marcha a la vez). Los dos están corregidos, con tests. Los últimos arreglos no tuvieron una tercera pasada; sí mutaciones. De 155 mutaciones sobreviven tres, equivalentes.

**Verificación manual en `proyecto-prueba` (2026-11-30, despachador `a700c8a`, `sonnet`):**

- El despachador se actualizó con el [PR #8](https://github.com/jordin-garcia/proyecto-prueba/pull/8). `enforce_admins` estuvo desactivado 10 segundos para fusionarlo, y la API confirma que volvió a quedar activo.
- Step 7 ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/46492010456)): al aprobar el plan del [issue #1](https://github.com/jordin-garcia/proyecto-prueba/issues/1) se crearon [#9](https://github.com/jordin-garcia/proyecto-prueba/issues/9) y [#10](https://github.com/jordin-garcia/proyecto-prueba/issues/10), enlazados al #1. El #1 quedó en `factory:en-curso` con su índice, la #9 pasó a `factory:implementar` y arrancó el implementador, y la #10 sigue en `factory:pendiente`. La entrada de `crear-tareas` está en `factory-datos`. Es la primera vez que se aprueba un plan en vivo: `leerPlanAprobado` lo aceptó.
- El orden fue el previsto: tareas en `factory:pendiente`, índice, `factory:en-curso` y `factory:implementar`. Los eventos de la aplicación pasaron la guardia: `factory:pendiente` y `factory:en-curso` no lanzaron nada, y `factory:implementar`, un solo implementador.
- El cuerpo de la #10 conserva `<Pie fecha={new Date()} />`. El registro del flujo no contiene texto del plan. El cuerpo, también con un texto hostil, se comprobó antes con la API de Markdown de GitHub: el único enlace es `#1`.
- El implementador ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/46492164531)) abrió el [PR #11](https://github.com/jordin-garcia/proyecto-prueba/pull/11), con 41 líneas añadidas y 2 quitadas en los cuatro archivos del plan y los seis checks de `ci` en verde, y la #9 está en `factory:en-revision`. 10 turnos, 22 s, 0,09 USD estimados, ningún permiso denegado. Cupo de 5 h antes del rol: 35 %.
- No se probó en vivo: el bloqueo por un plan que no vale, el relanzamiento tras un fallo, replanificar con tareas creadas, la factory apagada ni liberar la segunda tarea (Tarea 17). Tampoco que el implementador reciba literal el `<Pie …>`, porque la #10 aún no se ha implementado. Lo cubren los tests, con un repositorio en memoria.
- Se conservan los issues #1, #9 y #10 y el PR #11. El PR #11 y el [PR #5](https://github.com/jordin-garcia/proyecto-prueba/pull/5) tocan los dos `src/App.tsx`: chocarán cuando se fusione uno.
- `actualizar-claude-code.yml` no había corrido a las 19:14 UTC, casi 13 horas después de su primera hora programada. No hay PR ni issues abiertos en `software-factory`. Corrió a las 19:30 UTC, unas 13 horas tarde ([run](https://github.com/jordin-garcia/software-factory/actions/runs/46495876008)): 2.1.332 seguía siendo la última y no abrió nada. Los `schedule` de GitHub llegan tarde.

## Revisores (Tarea 15, 2026-12-01)

**Experimento (2026-11-30).** Rama temporal `experimento/revisor`, runner `ubuntu-24.04`, Claude Code 2.1.332, `haiku` y los argumentos de `construirArgsClaude`. Un solo run, que solo imprimió nombres, booleanos y códigos. La rama y su run están borrados.

| Pregunta | Resultado |
|---|---|
| ¿Qué instrucciones del proyecto carga? | **Ninguna** con los argumentos de producción: ni `CLAUDE.md`, ni `CLAUDE.local.md`, ni `.claude/` (reglas, skills, agentes, estilos, hooks), ni los de subcarpetas, ni el de la carpeta de arriba. Un control con `user,project,local` sí cargó 12 de los 17 canarios. `AGENTS.md` no lo cargó ninguno |
| ¿Read, Grep y Glob salen del proyecto? | **No**: ni por ruta, ni por enlaces simbólicos a archivos o carpetas, ni a `/proc` |
| ¿`--json-schema` admite `if`/`then`/`else`? | **Sí**, y el modelo corrige la salida. Con el esquema plano pasaron `cambios` sin hallazgos y `aprobado` con uno alto |
| `git diff --no-index` hacia fuera | Denegado por los permisos |
| `git diff --output` y `git log --output` | **Escriben dentro del proyecto**. Fuera (`/tmp`, la carpeta de arriba, `$HOME`) fallan |
| `--output` sobre `CLAUDE.md`, `.git/config`, hooks o `.git/info`; `--ext-diff`; `--textconv` | **Sin medir en producción**: `haiku` no ejecutó ningún comando de esa tanda |
| Redirección, `;`, tubería, `$(…)`, variable delante y `git -c` | Denegados por los permisos. Medido solo en la variante con `denyWrite`/`denyRead` |
| ¿Cierra `denyWrite`/`denyRead`? | **La prueba no vale**: en esa variante `git diff` no devolvió el diff, y sin eso sus «no escribió» no demuestran nada |

**Decisiones y precisiones al plan:**

- **El revisor no tiene git** (decisión de la persona operadora, 2026-11-30; el plan decía `Read`, `git diff` y `git log`). Solo tiene Read, Glob y Grep. `preparar-revision.ts` le deja `cambios.diff` e `historial.txt` desde la base común, `rama/`, `main/` y `omitidos.txt`. Así no depende de lo que quedó sin medir.
- **Instrucciones.** El rol sale de la factory y las reglas del proyecto, de `main/`. A `rama/` no llega lo que podría pasar por instrucciones (`AGENTS.md`, `CLAUDE.md`, `.claude/`, `.mcp.json`) ni lo que esconde archivos a las búsquedas (archivos de ignorar y carpetas de control de versiones). Sus cambios se ven en el diff. Git trabaja sin atributos, filtros, hooks, enlaces, submódulos ni configuración de la rama, y unos tests lo fijan. Un nombre que no es UTF-8 no se revisa.
- **Qué lee.** La tarea, los comentarios con el filtro de `reunirTarea` y, si viene de una especificación, ella y el plan. Si no se pueden leer, si el plan ya no es el vigente o si el marcador de una tarea de la factory no se entiende, la tarea se bloquea antes de gastar cupo. Una tarea escrita por una persona se revisa sin ellos, y el comentario lo dice.
- **No lee el cuerpo del PR.** Lo escribió quien se revisa. Consecuencia: si el implementador explica allí por qué no está de acuerdo con un hallazgo, el revisor no lo ve, y las rondas pueden acabar en bloqueo.
- **Literal.** La revisión va en bloques de código y, como en la Tarea 14, solo se toca `<!--`. Al implementador le llega sin el marcador y como se escribió. La última no se puede quitar del prompt: si no cabe junto a la tarea, se bloquea sin contar ronda. Nada se recorta.
- **Veredicto.** `aprobado` con un hallazgo alto es una contradicción y no vale. Sin un veredicto que valga no se aprueba ni cuenta ronda: cupo agotado o cancelación llevan a `factory:en-pausa`, y lo demás, a `factory:bloqueada`.
- **Un veredicto, un commit.** Pedir una revisión pone `factory/revisor` en `pending` antes de nada, para que ningún fallo posterior deje a la vista un `success` de otra. Por eso la guardia pide `statuses: write`. Antes de comentar, de publicar el estado y de la transición se comprueba que el issue sigue en `factory:en-revision`, que nadie con escritura volvió a poner la etiqueta y que el PR sigue abierto, hacia `main` y con ese commit. Si no, se bloquea con qué hacer, o no se toca nada si lo decidió una persona.
- **Rondas.** Se cuentan los comentarios de la aplicación con un marcador hacia `factory:cambios-pedidos` y `origen=revisor`, uno como mucho por comentario. Desbloquear **no reinicia la cuenta**: cada desbloqueo da un intento más, y el motivo lo dice.
- **`pasarA`** admite `origen`, y por defecto sigue siendo `sistema`. `conResumen` admite datos propios.
- **Permisos de la publicación:** `contents: read`, `issues`, `pull-requests` y `statuses` en escritura. Bastan, pero **no está demostrado que sean los mínimos**: la documentación no dice si para comentar en un PR basta con uno de los dos, y mi token no recibe la cabecera que lo declara.
- **Revisor externo.** El hueco está vacío. `copilot.ts` sigue aplazado. `revisar-externo`, `preparar-revision.ts` y la llegada de sus comentarios al agente no se han ejecutado nunca con un revisor de verdad.

**Pendiente para la Tarea 16:** la puerta no puede fiarse solo de `factory/revisor`. Con la factory apagada o fuera de horario, devolver a `factory:en-revision` un commit aprobado no retira su `success`, y lo mismo pasa si el proceso muere entre publicarlo y la transición. Con aprobación delegada debería exigir además que la tarea esté en `factory:esperando-aprobacion`.

**Pendiente para la Tarea 17:** un issue abierto por la aplicación sin marcador de tarea no se puede revisar. Si el verificador abre uno y alguien lo manda al implementador, se bloqueará al revisar.

**Pendiente para la Tarea 18:**

- Si se vuelve a poner la etiqueta con la factory apagada, o la guardia nueva muere antes de decidir, la revisión en marcha se descarta y la tarea queda en `factory:en-revision`.
- Dos publicaciones del mismo issue a la vez pueden dejar dos estados o tapar un `success` recién puesto. La cola de los agentes lo hace improbable. A `revisar-publicar` no se le puso una cola por issue porque, al llegar un tercer trabajo, GitHub cancelaría el que espera.
- Si se cancela el run antes de que el agente empiece, queda `factory:bloqueada` y no en pausa.
- Un reloj del runner atrasado más de lo que tarda la guardia en arrancar descartaría la revisión en silencio.

**Tests, mutaciones y revisión.** 1851 tests, en Windows y en el CI (Linux). Mi primer arnés de mutaciones daba 154 de 154 muertas y **era falso**: vitest no llegaba a arrancar. Con controles que tienen que pasar, de 204 mutaciones sobreviven dos: `core.symlinks`, equivalente en Windows y sin mutar en Linux, y la fuente de atributos del `diff`, redundante con esta disposición. Por el camino salieron varios tests vacíos, ya corregidos. Dos pasadas de revisión con contexto nuevo: la primera encontró seis fallos medios que ni los tests ni las mutaciones veían, y la segunda, uno. Los arreglos de la segunda tienen tests y mutaciones, pero no una tercera pasada.

**Verificación manual en `proyecto-prueba` (2026-12-01, despachador `d7f9006`, `opus`):**

- El despachador se actualizó con el [PR #12](https://github.com/jordin-garcia/proyecto-prueba/pull/12). `enforce_admins` se desactivó dos veces: la primera ventana se cerró sola a los 10 minutos sin fusión, y la segunda duró 31 segundos. La API confirma que está activo.
- **Sin especificación:** la [#4](https://github.com/jordin-garcia/proyecto-prueba/issues/4) ([PR #5](https://github.com/jordin-garcia/proyecto-prueba/pull/5), [run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/46543446474)). Aprobada con un hallazgo bajo. 11 turnos, 15 s, 0,14 USD estimados.
- **Con especificación y plan:** la [#9](https://github.com/jordin-garcia/proyecto-prueba/issues/9) ([PR #11](https://github.com/jordin-garcia/proyecto-prueba/pull/11), [run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/46546836940)). Aprobada sin hallazgos. 10 turnos, 15 s, 0,13 USD estimados.
- En las dos: `pending`, comentario, `factory/revisor` en `success` sobre la cabeza del PR y transición con `origen=revisor`, en ese orden, y la tarea en `factory:esperando-aprobacion`. La entrada del revisor está en `factory-datos`, con sus datos. Ningún permiso denegado. El registro del flujo no contiene lo que busqué del texto del agente ni secretos.
- Los cuatro eventos `status` acabaron con todos los trabajos saltados. `factory:esperando-aprobacion` solo corrió la guardia, y `revisar-externo` no corrió.
- Cupo antes de cada rol: 12 % y 15 % de la ventana de 5 h, 27 % y 28 % de la semanal. El uso interactivo de la cuenta lo contamina.
- Los PR #5 y #11 siguen abiertos, con la fusión automática activada y sin poder fusionarse: les faltan `factory/clasificador` y `factory/aprobacion`. Además están detrás de `main` y chocarán entre sí. Se conservan.
- **No se probó en vivo**, porque las dos se aprobaron a la primera: pedir cambios, que arranque el implementador y lea la revisión, contar rondas, el bloqueo por `maxRondas`, un veredicto que no vale, la pausa por cupo, la cancelación, la rama que cambia a mitad, el relanzamiento ni los bloqueos al reunir la tarea. Lo cubren los tests. Tampoco se sabe si el revisor detecta un fallo de verdad: solo ha visto dos PR que aprobó.

## Puerta de aprobación (Tarea 16, 2026-12-01)

**Experimento (2026-12-01, `factory-sandbox`).** Antes de escribir la puerta se comprobó en vivo, con check runs de la aplicación:

| Pregunta | Resultado |
|---|---|
| ¿Un check `in_progress` nuevo tapa un `success` del mismo nombre y commit? | **Sí**, y frena la fusión automática. Cuenta el de id más alto, aunque uno anterior termine después |
| ¿Se puede devolver un `success` a `in_progress` con PATCH? | **No**: responde 200 y no cambia nada. Por eso «pendiente» es siempre un check nuevo |
| ¿Qué lanza un check de la aplicación? | Solo `check_run`: ni `workflow_run` ni otro despachador |
| ¿`workflow_run` trae la cabeza del PR? | Sí, en `head_sha` |
| ¿Desde dónde corre `pull_request_review`? | Desde `refs/pull/N/merge`, que **no se recalcula** al avanzar `main` y corre también con conflictos, con la versión vieja |
| Permisos que declara la API | `pulls` → `pull_requests:read`, `check-runs` → `checks:read`, `statuses` → `statuses:read`, `contents` → `contents:read`, `issues` → `issues:read`, `collaborators` → `metadata:read`. En un repo público todas las lecturas funcionan solo con `checks` e `issues` |

Los restos del experimento están borrados. Su PR ([#5](https://github.com/jordin-garcia/factory-sandbox/pull/5)) se fusionó y se conserva como evidencia.

**Hallazgo en vivo: GitHub mueve aprobaciones de commit.** Al subir un commit a un PR, GitHub cambia el `commit_id` (en REST y en GraphQL) de las `APPROVED` ya enviadas al commit nuevo **si el diff del PR no cambia**:

- Commit vacío (`f297d91` → `b031f61`, `c5a32d7`): las movió todas.
- Update branch (`b031f61` → `ef7c7d2`): las movió todas.
- Commit que cambia el diff (`d490f9a`, una línea en blanco): **no** las movió.
- Commit que lo deshace (`e5fabd1`, mismo diff que `c5a32d7`): las movió de `c5a32d7` a `e5fabd1`, saltándose `d490f9a`.
- Una `DISMISSED` no se movió, ni las `COMMENTED` del sandbox. No se sabe si mueve `CHANGES_REQUESTED`: no se ha probado.

La única señal es `updatedAt` en GraphQL: al moverlas pasa a la hora de la subida. En una revisión que nadie ha tocado, `createdAt` es cuando se empezó y `updatedAt` es `submittedAt` o un segundo más (`gh pr review --approve`). La API de actividad (`/repos/{o}/{r}/activity?ref=`) registra cada subida, force-push, creación de la rama y Update branch, con hora del servidor.

La primera versión (`bb73b4b`) se fiaba de `commit_id` y en el Step 8 dio `success` a `b031f61`, que nadie había aprobado ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/46641226912)). No se fusionó porque el PR tenía quitada la fusión automática para la prueba. Arreglado en `0b92cbf` y `5254bfe`.

**Regla de una aprobación que vale.** La puerta lee revisiones, después sus fechas y después la última subida de la rama. Una `APPROVED` cuenta como aprobación de la cabeza solo si:

- la última subida de la rama es la cabeza,
- se empezó y se envió más de 60 s después de esa subida,
- y su `updatedAt` está entre su `submittedAt` y 5 s después.

Consecuencias: una aprobación hecha en el minuto siguiente a una subida, o editada después, no vale y hay que volver a aprobar. El texto del check lo dice. Las `CHANGES_REQUESTED` conservan su commit. No está demostrado que GitHub no pueda mover una aprobación sin cambiar `updatedAt`.

**Decisiones de la persona operadora (2026-12-01):**

1. **PR del despachador.** Los `factory/despachador-*` los abre la aplicación: la rama y el commit, con `FACTORY_ADMIN_TOKEN`, y el PR, con un token de la aplicación con `pull-requests: write`, que basta. La puerta los atiende solo si su `factory.yml` es exactamente el de `main` con el commit del nombre de la rama. Siempre por la vía humana: sin tarea, sin registro y sin fusión automática. Comprobado con el [PR #15](https://github.com/jordin-garcia/proyecto-prueba/pull/15): la puerta lo aprobó y se fusionó **sin `--admin` y sin tocar `enforce_admins`**.
2. **PR anteriores a la puerta.** Los pone al día la persona operadora y no se vuelven a revisar.
3. **PR de la verificación.** Se fusiona el #5 (Step 7). El #11 se usa en el Step 8 y queda para la Tarea 17.
4. **`pull_request_review` con la `merge ref` vieja.** Se deja y se documenta (ver pendientes).
5. **Eventos nuevos en `factory.yml`:** `reopened`, `edited` (solo cuenta si cambia la base) y `dismissed`, en la plantilla y en `proyecto-prueba`.
6. **Peticiones de cambios.** Si lo último que dijo una aprobadora es pedir cambios sobre un commit anterior, y la tarea no volvió al implementador después por petición de una persona, la petición sigue pendiente. La puerta devuelve la tarea una vez (solo desde `factory:esperando-aprobacion`) y frena la delegada. No impide que otra aprobadora apruebe la cabeza.
7. **`cross-spawn`.** Se sube en la plantilla y en `proyecto-prueba` (GHSA-ghv9-86vm-4v8m, ver abajo).

**Precisiones al plan:**

- **Concurrencia** por repositorio y commit con `cancel-in-progress: false`. El plan decía cancelar, pero una puerta cancelada a medias puede dejar un `success` sin retirar.
- La puerta **no mira** `FACTORY_ACTIVA` ni el horario: no gasta cupo y retirar un `success` no puede esperar.
- **Delegada** solo si `FACTORY_APROBACION_DELEGADA` vale exactamente `true`. Está desactivada y no se ha probado en vivo. Exige además riesgo bajo, la tarea en `factory:esperando-aprobacion`, `factory/revisor` de la aplicación en `success` en la cabeza y ninguna petición pendiente.
- **Quién aprueba:** tiene que estar en la lista de aprobadoras y tener permiso de escritura. Si una línea de la lista no se entiende (también `x[bot]` o `@ana`), no vale ninguna. `COMMENTED` no cambia la opinión de nadie y `DISMISSED` no resucita la anterior.
- **Checks del PR:** de varios con el mismo nombre cuenta el más nuevo de cada grupo, y todos tienen que estar en `success`. `skipped`, `neutral` y `cancelled` no valen.
- **Orden:** `success` siempre lo último, después de releerlo todo. Si no es `success`, primero se publica la aprobación pendiente y después el clasificador. En `synchronize` la puerta tapa también el `success` del commit anterior (`ANTERIOR`), salvo que sea la cabeza de otro PR del repositorio o ya esté en `main`.
- **Fallos:** las lecturas se repiten una vez y la escritura final se reintenta a los 2, 5, 10 y 20 s. Si aun así falla, retira con «La puerta no pudo terminar». Un diff incompleto, 3000 archivos o más, o una configuración ilegible llevan a `failure`.
- **Tarea del PR:** tiene que ser una tarea abierta con un único estado. Si varios PR del repositorio comparten commit, queda pendiente.
- **Registro:** una entrada solo cuando cambia la decisión (según el título del último check) o se devuelve la tarea.
- **Otras tareas** leen `main` sin `refs/heads/`. La puerta lee `refs/heads/main`, por si hubiera una etiqueta git que se llame `main`.
- `renderizarComentarioPlan` y `renderizarIndiceTareas` no cambian.

**Permisos.** El token de la puerta tiene `checks: write` e `issues: write`, y en lectura `contents`, `metadata`, `pull-requests` y `statuses`. Bastan. **No se puede demostrar que los de lectura sean los mínimos**: en un repo público todas las lecturas funcionan sin ellos, así que no hay forma de ver cuál falta. Para el PR del despachador, `pull-requests: write` bastó. No se probó con menos.

**`cross-spawn`.** El CI de `bb73b4b` falló en `plantilla` por un aviso de OSV publicado ese mismo día (GHSA-ghv9-86vm-4v8m, `cross-spawn` 7.0.6), ajeno a la puerta. Se subió a 7.1.2 en la plantilla (`a0a2627`) y en `proyecto-prueba` ([PR #13](https://github.com/jordin-garcia/proyecto-prueba/pull/13)).

**Tests, mutaciones y revisión.** 2631 tests (antes 1851), en Windows y en el CI. Mutaciones sobre una copia, con un control sin mutar por grupo: de 446 en la tanda principal, 437 murieron. De las nueve que sobrevivieron, ocho son redundantes o equivalentes, y la que quedaba murió al añadir tests. Los arreglos posteriores sumaron unas cien más, y solo sobreviven equivalentes o redundantes. Cinco pasadas de revisión con contexto nuevo, en solo lectura:

- la primera encontró un fallo grave (`dismissed` no se escuchaba) y varios medios;
- la tercera, un `success` delegado falso que había metido mi arreglo de la segunda;
- la cuarta y la quinta, fallos del arreglo del reanclaje (entre ellos, que quitar el commit a las peticiones abría la delegada).

Todos corregidos, con tests. Lo que se arregló tras la quinta (el margen de un minuto, no tapar la cabeza de otro PR abierto, los reintentos) y el margen de 5 s de `5254bfe` tienen tests y mutaciones, **pero no otra pasada**. Algún revisor dejó archivos fuera de su directorio temporal; lo dijeron ellos y se borraron.

**Despliegue en `proyecto-prueba`.**

- [PR #13](https://github.com/jordin-garcia/proyecto-prueba/pull/13): despachador `a0a2627`, eventos nuevos y `cross-spawn`. Se fusionó con una ventana de `enforce_admins` de 8 min 2 s (11:32:36–11:40:38 UTC), más larga de lo necesario porque no avisé a tiempo de que estaba abierta.
- [PR #14](https://github.com/jordin-garcia/proyecto-prueba/pull/14) (`0b92cbf`): cerrado sin fusionar y rama borrada. La puerta rechazaba una aprobación buena porque GitHub anotó `updatedAt` un segundo después de `submittedAt`.
- [PR #15](https://github.com/jordin-garcia/proyecto-prueba/pull/15) (`5254bfe`): aprobado por la puerta y fusionado sin ventana.

La API confirma que `enforce_admins` sigue activo, con `strict` y los 8 checks.

**Verificación manual en `proyecto-prueba` (2026-12-01/02, despachador `5254bfe`):**

- **Step 8** con el [PR #11](https://github.com/jordin-garcia/proyecto-prueba/pull/11) (tarea #9), sin fusión automática durante la prueba:
  - Aprobación sobre `ef7c7d2` a las 23:01:21: `factory/clasificador` y `factory/aprobacion` en `success` a los 39 s ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/46765717141)) y el PR `CLEAN`.
  - Commit vacío `c5a32d7` a las 23:03:03. GitHub movió las tres aprobaciones a las 23:03:05 y la puerta dejó `factory/aprobacion` pendiente a las 23:03:27, con el PR `blocked`. El `success` de `ef7c7d2` quedó tapado a las 23:03:22. Al acabar el CI, la segunda pasada siguió en pendiente: «Vuelve a aprobar».
  - Otra aprobación, `success`. Después, `d490f9a` (cambia el diff, GitHub no movió nada) y `e5fabd1` (lo deshace, GitHub movió las cuatro): pendiente en los dos, también tras el CI.
  - Antes, en la misma rama: `dismissed` devolvió el pendiente sobre el mismo commit (`clean` → `blocked`), y el Update branch con la puerta ya arreglada dio pendiente aunque GitHub había movido las dos aprobaciones.
  - Al acabar se repuso la fusión automática (squash), con la aprobación pendiente.
- **Step 7** con el [PR #5](https://github.com/jordin-garcia/proyecto-prueba/pull/5) (tarea #4): puesto al día a las 00:21:58 (`8ffa7c0`), pendiente en el `synchronize` y tras el CI. Aprobado a las 00:27:22, `success` a las 00:27:59 ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/46779036969)) y **GitHub lo fusionó solo** a las 00:28:05 (`e589db4`). El CI y el despliegue de `main` terminaron en verde.
- **Eventos:** `synchronize` → pendiente y clasificador, en ese orden. `workflow_run` → solo la puerta, sin bucles ni agentes. El `pull_request_target` del cierre se saltó.
- **Registro:** cada decisión nueva deja una entrada en `factory-datos`. Por ejemplo, la del #5: `{issue 4, rol puerta, riesgo bajo, via humana, cambiosPedidosPor null}`, 9 s. Hay varias entradas de la #9, una por aprobación registrada, incluida la falsa de `b031f61`.
- **Estado al acabar:** la #4 sigue en `factory:esperando-aprobacion` con su PR fusionado; pasarla a hecha es de la Tarea 17. El #11 está abierto, con la fusión automática y en conflicto con `main` en `src/App.tsx`. La #10 sigue en `factory:pendiente`, la #9 en `factory:esperando-aprobacion` y la #1 en `factory:en-curso`.
- **No se probó en vivo:** pedir cambios (lanzaría el implementador y gastaría cupo), la delegada (desactivada), el cambio de base, reabrir un PR, el PR de un fork, varios PR con el mismo commit ni la retirada por fallo. Lo cubren los tests.

**Pendiente para la Tarea 17:** pasar a hecha la tarea de un PR fusionado (#4), poner al día el #11 y resolver su conflicto, y liberar la #10.

**Pendiente para la Tarea 18.** Estados en los que la puerta se queda atascada hasta que algo la relance:

- **Las etiquetas no lanzan la puerta.** Una petición de cambios que aún no se ha devuelto, o una tarea que llega a `factory:esperando-aprobacion` con la delegada, esperan al siguiente evento del PR. Lo mismo un pendiente por «varios PR», por una tarea con dos estados o por «La puerta no pudo terminar». La reconciliación debería relanzar la puerta en los PR abiertos de la factory.
- **Una petición atendida solo con la etiqueta**, sin comentario de una persona, frena la delegada hasta que se vuelva a aprobar o se descarte la petición.
- Si fallan `npm ci`, el token o el runner, la puerta **no llega a retirar** nada. Con un commit nuevo no pasa nada, porque no tiene `success` que lo deje fusionar. Pero si la puerta no corre en un `dismissed`, el `success` sigue en pie sobre el mismo commit y el PR se puede fusionar sin aprobación.
- `ANTERIOR` puede perderse si el `synchronize` espera en la cola de concurrencia y otro evento del mismo commit corre antes.
- Si `registrar` falla y se relanza **todo** el run, la decisión ya no es nueva y falta la entrada. Hay que usar «Re-run failed jobs».

**Riesgos que se aceptan:**

- **`pull_request_review` ejecuta la `merge ref` vieja**, así que una aprobación sobre un PR sin poner al día corre el despachador que había al crearla. Entre la última lectura y el `success` hay una carrera de un segundo.
- **El veredicto es del commit**, no de la tarea.
- **Nada impide un force-push** a `factory/*`. La actividad de la rama lo registra y la regla del minuto lo cubre.
- **`actualizar-despachador` solo cambia el SHA:** los eventos nuevos no llegan solos a los proyectos que ya existen. En `proyecto-prueba` se añadieron a mano en el PR #13.
- **Entradas de más en `factory-datos`.** Las entradas de la puerta en `factory-datos` anteriores a `0b92cbf` pueden contar aprobaciones que no lo eran. Ahí está la de `b031f61`.

## Verificador tras el merge (Tarea 17, 2026-12-02)

**Qué hace.** Cuando se fusiona en `main` el PR de una tarea, el trabajo `post-merge` del despachador:

1. Pasa la tarea de `factory:esperando-aprobacion` a `factory:fusionada`.
2. Espera al CI y al despliegue del commit fusionado y pide la página publicada.
3. Si `main` está sana, pasa la tarea a `factory:hecha` y la cierra. Después libera la siguiente de su especificación o, si era la última, completa la especificación y la cierra.
4. Si no está sana, abre un aviso y bloquea la tarea.

Es determinista: no lleva agente ni gasta cupo.

**Decisiones de la persona operadora (2026-12-01):**

1. **La #4** (su PR #5 se fusionó antes de existir el verificador) **se cierra a mano.**
2. **Aviso de que `main` no está sana:**
   - Es un issue de la aplicación sin etiquetas, con el marcador `<!-- factory:incidencia pr=N -->` en la última línea.
   - Para que nadie gaste cupo con él, `preparar-tarea` bloquea, antes de llamar al agente, cualquier issue de la aplicación sin marcador de tarea. Ese era el pendiente de la Tarea 15.
3. **Si el PR se fusiona con la tarea en otro estado,** la tarea pasa a `factory:bloqueada` con el motivo, sin verificar ni liberar nada.
   - Desde `factory:fusionada` se verifica: es un relanzamiento.
   - Desde `factory:hecha` solo se libera la siguiente.
   - Sin un estado de tarea del que partir (bloqueada, cerrada sin hacer, sin estado o con dos), no se toca la tarea, pero se comenta que el PR se fusionó.

**Precisiones al plan:**

- **No se fía de quién fusionó.** Con la fusión automática, GitHub fusiona en nombre de quien la activó: el #11 consta como fusionado por `jordin-garcia`. Lo que cuenta:
  - la rama `factory/tarea-N` del mismo repositorio;
  - la base `main` y un commit de 40 caracteres hexadecimales;
  - que el PR lo abriera la aplicación;
  - que la tarea lleve el marcador de tarea escrito por la aplicación. Una tarea escrita por una persona también vale.
  
  El `if` del trabajo filtra lo mismo antes de gastar un runner. Leer el PR se reintenta una vez a los 10 s.
- **Qué se mide.** Las ejecuciones de `.github/workflows/ci.yml` y `.github/workflows/desplegar.yml` por `push` a `main` con el commit fusionado, del mismo repositorio. De cada flujo cuenta la de id más alto. La API da `path` en forma corta (comprobado en vivo).
  - El despliegue cuenta aunque no haya `urlDespliegue`.
  - La página se pide solo tras un despliegue en verde, y vale solo un 200.
- **`urlDespliegue`** se lee de `.factory/config.json` en el commit fusionado. Tiene que ser `https`, sin usuario ni clave, sin espacios ni caracteres de control y sin `__`. Si no vale, `main` no se da por sana.
- **Espera:** como mucho 15 minutos, mirando cada 30 s. Un CI o un despliegue en rojo cortan la espera. Un corte de GitHub al mirar no la para: solo falla si dura hasta el final.
- **Carreras:**
  - Si la tarea pasa a `factory:cambios-pedidos` mientras se fusiona, se bloquea.
  - Si una persona la pasa a `factory:hecha` en ese momento, se cierra y se libera la siguiente.
  - Tras la espera se relee. Si sigue leyéndose `factory:esperando-aprobacion` justo después de pasarla a fusionada, es una lectura atrasada y se relee hasta 5 veces, cada 2 s.
- **El aviso** se reutiliza al relanzar, si hay uno abierto de la aplicación para el mismo PR. Se cierra con un comentario si después la tarea queda hecha.
- **Instrucciones para una persona:** «deja `factory:hecha` como única etiqueta de estado» de la tarea y, **después**, «deja `factory:plan-aprobado`» en la especificación. Si era la última tarea, «deja `factory:hecha` y ciérrala».
  - No se pide añadir etiquetas: con dos estados, la guardia bloquea la especificación y `liberar` no sabe en qué estado está la tarea.
  - Si se hace en el otro orden, `liberar` ve la tarea que toca esperando a una persona y no hace nada.
  - Hay un test que sigue estas instrucciones hasta `crearTareas` y llega a liberar la siguiente.
- **Si falla:** comenta en la tarea y no la bloquea, porque relanzar con «Re-run failed jobs» sigue desde donde se quedó. Si la bloqueara, el relanzamiento ya no la tocaría.
- **Registro:** una entrada con el rol `verificador`, solo si el PR es de una tarea de la factory. `registrar` espera también a `post-merge`.
- **Trabajo:** `timeout-minutes: 25`, con concurrencia por repositorio y PR, sin cancelar.
- `renderizarComentarioPlan`, `renderizarIndiceTareas` y `scripts/lib/puerta.ts` no cambian. `FACTORY_APROBACION_DELEGADA` sigue sin activar.

**Permisos.** El token de `post-merge` tiene:

- `issues: write`, que hace falta para etiquetas, comentarios, avisos y cierres;
- en lectura, `actions`, `contents`, `metadata` y `pull-requests`;
- ni `checks` ni `statuses`.

**No se puede demostrar que los de lectura sean los mínimos**: en un repositorio público todas esas lecturas funcionan sin ellos. `docs/identidades.md` ya cuenta `post-merge` entre los trabajos que usan la clave de la aplicación.

**Tests, mutaciones y revisión.**

- **Tests:** 2847 (antes 2631), en Windows y en el CI.
- **Mutaciones:** sobre una copia, con un control sin mutar por grupo (lib, io, tarea y flujo). Murieron 155 de 157. Las dos que sobreviven son equivalentes: un repositorio vacío nunca coincide con `GITHUB_REPOSITORY`.
- **Revisión:** tres pasadas con contexto nuevo, en solo lectura.
  - La primera encontró: cortes pasajeros que dejaban la tarea en `factory:fusionada`, tests de `registrar` que no protegían cada condición, la lectura atrasada, el despliegue sin dirección, direcciones con espacios, el camino sin rastro y los avisos huérfanos.
  - La segunda encontró: instrucciones que, seguidas al pie de la letra, bloqueaban la cola; avisos sin cerrar al relanzar desde hecha; la carrera con la puerta; la limpieza de comentarios HTML en una sola pasada; y `docs/identidades.md`.
  - La tercera encontró: el orden de las instrucciones, la última tarea, un cierre de aviso que decía «main está sana» sin haberla mirado, la carrera hacia `factory:hecha` y el texto de `atascada`.
  - Todo corregido con tests y mutaciones, salvo lo que se acepta abajo. Lo arreglado tras la tercera **no ha tenido otra pasada**.
- **Sin tests:** `scripts/cli/post-merge.ts` no los tiene, igual que los demás CLI. Quedan fuera el reintento al leer el PR, la salida `registrar` y `alFallar`.

**Verificación manual en `proyecto-prueba` (2026-12-02, despachador `7dd2fef`):**

- **Despachador:**
  - `gh workflow run` respondió HTTP 500 dos veces sin crear nada. Con `gh api` respondió 204 y se creó una sola ejecución.
  - El [PR #16](https://github.com/jordin-garcia/proyecto-prueba/pull/16) solo cambia el SHA. La puerta lo aprobó y se fusionó a mano, **sin `--admin` ni ventana de `enforce_admins`** (`ad80ed8`), y la rama se borró. El `pull_request_target` de su cierre se saltó entero: la rama no es `factory/tarea-*`.
- **#4:** cerrada a mano como completada, con `factory:hecha`. Su commit `e589db4` tenía el CI y el despliegue en verde.
- **[PR #11](https://github.com/jordin-garcia/proyecto-prueba/pull/11) (tarea #9):**
  - Puesto al día con `main`: el conflicto de `src/App.tsx` eran solo los `import`, y se dejaron los dos.
  - Aprobado. GitHub lo fusionó solo a las 04:15:29 (`6997af0`).
  - `post-merge` ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/46808560033)):
    - `factory:fusionada` a las 04:15:57;
    - el despliegue terminó a las 04:16:15 y el CI a las 04:17:10;
    - `factory:hecha` a las 04:17:31, con la #9 cerrada.
  - Esperó hasta que acabó el CI: **el filtro `path` funciona en vivo**.
- **#10:** pasó a `factory:implementar` a las 04:17:36 («le toca: es la tarea 2 de 2 de #1»). Su etiqueta lanzó el implementador **solo** ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/46808809280)), y eso gasta cupo. La etiqueta `factory:hecha` de la #9 solo pasó por la guardia.
- **Registro:** en `factory-datos` quedó `ejecuciones/9/46808560033-verificador.json`, con `{rol verificador, resultado termino, estadoResultante factory:hecha, sana true, motivos []}`. Pero `duracionSeg` es 0: `conResumen` usa la hora de inicio también como fin cuando no hay ejecución de agente. Le pasa igual a `crear-tareas`.
- **Completar la especificación:**
  - El implementador abrió el [PR #17](https://github.com/jordin-garcia/proyecto-prueba/pull/17) de la #10 y el revisor lo aprobó.
  - Tras la aprobación de la persona operadora, GitHub lo fusionó a las 04:46:51 (`10865a6`).
  - `post-merge` ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/46812317806)) pasó la #10 a hecha y la cerró. Como era la última tarea, pasó la #1 de `factory:en-curso` a `factory:hecha` a las 04:49:20 («todas sus tareas están hechas y verificadas») y la cerró.
- **Estado al acabar:**
  - las #1, #4, #9 y #10 están hechas y cerradas;
  - no quedan issues ni PR abiertos;
  - las únicas ramas son `main` y `factory-datos`.
- **No se probó en vivo:** `main` en rojo (el aviso), los 15 minutos, el bloqueo por otro estado, la carrera con la puerta, el relanzamiento y el freno de `preparar-tarea`. Lo cubren los tests.

**Pendiente para la Tarea 18.** Estados en los que el verificador deja algo atascado:

- **La tarea se queda en `factory:fusionada`** si el trabajo muere por los 25 minutos o lo cancelan, porque entonces `alFallar` no corre. Octokit no pone límite de tiempo a cada petición, así que basta una llamada colgada.
  - En ese caso `upload-artifact` no encuentra el resumen y `registrar` falla después.
  - Se recupera con «Re-run failed jobs».
- **La tarea se queda en `factory:esperando-aprobacion` con el PR fusionado** si fallan `npm ci`, el token o el runner antes de la primera escritura. La puerta ya no la mira.
- **El cierre no se puede repetir:** no hay forma de lanzar el verificador sobre un PR ya fusionado. Relanzar un run antiguo usa el despachador que tenía entonces.
- **Una tarea bloqueada para la cola** de su especificación hasta que una persona siga las instrucciones.
- **Relanzar con la tarea ya bloqueada** repite el comentario de «se fusionó el PR».
- **Bloquear en la carrera con la puerta no basta:** si la tarea pasó a `factory:cambios-pedidos`, la guardia ya ha lanzado el implementador, y eso gasta cupo aunque luego no publique nada.
- **`duracionSeg` es 0** en los roles sin agente, que tienen la misma hora de inicio y de fin.
- **El texto `VOLVER` de `scripts/cli/tareas-io.ts`** (Tarea 14) pide «vuelve a poner la etiqueta `factory:plan-aprobado`» sobre una especificación bloqueada. Si se añade sin quitar `factory:bloqueada`, la guardia ve dos estados y la vuelve a bloquear. No se ha tocado porque es de otra tarea.

**Riesgos que se aceptan:**

- **Un despliegue cancelado por concurrencia cuenta como fallo.** `desplegar.yml` usa el grupo `pages` sin cancelar la que está en curso. Si llegan tres `push` a `main` mientras dura un despliegue, GitHub cancela el del medio. Si ese era el del PR, la tarea se bloquea con un aviso falso. Se arregla a mano.
- **Un 200 puede ser la página anterior.** Solo se mira el código de respuesta, no el contenido.
- **Varias fusiones seguidas:** cada `post-merge` mide su commit, y el CI de un commit no dice nada del siguiente.
- **Un aviso de la aplicación no se puede implementar:** el freno de `preparar-tarea` lo bloquea, también si una persona le pone una etiqueta de rol por error.

## Reconciliación, pausa y reintento (Tarea 18, 2026-12-06)

**Qué hace.** Cada media hora, con el evento `schedule` del `factory.yml` de cada proyecto, el trabajo `reconciliar` del despachador recorre los issues abiertos que tienen alguna etiqueta `factory:*`:

- **Dos estados:** deja solo `factory:bloqueada`, como hace la guardia.
- **`factory:en-pausa`:** si la factory puede trabajar (activa y en su horario), lo devuelve al estado del que venía, según la última transición de la aplicación. Si no se sabe cuál era, lo bloquea.
- **Un estado que avanza solo** (`lista`, `plan-aprobado`, `implementar`, `en-revision`, `cambios-pedidos`, `fusionada`) **sin actividad durante más de 6 h:**
  - la primera vez lo reintenta, con un comentario que lleva el marcador `<!-- factory:reintento estado=X -->`;
  - si ya se reintentó, lo bloquea.
  - Si el estado gasta cupo y la factory no puede trabajar, espera.
- **`factory:en-curso`:** libera la tarea que toca o, si todas están hechas, completa la especificación. Solo con la factory activa y en su horario.
- **Las cabezas de los PR abiertos de la factory** pasan a `reconciliar-puerta`, que vuelve a evaluar la puerta en cada una.

Es determinista: no lleva agente. Solo gasta cupo el rol que arranca al cambiar la etiqueta, y como mucho hay un arranque por vuelta:
- reanudar o reintentar un rol con agente o `plan-aprobado`, que libera el implementador de la primera tarea;
- liberar una tarea;
- o, con la factory en marcha, verificar, que si `main` está sana libera la siguiente.

Si al ir a escribir el issue cambió, no lo toca y el arranque queda para otro. Hace también como mucho una verificación por vuelta, al final: puede tardar 15 minutos, y lo demás se decidiría con datos viejos.

**Decisiones de la persona operadora (2026-12-05):**

1. **`factory:fusionada` parada.** La reconciliación no cambia la etiqueta: el verificador lo lanza el cierre del PR. Busca el último PR fusionado de la rama `factory/tarea-N` y vuelve a lanzar el verificador en su propio trabajo (`comprobarFusion` + `verificarFusion`).
   - Eso es el único reintento: si ya se reintentó, bloquea.
   - Si no encuentra el PR, o el verificador no lo acepta (no lo abrió la aplicación, no fue a `main`…), bloquea diciendo por qué.
2. **Con la factory apagada o fuera de horario, la guardia pausa.** En lugar de esperar sin tocar nada, pasa el issue a `factory:en-pausa` con una transición de origen `sistema` y el motivo («la factory está apagada» o «fuera de horario»). La reconciliación lo reanuda cuando se puede. Si no, la tarea habría esperado 6 h a que la reconciliación la viera parada.
3. **Pendientes de las Tareas 16 y 17 que entran:**
   - una tarea en `factory:esperando-aprobacion` con su PR fusionado hace más de 6 h se verifica, como en la decisión 1;
   - la puerta se vuelve a evaluar en cada PR abierto de la factory;
   - las especificaciones en curso liberan su tarea o se completan;
   - los textos que pedían «vuelve a poner la etiqueta» o «ponle» piden ahora «deja X como su única etiqueta de estado».

   **Quedan fuera:** que una tarea bloqueada pare la cola de su especificación, y `duracionSeg` 0 (Tarea 19).
4. **Qué reintentos cuentan:** los de su estado actual desde la última transición de la aplicación que no entra ni sale de la pausa. Por la pausa pasan los propios reintentos y las pausas por cupo, así que no cuentan como entrar. Si una persona desbloquea el issue a mano, tiene otro reintento.

**Decisiones tras la primera revisión (2026-12-06):**

5. **Pausas sin fin.** Un rol que se pausa por cupo, se reanuda y vuelve a pausarse daría vueltas para siempre. La reconciliación cuenta las pausas desde que el issue entró en su estado, sin contar las de la guardia (factory apagada o fuera de horario) ni las de los reintentos. A la tercera lo bloquea, diciendo que puede que se cancele, que no haya cupo o que algo lo confunda con un límite.
6. **Quién puso la etiqueta.** La guardia ignora una etiqueta que pone alguien sin escritura. Al reintentar, la etiqueta la pone la aplicación, y la guardia la aceptaría. Por eso, antes de reintentar (también antes de volver a verificar), mira en los eventos del issue quién la puso por última vez. Si no fue la aplicación ni alguien con escritura, o no se sabe, lo bloquea diciendo por qué.
7. **La cola de la factory.** Cada cambio de etiqueta lanza una ejecución, y los roles con agente comparten una cola. Antes de escribir nada, si la factory puede trabajar, la reconciliación mira con `actions: read` si hay ejecuciones de `factory.yml` en cola o en curso, sin contar la suya. Si las hay, no arranca nada en esa vuelta. Lo que no arranca un rol (bloquear, por ejemplo) sigue.

**Precisiones al plan:**

- **Cómo se reintenta.** Poner la misma etiqueta otra vez no lanza ningún evento. Por eso el reintento pasa por la pausa, `X` → `factory:en-pausa` → `X`, con dos cambios de etiquetas.
  - El comentario de reintento va antes: si algo falla después, el reintento ya cuenta y la vez siguiente se bloquea en lugar de repetir sin fin.
  - Si muere a mitad, queda en pausa con su transición, y la vuelta siguiente lo reanuda.
- **«Sin actividad»** es el `updated_at` del issue. Lo mueven también los comentarios de una persona.
- **Lo listado se relee** antes de escribir. Si cambió su estado, o su `updated_at` (alguien comentó o lo tocó), no se toca.
- **`esperando-aprobacion` con el PR fusionado** solo se verifica si el PR se fusionó después de que el issue entrase en ese estado: un PR de una vuelta anterior no cuenta.
- **Si la verificación de la reconciliación falla,** el comentario no pide relanzar la ejecución: el reintento ya cuenta, y la próxima vez que la vea parada la bloqueará y dirá cómo seguir. La salida `registrar` se escribe antes de verificar, por si el trabajo se corta por tiempo.
- **Un fallo en un issue no para a los demás.** Se cuenta, y el trabajo termina mal al final para que se vea.
- **Paso 6:** el planificador, el implementador y el revisor ya trataban `en-pausa` igual, con el motivo «cupo agotado» y sin publicar nada más. Ahora hay un test que lo comprueba, y otro de que lo que pausan se reanuda en su estado.
- **`reconciliar-puerta`:**
  - es una matriz de las cabezas, con `fail-fast: false`, que comparte con la puerta de los eventos el grupo de concurrencia por commit;
  - como son varias a la vez y el artefacto `resumen` es de uno solo, cada una registra lo suyo en el mismo trabajo;
  - el registro usa un segundo token, que solo escribe contenido y se pide después de la puerta.
- **Verificador:** su manera de seguir la cola (liberar, bloquear la especificación atascada o completarla) es ahora `seguirColaDe`, compartida con la reconciliación. El arreglo de la Tarea 17 va en su propio commit, `898341a`.
- **Sin cambiar:** `ANULACION_PLAN` («pon la etiqueta `factory:lista`») es el texto de un marcador; cambiarlo dejaría de reconocer las anulaciones antiguas. `renderizarComentarioPlan`, `renderizarIndiceTareas` y `scripts/lib/puerta.ts` tampoco cambian, y `FACTORY_APROBACION_DELEGADA` sigue sin activar.

**Permisos.**

- **Token de `reconciliar`:** `issues: write`, más `actions`, `contents`, `metadata` y `pull-requests` en lectura. Necesita lo mismo que `post-merge`, porque puede verificar. `actions: read` sirve además para mirar la cola de la factory.
- **`reconciliar-puerta`:** el token de la puerta y, solo para registrar, uno con `contents: write`.

Como en las tareas anteriores, **no se puede demostrar que los de lectura sean los mínimos**: en un repositorio público todas esas lecturas funcionan sin ellos.

**Tests, mutaciones y revisión.**

- 3119 tests pasan y `tsc` no da errores.
- **Mutaciones,** en una copia con un control sin mutar por grupo. Primera tanda: 87 de 89 mueren. Tras la revisión, sobre el código nuevo: 32 de 32 mueren. Dos de esas, la verificación doble y el arranque de `plan-aprobado` con la factory parada, sobrevivían hasta que se añadieron sus tests. En los arreglos de la segunda revisión mueren todas. Sobreviven dos equivalentes:
  - `fecha-invalida-cero`: tratar una fecha ilegible como 0 en lugar de −∞ da el mismo orden con fechas reales;
  - `pausa-no-comprueba`: quitar la comprobación de que la pausa llegó, porque `pasarA` ya devuelve el estado final y el paso siguiente no se da.
- **Revisión en contexto nuevo y solo lectura, tres pasadas.**
  - La primera pidió:
    - contar las pausas;
    - mirar quién puso la etiqueta;
    - mirar la cola;
    - releer `updated_at`;
    - verificar al final;
    - ver con qué PR se entró en `esperando-aprobacion`;
    - y otros arreglos menores.
  - La segunda encontró que `reconciliar-puerta` perdía registros: la clave del índice era ejecución + rol, y en la matriz todos comparten ejecución y rol. Ahora la clave lleva el issue, como ya lo llevaba la ruta del archivo. Encontró también que liberar una tarea que fallaba a mitad no gastaba el arranque.
  - La tercera revisó esos dos arreglos.

**Verificación manual en `proyecto-prueba` (2026-12-07 y 08).**

- **CI de la factory.** El de `269b551` falló en `plantilla`: el análisis OSV marcó `minimatch` 11.0.9 por [GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w), publicado ese día. Se subió a 11.0.10 en el lockfile de la plantilla, en su propio commit (`34875e5`), y el CI pasó.
- **El mismo aviso en `proyecto-prueba`.** Su lockfile tenía la misma versión, así que `estatico` fallaba en todos sus PR, también en el del despachador. Decisión de la persona operadora: un PR aparte con ventana de `enforce_admins`.
  - El [PR #19](https://github.com/jordin-garcia/proyecto-prueba/pull/19) solo cambia `package-lock.json`. Se fusionó en `e021260` dentro de la ventana, que abrió y cerró la persona operadora con tres comandos. Después, `enforce_admins` estaba otra vez en `true`.
- **Despachador `34875e5`.** `actualizar-despachador` abrió el [PR #18](https://github.com/jordin-garcia/proyecto-prueba/pull/18). La persona operadora lo aprobó y se fusionó **sin `--admin`** (`3c6233d`).
- **`pull_request_target` bloqueado.** Su cierre acabó en `startup_failure`: desde el 2026-12-02, GitHub lo bloquea por defecto en los repositorios públicos. Se resolvió en la Tarea 18b, más abajo. Mientras tanto, la puerta llegaba por `workflow_run` y `pull_request_review`, pero `post-merge` no corría.
- **Paso 7, con la factory apagada:**
  - `FACTORY_ACTIVA=false` a las 17:47:41 UTC.
  - Al poner `factory:implementar` en el [issue #20](https://github.com/jordin-garcia/proyecto-prueba/issues/20), solo corrió la guardia ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/47883171076)). Pasó el issue a `factory:en-pausa` con «Origen: sistema. Motivo: la factory está apagada».
  - La etiqueta `factory:en-pausa` volvió a lanzar solo la guardia ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/47883249645)). No corrió ningún agente.
- **Paso 7, al encenderla:**
  - `FACTORY_ACTIVA=true` a las 18:22:40 UTC.
  - **El `schedule` no llegó.** El último run programado fue a las 16:05 UTC, y en las 12 horas siguientes no llegó ninguno. Antes llegaban cada 5 a 11 horas.
  - Por eso la reanudación se verificó con `encender` (Tarea 18c), una vez su `factory.yml` llegó al proyecto con el [PR #22](https://github.com/jordin-garcia/proyecto-prueba/pull/22). Lanzó `factory.yml` por `workflow_dispatch` ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/47982691558)). Solo corrió `reconciliar`, que registró `#20: reanudar (la factory puede volver a ejecutar)`.
  - #20 pasó de `factory:en-pausa` a `factory:implementar` con «Origen: sistema. Motivo: se reanuda: la factory puede volver a ejecutar». Esa etiqueta lanzó el implementador ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/47982740037)), que gasta cupo.
  - Antes de lanzarla no había ningún run en cola ni en curso. La comprobación de la cola no aplazó la reanudación: no confundió el run de la propia reconciliación con otro.

**Lo que se verificó solo en parte o de otra forma:**

- **La reanudación se verificó por `workflow_dispatch`, no por `schedule`.** El trabajo y el código son los mismos; solo cambia el evento que los lanza. Que el `schedule` lance `reconciliar` con el despachador de la Tarea 18 no se ha visto en vivo: los runs programados de antes eran de despachadores sin ese trabajo.
- **No se probaron en vivo:**
  - el reintento tras 6 horas parado y el bloqueo al segundo;
  - el tope de tres pausas;
  - el bloqueo por una etiqueta puesta sin permiso de escritura;
  - volver a verificar un PR fusionado;
  - `reconciliar-puerta` y su registro en matriz;
  - liberar o completar una especificación;
  - el aplazamiento por la cola.

  Lo cubren los tests y las mutaciones.
- **El aviso de Octokit.** Al lanzar el flujo, Octokit avisó de que el endpoint de `dispatches` que usa tiene la retirada prevista para el 10 de marzo de 2028. No afecta ahora.

**Riesgos que se aceptan:**

- **Dos verificaciones a la vez del mismo PR.** El grupo de concurrencia de `post-merge` es por PR y el de la reconciliación por repositorio. Pasa si alguien relanza un `post-merge` fallido justo cuando la reconciliación lo vuelve a verificar. Con la factory parada no se mira la cola. Es poco probable; lo peor es un aviso de incidencia repetido.
- **`listarIssues` lee también los cerrados** (`state: all`), porque así lo necesitan otros roles. Se filtran después: cuesta más peticiones en proyectos grandes.
- **La cuenta de arranques vive en el envoltorio** (`reconciliar-io.ts`), no en una función pura. Está cubierta por tests y mutaciones del envoltorio.
- **`esperando-aprobacion` puede tener dos reintentos.** Volver a verificar pasa la tarea a `fusionada`, y esa entrada pone a cero la cuenta. Si el verificador falla después, `fusionada` tiene otro reintento antes de bloquearse. Tiene límite.
- **`reconciliar-puerta` puede arrancar un rol fuera del arranque de la vuelta.** Pasa si recupera una petición de cambios perdida: pasa la tarea a `cambios-pedidos`, y eso lanza el implementador sin mirar la cola. Solo pasa cuando se perdió un evento.
- **Completar o bloquear una especificación atascada espera** a que la factory pueda trabajar y quede arranque, aunque eso no arranca nada. Solo es un retraso.
- **Un conflicto de etiquetas se bloquea sin mirar quién lo provocó.** Alguien con `triage` puede añadir otro estado y dejar la tarea bloqueada. Solo la para; la retoma una persona.
- **«Sin actividad» cuenta cualquier actividad,** también los comentarios de una persona: alguien que comenta cada pocas horas retrasa el reintento.
- **No se sabe si `registrar=true` sobrevive a un corte por tiempo.** Se escribe antes de verificar. Si GitHub no lee `GITHUB_OUTPUT` de un paso cortado, ese resumen no se registra.
- **Muchos registros a la vez:** `registrar.ts` reintenta 5 veces. Con muchos PR en la matriz puede no bastar. Falla el trabajo, no el estado de la factory.
- **Sin cambiar:**
  - `ANULACION_PLAN` sigue diciendo «pon la etiqueta»;
  - el texto de la especificación atascada sigue diciendo «no es de esta especificación».

## `pull_request` en lugar de `pull_request_target` (Tarea 18b, 2026-12-07)

**Qué pasó.** Desde el 2026-12-02, GitHub bloquea por defecto `pull_request_target` en los repositorios públicos. En `proyecto-prueba`, cada uno de esos eventos acaba en `startup_failure` sin trabajos. Así se perdían la puerta en `opened`, `synchronize` y `edited`, y todo `post-merge`. Las opciones, lo que cubría cada evento y la comprobación de seguridad están en [pull-request-target.md](pull-request-target.md).

**Decisión de la persona operadora (2026-12-07):** la opción (b), con la puerta ampliada. Sin política de Actions y sin ventana de `enforce_admins`.

**Qué cambia:**

- La plantilla escucha `pull_request` con los mismos tipos, y los `if` de `puerta` y `post-merge` lo esperan a él.
- La puerta admite en un PR `factory/despachador-*` un `factory.yml` que sea **la plantilla de su propia versión de la factory**. Se renderiza con el `owner/repo` del `uses` de `main` y el commit del nombre de la rama, y tiene que coincidir byte a byte. Sigue admitiendo el `factory.yml` de `main` con solo el commit cambiado.
- `actualizar-despachador` escribe esa plantilla, leída de la factory en el commit que fija y con el token de administración. Esto **cambia la decisión 1 de la Tarea 16**, que solo admitía el commit, y **quita el riesgo aceptado** de que los eventos nuevos no llegaran solos a los proyectos.
  - Si un proyecto ya usa ese commit pero no tiene la plantilla, también abre el PR.
  - Reescribe cualquier cambio a mano en el `factory.yml` del proyecto: se ve en el diff del PR, que revisa una persona.

**Supuestos (sin verificar en vivo):**

- Para un PR de una rama del mismo repositorio, `pull_request` recibe los secretos y el token con los permisos que declara el flujo. En un fork, no recibe ninguno. Así lo dicen las docs de GitHub, y el `ci` de `proyecto-prueba` corre con `pull_request`.
- `closed` con `merged` llega por `pull_request`, desde la fusión de prueba del PR. Un PR de tarea abierto antes del cambio tiene que ponerse al día con `main` antes de fusionarse, porque la protección es `strict`, así que su fusión de prueba ya lleva el `factory.yml` nuevo. No se ha comprobado.
- Un PR de Dependabot llama al despachador sin secretos. Puede acabar en un run fallido, pero no recibe nada.

**Riesgos que se aceptan:**

- **El `factory.yml` se lee de la fusión de prueba del PR**, no de `main`. Un PR que lo cambie corre su propia versión con los secretos. Eso no amplía lo que ya podía hacer cada cual:
  - Un agente no publica `.github/**`.
  - Quien tiene escritura ya tiene los secretos, porque son del repositorio y los recibe cualquier flujo de `push`.
  - Un fork no recibe secretos.
- **El despachador de `main` y el nuevo se contradicen en el PR del despachador si cambió la plantilla.**
  - `pull_request` y `pull_request_review` corren el nuevo, que lo admite.
  - `workflow_run`, `status` y `reconciliar-puerta` corren el de `main`, que no reconoce la plantilla nueva y publica `failure` («ni es la plantilla de esta versión de la factory»).
  - Gana el último en publicar: si el de `main` corre después de aprobar, hay que volver a aprobar.
  - Los dos comparten el grupo de concurrencia del commit. Una ejecución que espera puede cancelarse si llega otra, y entonces también hay que volver a aprobar.
  - Falla cerrado. Que el de `main` no publicara nada en ese caso lo evitaría, pero dejaría la decisión solo en manos del commit nuevo. Queda para decidir.
- **El commit nuevo se juzga a sí mismo.** La puerta no comprueba que el commit de la rama esté en `main` de la factory: solo lo comprueba `actualizar-despachador`. Abrir uno a mano exige que el PR lo abra la aplicación, y su clave es un secreto del repositorio que ya tiene quien tiene escritura.
- **`pull_request` no corre si el PR tiene conflictos.** Uno con conflictos no se puede fusionar, y la subida que los resuelve lanza la puerta. Lo único que se pierde es tapar `ANTERIOR` en esa subida.
- **La puerta lee la plantilla que dice el `.factory/config.json` del proyecto.** Cuando se escribió esto solo existía `web-estatica`; desde el 2026-12-25 está también `web-servidor`. Si no la puede leer, lo dice en el registro y solo admite el cambio de commit.

**Tests, mutaciones y revisión.** Una revisión con contexto limpio, en solo lectura, no encontró ninguna forma de aprobar lo que no se debe. Señaló cuatro cosas, ya resueltas:

- unas comillas en el `uses` de `main` dejaban un YAML roto que se habría admitido: ahora el `owner/repo` solo admite los caracteres de un nombre;
- el mensaje de rechazo no explicaba la contradicción entre despachadores;
- un fallo al leer la plantilla pasaba en silencio;
- faltaba documentación.

Los demás hallazgos están en los riesgos y supuestos de arriba.

3162 tests en Windows. Las mutaciones se hicieron sobre una copia, con un control sin mutar que pasa: de 19 sobre la regla nueva, `actualizar-despachador` y el envoltorio de la puerta, murieron 18. La que sobrevive quita `validarSha` de `plantillaFactoryYml`, y es equivalente: `actualizarShaDespachador` lo valida justo después. Los arreglos de la revisión no han tenido otra pasada.

No quedan restos en GitHub. La copia local de las mutaciones se borra al acabar.

**Verificación en vivo (2026-12-07 y 08).** `actualizar-despachador` con `5fcd591` abrió el [PR #21](https://github.com/jordin-garcia/proyecto-prueba/pull/21) en `proyecto-prueba`.

- El despachador nuevo, por `pull_request`, admitió la plantilla y dejó el PR esperando a una persona ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/47940860565)).
- El de `main`, por `workflow_run`, lo dejó en `failure` ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/47941263913)), como se esperaba.
- La aprobación de la persona operadora corrió el nuevo por `pull_request_review` y lo pasó a `success` ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/47959815576)).
- Se fusionó **sin ventana de `enforce_admins`** (`c282da6`).

Así quedan verificados en vivo `pull_request` en un PR de la misma rama, que `pull_request_review` sigue funcionando y la regla nueva de la puerta. El [PR #22](https://github.com/jordin-garcia/proyecto-prueba/pull/22), de la Tarea 18c, repitió lo mismo.

El `post-merge` de un PR de tarea por `pull_request` se verificó con el [PR #23](https://github.com/jordin-garcia/proyecto-prueba/pull/23) del issue #20. Lo fusionó la fusión automática al aprobarlo la persona operadora (`1c5b751`). El cierre corrió por `pull_request` ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/47992831591)): `post-merge` pasó la #20 a `factory:hecha` y la cerró, y `registrar` dejó su entrada.

Siguen sin verificar:

- El caso de Dependabot.
- Que `synchronize` por `pull_request` lance la puerta en un PR de tarea. El PR #23 tuvo un solo commit (`b6b5cdb`) y no hubo ningún `synchronize`. Con `pull_request_target` sí se vio, en el Step 7 de la Tarea 16 (PR #5).

Verificado después, en la Tarea 20: al poner al día el [PR #37](https://github.com/jordin-garcia/proyecto-prueba/pull/37), el `synchronize` lanzó la puerta por `pull_request` ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49062496657), [pruebas-fase-2.md](pruebas-fase-2.md#cierre-de-la-35)).

## Reconciliar al encender la factory (Tarea 18c, 2026-12-07)

**Qué pasaba.** GitHub no emite ningún evento al cambiar una variable. Al volver a poner `FACTORY_ACTIVA` en `true`, lo que se pausó esperaba a la siguiente reconciliación, que solo corría por el `schedule`. En `proyecto-prueba` llega con 5 a 11 horas de retraso.

**Qué cambia:**

- La plantilla escucha `workflow_dispatch`, sin entradas. Llega a los proyectos con `actualizar-despachador`, que ya escribe la plantilla entera.
- Con `workflow_dispatch`, el despachador solo corre `reconciliar` y, si hay PR abiertos de la factory, `reconciliar-puerta`. Ningún otro trabajo lo acepta: la guardia espera `issues`; la puerta, eventos de PR, `workflow_run` o `status`; y `post-merge`, el cierre de un PR. `registrar` corre si la reconciliación tiene algo que registrar, como con el `schedule`.
- `scripts/cli/encender.ts --proyecto <nombre>` pone `FACTORY_ACTIVA=true` en el proyecto, mira que su `factory.yml` esté activo y lo lanza en `main`.
  - Si no puede poner la variable, no lanza nada y acaba mal.
  - Si el flujo está desactivado, no lo lanza, dice cómo activarlo y acaba mal. En un repositorio público, GitHub desactiva un flujo con `schedule` tras 60 días sin actividad, y entonces no corre con ningún evento: tampoco a la hora programada. Puede pasar justo con la factory apagada mucho tiempo. `encender` no lo activa solo: alguien pudo desactivarlo a mano.
  - Si no puede lanzarlo por otra causa, dice por qué, con el mensaje de GitHub, avisa de que la reconciliación llegará con la hora programada y acaba bien: la factory ya está encendida.
- **Una reconciliación reanuda como mucho una tarea**, y ninguna si hay otro run de `factory.yml` en cola o en curso (lo decidió la Tarea 18, para no agotar el cupo). Si al apagar quedaron varias en pausa, `encender` solo adelanta la primera: las demás esperan a la hora programada o a otro `encender` cuando acabe ese run. `encender` lo dice al acabar.
- `scripts/cli/apagar.ts --proyecto <nombre>` pone `FACTORY_ACTIVA=false`. Lo que ya está en curso no se cancela.
- Los dos solo tocan un proyecto de `proyectos.json`, por su nombre o su repositorio. Si la variable no existe, la crean.

**Decisión: qué token usan.** El de la persona operadora, en su máquina: `GH_TOKEN` si está y, si no, el de su sesión de `gh` (`gh auth token`). Nunca se imprime. Motivos:

- Hacen falta Variables y Actions en escritura en el proyecto.
- El token de administración no sale del repositorio de la factory, y no tiene Actions. Usarlo exigiría un flujo en la factory y ampliar el PAT, y eso es crear o rotar una credencial.
- La aplicación no tiene Variables ni Actions en escritura, a propósito. Su clave es un secreto de cada proyecto: con esos permisos, quien la tuviera podría encender la factory o lanzar flujos.
- Es quien ya cambiaba la variable a mano con `gh variable set`. No añade ninguna credencial.
- Con la sesión de `gh` o un token clásico basta el alcance `repo`. Con un PAT de grano fino: Variables y Actions en escritura sobre el proyecto. Sin acceso al repositorio, GitHub responde 404, y `encender` lo dice.
- Queda en el inventario de [identidades.md](identidades.md).

**Supuestos (sin verificar en vivo):**

- Con `return_run_details: true`, lanzar un flujo devuelve 200 con `html_url`. Desde la versión 2026-03-10 de la API siempre es así. Si devolviera 204, `encender` da la URL del flujo.
- El run lanzado lee `FACTORY_ACTIVA` ya en `true`: la variable se pone antes, y `vars` se lee al empezar el run. No se ha medido si GitHub tarda en propagarla.
- Hasta fusionar el PR del despachador, el `factory.yml` de `main` no escucha `workflow_dispatch`. `encender` recibe un 422, lo dice y acaba bien.
- Fuera de `FACTORY_HORARIO`, la reconciliación corre pero no reanuda nada, igual que con el `schedule`.

**Riesgos que se aceptan:**

- Quien tiene escritura en el proyecto puede lanzar `factory.yml` a mano y forzar una reconciliación. No amplía lo que ya podía hacer: cambiar etiquetas relanza los roles, y ya tiene los secretos. La reconciliación es determinista, comparte grupo de concurrencia con la del `schedule` y arranca como mucho un rol por vuelta.
- `encender` lanza la reconciliación aunque la factory ya estuviera encendida. Es lo mismo que una vuelta del `schedule`.
- **`encender` puede tumbar la aprobación de un PR del despachador.** Es el riesgo de la Tarea 18b: si cambió la plantilla, el `reconciliar-puerta` del despachador de `main` deja ese PR en `failure`, y hay que volver a aprobarlo. Antes solo lo provocaba el `schedule`; ahora también `encender`.
- No se prueba que, sin `GH_TOKEN`, se use la sesión de `gh`: haría falta un `gh` falso, y en Windows `execFileSync` no ejecuta un `.cmd`. Sí se prueba que sin las dos no toca nada.

**Tests, mutaciones y revisión.** Una revisión con contexto limpio, en solo lectura, no encontró nada grave. Señaló:

- que un `factory.yml` desactivado por inactividad hacía que `encender` diera un diagnóstico equivocado y prometiera una hora programada que no llegaría: ahora mira el estado del flujo antes de lanzarlo;
- que una reconciliación solo reanuda una tarea, y las docs no lo decían;
- que un token sin acceso al repositorio recibe 404 y el mensaje no apuntaba a los permisos;
- frases inexactas en las docs y en dos comentarios, y que faltaba la credencial en `identidades.md`.

Quedan como riesgo aceptado la aprobación tumbada de un PR del despachador y el camino de `gh auth token` sin test.

3209 tests en Windows. Las mutaciones se hicieron sobre una copia, con un control sin mutar que pasa: murieron las 42, sobre `interruptor.ts`, `interruptor-io.ts`, los `if` del despachador y la plantilla. Los arreglos de la revisión no han tenido otra pasada.

La copia local de las mutaciones se borra al acabar.

**Verificación en vivo (2026-12-08).** El [PR #22](https://github.com/jordin-garcia/proyecto-prueba/pull/22) llevó `workflow_dispatch` a `proyecto-prueba` igual que el #21: lo aprobó la persona operadora y se fusionó sin ventana (`0d2b0b3`). Después, `encender --proyecto proyecto-prueba`, sin `GH_TOKEN` y con la sesión de `gh` de la persona operadora, el camino que no tiene test:

- puso `FACTORY_ACTIVA=true`, que ya lo estaba;
- recibió la URL del run, así que con `return_run_details` la API sí devuelve `html_url`;
- el run ([47982691558](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/47982691558)) solo corrió `reconciliar`, que reanudó el issue #20. Así se cerró el Paso 7 de la Tarea 18.

Octokit avisó de que ese endpoint de `dispatches` tiene la retirada prevista para el 10 de marzo de 2028.

No se probaron en vivo:
- el 422 antes de fusionar el PR del despachador;
- `apagar`;
- el flujo desactivado;
- el camino con `GH_TOKEN`.

## Métricas y criterio de aprobación delegada (Tarea 19, 2026-12-10)

`scripts/lib/metricas.ts` calcula las métricas del proyecto y si se cumple el criterio de la sección 6.4 de la spec, sobre el índice de la rama de datos. `registrar.ts` escribe el resultado en `ejecuciones/metricas.json`, en el mismo commit que la entrada nueva. Solo se calcula: no activa nada, y `FACTORY_APROBACION_DELEGADA` sigue en `false`.

**El plan frente al código.** Los nombres del plan coinciden con lo que se registra hoy:

- La puerta registra `rol: 'puerta'` con `datos: { riesgo, via, cambiosPedidosPor }`.
- El verificador registra `rol: 'verificador'` con `datos: { sana, motivos }`, y deja `estadoResultante` en `factory:hecha` o `factory:bloqueada`.
- El revisor registra `datos: { veredicto, ronda, revisorExterno }`, que las métricas no usan.

El índice real de `proyecto-prueba` tenía 23 entradas, y la puerta escribe varias por tarea: la #9 tenía seis.

**Decisiones de la persona operadora.** El plan no las fijaba:

- **Tarea terminada:** tiene una entrada del verificador con `sana` en `true` o `false`, es decir, se fusionó y alguien miró main. Una tarea que una persona da por hecha sin verificar registra `sana: null` y no cuenta: no hay dato de si hubo problemas tras el merge.
- **Riesgo:** una tarea es de riesgo bajo solo si todas sus entradas de la puerta dicen `bajo`. Si alguna vez se vio de riesgo alto, no cuenta. Sin entradas de la puerta tampoco cuenta.
- **Rondas:** son las veces que el implementador terminó (`resultado: 'termino'`). Una tarea limpia da 1, y cada petición de cambios suma 1, sea del revisor o de una persona.
- **Dónde se escribe:** en el commit de `registrar.ts`, no en un paso aparte. No hay un segundo push que pueda chocar con otro, y el YAML y los permisos no cambian. `scripts/cli/metricas.ts` solo escribe el archivo.

**Decisiones del implementador:**

- Solo cuentan las entradas con `tipo: 'tarea'`. Las pausas por cupo cuentan todas las ejecuciones, también las de especificación.
- `tareasHechas` y `tareasBloqueadas` miran el último estado que registró la factory, el de la última entrada de la tarea en el índice.
- El costo y los turnos se suman por tarea, con el costo desconocido como cero, y se promedian sobre las tareas hechas. El costo se redondea a 4 decimales y las demás medias a 2.
- Una tarea cuenta como aprobada sin cambios si la última entrada de la puerta tiene `via: 'humana'` y ninguna tiene `cambiosPedidosPor` distinto de `null`. Basta con mirar la última, porque la puerta solo registra una entrada sin vía cuando alguien pidió cambios. Que esté hecha no se exige: una tarea con problemas tras el merge ya impide cumplir el criterio.
- El porcentaje se redondea hacia abajo a un decimal, para no mostrar un 90 que no llega. `cumple` compara con enteros.
- `metricas.json` lleva `{ metricas, criterio }`. `criterio` incluye los umbrales (`minimoTareas`, `minimoPorcentaje`) y no lleva fecha: la da el commit.

**El cupo (añadido el 2026-12-29).** `metricas.cupo` da la media y el máximo de cada ventana sobre todas las ejecuciones que la midieron, como pedía la respuesta 2 de la persona operadora. No es la forma prevista en [Tarea 19](#respuestas-de-la-persona-operadora-2026-11-26), que era la última medición y las ejecuciones por rol: la última medición caduca al reiniciarse la ventana y ya está en el índice, y el recuento por rol no se guarda. El panel no lo muestra: solo lee `criterio`.

**Límites que se aceptan:**

- **Los cambios de etiqueta a mano no dejan entrada.** Si el verificador bloquea una tarea y una persona la da por hecha, como sugiere su aviso, las métricas la siguen contando como bloqueada. Su costo, turnos y rondas quedan fuera de las medias. El criterio no cambia: sigue contando el problema.
- **El verificador puede perder `sana`.** Si falla después de decidir (por ejemplo, al cerrar el issue o al liberar la siguiente tarea), `conResumen` registra los datos por defecto, `sana: null`, y al relanzarlo toma el camino de una tarea ya hecha. Esa tarea no cuenta nunca para el criterio. Casi siempre eso lo deja más corto, del lado seguro. El caso contrario es raro y subiría el porcentaje: el verificador ve main rota, una persona da la tarea por hecha mientras tanto y `liberarHecha` falla. Se arreglaría en el verificador, no aquí.
- **`cumple` irá bajando una vez activada la delegación.** Las tareas de riesgo bajo aprobadas por la vía delegada no cuentan como aprobadas por una persona. El criterio sirve para decidir si se activa, no para vigilarla después.
- **«Aprobadas por la persona operadora»** es, en los datos, «aprobadas por una persona de `aprobadoras.txt`». La puerta no guarda quién aprobó.
- **`metricas.json` solo se reescribe al entrar una entrada nueva.** En una rama de datos que ya existe, no aparece hasta la siguiente. Si cambia la fórmula, el archivo seguirá con la anterior hasta entonces.

**Tests, mutaciones y revisión:**

- **Tests:** 36 en `tests/metricas.test.ts`, entre ellos los 7 del plan. Los del plan van con `tipo: 'tarea'` en el ayudante, y algunos con `toEqual` en lugar de `toMatchObject`. En total hay 3247 tests en Windows, y `npm run tipos` pasa.
- **Mutaciones:** se hicieron sobre una copia de `metricas.ts`, en tres grupos con un control sin mutar que pasa. Fueron 39, sobre los umbrales y el criterio, el riesgo, la vía, los cambios, la verificación y las métricas.
  - En la primera pasada sobrevivieron 7. Una quedaba sin probar por un test mal planteado: el de «la última vía» mezclaba dos tareas cuyos efectos se compensaban.
  - Otras tres no tenían un caso que las distinguiera: redondear en lugar de truncar el porcentaje, contar como problema un `sana` que no es `false`, y contar como hecha una tarea que lo fue alguna vez.
  - Las otras tres eran equivalentes con datos reales: la vía de la primera entrada, `!== 'delegada'` en lugar de `=== 'humana'` y `!== 'alto'` en lugar de `=== 'bajo'`. Se añadieron tests de entradas raras (sin vía, con un riesgo desconocido) y la vía se simplificó a la última entrada de la puerta.
  - En la segunda pasada no sobrevivió ninguna. `registrar.ts` y `scripts/cli/metricas.ts` no se mutaron: se verificaron en vivo.
- **Revisión:** una revisión con contexto limpio, en solo lectura, no encontró nada grave. Sus avisos son los límites de arriba. Además, un test no probaba lo que decía su nombre, y se renombró. Los arreglos de la revisión no han tenido otra pasada de mutaciones.

**Verificación en vivo (2026-12-10):**

- El CI de `87c016c` ([run](https://github.com/jordin-garcia/software-factory/actions/runs/48702697233)) pasó `verificar` y `plantilla`.
- `actualizar-despachador` ([run](https://github.com/jordin-garcia/software-factory/actions/runs/48705037428)) abrió el [PR #24](https://github.com/jordin-garcia/proyecto-prueba/pull/24) en `proyecto-prueba`, que solo cambia el commit fijado. Lo aprobó y fusionó la persona operadora, sin ventana (`bc26ee5`).

`encender` no sirve para provocar un `registrar`. La reconciliación solo registra cuando verifica un PR fusionado, y solo en tareas que llevan más de 6 horas paradas. Las formas sin cupo (forzar etiquetas o abrir una tarea a mano) habrían metido datos falsos en el índice. Por eso se abrió una tarea pequeña, el [issue #25](https://github.com/jordin-garcia/proyecto-prueba/issues/25), con `factory:implementar`:

- El implementador ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/48706747928)) gastó 5 turnos, con un costo estimado de 0,06 USD. No cambió nada: `index.html` ya tenía `lang="es"`, y la tarea se había elegido sin comprobarlo. La factory la pasó a `factory:bloqueada` («el agente no cambió nada»), como debe.
- Su `registrar` subió en un solo commit de `factory-datos` (`19529d8`) la entrada, `indice.json` y `metricas.json`.
- `metricas.json` coincide byte a byte con lo que calcula el código local sobre ese mismo índice de 24 entradas:
  - 3 tareas hechas (#9, #10 y #20) y 2 bloqueadas (#6 y #25);
  - 1 ronda, 0,2257 USD y 18,33 turnos por tarea, sin pausas por cupo ni problemas tras el merge;
  - para el criterio, 3 tareas de riesgo bajo, las 3 aprobadas sin cambios (100%), y `cumple: false` porque faltan 17.

No se verificó en vivo:

- la escritura cuando otra ejecución sube antes (el reintento ya existía y no cambia);
- una tarea con cambios pedidos por una persona, de riesgo alto o con problemas tras el merge. Esos casos solo están en los tests.

Los permisos no cambian: el trabajo `registrar` sigue con `contents: write` y nada más.

## Workers y Neon (fase 4, 2026-12-26)

Tarea 1 del [plan de la plantilla con servidor](superpowers/plans/2026-12-25-web-con-servidor.md). Se probó desde GitHub Actions, en el repositorio público y desechable `supuestos-servidor`, con un token de cuenta de Cloudflare de rol `Editor` solo sobre el Worker `supuestos-pruebas` y una clave de Neon limitada a un proyecto. El repositorio ya está borrado: los enlaces a los runs no funcionan.

**Todos los supuestos se cumplen: no hace falta ninguna de las alternativas de la especificación.**

| Supuesto | Resultado |
|---|---|
| El entorno `vista-previa` da los secretos a un PR, también al cerrarlo, y no a otra rama | Sí. El PR los recibió al abrirse y al cerrarse; en la rama `otra`, GitHub rechazó el trabajo ([run](https://github.com/jordin-garcia/supuestos-servidor/actions/runs/51912999827)). El fork no se probó: no hay segunda cuenta |
| `Editor` basta para crear y borrar vistas previas | Sí, con `wrangler preview` y `wrangler preview delete` ([run](https://github.com/jordin-garcia/supuestos-servidor/actions/runs/51913142181)) |
| Cada vista previa recibe su secreto y su variable | Sí, con `--secrets-file` y `--var` |
| `Editor` basta para desplegar y volver atrás | Sí. `versions list --json` trae el mensaje de cada versión, y los secretos se conservan al desplegar sin ellos y al volver atrás |
| Una rama de Neon con cómputo se crea por la API y da su conexión directa | Sí, en menos de 2 segundos |
| `aplicacion` lee y escribe, y no cambia el esquema | Sí: `42501` al crear una tabla, al borrarla y al leer `factory.migraciones` |
| 500 peticiones de 50 filas, 10 a la vez, no agotan la CPU (error 1102) | Ningún 1102 en dos pasadas. En la segunda, 500 de 500 correctas, con mediana de 48 ms y máximo de 166 ms. En la primera, 16 de 500 las contestó la versión anterior del Worker |

Además se probó `aplicarMigraciones` por primera vez en un Postgres real de Neon, con un dueño que no es superusuario:

- Sin el usuario `aplicacion`, falla antes de tocar nada. Con él, aplica las migraciones y repetir no hace nada.
- Con dos despliegues a la vez, uno aplica y el otro falla con «hay otro despliegue aplicando migraciones».

**Lo que no se esperaba:**

- **La versión anterior del Worker sigue contestando un rato.** Después de la primera respuesta de la versión nueva llegaron respuestas de la anterior, mezcladas, hasta 17,7 segundos más tarde. Pasó en unos despliegues sí y en otros no. Solo se midió desde un runner, así que no es un máximo. Una sola respuesta buena de `/salud` no demuestra que la versión nueva esté en todas partes, y durante el relevo conviven dos versiones del código sobre la misma base.
- **`wrangler preview` exige un bloque `previews` en la configuración**, aunque esté vacío. Sin él termina con código 1.
- **`wrangler preview` publica en Cloudflare el mensaje del último commit y la dirección del repositorio**, que lee de git por su cuenta.
- **`versions list` va de la más antigua a la más nueva**, y la versión creada en el panel no tiene mensaje.
- **Borrar una vista previa que no existe** termina con código 1 y `Preview not found. [code: 10025]` en la salida de error.
- **El proyecto nuevo de Neon usa Postgres 18.7**, no 17. `squawk.toml` dice `17.0`; en una prueba pequeña, Squawk dio lo mismo con `18.0`.
- **Las variables del entorno se ven en el registro público de cada run** (identificador de cuenta, subdominio y proyecto de Neon). No son credenciales.

Las cuatro salidas de Wrangler, sin identificadores de cuenta, están en `tests/fixtures/wrangler/`.

## Desplegar y revertir (fase 4, 2026-12-26)

Tarea 6 del [plan de la plantilla con servidor](superpowers/plans/2026-12-25-web-con-servidor.md). Todo se probó en local, sin cuentas ni claves: los scripts enteros con Wrangler y `/salud` de mentira, y Wrangler 4.177.0 de verdad con `deploy --dry-run` y contra una API falsa. **Contra Cloudflare y Neon no se ha probado:** lo hace la tarea 9.

**Decisiones:**

- **Salud:** 30 segundos seguidos de respuestas 200 con el commit nuevo, preguntando cada 5, dentro del límite de 120. Cualquier otra respuesta reinicia la cuenta.
- **Orden:** las versiones se leen antes de migrar. Si Cloudflare no contesta, la base no se toca.
- **Vuelta atrás:** también si Wrangler falla después de activar la versión nueva. Solo se vuelve a versiones que publicó la factory.
- **`revertir` sin versión** elige la que se publicó antes de la activa, con otro commit. Puede ser una que falló al desplegarse, porque sigue en la lista. Si no está sana, vuelve a la que había y termina en rojo.
- **`publicar` y `revertir` tienen 30 minutos de límite,** para no cortar una vuelta atrás. El verificador espera 15: en el peor caso abrirá una incidencia aunque el despliegue siga.

**Lo que no se esperaba:**

- **La raíz del proyecto podía cambiar lo que instala un trabajo con secretos.** La descarga parcial de `actions/checkout` usa por defecto el modo cono, que trae también los archivos de la raíz. Con `"workspaces": [".github/despliegue"]` en el `package.json` de la raíz, `npm ci --ignore-scripts` instala desde el `package-lock.json` de la raíz: un `pg` falso se ejecutaba con las credenciales de producción. Lo encontró y reprodujo la revisión, antes de subir nada. Se evita con `sparse-checkout-cone-mode: false`, y un test con un repositorio hostil lo comprueba.
- **Volver a una versión anterior a un cambio de secreto:** la API contesta con el código 10220 y Wrangler, sin terminal, lo confirma solo. Está leído en su código y visto contra la API falsa. Cada versión conserva el secreto que tenía (visto en la tarea 9): volver atrás después de rotar `BASE_URL` recupera el viejo, `/salud` falla y se vuelve a la versión que había.
- **`versions list` solo da las 10 últimas versiones.** Si la activa no está entre ellas, no hay vuelta atrás automática, y el mensaje lo dice.
- **El trabajo `migraciones` del `ci.yml` de la plantilla tenía el mismo problema de `workspaces`.** No tiene secretos, pero un PR podía cambiar el Squawk que lo revisa. Necesita la descarga completa, así que instala con `npm ci --ignore-scripts --workspaces=false`. Un test lo comprueba con una raíz hostil.

**Resuelto el 2026-12-29:** un `.gitattributes` en la raíz cambiaba cómo se descargan los scripts y las migraciones, aunque él no se descargue, y podía dejar sin funcionar `desplegar` y `revertir`. La descarga de los cuatro flujos con secretos lleva ahora `GIT_ATTR_SOURCE` con el árbol vacío de git, así que ningún atributo del repositorio cuenta. Con un `.gitattributes` hostil se comprobó en local, con las órdenes de git que usa `actions/checkout`. En un runner, con git 2.56.1 y sin `.gitattributes`, la descarga funciona: la vista previa se publica ([run](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52612230302/job/162805330231)) y `desplegar` publica en producción ([run](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52616383030)). `revertir` y la limpieza no se han lanzado con el cambio. Un proyecto ya creado no lo lleva hasta que se copia ([cómo](operacion.md#llevar-a-un-proyecto-los-arreglos-del-despliegue)); el de `prueba-servidor` es el [PR #16](https://github.com/jordin-garcia/prueba-servidor/pull/16).

**Ventanas de `enforce_admins` del 2026-12-29.** El [PR #15](https://github.com/jordin-garcia/prueba-servidor/pull/15) de `prueba-servidor`, el arreglo de los e2e, lo fusionó la persona operadora por la salida de emergencia a las 20:14:53 UTC (`3553977`). No se anotó a qué hora se abrió la ventana: fue después de las 20:11:09, cuando la API aún la daba por cerrada, así que duró menos de 4 minutos. La API confirma que `enforce_admins` volvió a quedar activo. Antes, un agente autorizado por la persona operadora intentó abrirla y el proxy de su sesión lo rechazó con un 403, sin cambiar nada. El [PR #16](https://github.com/jordin-garcia/prueba-servidor/pull/16), el de `.gitattributes`, se fusionó igual (`278ba52`), con una ventana de 6 segundos como mucho (21:20:56–21:21:02 UTC). La API confirma que `enforce_admins` está activo. El [PR #85](https://github.com/jordin-garcia/panel/pull/85) de `panel`, que muestra la versión del modelo de cada agente, lo fusionó la persona operadora a las 23:03:27 UTC (`3481b23`), con una ventana de 6 segundos (23:03:22–23:03:28 UTC). La API confirma que `enforce_admins` volvió a quedar activo.

**Ventana de `enforce_admins` del 2026-12-30.** El [PR #87](https://github.com/jordin-garcia/panel/pull/87) de `panel`, con la referencia de dibujo de los gráficos nuevos y `minimatch` 11.0.31 por el aviso GHSA-p9q2-3w37-w9wr, lo fusionó la persona operadora a las 03:10:28 UTC (`8f0ce6d`). No se anotó a qué hora se abrió la ventana. La API confirma que `enforce_admins` volvió a quedar activo. Antes, un agente autorizado por la persona operadora intentó abrirla y el proxy de su sesión lo rechazó con un 403, sin cambiar nada.

**Segunda ventana de `enforce_admins` del 2026-12-30.** El [PR #116](https://github.com/jordin-garcia/panel/pull/116) de `panel`, que borra la referencia de dibujo al terminar el rediseño (912 líneas, más que el máximo de la factory), lo fusionó la persona operadora a las 06:59:10 UTC (`f65ff34`). No se anotó a qué hora se abrió la ventana ni a cuál se cerró. La API confirma que `enforce_admins` volvió a quedar activo.

## Vista previa por PR (fase 4, 2026-12-27)

Tarea 7 del [plan de la plantilla con servidor](superpowers/plans/2026-12-25-web-con-servidor.md). Se probó en local, sin cuentas ni claves: los scripts enteros con Neon, GitHub y `/salud` de mentira, y `wrangler preview` y `wrangler preview delete` de la versión 4.177.0 contra una API falsa. **Contra Cloudflare y Neon no se ha probado:** lo hace la tarea 9.

**Decisiones:**

- **Una rama nueva en cada ejecución.** Se borra la de antes y se crea otra desde la principal del proyecto de pruebas. Crear y borrar esperan a que Neon termine, hasta 2 minutos.
- **La vista previa solo recibe la conexión del usuario `aplicacion`,** con una clave aleatoria en cada ejecución. La del dueño no sale del script.
- **Al cerrar el PR** se borra primero la vista previa y después la rama. Si falla lo primero, la rama se queda y la limpieza diaria lo vuelve a intentar.
- **La limpieza diaria** comprueba que cada PR sigue cerrado justo antes de borrar lo suyo.
- **El check `vista-previa` corre siempre** y exige que compilar y desplegar hayan ido bien. En el PR de un fork queda en rojo. También falla si no llega la dirección: Playwright probaría la compilación local y saldría verde.

**La API de Neon** se tomó del paquete oficial `@neondatabase/api-client` 2.7.3, porque desde aquí no se llega a su documentación. Quedan sin confirmar:

- si el estado `failed` de una operación es definitivo: se sigue esperando hasta el límite;
- el código HTTP al pasar de 10 ramas: el mensaje lo sugiere como causa posible en los errores 4xx.

**Límites que se aceptan:**

- **La dirección de la vista previa es la misma para todas las ejecuciones de un PR.** Si se relanza a mano una ejecución antigua y después solo los trabajos fallidos de la nueva, las pruebas corren contra el commit antiguo. Se relanza siempre el flujo entero.
- Si un PR se reabre en el instante entre la última comprobación y el borrado, pierde su vista previa. Se arregla relanzando `vista-previa`.
- Si falla la creación de la rama y después también el borrado al cerrar, la vista previa se queda publicada sin base. Hay que relanzar esa limpieza a mano.

## Crear proyectos con servidor (fase 4, 2026-12-27)

Tarea 8 del [plan de la plantilla con servidor](superpowers/plans/2026-12-25-web-con-servidor.md). `crear-proyecto.ts` se probó entero contra un GitHub de mentira, con las dos plantillas. **Contra GitHub, Cloudflare y Neon no se ha probado:** lo hace la tarea 9.

**Decisiones:**

- **Todo lo que se puede rechazar se rechaza antes de tocar GitHub:** plantilla, nombre, descripción y variables. La excepción es relanzar un proyecto sin registrar con otra plantilla: hay que leer antes su `.factory/config.json`.
- **Los entornos se crean antes de subir el código.** Si no, el primer flujo los crearía sin reglas de rama. En uno que ya existe solo se añade lo que falta; de lo que sobra se avisa.
- **`FACTORY_ADMIN_TOKEN` no necesita más permisos.** Crear entornos pide Administration en escritura, que ya tiene. Leerlos pide Actions en lectura, que no tiene, pero según los datos de la documentación de GitHub no hace falta en un repositorio público.
- **`squawk.toml` dice `18.0`.** Squawk 2.77.0 también acepta `99.0`: que lo acepte no demuestra que tenga reglas para la 18.
- **`ci.yml` no se copia** al llevar arreglos a un proyecto: puede tener cambios suyos, y se compara a mano.

**Sin comprobar después de la tarea 9** (lo confirmado está en [pruebas-fase-4.md](pruebas-fase-4.md)):

- los pasos de las consolas de Cloudflare y Neon, que la guía describe por su resultado, y que el editor de SQL de Neon admita el bloque `do`;
- la salida de la guía si Wrangler rechaza el cambio de `BASE_URL` (`versions secret put` y `versions deploy`): solo se ha leído en su código;
- que reiniciar el cómputo de Neon cierre las sesiones abiertas, que es lo que manda la guía si se filtra una contraseña.

**Límite que se acepta:** la contraseña de `aplicacion` queda en el historial del editor de Neon y puede quedar en `pg_stat_statements`. Quien puede verla ahí ya podría cambiarla.

## Restos de los experimentos

Estado tras la limpieza del 2026-11-26:

| Resto | Estado |
|---|---|
| Repo `jordin-garcia/factory-desechable-45559055197`: público, con protección, `PRUEBA_SECRETO`, `PRUEBA_VARIABLE` y la rama `prueba-flujo` | Borrado por la persona operadora |
| Proyecto `users/jordin-garcia/projects/3` "factory-prueba-tablero" | Borrado |
| Issue #4 de `factory-sandbox`, creado por la aplicación | Borrado |
| Secretos (`CLAUDE_CODE_OAUTH_TOKEN`, `FACTORY_ADMIN_TOKEN`, `FACTORY_TABLERO_TOKEN`, `FACTORY_APP_PRIVATE_KEY`) y variables (`FACTORY_APP_ID`, `FACTORY_APP_LOGIN`) de `factory-sandbox` | Borrados. Los experimentos que quedan se hacen en ramas temporales de la factory |
| Runs 45556593829 y 45556596244 de `ci` de `software-factory` (rama `experimento/reutilizable`, ya borrada) | Borrados |
| Repo [`jordin-garcia/factory-sandbox`](https://github.com/jordin-garcia/factory-sandbox): flujos de experimento en `main`, ramas `experimento/paso7-app`, `paso9-admins` y `paso11-copilot`, PR #1 a #3 y los logs de sus runs | Se conserva sin secretos: sus runs y PR son la evidencia enlazada en este documento. Borrarlo rompería esos enlaces |

Tarea 16: no quedan restos en GitHub. Los experimentos de `factory-sandbox` están borrados, salvo su PR #5, que se conserva como evidencia. La rama del PR #14 se borró a mano, y las de los PR #13, #15 y #5 de `proyecto-prueba`, al fusionarse.

Tarea 17: no quedan restos en GitHub. Las ramas de los PR #16 y #11 de `proyecto-prueba` se borraron al fusionarse. Los restos locales (la copia de las mutaciones y el clon temporal de `proyecto-prueba` con el que se resolvió el conflicto del #11) se borran con la confirmación de la persona operadora.

Tareas 18, 18b y 18c: las ramas de los PR #18, #19, #21 y #22 de `proyecto-prueba` se borraron al fusionarse. El [issue #20](https://github.com/jordin-garcia/proyecto-prueba/issues/20) del Paso 7 sigue su curso como tarea normal: su PR lo revisa la persona operadora, y al acabar se cierra. Los restos locales se borran con la confirmación de la persona operadora: las copias de las mutaciones, el worktree del arreglo de la Tarea 17, el clon temporal de `proyecto-prueba` del arreglo de `minimatch` y los worktrees de las sesiones de las Tareas 18b y 18c.

Ya estaban limpios: los artefactos, las ramas `experimento/b2-*`, la rama `experimento/reutilizable` de la factory, la protección y `allow_auto_merge` del sandbox.

Tarea 19: la rama del PR #24 de `proyecto-prueba` se borró al fusionarse. El [issue #25](https://github.com/jordin-garcia/proyecto-prueba/issues/25) quedó bloqueado porque ya estaba cumplido; se cierra con la confirmación de la persona operadora. Su entrada sigue en el índice: es un dato real. La copia de las mutaciones ya se borró, después de quitar su enlace a `node_modules`.

Tarea 20: no quedan restos en GitHub. Los issues #26, #27, #28, #31, #32, #34 y #35 de `proyecto-prueba` están cerrados como hechos y las ramas de sus PR se borraron al fusionarse. No hubo forks ni cuentas de prueba. El detalle está en [pruebas-fase-2.md](pruebas-fase-2.md#restos).

Fase 4, tarea 1: no quedan restos. La persona operadora confirmó el 2026-12-26 que borró el repositorio `supuestos-servidor`, el Worker `supuestos-pruebas`, el proyecto desechable de Neon y sus credenciales.

Fase 4, tareas 9 y 10: no quedan restos. Las cuatro ramas `prueba/*` de `prueba-servidor`, de PR cerrados, ya están borradas; la sesión del agente no podía hacerlo. El repositorio, sus Workers y sus bases se quedan.
