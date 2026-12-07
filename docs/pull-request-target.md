# `pull_request_target` bloqueado por defecto (borrador, 2026-12-07)

Desde el 2026-12-02, GitHub bloquea por defecto `pull_request_target` en los repositorios públicos que no tienen una política de eventos de Actions ([changelog](https://blog.github.com/changelog/2026-12-02-github-actions-will-block-pull-request-target-by-default-in-affected-public-repo/), [docs](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target)). Este documento dice qué deja de funcionar en la factory y qué opciones hay. No se ha cambiado nada en GitHub.

## Qué se ve en `proyecto-prueba`

- Todos los runs de `factory.yml` por `pull_request_target` terminan en `startup_failure`, sin trabajos. El primero es del 2026-12-07 a las 05:01 UTC (`47753253159`). Entre el 2026-12-02 a las 04:47 y esa hora no hubo eventos de PR, así que no se sabe cuándo empezó.
- Siguen corriendo `pull_request` (el `ci`), `push`, `workflow_run` e `issues`. `pull_request_review` también: la aprobación del PR #18 a las 17:40 UTC lanzó el run `47881554540`, que acabó en `success`. Después del 2026-12-02 no ha habido ningún `status`, así que ese no se ha visto funcionar. Las docs solo nombran `pull_request_target` como bloqueado.
- La puerta sigue evaluando por `workflow_run`. En el PR #18 corrió al acabar el CI (`47756507685`) y dejó `factory/clasificador` en `success` y `factory/aprobacion` en pendiente.
- `GET repos/jordin-garcia/proyecto-prueba/actions/policies` responde `200` con `total_count: 0`. La API existe para un repositorio de una cuenta personal, pero no se ha probado a crear una política.
- **El `schedule` no llega cada 30 minutos.** Desde el 2026-11-27 los runs llegan cada 6 a 9 horas: por ejemplo, el 2026-12-06 a las 07:07, 16:31 y 23:07, y el 2026-12-07 a las 04:28 y 16:05. Todos los que llegaron desde el 2026-11-30 a las 10:26 tienen los trabajos saltados, porque `main` sigue en el despachador `7dd2fef`, que es anterior a la Tarea 18.

## 1. Qué trabajos dependen de `pull_request_target`

Solo dos trabajos del despachador lo usan: `puerta` en sus `if` (`despachador.yml:552`) y `post-merge` (`despachador.yml:615`). Ningún otro lo usa: la guardia y los roles con agente salen de `issues`, la reconciliación de `schedule`, y `registrar` solo depende de las salidas de los demás.

| Trabajo y acción | Qué deja de pasar | Quién lo cubre ahora |
|---|---|---|
| `puerta` en `opened` y `reopened` | La primera evaluación del PR, antes de que acabe el CI | `workflow_run` del `ci`, que corre en `pull_request` con `opened`, `synchronize` y `reopened`, al acabar el CI (minutos después). Con la Tarea 18 también la cubre `reconciliar-puerta`. Mientras tanto, el commit no tiene `factory/aprobacion`, así que no se puede fusionar. **Cubierto, con retraso.** |
| `puerta` en `synchronize` | El pendiente inmediato sobre la cabeza nueva y tapar el `success` del commit anterior (`ANTERIOR`) | La cabeza nueva la cubre `workflow_run`, como arriba. `ANTERIOR` no lo cubre nadie, porque `workflow_run` no trae `before`. Queda un hueco pequeño: si la rama vuelve con un force-push a un commit que ya estaba aprobado y `main` no se ha movido, ese `success` sigue valiendo. Era una de las razones de `taparAnterior`. **Cubierto en parte.** |
| `puerta` en `edited` con cambio de base | Volver a evaluar cuando cambia la base | El `ci` no corre en `edited`. Solo lo cubre `reconciliar-puerta`, en el siguiente `schedule`. Mientras tanto no se abre nada: si la base pasa a ser `main`, el commit estaba tapado por `sinPr`, y si deja de serlo, el PR no va a `main`. **Cubierto, con varias horas de retraso.** |
| `post-merge` en `closed` con `merged` | El verificador: pasar la tarea a `factory:fusionada`, esperar al CI y al despliegue, mirar la página, pasar la tarea a `factory:hecha` y liberar la siguiente | La reconciliación (`decidirReconciliacion`, rama `ESPERANDO` con `prFusionado`) verifica la tarea cuando lleva **más de 6 horas** fusionada, y además hay que esperar al siguiente `schedule`, que aquí llega cada 6 a 9 horas: **entre 6 y 15 horas por tarea**. Como las tareas de una especificación van en serie, cada una se retrasa eso. Además gasta su único reintento: si esa verificación se queda parada, la siguiente reconciliación la bloquea. **Cubierto solo como respaldo. No sirve como camino normal.** |

`pull_request_review` (`submitted` y `dismissed`), `workflow_run` y `status` no cambian.

**Efecto sobre la verificación de la Tarea 18 que se está haciendo en otra sesión.** El PR #18 se puede aprobar: la revisión lanza la puerta por `pull_request_review`. Lo que no va a correr es el `post-merge` de un PR de tarea al fusionarse. Si el Step 7 cuenta con él, la verificación de la tarea solo llegará por la reconciliación, horas después, y gastando su reintento.

## 2. ¿Es seguro permitir `pull_request_target` con una política?

**Sí, con el despachador de hoy.** Lo que pide GitHub es que el flujo no haga checkout, build ni ejecución del código del PR con secretos o con un token privilegiado. Se cumple:

- `factory.yml` no clona nada. Su `if` deja fuera los PR y los `workflow_run` que vienen de un fork, y su `GITHUB_TOKEN` solo lee.
- `puerta` y `post-merge` solo clonan la factory (`jordin-garcia/software-factory` en `inputs.version_factory`, con `persist-credentials: false`), y en `npm ci` se instalan las dependencias de la factory, no las del producto. Leen el PR por la API, y la configuración siempre de `refs/heads/main`. Del PR solo leen el `factory.yml` de la rama, como dato, para compararlo con el de `main` (`esActualizacion`).
- Los únicos `uses:` son de acciones fijadas por hash. Lo que viene del evento solo llega a los pasos `run:` por `env:` (`SHA`, `ANTERIOR`, `PR`), nunca escrito dentro del script. `puerta.ts` comprueba además que el SHA tiene 40 caracteres hexadecimales.
- `tests/despachador.test.ts:622` ya comprueba que ningún trabajo de PR clona la rama.

El riesgo está en el futuro: con la política puesta, si un cambio del despachador añade un checkout del PR en esos trabajos, vuelve el problema de los «pwn requests». El test de la línea 622 lo vigila.

## 3. Opciones

### (a) Una política de repositorio, limitada a `factory.yml`

Una política con una regla `restrict_action_events` y `conditions.workflow_path.include: [".github/workflows/factory.yml"]`, con `POST repos/{o}/{r}/actions/policies`. `crear-proyecto.ts` la crearía, y en `proyecto-prueba` se crearía a mano.

- **Credenciales:** `FACTORY_ADMIN_TOKEN`. Las docs no dicen qué permiso hace falta; lo más probable es Administration en escritura, que ya tiene, pero no está confirmado.
- **Cambios en el plan:** un paso en la Tarea 7 (crear la política, con su test) y un paso manual en los proyectos que ya existen. En `docs/supuestos.md`, un supuesto nuevo sobre la API de políticas, que hay que verificar.
- **Riesgos:**
  - Según las docs, `allowed_events` es una lista de lo que se permite. Si funciona así, una política que solo nombre `pull_request_target` **bloquearía los otros cinco eventos** de `factory.yml`. Habría que listarlos todos y mantener la lista igual que los eventos de la plantilla, y `actualizar-despachador` no cambia los eventos.
  - Las docs no dicen cómo se combina con la política por defecto. El modo `evaluate`, que serviría para probarla sin efecto, solo existe en GitHub Enterprise: habría que probarla directamente activa, en `proyecto-prueba`.
  - Es una API nueva (versión `2026-03-10`) y quita en cada proyecto una protección que GitHub pone por defecto.
  - A cambio, no toca la puerta y en `proyecto-prueba` no hace falta un PR.

### (b) Usar `pull_request` en lugar de `pull_request_target` (recomendada)

Los mismos tipos (`opened`, `reopened`, `synchronize`, `edited` y `closed`), cambiando el nombre del evento en `factory.yml` y en los dos `if` del despachador. Para un PR de la misma rama del repositorio, `pull_request` **recibe los secretos** y el token con los permisos que declara el flujo. Los PR de forks no reciben secretos y la factory ya no les hace caso. Los `before`, `head.sha`, `merged` y `changes.base` del evento son los mismos. No hace falta añadir `workflow_run`: ya está.

- **Credenciales:** ninguna nueva. No hay que crear ninguna política ni cambiar nada en los ajustes.
- **Qué cambia en la seguridad.** `factory.yml` se lee de la fusión de prueba del PR, no de `main`, como ya pasa con `pull_request_review`. Un PR que cambie `factory.yml` ejecutaría su propia versión, con los secretos. Eso no abre nada nuevo:
  - Un agente no puede publicar `.github/**` (`RUTAS_PROHIBIDAS_AL_AGENTE`).
  - Quien tiene escritura ya puede leer los secretos: `CLAUDE_CODE_OAUTH_TOKEN` y `FACTORY_APP_PRIVATE_KEY` son secretos del repositorio, no de un entorno, y cualquier flujo de `push` en una rama los recibe.
  - El PR de un fork que cambie `factory.yml` corre sin secretos y con un token de solo lectura, igual que su `ci`.
- **Lo que se pierde:**
  - `pull_request` no corre si el PR tiene conflictos. Un PR con conflictos tampoco se puede fusionar, y la subida que los resuelve lanza la puerta. Lo único que se pierde es tapar `ANTERIOR` en una subida que deja conflictos.
  - En los PR `factory/despachador-*`, `opened` y `synchronize` correrían el despachador **nuevo** sobre su propio PR. Hoy ya pasa con `pull_request_review`, y está aceptado en `supuestos.md`.
- **Cambios en el plan.** Una tarea corta antes de la 19, por ejemplo la Tarea 18b, «Dejar `pull_request_target`»:
  - La plantilla `factory.yml`, con su comentario.
  - Los dos `if` de `despachador.yml`.
  - `tests/despachador.test.ts` y `tests/plantilla.test.ts`.
  - Una nota en `supuestos.md`.
  - El Step 7 de la Tarea 7 cambia el evento. El Expected del Step 5 de la Tarea 20 pasa a ser que corren `ci` y `factory.yml` sin secretos y que ningún trabajo de la factory pasa del `if`.
  - Un supuesto que hay que verificar: que un `pull_request` de Dependabot, sin secretos, no rompa la llamada al flujo reutilizable, que declara los secretos `required`. Si la rompe, se ve como un run fallido y no hace nada más.
- **El cambio en `proyecto-prueba`.** El PR que cambia el evento en su `factory.yml` toca algo más que el SHA, así que la puerta de hoy no lo aprueba: «no se limita a cambiar el commit del despachador». Hay dos formas:
  1. Por el mismo camino que el PR #13, con ventana de `enforce_admins`.
  2. Sin ventana: que en esa misma tarea la puerta acepte un PR `factory/despachador-*` cuyo `factory.yml` sea la plantilla con el SHA nuevo, y que `actualizar-despachador` escriba esa plantilla. Eso también resuelve el riesgo aceptado de que «los eventos nuevos no llegan solos». Al aprobar, `pull_request_review` corre el despachador nuevo, que aceptaría el PR. Es plausible, pero **está por verificar**.

### (c) No usar ningún evento de PR

La puerta solo por `workflow_run`, `pull_request_review`, `status` y la reconciliación, y `post-merge` por `push` a `main`, buscando el PR del commit (`GET repos/{o}/{r}/commits/{sha}/pulls`).

- Mantiene que `factory.yml` se lee siempre de `main` y no necesita credenciales.
- Exige cambiar `post-merge.ts` para que reciba un commit en lugar de un PR. Pierde tapar `ANTERIOR` y el cambio de base, este segundo con varias horas de retraso, por lo lento que llega el `schedule`.
- Es más trabajo que (b) y cubre menos.

## Recomendación

**(b)**, con la puerta ampliada para aceptar el `factory.yml` de la plantilla en los PR del despachador (camino 2 de (b)). Así el cambio llega a `proyecto-prueba` sin ventana de `enforce_admins`.

- Es el cambio más pequeño y no necesita credenciales nuevas ni una API con semántica sin documentar.
- Sirve igual para todos los proyectos que se creen después.
- Los dos trabajos vuelven a funcionar como antes.
- Lo único que cede es que `factory.yml` se lee de la fusión de prueba del PR, que con los secretos en el repositorio no amplía lo que ya puede hacer quien tiene escritura.

Si se prefiere no tocar la puerta, (b) con una ventana para el PR de `proyecto-prueba`.

(a) solo tiene sentido como parche temporal para `proyecto-prueba`, y antes habría que confirmar que `allowed_events` con los seis eventos no rompe nada.

**Decisión de la persona operadora (2026-12-07):** (b), con la puerta ampliada para aceptar el `factory.yml` de la plantilla en los PR del despachador. Sin política y sin ventana.

## Lo que no se ha verificado

- Si `status` sigue funcionando: no ha habido ninguno desde el 2026-12-02.
- Qué permiso pide crear una política y cómo se combina con la de por defecto.
- Que la regla nueva de la puerta para los PR del despachador funcione con el PR del cambio.
- El caso de Dependabot de la opción (b).
