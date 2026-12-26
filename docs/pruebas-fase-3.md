# Pruebas de la fase 3: el panel

La fase 3 es el primer producto que construye la factory sin código escrito a mano: [`panel`](https://github.com/jordin-garcia/panel), un sitio estático publicado en https://jordin-garcia.github.io/panel/. El criterio de la fase es que el panel esté publicado y muestre sus propias tareas.

La primera especificación pasó entera el 2026-12-20; la segunda, «En vivo», el 2026-12-22, y la tercera, «Métricas», el 2026-12-24. Están al final: [en vivo](#especificación-2-en-vivo) y [métricas](#especificación-3-métricas). Las horas son UTC. Las de fusión y cierre salen de la API (`mergedAt`, `closedAt`). Las de los cambios de etiqueta salen del comentario de transición o de cuando se vio el cambio, consultando cada 20 o 30 s. El costo es la estimación de Claude Code (`total_cost_usd`) que guarda el índice de `factory-datos`: con la suscripción no se paga por uso. El cupo es la utilización de las ventanas de Claude al empezar cada rol, y la contamina el uso interactivo de la misma cuenta.

Intervenciones: solo se anotan las que no son aprobar un plan o un PR.

## Antes de la especificación

**De dónde lee el panel.** Se comprobó a mano antes de escribir nada:

- `raw.githubusercontent.com` responde con CORS `*` y `Cache-Control: max-age=300`, sin límite visible. De ahí salen `proyectos.json` y el `indice.json` de cada proyecto.
- La API de GitHub sin autenticar también tiene CORS `*`, pero solo da 60 peticiones por hora y por IP. **Una petición condicional que responde 304 también gasta cupo** (se midió: de 59 a 58). Por eso la primera especificación no usa la API.
- **El índice se queda atrás en dos casos:** el cierre de una especificación y los cambios de etiqueta a mano no dejan entrada. Los issues #1, #26 y #31 de `proyecto-prueba` figuran `en-curso` y el #4 `esperando-aprobacion`, aunque los cuatro están cerrados y en `factory:hecha`.

**Alcance.** La persona operadora pidió un panel gráfico y animado que muestre cómo trabaja la factory. Se eligió la dirección «planta» (una línea de montaje) en modo oscuro, a partir de dos maquetas. Para que cada tarea quepa en 400 líneas, sin tocar `.github/`, `.factory/` ni `package.json` y sin dependencias nuevas, el panel se partió en tres especificaciones:

1. **La línea:** estática, solo con datos de raw. Es la que cumple el criterio de la fase.
2. **En vivo:** estado real desde la API de issues, agentes activos desde la API de Actions, refresco y animaciones con `prefers-reduced-motion`. Hecha el 2026-12-22.
3. **Métricas:** gráficas de costo, herramientas y delegación. Hecha el 2026-12-24.

El tiempo real (webhooks y servidor) queda para la fase 4.

## Creación del proyecto

| Hora | Qué pasó | Run |
|---|---|---|
| 03:55:36 | `nuevo-proyecto` crea `panel` desde la plantilla `web-estatica`: repositorio público, `enforce_admins`, Pages por flujo, `FACTORY_APROBACION_DELEGADA=false`, despachador fijado en `98dad10` | [nuevo-proyecto](https://github.com/jordin-garcia/software-factory/actions/runs/50578084114) |

Antes de lanzarlo, la persona operadora confirmó el nombre y la descripción. El primer despliegue respondió 200 en https://jordin-garcia.github.io/panel/.

## La especificación y el plan

[Especificación #1](https://github.com/jordin-garcia/panel/issues/1), «la línea de la factory», con «Qué debe hacer», «Criterios de aceptación» comprobables y «Qué no debe tocar». La persona operadora la leyó antes de ponerle `factory:lista`.

| Hora | Qué pasó | Run |
|---|---|---|
| 04:00:17 | `factory:lista` | |
| 04:03:26 | Plan de 5 tareas, `factory:plan-propuesto`. 17 turnos, 108 s, 0,4243 USD. El propio planificador avisa de que las tareas 1 y 2 pueden pasar de 400 líneas | [planificador](https://github.com/jordin-garcia/panel/actions/runs/50578454202) |
| 05:15:20 | **Intervención:** la persona operadora rechaza el plan y pide partir las tareas 1 y 2, como sugería el planificador | |
| 05:17:59 | Plan de 7 tareas. 4 turnos, 88 s, 0,4431 USD. Estima la tarea 3 en 300 a 380 líneas | [planificador](https://github.com/jordin-garcia/panel/actions/runs/50584951185) |
| 05:21:17 | La persona operadora aprueba el plan. Se crean los issues #2 a #8 y el #2 pasa a `factory:implementar` | [crear-tareas](https://github.com/jordin-garcia/panel/actions/runs/50585477095) |

## Las siete tareas

Cada fila es una tarea: su PR, cuánto costó y qué pasó. «Revisor» es el resultado de la revisión del agente; todas acabaron aprobadas.

| Tarea | PR | Tamaño | Revisor | Aprobación de la persona | Hecha | Costo |
|---|---|---|---|---|---|---|
| [#2](https://github.com/jordin-garcia/panel/issues/2) Validar `proyectos.json` e `indice.json` | [#9](https://github.com/jordin-garcia/panel/pull/9) | +140 −0, 4 archivos | Aprobada, 1 hallazgo bajo | 06:36:27 | 06:39:43 | 0,4262 USD |
| [#3](https://github.com/jordin-garcia/panel/issues/3) Estaciones, reparto, agentes y fecha | [#10](https://github.com/jordin-garcia/panel/pull/10) | +211 −1, 6 | Aprobada, 1 bajo | 06:51:59 | 06:54:22 | 0,5509 USD |
| [#4](https://github.com/jordin-garcia/panel/issues/4) Lectura, estados, cabecera y paleta | [#11](https://github.com/jordin-garcia/panel/pull/11) | +385 −12, 11 | Aprobada, 2 bajos | 07:25:45 | 07:28:33 | 0,6565 USD |
| [#5](https://github.com/jordin-garcia/panel/issues/5) Selector por fragmento | [#12](https://github.com/jordin-garcia/panel/pull/12) | +199 −1, 9 | Aprobada, 2 bajos | 07:37:18 | 07:39:46 | 0,5677 USD |
| [#6](https://github.com/jordin-garcia/panel/issues/6) La línea en SVG | [#13](https://github.com/jordin-garcia/panel/pull/13) | +347 −1, 10 | Aprobada, 1 bajo; tras la ronda de la persona, sin hallazgos | 08:01:09 | 08:03:24 | 1,1014 USD |
| [#7](https://github.com/jordin-garcia/panel/issues/7) Fichas, «+resto» y especificaciones en curso | [#14](https://github.com/jordin-garcia/panel/pull/14) | +276 −12, 11 | Aprobada, 2 medios y 2 bajos | 08:14:24 | 08:17:11 | 0,7768 USD |
| [#8](https://github.com/jordin-garcia/panel/issues/8) Vertical por debajo de 720 px y `docs/diseno.md` | [#15](https://github.com/jordin-garcia/panel/pull/15) | +314 −27, 9 | Pidió cambios una vez; después aprobada, 1 medio | 08:53:04 | 08:55:52 | 1,6336 USD |

En cada tarea, la cadena fue la misma: implementador, revisor, aprobación de la persona, puerta en `success`, fusión automática unos 25 s después, verificador con `main` sana, siguiente tarea liberada. `ci` y `desplegar` pasaron en los siete commits de fusión.

**Cómo se revisó cada PR antes de aprobarlo:** se leyó el diff y la revisión del agente. Desde la tarea #6, además, se compiló el PR en local (`vite build` y `vite preview`) y se miró con los datos reales en un navegador, a 1440, 1280 y 320 px. Las URL que lee el panel se comprobaron con `curl`, y los roles que espera se compararon con los del índice real.

### Intervenciones adicionales

1. **El plan, rechazado por tamaño** (05:15). Se pidió partir las tareas 1 y 2. El plan nuevo tuvo 7 tareas y ninguna pasó de 400 líneas en su primera versión.
2. **Cambios pedidos en el PR #13** (07:55:15). Al verlo en el navegador aparecieron dos problemas que el CI no detecta: la línea se dibujaba con todo a 0 cuando `indice.json` fallaba, junto al mensaje de error, y en las ramas el contador pisaba el nombre. El implementador lo arregló en una ronda de +16 −4 líneas y la persona aprobó a las 08:01.
3. **Cambios pedidos en el PR #15 y tarea bloqueada** (08:38:13). Faltaban dos criterios de la especificación: la fila «Especificaciones en curso» tiene un ancho fijo y desborda a 320 px con 6 o más especificaciones, y los números de las fichas no usan la fuente de las cifras. El implementador hizo los dos cambios, pero el PR pasaba a 418 líneas y la factory **bloqueó la tarea** a las 08:41:40 sin publicar el parche. La persona operadora volvió a dejar la #8 en `factory:esperando-aprobacion` y aprobó el commit que el revisor ya había aprobado (`5fc9738`). Los dos arreglos pasan a la especificación 2.

### Lo que enseñó el bloqueo

**El límite de 400 líneas cuenta el PR entero, no la ronda.** El PR #15 llegó a 341 líneas en su primera versión, que ya es mucho, y una petición de cambios de unas 77 lo pasó del límite. Para la especificación 2 conviene pedir al planificador tareas de 300 líneas como mucho, para dejar sitio a una ronda de cambios.

## Resultado

| Qué | Resultado |
|---|---|
| Especificación | `factory:hecha` y cerrada a las 08:55:57 |
| Tareas | 7 de 7 hechas, ninguna bloqueada al final |
| Problemas tras el merge | Ninguno |
| Panel publicado | https://jordin-garcia.github.io/panel/ |

**Comprobación en el navegador** (08:58). El panel publicado muestra «Línea de panel» con «Actualizado 20/12 a las 08:53 UTC». La estación Hecha cuenta 7 y tiene las fichas «Tarea #2» a «Tarea #8», cada una enlazada a su issue en `jordin-garcia/panel`. Los núcleos muestran el último modelo de cada agente: opus en el planificador y el revisor, sonnet en el implementador y «sin modelo» en la puerta y el verificador. El selector cambia a `#proyecto-prueba` y muestra su línea. El panel muestra sus propias tareas: **el criterio de la fase se cumple.**

- **Tiempo:** 5 h 00 min 21 s desde la creación del repositorio hasta el cierre de la especificación, y 4 h 55 min 40 s desde `factory:lista`. Unas 3 h 44 min fueron esperas a la persona operadora: el rechazo del plan (72 min), las aprobaciones de los PR #9 (71 min) y #11 (26 min), y la revisión en local de los PR #13 a #15. Lo que trabajó la factory sola, alrededor de 1 h 12 min, es sobre todo CI, despliegue y verificación.
- **Costo estimado:** 6,5806 USD en 21 ejecuciones con agente: 2 planificaciones (0,8675), 10 implementaciones (2,4705) y 9 revisiones (3,2427). La puerta, `crear-tareas` y el verificador no usan modelo. La implementación que acabó bloqueada costó 0,2014 USD y no se usó.
- **Cupo:** la ventana de 5 h estaba en el 30 % antes del primer planificador y se reinició a las 05:10; después pasó del 2 % al 52 %. La semanal pasó del 4 % al 9 %.
- **Métricas** (`metricas.json` de `panel`): 7 tareas hechas y 0 bloqueadas, 1,29 rondas, 0,8162 USD y 43 turnos por tarea, sin pausas ni problemas tras el merge. Criterio: 7 tareas de riesgo bajo, 5 aprobadas sin cambios (71,4 %), `cumple: false`. La #8 cuenta como hecha porque su última entrada es la del verificador; su paso por `factory:bloqueada` no baja las métricas.
- **Herramientas** (suma de las 21 ejecuciones): Read 103, Edit 66, Bash 58, Write 41, StructuredOutput 21, Grep 7, Glob 4.

## Lo que no se pudo verificar, o se verificó solo en parte

- **Dos criterios de la especificación quedaron sin cumplir** (resueltos en la especificación 2, PR #24)**:** a 320 px, la fila «Especificaciones en curso» desborda con 6 o más especificaciones, y los números de las fichas no usan la fuente de las cifras. Están anotados para la especificación 2.
- **El panel mostraba estados atrasados** (resuelto en la especificación 2)**.** La especificación #1 sale «en curso» aunque está cerrada, y en `proyecto-prueba` salen #1, #26 y #31 «en curso» y #4 en Aprobar. Es la limitación del índice que se vio antes de empezar. La especificación 2 lee el estado real desde la API.
- **El implementador tuvo `Bash` denegado** de 1 a 3 veces en cada una de sus 10 ejecuciones. Ninguna falló por eso, pero no se ha mirado qué orden intentaba.
- **Entre 320 y 720 px, la línea vertical se hace muy grande:** a 622 px de ancho, el SVG mide 541 × 1328 px. Funciona, pero es mejor limitar su ancho en la especificación 2.
- **El e2e de la fila con 8 especificaciones no llegó a `main`:** estaba en el parche bloqueado.
- **Los criterios se comprobaron por los tests del CI**, y a mano solo lo que se ve en el navegador. Solo se probó en el navegador integrado de la aplicación (Chromium), no en Firefox ni Safari.
- No se ejercieron: el bloqueo por `maxRondas`, la pausa por cupo y el aviso de `main` rota.

## Restos

- **En GitHub:** nada de la prueba. `panel` es el producto y se queda. Sus issues #1 a #8 están cerrados como hechos y las ramas de los PR #9 a #15 se borraron al fusionarse. `panel` solo tiene las ramas `main` y `factory-datos`, y `FACTORY_APROBACION_DELEGADA` sigue en `false`.
- **En local:** las maquetas, los índices descargados y un clon de `panel` para compilar los PR quedaron en la carpeta temporal de la sesión, fuera del repositorio. Los servidores de maquetas y de vista previa ya están parados.

## Especificación 2: en vivo

[Especificación #16](https://github.com/jordin-garcia/panel/issues/16), «la línea en vivo»: estado real desde la API de issues, agentes activos desde la API de Actions, refresco cada 3 minutos y animaciones. El borrador está en [2026-12-21-panel-en-vivo.md](superpowers/specs/2026-12-21-panel-en-vivo.md). Todo pasó el 2026-12-22.

| Hora | Qué pasó |
|---|---|
| 02:46:41 | `factory:lista` |
| 02:50:20 | Plan de 7 tareas, `factory:plan-propuesto`. 25 turnos, 151 s, 0,6835 USD ([planificador](https://github.com/jordin-garcia/panel/actions/runs/50957065302)) |
| 03:09:53 | La persona operadora aprueba el plan |
| 06:43:31 | Especificación en `factory:hecha` y cerrada |

| Tarea | PR | Tamaño | Rondas | Fusión | Costo |
|---|---|---|---|---|---|
| [#17](https://github.com/jordin-garcia/panel/issues/17) Arreglos de la línea | [#24](https://github.com/jordin-garcia/panel/pull/24) | +105 −21, 6 archivos | 1 | 03:17:54 | 0,6766 USD |
| [#18](https://github.com/jordin-garcia/panel/issues/18) Lógica del estado real | [#25](https://github.com/jordin-garcia/panel/pull/25) | +203 −8, 4 | 1 | 03:43:16 | 0,4777 USD |
| [#19](https://github.com/jordin-garcia/panel/issues/19) Lógica de los agentes activos | [#26](https://github.com/jordin-garcia/panel/pull/26) | +174 −0, 2 | 1 | 04:55:31 | 0,3673 USD |
| [#20](https://github.com/jordin-garcia/panel/issues/20) Lectura en vivo | [#27](https://github.com/jordin-garcia/panel/pull/27) | +257 −15, 9 | 1 | 05:06:13 | 0,9737 USD |
| [#21](https://github.com/jordin-garcia/panel/issues/21) Refresco y cupo | [#28](https://github.com/jordin-garcia/panel/pull/28) | +318 −26, 6 | 2, por el revisor | 05:22:15 | 1,5934 USD |
| [#22](https://github.com/jordin-garcia/panel/issues/22) Agentes activos en la línea | [#29](https://github.com/jordin-garcia/panel/pull/29) | +267 −11, 12 | 1 | 05:32:38 | 0,9173 USD |
| [#23](https://github.com/jordin-garcia/panel/issues/23) Movimiento de las fichas | [#30](https://github.com/jordin-garcia/panel/pull/30) | +263 −16, 11 | 2, por la persona | 06:41:05 | 1,9209 USD |

- **Tiempo:** 3 h 56 min 50 s desde `factory:lista` hasta el cierre, con las esperas a la persona operadora incluidas.
- **Costo estimado:** 7,6104 USD en 19 ejecuciones con agente: 1 planificación (0,6835), 9 implementaciones (2,7274) y 9 revisiones (4,1995).
- **Métricas acumuladas de `panel`:** 14 tareas hechas, 0 bloqueadas, 1,29 rondas y 0,9029 USD por tarea, sin problemas tras el merge. Criterio de delegación: 14 tareas de riesgo bajo, 11 aprobadas sin cambios (78,5 %), `cumple: false`.

### Quién revisó

La persona operadora aprobó el plan. Los PR los revisó y aprobó Claude Code desde la cuenta de la persona operadora y por encargo suyo: los #24 a #26 con su visto bueno uno a uno, y los #27 a #30 con un encargo general de aprobar lo que estuviera correcto. La petición de cambios del #30 la autorizó ella.

### Intervenciones adicionales

1. **Comentarios en las tareas #20 a #23** (antes de que empezaran). El límite de 300 líneas de la especificación no había pasado al texto de ninguna tarea. Se añadió a mano en las #20, #21 y #22, con un test más para la #21 y una precisión sobre el fundido en la #23.
2. **Cambios pedidos en el PR #30** (06:32:50). Al volver a un proyecto ya visitado, las fichas se animaban si los issues llegaban después que el índice, y la especificación pide que no se anime al cambiar de proyecto. El revisor lo había señalado con severidad media, pero aprobó. Se corrigió en una ronda.

### Cómo se comprobó

- **Estado real (#18):** el código del PR, con los datos reales de los dos proyectos, corrigió los cinco issues atrasados: el #1 de `panel` y los #1, #4, #26 y #31 de `proyecto-prueba`.
- **Agentes activos (#19):** se reprodujo cada 2 s el historial de etiquetas y ejecuciones de los issues #16 a #19 y se comparó con los trabajos que corrieron. Se detectó todo el tiempo de trabajo de cuatro agentes, y 248 de los 304 s del verificador, porque su etiqueta se pone después de que arranque y se quita antes de que acabe.
- **Interfaz (#20 a #23):** cada PR se compiló en local y se probó en Chromium con la red simulada, y el #20 también con datos reales: errores 500 y 403, respuestas tardías, pestaña oculta, cupo agotado, movimiento reducido, 1280 y 320 px.
- **Panel publicado** (06:44): «En vivo · leído a las 06:44 UTC», 16 issues en Hecha en `panel` y 14 en `proyecto-prueba`, sin errores ni desbordes.

### Lo que enseñó

- **Una regla de la especificación que no está en la tarea no llega al implementador.** Solo recibe el texto de su tarea y sus comentarios. Los límites de tamaño hay que pedir que se copien en cada tarea.
- **El margen de 300 líneas funcionó.** Las tareas #21 y #23 tuvieron una segunda ronda y acabaron en 344 y 279 líneas, sin llegar a las 400.
- **El implementador no siempre ve fallar el test.** En las #18 y #19 reconoció que no lo ejecutó antes de escribir el código, aunque su rol lo exige.

### Lo que queda sin resolver

- (Resuelto en la especificación 3, PR #40.) Si falla la lectura de los issues, un agente puede seguir marcado «trabajando» hasta la siguiente lectura buena. Con el cupo agotado puede durar hasta una hora.
- (Resuelto en la especificación 3, PR #40.) Si el panel se abre en una pestaña oculta, hace igualmente la primera lectura.
- (Resuelto en la especificación 3, PR #41.) La animación de una ficha puede cortarse si el índice llega justo después de los issues y trae cambios.
- El implementador volvió a tener `Bash` denegado, de 1 a 3 veces en 8 de sus 9 ejecuciones. Sigue sin mirarse qué orden intentaba.
- Las animaciones no se han visto en el panel publicado con un agente trabajando de verdad, solo con datos simulados. Tampoco se ha probado en Firefox ni en Safari.
- La tercera especificación, la de métricas, está sin escribir. (Hecha: es la siguiente sección.)

## Especificación 3: métricas

[Especificación #32](https://github.com/jordin-garcia/panel/issues/32), «Métricas»: gráficas de costo, herramientas y delegación, más los tres defectos que dejó «En vivo». El borrador está en [2026-12-23-panel-metricas.md](superpowers/specs/2026-12-23-panel-metricas.md). Todo pasó el 2026-12-24. La factory corrió con la versión `76c4d14`, y esta especificación sirvió también para comprobar sus dos cambios.

| Hora | Qué pasó |
|---|---|
| 02:14:13 | `factory:lista` |
| 02:17:32 | Plan de 7 tareas, `factory:plan-propuesto`. 26 turnos, 130 s, 0,7255 USD |
| 02:35:35 | La persona operadora aprueba el plan |
| 04:59:16 | Especificación en `factory:hecha` y cerrada |

| Tarea | PR | Tamaño | Rondas | Fusión | Costo |
|---|---|---|---|---|---|
| [#33](https://github.com/jordin-garcia/panel/issues/33) Defectos de lectura | [#40](https://github.com/jordin-garcia/panel/pull/40) | +98 −8, 3 archivos | 1 | 02:52:34 | 0,7963 USD |
| [#34](https://github.com/jordin-garcia/panel/issues/34) Defecto de la animación | [#41](https://github.com/jordin-garcia/panel/pull/41) | +97 −3, 4 | 1 | 03:02:41 | 0,6171 USD |
| [#35](https://github.com/jordin-garcia/panel/issues/35) Lógica de costos y herramientas | [#42](https://github.com/jordin-garcia/panel/pull/42) | +204 −5, 8 | 1 | 03:12:36 | 0,5837 USD |
| [#36](https://github.com/jordin-garcia/panel/issues/36) Bloque «Costo» | [#43](https://github.com/jordin-garcia/panel/pull/43) | +259 −5, 10 | 3: una por el revisor y otra por la persona | 04:11:00 | 1,7116 USD |
| [#37](https://github.com/jordin-garcia/panel/issues/37) Bloque «Herramientas» | [#44](https://github.com/jordin-garcia/panel/pull/44) | +89 −1, 3 | 1 | 04:20:10 | 0,4352 USD |
| [#38](https://github.com/jordin-garcia/panel/issues/38) Lectura de `metricas.json` | [#45](https://github.com/jordin-garcia/panel/pull/45) | +262 −9, 6 | 2, por el revisor | 04:45:41 | 1,2298 USD |
| [#39](https://github.com/jordin-garcia/panel/issues/39) Bloque «Delegación» | [#46](https://github.com/jordin-garcia/panel/pull/46) | +287 −6, 8 | 1 | 04:56:21 | 0,7401 USD |

- **Tiempo:** 2 h 45 min 3 s desde `factory:lista` hasta el cierre, con las esperas incluidas.
- **Costo estimado:** 6,8394 USD en 21 ejecuciones con agente: 1 planificación (0,7255), 10 implementaciones (2,1247) y 10 revisiones (3,9892).
- **Métricas acumuladas de `panel`:** 21 tareas hechas, 0 bloqueadas, 1,33 rondas y 0,8930 USD por tarea, sin problemas tras el merge. Criterio de delegación: 21 tareas de riesgo bajo, 17 aprobadas sin cambios (80,9 %), `cumple: false`. Ya hay tareas suficientes; falta llegar al 90 %.

### Los dos cambios de `76c4d14`

| Qué se esperaba | Resultado |
|---|---|
| El planificador copia los límites de la especificación en cada tarea | **Funciona.** El límite de 300 líneas, los archivos que no se tocan y la prohibición de dependencias están en 7 de 7 tareas. En la especificación 2, las 300 líneas no estaban en ninguna. No hizo falta ningún comentario a mano |
| El implementador declara el test que vio fallar | **Lo declara en 7 de 7 tareas**, y al ejecutar los tests de cada PR con los archivos modificados en su versión anterior, en los siete hay tests que fallan sin el cambio. Pero declarar no es cumplir siempre: en la #38 reconoce que escribió `metricas.ts` antes de ejecutar su test, así que ese no lo vio fallar |

El texto del PR no se actualiza en las rondas de cambios: lo que declara es de la primera.

### Quién revisó

La persona operadora aprobó la especificación y el plan. Los siete PR los revisó y aprobó Claude Code desde su cuenta, con un encargo general de aprobar lo que estuviera correcto. La petición de cambios del #43 la autorizó ella.

### Intervenciones adicionales

1. **Cambios pedidos en el PR #43** (04:02:31), por dos fallos que no vieron ni el CI ni el revisor:
   - Las barras de los issues de menos de 1 USD se pintaban más cortas de lo debido: la de la tarea #32 de `proyecto-prueba` medía 212 px en lugar de 535. `flex-grow` recibía los dólares, y si la suma es menor que 1 no se reparte todo el ancho.
   - El panel podía quedarse en «Leyendo datos…» si la pestaña pasaba a verse justo mientras cargaba. El defecto venía del PR #40 y estuvo publicado desde las 02:52 hasta la fusión del #43.

### Cómo se comprobó

- **Cada PR:** `npm run verificar` en local, y sus tests contra el código anterior.
- **Defectos:** se reprodujeron con tests propios antes de escribir la especificación, y pasan desde el PR #41.
- **Cifras:** el costo, los usos por herramienta y el criterio se calcularon aparte con los datos reales y coinciden.
- **Interfaz (#36, #37 y #39):** compilada en local y medida en Chromium con datos reales, a 1280 y 320 px, y la #36 y la #39 también a 700.
- **Panel publicado** (04:59): los tres bloques en los dos proyectos, 24 issues en Hecha en `panel`, sin desbordes a 1280, 700 y 320 px y sin errores en la consola.

### Lo que enseñó

- **Un test de estilos no ve lo que se pinta.** El ancho de las barras estaba bien en el DOM y mal en la pantalla. Con las gráficas hay que medir en un navegador.
- **El revisor encuentra tests que no prueban nada.** En la #38 rechazó uno que habría pasado con el código mal. No ve, en cambio, los fallos de dibujo ni las carreras entre eventos.
- **Dos descuidos de quien revisaba:** el PR #40 se aprobó con la carrera de la pestaña sin detectar, y el #42 se aprobó en la misma orden que comprobaba las cifras, antes de leerlas. Coincidían, pero la aprobación va siempre en un paso aparte.

### Lo que queda sin resolver

- El implementador tuvo `Bash` denegado de 1 a 4 veces en sus 10 ejecuciones. Por lo que cuenta en los PR #40 y #45, algunas veces intentaba `git diff` para medir el tamaño del cambio y ver el código de salida de una orden. No puede medir el límite de 300 líneas y lo estima. (Investigado el 2026-12-25: `git diff --stat` solo sí se permite; se deniega al combinarlo con `git add` o `cd`. Lo demás eran archivos creados con heredoc y `echo $?`. Se corrigieron las instrucciones del rol y se registra el tipo de cada denegación; falta verlo en una ejecución real.)
- Los datos de `raw.githubusercontent.com` pueden llegar con hasta 5 minutos de retraso, así que «Métricas» va algo por detrás de la línea.
- Las animaciones siguen sin verse en el panel publicado con un agente trabajando, y no se ha probado en Firefox ni en Safari.
