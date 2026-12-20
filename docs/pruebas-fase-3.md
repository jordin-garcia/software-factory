# Pruebas de la fase 3: el panel

La fase 3 es el primer producto que construye la factory sin código escrito a mano: [`panel`](https://github.com/jordin-garcia/panel), un sitio estático publicado en https://jordin-garcia.github.io/panel/. El criterio de la fase es que el panel esté publicado y muestre sus propias tareas.

Todo pasó el 2026-12-20 y las horas son UTC. Las de fusión y cierre salen de la API (`mergedAt`, `closedAt`). Las de los cambios de etiqueta salen del comentario de transición o de cuando se vio el cambio, consultando cada 20 o 30 s. El costo es la estimación de Claude Code (`total_cost_usd`) que guarda el índice de `factory-datos`: con la suscripción no se paga por uso. El cupo es la utilización de las ventanas de Claude al empezar cada rol, y la contamina el uso interactivo de la misma cuenta.

Intervenciones: solo se anotan las que no son aprobar un plan o un PR.

## Antes de la especificación

**De dónde lee el panel.** Se comprobó a mano antes de escribir nada:

- `raw.githubusercontent.com` responde con CORS `*` y `Cache-Control: max-age=300`, sin límite visible. De ahí salen `proyectos.json` y el `indice.json` de cada proyecto.
- La API de GitHub sin autenticar también tiene CORS `*`, pero solo da 60 peticiones por hora y por IP. **Una petición condicional que responde 304 también gasta cupo** (se midió: de 59 a 58). Por eso la primera especificación no usa la API.
- **El índice se queda atrás en dos casos:** el cierre de una especificación y los cambios de etiqueta a mano no dejan entrada. Los issues #1, #26 y #31 de `proyecto-prueba` figuran `en-curso` y el #4 `esperando-aprobacion`, aunque los cuatro están cerrados y en `factory:hecha`.

**Alcance.** La persona operadora pidió un panel gráfico y animado que muestre cómo trabaja la factory. Se eligió la dirección «planta» (una línea de montaje) en modo oscuro, a partir de dos maquetas. Para que cada tarea quepa en 400 líneas, sin tocar `.github/`, `.factory/` ni `package.json` y sin dependencias nuevas, el panel se partió en tres especificaciones:

1. **La línea:** estática, solo con datos de raw. Es la que cumple el criterio de la fase y la única que se ha hecho.
2. **En vivo:** estado real desde la API de issues, agentes activos desde la API de Actions, refresco y animaciones con `prefers-reduced-motion`.
3. **Métricas:** gráficas de costo, herramientas y delegación.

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

- **Dos criterios de la especificación siguen sin cumplirse:** a 320 px, la fila «Especificaciones en curso» desborda con 6 o más especificaciones, y los números de las fichas no usan la fuente de las cifras. Están anotados para la especificación 2.
- **El panel muestra estados atrasados.** La especificación #1 sale «en curso» aunque está cerrada, y en `proyecto-prueba` salen #1, #26 y #31 «en curso» y #4 en Aprobar. Es la limitación del índice que se vio antes de empezar. La especificación 2 lee el estado real desde la API.
- **El implementador tuvo `Bash` denegado** de 1 a 3 veces en cada una de sus 10 ejecuciones. Ninguna falló por eso, pero no se ha mirado qué orden intentaba.
- **Entre 320 y 720 px, la línea vertical se hace muy grande:** a 622 px de ancho, el SVG mide 541 × 1328 px. Funciona, pero es mejor limitar su ancho en la especificación 2.
- **El e2e de la fila con 8 especificaciones no llegó a `main`:** estaba en el parche bloqueado.
- **Los criterios se comprobaron por los tests del CI**, y a mano solo lo que se ve en el navegador. Solo se probó en el navegador integrado de la aplicación (Chromium), no en Firefox ni Safari.
- No se ejercieron: el bloqueo por `maxRondas`, la pausa por cupo y el aviso de `main` rota.

## Restos

- **En GitHub:** nada de la prueba. `panel` es el producto y se queda. Sus issues #1 a #8 están cerrados como hechos y las ramas de los PR #9 a #15 se borraron al fusionarse. `panel` solo tiene las ramas `main` y `factory-datos`, y `FACTORY_APROBACION_DELEGADA` sigue en `false`.
- **En local:** las maquetas, los índices descargados y un clon de `panel` para compilar los PR quedaron en la carpeta temporal de la sesión, fuera del repositorio. Los servidores de maquetas y de vista previa ya están parados.
