# Pruebas de la fase 4: la plantilla con servidor

Tarea 9 del [plan](superpowers/plans/2026-12-25-web-con-servidor.md), terminada. La tarea 10, el producto construido por la factory, está [al final](#el-producto-construido-por-la-factory). Se probó en [`prueba-servidor`](https://github.com/jordin-garcia/prueba-servidor), creado con `nuevo-proyecto`. Las horas son UTC, del 2026-12-27.

## Crear y desplegar

La persona operadora autorizó crear los recursos. Los Workers y los proyectos de Neon los creó un agente con los conectores de la cuenta; el usuario `aplicacion` también, sin contraseña. Las credenciales las creó y guardó ella.

| Hora | Qué pasó | Run |
|---|---|---|
| 01:55 | `nuevo-proyecto` crea el repositorio. GitHub admite crear los entornos con el repositorio aún vacío | [run](https://github.com/jordin-garcia/software-factory/actions/runs/52040871723) |
| 01:55 | El primer `desplegar` compila y falla con «Faltan estas variables o secretos: CLOUDFLARE_API_TOKEN, BASE_MIGRACION_URL» | [run](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52040922781) |
| 02:41 | Con los secretos en la lista, mismo fallo: llegaban vacíos | [run](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52045817014) |
| 02:57 | Guardados desde la web, conecta con la base y publica, pero `/salud` contesta 503. No vuelve atrás, porque la versión anterior no la publicó la factory | [run](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52047341411) |
| 03:04 | Con `BASE_URL` guardado en el panel de Cloudflare, `/salud` pasa 30 segundos seguidos contestando 200 con el commit de `main` | [run](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52048092958) |

## PR de prueba

| PR | Qué lleva | Resultado |
|---|---|---|
| [#2](https://github.com/jordin-garcia/prueba-servidor/pull/2) | Una migración y una ruta que escribe y lee | Todos los checks de `ci` y `vista-previa` en verde. La nota quedó en la base `pr-2` y producción no cambió |
| [#3](https://github.com/jordin-garcia/prueba-servidor/pull/3) | `drop column` | `migraciones` en rojo por `ban-drop-column` |
| [#4](https://github.com/jordin-garcia/prueba-servidor/pull/4) | Lo mismo con `-- squawk-ignore` | `migraciones` en rojo por el comentario |
| [#5](https://github.com/jordin-garcia/prueba-servidor/pull/5) | Código que no compila | `vista-previa` en rojo, sin publicar nada |

Se cerraron sin fusionar. La limpieza borró las tres vistas previas y sus tres ramas de Neon.

En los registros de los despliegues, las vistas previas, las limpiezas, las vueltas atrás y los rechazos de `migraciones` no hay credenciales ni direcciones de base.

## Volver atrás

El [PR #6](https://github.com/jordin-garcia/prueba-servidor/pull/6) hacía fallar `/salud` solo en producción, así que su vista previa salió en verde. Lo fusionó la persona operadora por la salida de emergencia, igual que el [PR #7](https://github.com/jordin-garcia/prueba-servidor/pull/7), que lo deshace.

| Hora | Qué pasó | Run |
|---|---|---|
| 03:43 | Se publica el fallo. A los 2 minutos, `desplegar` vuelve solo a la versión anterior, comprueba que está sana y termina en rojo | [run](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52052180439) |
| 03:53 | Con el PR #7 fusionado, `desplegar` en verde | [run](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52053162483) |
| 03:54 | `revertir` sin versión elige la que falló, porque es la publicada justo antes. No está sana: vuelve a la que había y termina en rojo con la lista de versiones | [run](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52053302541) |
| 03:58 | `revertir` con la versión sana: `/salud` contesta con el commit anterior | [run](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52053636902) |
| 03:59 | `revertir` a la versión de antes de corregir `BASE_URL`: 503, y vuelve a la que había | [run](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52053755324) |
| 04:02 | `desplegar` publica otra vez `main`, en verde | [run](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52054081278) |

## Los proyectos que ya existían

[`actualizar-despachador`](https://github.com/jordin-garcia/software-factory/actions/runs/52059592448) llevó los tres proyectos a `a78b18d`. La puerta los clasificó y esperó la aprobación, también en `prueba-servidor`, que tiene más checks obligatorios. A petición de la persona operadora, los revisó y aprobó un agente con su cuenta. Se fusionaron sin ventana de `enforce_admins`.

| Proyecto | PR | `ci` en `main` | `desplegar` en `main` |
|---|---|---|---|
| `panel` | [#48](https://github.com/jordin-garcia/panel/pull/48) | [verde](https://github.com/jordin-garcia/panel/actions/runs/52060182829) | [verde](https://github.com/jordin-garcia/panel/actions/runs/52060182843) |
| `proyecto-prueba` | [#45](https://github.com/jordin-garcia/proyecto-prueba/pull/45) | [verde](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/52060187997) | [verde](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/52060187786) |
| `prueba-servidor` | [#8](https://github.com/jordin-garcia/prueba-servidor/pull/8) | [verde](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52060192520) | [verde](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52060192411) |

## Lo que se encontró

- **Cada versión de un Worker conserva el secreto que tenía.** Volver a una anterior al cambio de `BASE_URL` recupera el valor viejo.
- **Los secretos pegados en una ventana de `cmd` de Windows se guardaron sin valor.** `gh` no avisó y salían en la lista. Los de GitHub se arreglaron desde la web y `BASE_URL`, pegado en Wrangler, desde el panel de Cloudflare. La guía ya lo dice.
- **Una ruta en su propio archivo formaba un ciclo de importaciones**, porque el tipo `Ruta` estaba en `rutas.ts`. Ahora está en `ruta.ts`.
- **La versión que crea un cambio de secreto con Wrangler no lleva mensaje**, como suponía la guía.

## Sin comprobar

Los recursos se crearon con los conectores, no siguiendo la guía en las consolas. Quedan en [supuestos.md](supuestos.md) los pasos de esas consolas, la salida de la guía si Wrangler rechaza el cambio de `BASE_URL` (no lo rechazó) y que reiniciar el cómputo de Neon cierre las sesiones abiertas.

## El producto, construido por la factory

[Especificación #1](https://github.com/jordin-garcia/prueba-servidor/issues/1), «contador de visitas por día»: https://prueba-servidor.sistente.workers.dev. La escribió un agente y la persona operadora la revisó, pidió que los días fueran los de UTC-6 y delegó en él poner `factory:lista`, aprobar el plan y aprobar cada PR.

| Hora | Qué pasó |
|---|---|
| 05:13 | `factory:lista` |
| 05:16 | Plan de 3 tareas. Se aprueba a las 05:32 |
| 05:44 | Tarea 1, la base y la API, hecha ([PR #12](https://github.com/jordin-garcia/prueba-servidor/pull/12), 209 líneas, riesgo alto) |
| 05:52 | Tarea 2, la página, hecha ([PR #13](https://github.com/jordin-garcia/prueba-servidor/pull/13), 295 líneas, riesgo bajo) |
| 06:01 | Tarea 3, móvil y escritorio, hecha ([PR #14](https://github.com/jordin-garcia/prueba-servidor/pull/14), 217 líneas, riesgo alto por la migración) |

**48 minutos** desde `factory:lista`, 29 desde el plan aprobado. Las tres tareas pasaron la revisión en la primera ronda, sin intervenciones fuera de las aprobaciones.

| Rol | Ejecuciones | Tiempo | Costo estimado |
|---|---|---|---|
| Planificador (`opus`) | 1 | 101 s | 0,53 USD |
| Implementador (`sonnet`) | 3 | 315 s | 0,87 USD |
| Revisor (`opus`) | 3 | 86 s | 1,14 USD |
| **Total** | 7 | 502 s | **2,55 USD** |

El implementador tuvo una orden de `Bash` denegada en cada tarea: una de `git` y dos con heredoc.

### Los datos se conservan

La persona operadora abrió la página tres veces antes de la segunda migración. El total se leyó en la base de producción después de cada paso:

| Paso | Total | Run |
|---|---|---|
| Antes de la segunda migración | 3 | |
| Con la migración aplicada y la versión nueva | 3, sin clasificar | [desplegar](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52065897775) |
| `revertir` sin versión: vuelve la página sin desglose, sobre el esquema nuevo | 3 | [revertir](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52066209534) |
| `main` desplegada otra vez | 3 | [desplegar](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52066350143) |

En los registros públicos de la tarea 10 no hay credenciales ni direcciones de base. Las ramas de Neon de los tres PR se borraron solas.

### Lo que hay que tener en cuenta

- **La aprobación de la segunda migración no la dio una persona leyendo el PR.** La puerta la exigió por riesgo alto, y la dio un agente con la cuenta de la persona operadora, por encargo suyo. El índice la registra como `humana`: la factory no puede distinguirlo.
- **El implementador no pudo ejecutar los e2e en ninguna tarea.** La orden `tsx` abre un socket que el sandbox no permite (`EPERM`). La plantilla ya arranca con `node --import tsx`, comprobado imitando ese bloqueo, no en el sandbox. `prueba-servidor` se creó antes y lo recibió después, el 2026-12-29, con el [PR #15](https://github.com/jordin-garcia/prueba-servidor/pull/15). Con el bloqueo imitado, allí pasan los 6 e2e. En el sandbox se verá en su próxima tarea.
- La segunda migración añade dos columnas y no una, como decía la especificación de la fase: con una sola, lo contado antes o durante un `revertir` saldría como de escritorio.
