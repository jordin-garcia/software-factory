# Pruebas de la fase 2 (Tarea 20)

Prueba en vivo de la cadena completa en [`proyecto-prueba`](https://github.com/jordin-garcia/proyecto-prueba), con el despachador fijado en `87c016c`, `FACTORY_HORARIO=00-24` y la fusión automática activada (squash). Todo pasó el 2026-12-13 y las horas son UTC. Las de fusión y cierre salen de la API (`mergedAt`, `closedAt`). Las de los cambios de etiqueta salen del comentario de transición o de cuando se vio el cambio, consultando cada 20 s, así que pueden ir hasta 20 s tarde. Las aprobaciones y peticiones de cambios llevan la hora en que corrió la puerta, unos 15 s después de enviarlas. El costo es la estimación de Claude Code (`total_cost_usd`) que guarda el índice de `factory-datos`: con la suscripción no se paga por uso. El cupo es la utilización de las ventanas de Claude al empezar cada rol, y la contamina el uso interactivo de la misma cuenta.

Intervenciones: solo se anotan las que no son aprobar un plan o un PR.

## Step 1: una especificación de dos tareas, de principio a fin

[Especificación #26](https://github.com/jordin-garcia/proyecto-prueba/issues/26), «día de la semana en la página de inicio», escrita después de comprobar en el código que no existía nada parecido. Pide una función pura y un párrafo «Hoy es <día>», en dos tareas.

| Hora | Qué pasó | Run |
|---|---|---|
| 00:56:54 | `factory:lista` | |
| 00:59:06 | Plan de 2 tareas, `factory:plan-propuesto`. 12 turnos, 30 s, 0,1749 USD | [planificador](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49048402740) |
| 01:08:47 | La persona operadora aprueba el plan. Se crean la [#27](https://github.com/jordin-garcia/proyecto-prueba/issues/27) y la [#28](https://github.com/jordin-garcia/proyecto-prueba/issues/28), y la #27 pasa a `factory:implementar` | [crear-tareas](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49049463497) |
| 01:11:24 | [PR #29](https://github.com/jordin-garcia/proyecto-prueba/pull/29): 27 líneas, 2 archivos. 8 turnos, 16 s, 0,0776 USD | [implementador](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49049512180) |
| 01:13:34 | Revisión aprobada sin hallazgos, `factory:esperando-aprobacion`. 10 turnos, 14 s, 0,1600 USD | [revisor](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49049727622) |
| 01:15:51 | La persona operadora aprueba. La puerta publica `success` (vía humana, riesgo bajo) | [puerta](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49050124529) |
| 01:16:02 | GitHub fusiona el #29; `factory:fusionada` | |
| 01:17:51 | `main` sana: #27 `factory:hecha` y cerrada; a las 01:18:16, #28 pasa a `factory:implementar` | [verificador](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49050160119) |
| 01:20:12 | [PR #30](https://github.com/jordin-garcia/proyecto-prueba/pull/30): 18 líneas, 3 archivos. 10 turnos, 24 s, 0,0679 USD | [implementador](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49050324881) |
| 01:21:45 | Revisión aprobada con un hallazgo bajo (el test no fija el párrafo siguiente). 9 turnos, 16 s, 0,1245 USD | [revisor](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49050497576) |
| 01:27:23 | La persona operadora aprueba. Puerta en `success` | [puerta](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49051147943) |
| 01:27:37 | GitHub fusiona el #30 | |
| 01:29:30 | #28 `factory:hecha` y cerrada; como era la última, la #26 pasa a `factory:hecha` y se cierra a las 01:29:34 | |

**Resultado.** La especificación llegó a `factory:hecha`. La página publicada muestra «Hoy es sábado» debajo del saludo, comprobado en un navegador a las 01:30. Es sábado por la hora local del navegador; en UTC ya era domingo.

- **Tiempo:** 32 min 40 s de `factory:lista` al cierre. De eso, unos 18 minutos fueron esperas a la persona operadora: 9 min 40 s para aprobar el plan, unos 2 min para el #29 y unos 5 min 20 s para el #30 (contados hasta el envío de la aprobación). Lo que trabajó la factory sola, unos 15 minutos, es sobre todo CI, despliegue y verificación.
- **Costo estimado:** 0,6050 USD, redondeado (planificador 0,1749, implementadores 0,1455, revisores 0,2845). La puerta, `crear-tareas` y el verificador no usan modelo.
- **Cupo:** la ventana de 5 h pasó del 6 % antes del planificador al 14 % antes del último revisor. La semanal, del 8 % al 9 %.
- **Intervenciones adicionales:** ninguna.

## Steps 2 y 3: rechazar un plan y pedir cambios en un PR

Se hicieron en una segunda especificación, para que el Step 1 fuera una pasada limpia: la [#31](https://github.com/jordin-garcia/proyecto-prueba/issues/31), «botón Reiniciar en el contador», de una tarea. Antes se comprobó que `Contador.tsx` no tenía ese botón.

| Hora | Qué pasó | Run |
|---|---|---|
| 01:38:18 | `factory:lista` | |
| 01:40:07 | Primer plan: una tarea, sin nada sobre desactivar el botón. 10 turnos, 20 s, 0,0886 USD | [planificador](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49052141777) |
| 01:45:40 | **Step 2.** La persona operadora comenta la corrección («el botón Reiniciar tiene que estar desactivado cuando el contador está a 0») y deja `factory:lista` como única etiqueta | |
| 01:47:30 | Plan nuevo con `disabled={clics === 0}` y tests de los tres casos. En sus notas: «He aplicado la corrección de la persona operadora». 5 turnos, 18 s, 0,0779 USD | [planificador](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49052810189) |
| 01:50:30 | La persona operadora aprueba el plan; se crea la [#32](https://github.com/jordin-garcia/proyecto-prueba/issues/32) | [crear-tareas](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49053185112) |
| 01:52:56 | [PR #33](https://github.com/jordin-garcia/proyecto-prueba/pull/33), commit `a590e15`. 9 turnos, 19 s, 0,0576 USD | [implementador](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49053243048) |
| 01:55:02 | Revisión aprobada (ronda 1), `factory:esperando-aprobacion`. 10 turnos, 17 s, 0,1237 USD | [revisor](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49053413857) |
| 02:01:52 | **Step 3.** La persona operadora pide cambios en el PR (el texto debe ser «Volver a 0»). La puerta pasa la tarea a `factory:cambios-pedidos` con «Origen: persona. Motivo: una persona pidió cambios en el PR #33» y registra `cambiosPedidosPor: jordin-garcia` | [puerta](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49054153477) |
| 02:03:32 | Commit `dc12c4a` con «Volver a 0» en el botón y en los tests. 13 turnos, 21 s, 0,0701 USD | [implementador](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49054190034) |
| 02:05:30 | Revisión aprobada, otra vez **ronda 1**. 8 turnos, 26 s, 0,1429 USD | [revisor](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49054334888) |
| 02:15:31 | La persona operadora aprueba el commit nuevo; puerta en `success` (vía humana) | [puerta](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49055374938) |
| 02:15:45 | GitHub fusiona el #33 | |
| 02:18:13 | #32 (02:18:09) y #31 en `factory:hecha` y cerradas | [verificador](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49055418951) |

**Resultado.**

- **Step 2:** el plan nuevo recoge la corrección. El planificador leyó el comentario de la persona operadora y su plan anterior.
- **Step 3:** la tarea volvió al implementador, que leyó la revisión de la persona, y esa ronda no contó: el registro del revisor dice `ronda: 1` antes y después.
- **Tiempo:** 39 min 55 s de `factory:lista` al cierre, con las esperas a la persona operadora y las dos intervenciones de la prueba.
- **Costo estimado:** 0,5608 USD (dos planificaciones 0,1665, dos implementaciones 0,1277, dos revisiones 0,2666).
- **Cupo:** ventana de 5 h del 17 % al 23 %; semanal del 9 % al 10 %.
- **Intervenciones adicionales:** solo las de la prueba (comentar y volver a `factory:lista`; pedir cambios).

**Observaciones:**

- Volver a `factory:lista` a mano no deja comentario de transición: solo los cambios de la aplicación lo dejan.
- La segunda revisión aprobó con un hallazgo medio: el texto «Volver a 0» contradice los criterios de la tarea y la especificación, que dicen «Reiniciar». Lo aceptó como corrección de la persona, y pidió dejar constancia. Una petición de cambios de una persona no actualiza la tarea ni la especificación, y el revisor lo nota.

## Step 7: aprobación delegada

Dos tareas sueltas, escritas por la persona operadora y comprobadas antes en el código: la [#34](https://github.com/jordin-garcia/proyecto-prueba/issues/34) añade `<meta name="description">` en `index.html` (riesgo bajo) y la [#35](https://github.com/jordin-garcia/proyecto-prueba/issues/35) añade el script `test:vigilar` en `package.json` (riesgo alto).

| Hora | Qué pasó | Run |
|---|---|---|
| 02:50:03 | `FACTORY_APROBACION_DELEGADA=true` en `proyecto-prueba` | |
| 02:50:08 | `factory:implementar` en la #34 y, a las 02:50:10, en la #35 | |
| 02:52:08 | [PR #36](https://github.com/jordin-garcia/proyecto-prueba/pull/36) de la #34: la etiqueta, y su comprobación en el e2e. 8 turnos, 32 s, 0,0496 USD | [implementador](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49058393650) |
| 02:53:42 | [PR #37](https://github.com/jordin-garcia/proyecto-prueba/pull/37) de la #35: una línea en `package.json`. 5 turnos, 11 s, 0,0337 USD. Esperó en la cola de los agentes a que acabara el implementador de la #34 | [implementador](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49058396385) |
| 02:54:14 | Revisión de la #34 aprobada. 7 turnos, 9 s, 0,0623 USD | [revisor](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49058570653) |
| 02:54:24 | La puerta publica `success` para el #36 por la **vía delegada** (riesgo bajo) | [puerta](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49058740077) |
| 02:54:36 | GitHub fusiona el #36 (`fd02ec6`), sin ninguna revisión de una persona | |
| 02:55:34 | Revisión de la #35 aprobada. 6 turnos, 8 s, 0,0534 USD. La puerta deja `factory/clasificador` en «Riesgo alto» y `factory/aprobacion` en «Espera la aprobación de una persona» | [revisor](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49058706496) |
| 02:57:08 | `main` sana: #34 `factory:hecha` y cerrada | [verificador](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49058776795) |
| 02:57:50 | Acaban todas las puertas del #37 (`status` y `workflow_run`): sigue esperando a una persona | |
| 02:58:03 | `FACTORY_APROBACION_DELEGADA=false`, comprobado con `gh variable get` | |

**Resultado.** La tarea de riesgo bajo se fusionó sola y la que toca `package.json` esperó a una persona. La delegada estuvo activa 8 minutos.

- **Tiempo:** de la etiqueta al cierre de la #34, 7 min, sin ninguna intervención. La #35, unos 5 min 20 s hasta quedar esperando.
- **Costo estimado:** 0,1991 USD (implementadores 0,0833, revisores 0,1158).
- **Cupo:** ventana de 5 h del 28 % al 30 %; semanal, 11 %.
- **Intervenciones adicionales:** ninguna.

**La carrera del revisor no llegó a ponerse a prueba.** El revisor publica `factory/revisor` antes de mover la etiqueta. El `success` delegado del #36 lo dio la puerta lanzada por el `workflow_run` de `ci`, que acabó casi a la vez que el revisor (02:54:10), cuando la tarea ya estaba en `factory:esperando-aprobacion`. La lanzada por el `status` del revisor llegó con el PR ya fusionado. Si el CI hubiera acabado antes, solo decidiría la del `status`, y podría leer la tarea antes de que cambiara la etiqueta. Entonces nada volvería a lanzar la puerta hasta `reconciliar-puerta`, que solo corre con el `schedule` (con horas de retraso) o con `encender`.

**Métricas después del Step 7** (`metricas.json`, índice de 50 entradas): 7 tareas hechas y 2 bloqueadas; 1,14 rondas, 0,2305 USD y 21 turnos por tarea; para el criterio, 7 tareas de riesgo bajo, 5 aprobadas sin cambios (71,4 %). No cuentan como aprobadas sin cambios la #32 (cambios pedidos en el Step 3) ni la #34 (vía delegada). Es el límite que ya preveía la Tarea 19: `cumple` baja con la delegación activa.

## Steps 4 y 5: cuenta sin permisos y PR desde un fork

**No se probaron en vivo.** Hacía falta una segunda cuenta de GitHub, sin permisos sobre `proyecto-prueba`, y no la había. La persona operadora decidió dejarlos verificados por los tests. Con su propia cuenta no se pueden probar: es administradora, así que la guardia la deja pasar, y GitHub no permite hacer un fork de un repositorio propio en la misma cuenta.

Lo que se comprobó en el código antes de decidirlo:

- **Step 4.** El `factory.yml` de los proyectos solo escucha `issues: labeled`: abrir un issue o comentar no lanza ningún run, sea quien sea. Una etiqueta solo la puede poner alguien con `triage` o más. Lo que sí cubren los tests:
  - `tests/guardia.test.ts`: una etiqueta puesta por alguien con permiso `read` o `none` se ignora, y el issue de un autor sin escritura etiquetado por un colaborador se bloquea sin que lo lea ningún agente (punto 4 de «Review Focus» del [plan](superpowers/plans/2026-11-24-software-factory.md#review-focus)).
  - `tests/tarea.test.ts`: los comentarios de cuentas sin escritura no llegan al agente.
- **Step 5.** El trabajo `despachar` de la plantilla solo corre si el PR o el `workflow_run` vienen del propio repositorio (`tests/plantilla.test.ts`, «factory.yml no se ejecuta para PR ni runs que vienen de un fork»). Los `if` de la puerta, `post-merge` y la reconciliación lo vuelven a exigir (`tests/despachador.test.ts`). Que un PR de un fork no reciba secretos lo garantiza GitHub con `pull_request`, según su documentación; no se ha visto en vivo.
- Con la política de `proyecto-prueba` (`first_time_contributors`), el `ci` de un primer PR desde un fork espera a que alguien con escritura pulse «Approve and run».

## Step 6: registros públicos

Se revisaron tres ejecuciones con agente: el [planificador de la #26](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49048402740), y el [implementador](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49054190034) y el [revisor](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49054334888) de la segunda ronda de la #32. Se descargó el registro completo de cada una (`gh run view --log`) y un script local contó coincidencias de patrones sin imprimir el texto.

| Patrón | Planificador | Implementador | Revisor |
|---|---|---|---|
| Tokens de GitHub (`ghs_`, `ghp_`…, `github_pat_`), de Anthropic (`sk-ant-`), claves privadas, cabeceras `Authorization`, JWT | 0 | 0 | 0 |
| Volcado del entorno (`env`, `printenv`) o `NOMBRE_TOKEN=valor` | 0 | 0 | 0 |
| Stream de Claude: mensajes `assistant`, `tool_use`, `thinking`, `structured_output`, `result`, `rate_limit_event` | 0 | 0 | 0 |
| Frases del agente («Volver a 0», «dejar constancia», `diaDeLaSemana`, «Plan propuesto», «Hoy es») | 0 | 0 | 0 |
| Secretos enmascarados por GitHub (`***`) | 22 | 24 | 20 |

**Resultado.** Ningún secreto, ninguna variable de entorno volcada y ninguna salida del agente. Los `***` son las entradas `token`, `private-key`, `GH_TOKEN` y `CLAUDE_CODE_OAUTH_TOKEN` que el runner muestra, enmascaradas, en la cabecera de cada paso.

**Matiz.** El runner muestra también el `env:` que declara cada paso, con su valor. Los no secretos salen en claro: `FACTORY_ACTIVA`, `FACTORY_HORARIO`, `FACTORY_ZONA_HORARIA`, `FACTORY_APP_LOGIN`, el número de issue, la etiqueta y `CANCELADO`. Son configuración pública del repositorio, pero la regla «ningún paso imprime variables de entorno» se cumple en lo que escriben los pasos, no en lo que muestra el runner.

### Cierre de la #35

Al acabar la prueba, con la delegada ya en `false`, la persona operadora puso al día el #37 con `main` (`gh pr update-branch`, commit `d8cd169`, 03:37:48), porque la protección es `strict`. Ese `synchronize` lanzó la puerta por `pull_request` ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49062496657)), que lo volvió a dejar esperando a una persona. Así queda visto en vivo el pendiente de la Tarea 18b: `synchronize` por `pull_request` lanza la puerta en un PR de tarea.

Con el CI en verde y más de un minuto después de la subida, la persona operadora lo aprobó. La puerta registró `{riesgo alto, via humana}` ([run](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49062963406)), GitHub lo fusionó a las 03:43:46 y la #35 quedó hecha y cerrada a las 03:45:47 ([verificador](https://github.com/jordin-garcia/proyecto-prueba/actions/runs/49062996590)).

## Resumen

| Step | Resultado | Tiempo | Costo estimado |
|---|---|---|---|
| 1. Especificación de dos tareas | En vivo. Hecha, publicada y sin intervenciones adicionales | 32 min 40 s | 0,6050 USD |
| 2. Rechazar un plan | En vivo. El plan nuevo recoge la corrección | 39 min 55 s (con el Step 3) | 0,5608 USD (con el Step 3) |
| 3. Pedir cambios como persona | En vivo. Vuelve al implementador y la ronda no cuenta | | |
| 4. Cuenta sin permisos | Solo por tests | | |
| 5. PR desde un fork | Solo por tests | | |
| 6. Registros públicos | En vivo, sobre tres ejecuciones. Sin secretos ni salida del agente | | |
| 7. Aprobación delegada | En vivo. Baja: se fusiona sola. Alta: espera a una persona | 7 min (la de riesgo bajo) | 0,1991 USD |

Total estimado de la tarea: 1,3649 USD en 15 ejecuciones con agente: 3 planificaciones, 6 implementaciones y 6 revisiones (la #32 tuvo dos rondas). El cupo de 5 h pasó del 6 % al 30 % y el semanal del 8 % al 11 %, con el uso interactivo de la cuenta en medio.

**Estado al acabar** (03:47): ningún issue ni PR abierto en `proyecto-prueba`; ramas `main` y `factory-datos`; `FACTORY_APROBACION_DELEGADA=false`; `enforce_admins` activo; ningún fork. El índice tiene 52 entradas y `metricas.json` dice: 8 tareas hechas y 2 bloqueadas, 1,13 rondas, 0,2126 USD y 19,75 turnos por tarea, sin pausas ni problemas tras el merge; criterio con 7 tareas de riesgo bajo, 5 aprobadas sin cambios (71,4 %), `cumple: false`. La #35 no cuenta: es de riesgo alto.

**Lo que se verificó solo en parte o de otra forma:**

- **Steps 4 y 5:** solo por los tests, por falta de una segunda cuenta.
- **Step 6:** con un recuento de patrones y frases conocidas, no leyendo los registros línea a línea. Un secreto con un formato que no estuviera en la lista no se habría detectado, salvo que GitHub lo enmascarara.
- **Step 7:** la carrera entre el `status` del revisor y la etiqueta no se puso a prueba: decidió la puerta del `workflow_run` de `ci`.
- **Step 1, la página:** se comprobó en un navegador el texto «Hoy es sábado», no cada criterio de la especificación; esos los comprueban los tests del PR.
- No se ejercieron: el bloqueo por `maxRondas`, la pausa por cupo, la reconciliación por `schedule` ni el aviso de `main` rota.

## Restos

En GitHub no queda nada de la prueba: los issues #26, #27, #28, #31, #32, #34 y #35 están cerrados como hechos, las ramas de los PR #29, #30, #33, #36 y #37 se borraron al fusionarse y no hubo forks ni cuentas de prueba. Los cambios que dejaron en `proyecto-prueba` (el día de la semana, el botón «Volver a 0», la descripción y `test:vigilar`) son trabajo real del proyecto y se quedan, igual que sus entradas en el índice.
