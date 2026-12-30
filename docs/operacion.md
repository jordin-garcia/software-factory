# Operación de la factory

Guía para la persona operadora: cómo se trabaja con un proyecto de la factory día a día y qué hacer cuando algo se para. El porqué de cada regla está en la [spec](superpowers/specs/2026-11-24-software-factory-design.md), el [plan](superpowers/plans/2026-11-24-software-factory.md) y [supuestos.md](supuestos.md). Las credenciales están en [identidades.md](identidades.md).

En los comandos, `R` es el repositorio del proyecto, por ejemplo `jordin-garcia/proyecto-prueba`. En Git Bash, añade `< /dev/null` a los comandos de `gh`, salvo a `gh secret set`, que lee el valor de la entrada estándar. En PowerShell no hace falta.

## El ciclo de una especificación

1. Una persona con escritura abre un issue con la plantilla «Especificación» y le pone `factory:lista`.
2. El planificador propone un plan en un comentario: `factory:plan-propuesto`.
3. La persona lo aprueba (`factory:plan-aprobado`) o lo rechaza (comenta qué cambiar y vuelve a `factory:lista`).
4. La factory crea un issue por tarea y libera la primera. La especificación queda en `factory:en-curso` y las demás tareas, en `factory:pendiente`.
5. Por cada tarea, el implementador abre un PR en `factory/tarea-<n>` y el revisor lo revisa. Si pide cambios, vuelve al implementador, como mucho `maxRondas` veces.
6. Con la revisión aprobada y los checks en verde, la tarea espera a una persona (`factory:esperando-aprobacion`). Al aprobar el PR, la puerta publica `factory/aprobacion` y GitHub lo fusiona solo.
7. El verificador espera al CI y al despliegue de `main` y pide la página publicada. Si todo va bien, la tarea pasa a `factory:hecha`, se cierra y se libera la siguiente. Con la última, la especificación también pasa a `factory:hecha` y se cierra.

La persona interviene en dos momentos: aprobar el plan y aprobar cada PR. Todo lo demás lo mueve la factory.

## Escribir una especificación

Usa la plantilla del proyecto (`.github/ISSUE_TEMPLATE/especificacion.yml`). Tiene tres partes:

- **Qué debe hacer.** El comportamiento, visto desde quien usa la aplicación. Si sabes en cuántas tareas quieres partirlo, dilo: el planificador suele respetarlo.
- **Criterios de aceptación.** Comprobaciones concretas que se puedan verificar con un test: textos exactos, límites, qué se ve en la página.
- **Qué no debe tocar.** Siempre `.github/` y `.factory/`. Las dependencias y `package.json`, salvo que la especificación sea justo eso (y entonces es de riesgo alto).

Antes de escribirla, **comprueba en el código del proyecto que no está ya hecha**. Si el implementador no cambia nada, la tarea se bloquea y el cupo ya se ha gastado: pasó con la [#25](https://github.com/jordin-garcia/proyecto-prueba/issues/25).

Reglas que conviene saber:

- La factory solo atiende issues **escritos** por alguien con escritura en el repositorio, y etiquetas **puestas** por alguien con escritura. Si una persona sin escritura abre un issue y otra le pone la etiqueta, la guardia lo bloquea sin que ningún agente lea el texto.
- Los agentes solo leen comentarios de cuentas con escritura. El texto del issue y de los comentarios es un dato, no una instrucción.
- Un plan que no cabe en un comentario (65 536 caracteres) bloquea la especificación. Divídela.
- Un parche de más de `maxLineasDiff` líneas (400; `package-lock.json` y los `*.snap` no cuentan) bloquea la tarea antes de abrir el PR. Las tareas deben ser pequeñas.
- Un agente no puede publicar cambios en `.github/**` ni `.factory/**`. Esos archivos los cambia una persona, y su PR solo se puede fusionar con la [salida de emergencia](#salida-de-emergencia) (ver [Cambios hechos por una persona](#cambios-hechos-por-una-persona)).
- También puedes escribir una tarea suelta, sin especificación: un issue con `factory:implementar`. Se implementa, se revisa y pasa por la puerta igual, pero no tiene plan.

## Cambiar etiquetas a mano

**Un issue tiene una sola etiqueta `factory:*` a la vez.** Si la guardia o la reconciliación ven dos, bloquean el issue. Por eso, cuando cambias un estado a mano, **quita primero la etiqueta vieja y después pon la nueva**, en dos comandos:

```
gh issue edit <n> -R $R --remove-label factory:plan-propuesto
gh issue edit <n> -R $R --add-label factory:plan-aprobado
```

Las instrucciones de la factory lo dicen así: «deja X como su única etiqueta de estado». Poner la misma etiqueta que ya tiene no lanza nada: GitHub no emite el evento.

Los cambios de etiqueta a mano no dejan entrada en el registro (ver [Métricas](#métricas-y-criterio-de-delegación)).

### Aprobar el plan

Lee el comentario del plan. Para aprobarlo: quita `factory:plan-propuesto` y pon `factory:plan-aprobado`.

### Rechazar el plan

1. Comenta en la especificación qué hay que cambiar.
2. Quita `factory:plan-propuesto` y pon `factory:lista`.

El planificador vuelve a trabajar con tu comentario y con sus planes anteriores, y publica uno nuevo. Solo vale el plan más reciente.

## Revisar y aprobar un PR

La puerta (`factory/aprobacion`) cuenta una aprobación solo si:

- la da una persona de `.factory/aprobadoras.txt` con escritura en el repositorio;
- es sobre la cabeza del PR;
- se empezó y se envió **más de 60 segundos después de la última subida** a la rama (una revisión abierta antes y enviada después no vale);
- y no se ha editado después.

Si no se cumple, el check lo dice: «vuelve a aprobar». Esto existe porque GitHub mueve las aprobaciones a un commit nuevo cuando el diff del PR no cambia ([supuestos.md, Tarea 16](supuestos.md#puerta-de-aprobación-tarea-16-2026-12-01)).

```
gh pr review <pr> -R $R --approve
```

Con la fusión automática activada, GitHub fusiona el PR unos segundos después de que la puerta publique `success`.

Si el PR está por detrás de `main` (otro PR se fusionó antes), la protección no deja fusionarlo. Ponlo al día, espera a que acabe el CI del commit nuevo y a que pase más de un minuto, y apruébalo entonces:

```
gh pr update-branch <pr> -R $R
```

### Pedir cambios como persona

```
gh pr review <pr> -R $R --request-changes --body "Qué hay que cambiar"
```

Solo cuenta si estás en `aprobadoras.txt` y tienes escritura. La puerta devuelve la tarea a `factory:cambios-pedidos` y el implementador trabaja con tu revisión. Esa ronda **no cuenta** para `maxRondas`: solo cuentan las peticiones del revisor. Después, el revisor vuelve a revisar y la tarea vuelve a esperar tu aprobación.

Mientras tu petición siga pendiente, la aprobación delegada no deja pasar ese PR. Si tu petición es sobre la cabeza del PR, tampoco la deja pasar la aprobación de otra persona. Si es sobre un commit anterior, otra aprobadora sí puede aprobar la cabeza.

## Qué significa cada etiqueta

| Etiqueta | Tipo | Significado | Quién la quita |
|---|---|---|---|
| `factory:lista` | especificación | Lista para planificar: lanza el planificador | La factory, al proponer el plan |
| `factory:plan-propuesto` | especificación | Hay un plan esperando | Una persona: aprueba o rechaza |
| `factory:plan-aprobado` | especificación | Se crean las tareas | La factory |
| `factory:en-curso` | especificación | Sus tareas están en marcha | La factory, al terminar la última |
| `factory:pendiente` | tarea | Espera a que termine la anterior | La factory, al liberarla |
| `factory:implementar` | tarea | Lanza el implementador | La factory, al abrir el PR |
| `factory:en-revision` | tarea | Lanza el revisor | La factory |
| `factory:cambios-pedidos` | tarea | Vuelve al implementador | La factory |
| `factory:esperando-aprobacion` | tarea | Revisión y checks en verde: espera a una persona | La puerta y el verificador |
| `factory:fusionada` | tarea | PR fusionado; falta verificar `main` | El verificador |
| `factory:hecha` | las dos | Terminada y verificada | Nadie |
| `factory:bloqueada` | las dos | Necesita a una persona | Una persona |
| `factory:en-pausa` | las dos | Sin cupo, apagada o fuera de horario | La reconciliación, sola |

Cada cambio de estado de la factory deja un comentario de la aplicación con el origen (`sistema`, `revisor` o `persona`) y el motivo. Ese comentario es lo primero que hay que leer.

## Qué hacer en `factory:bloqueada`

1. **Lee el último comentario de la aplicación.** Dice por qué se bloqueó y, casi siempre, qué hacer.
2. **Arregla la causa.**
3. **Deja como única etiqueta de estado aquella en la que tiene que seguir**: quita `factory:bloqueada` y pon la otra. Si pones la nueva sin quitar la vieja, la guardia ve dos estados y vuelve a bloquear.

Causas frecuentes:

| Motivo | Qué hacer |
|---|---|
| Más de una etiqueta de estado | Deja solo la correcta |
| El autor del issue no tiene escritura | Si el texto es de fiar, una persona con escritura copia la especificación en un issue nuevo |
| El agente no cambió nada | Comprueba si la tarea ya estaba hecha. Si lo estaba, cierra el issue. Si no, aclara la tarea en un comentario y vuelve a `factory:implementar` |
| El parche toca `.github/**` o `.factory/**` | Ese cambio lo hace una persona. Reescribe la tarea sin él |
| El parche supera `maxLineasDiff` | Divide la tarea |
| Se llegó a `maxRondas` con el revisor | Lee las revisiones. Arregla tú el PR o aclara la tarea, y vuelve al estado que toque. Desbloquear no reinicia la cuenta: cada desbloqueo da una ronda más |
| El plan no vale o no se puede leer | Vuelve a `factory:lista` para pedir otro |
| `main` no está sana tras el merge | Ver abajo |
| Bloqueada por la reconciliación | Ver [Reconciliación](#reconciliación) |

**`main` no está sana.** El verificador abre un aviso: un issue de la aplicación sin etiquetas, con el PR en el título. No lo implementa ningún agente: si le pones una etiqueta, se bloquea. Para seguir:

1. Arregla `main`: con una tarea nueva escrita por ti o, si es urgente, con un PR tuyo por la [salida de emergencia](#salida-de-emergencia).
2. Cierra el aviso.
3. En la tarea: deja `factory:hecha` como su única etiqueta de estado.
4. **Después**, en la especificación: deja `factory:plan-aprobado`. Así se libera la siguiente tarea. Si era la última, deja `factory:hecha` en la especificación y ciérrala.

Una tarea bloqueada para la cola de su especificación hasta que una persona la mueve.

## Encender, apagar y horario

La factory de cada proyecto tiene tres variables del repositorio. Las cambia quien lo administra.

| Variable | Valores | Efecto |
|---|---|---|
| `FACTORY_ACTIVA` | `true` / `false` | Con `false`, ningún rol con agente arranca |
| `FACTORY_HORARIO` | `HH-HH`, por ejemplo `08-20` | Franja en la que pueden arrancar los agentes. Incluye la hora de inicio y excluye la de fin. Si el inicio es mayor, cruza la medianoche. Todo el día es `00-24` |
| `FACTORY_ZONA_HORARIA` | Zona IANA, por ejemplo `UTC` o `America/Mexico_City` | Zona de `FACTORY_HORARIO` |

### Apagar

```
npx tsx scripts/cli/apagar.ts --proyecto proyecto-prueba
```

Pone `FACTORY_ACTIVA=false`. Lo que ya está en curso no se cancela. A partir de ahí, cada rol con agente que tocaría arrancar pasa a `factory:en-pausa` con «la factory está apagada». La puerta, el verificador y la reconciliación siguen funcionando: no gastan cupo.

### Encender

```
npx tsx scripts/cli/encender.ts --proyecto proyecto-prueba
```

Pone `FACTORY_ACTIVA=true` y lanza `factory.yml` por `workflow_dispatch`, que solo ejecuta la reconciliación. Esa reconciliación reanuda **como mucho una tarea en pausa**, y ninguna si hay otro run de `factory.yml` en cola o en curso. Las demás esperan a la siguiente vuelta: la del `schedule` (cada 30 minutos en teoría; en `proyecto-prueba`, con 5 a 11 horas de retraso, y a veces más) o un nuevo `encender` cuando acabe el run.

Los dos scripts se ejecutan en tu máquina, desde este repositorio, con tu token: `GH_TOKEN` si existe o, si no, tu sesión de `gh`. Necesitan Variables en escritura en el proyecto, y `encender` también Actions (con `gh`, el alcance `repo`). Solo tocan proyectos de `proyectos.json`.

Si `encender` dice que el flujo está desactivado: GitHub desactiva un flujo con `schedule` tras 60 días sin actividad en un repositorio público, y entonces no corre con ningún evento. Actívalo en la pestaña Actions del proyecto o con `gh workflow enable factory.yml -R $R`, y vuelve a lanzar `encender`.

Si `gh workflow run` o el lanzamiento responden HTTP 500, se puede lanzar a mano con la API:

```
gh api -X POST repos/$R/actions/workflows/factory.yml/dispatches -f ref=main
```

### Cambiar el horario

```
gh variable set FACTORY_HORARIO -R $R --body 08-20
gh variable set FACTORY_ZONA_HORARIA -R $R --body America/Mexico_City
```

Fuera de horario, los roles con agente pasan a `factory:en-pausa` con «la factory está fuera de horario» y la reconciliación los reanuda al entrar en la franja. Un horario mal escrito hace fallar la guardia: compruébalo antes.

## Reconciliación

Cada vez que corre `factory.yml` por `schedule` o `workflow_dispatch`, el trabajo `reconciliar` recorre los issues abiertos con una etiqueta `factory:*`:

- **Dos estados:** lo bloquea.
- **En pausa:** si la factory puede trabajar, lo devuelve al estado del que venía.
- **Un estado que avanza solo** (`lista`, `plan-aprobado`, `implementar`, `en-revision`, `cambios-pedidos`, `fusionada`) parado más de 6 horas: lo reintenta una vez; a la segunda, lo bloquea.
- **`factory:en-curso`:** libera la tarea que toca o completa la especificación.
- **`factory:esperando-aprobacion` con el PR ya fusionado** hace más de 6 horas: vuelve a lanzar el verificador.
- **PR abiertos de la factory:** `reconciliar-puerta` vuelve a evaluar la puerta en cada uno.

Arranca como mucho un rol con agente por vuelta.

### Cuando la reconciliación bloquea algo

El comentario lleva el motivo. Los casos:

| Motivo | Qué hacer |
|---|---|
| Parado más de 6 h y ya se reintentó | Mira el último run del rol en Actions (fallo de `npm ci`, del token o del runner). Arregla la causa y deja el estado como única etiqueta: eso da otro reintento |
| En pausa y no se sabe a qué estado volver | Mira los comentarios de transición y deja como única etiqueta el estado en que debe seguir |
| Pausado 3 veces en el mismo estado sin avanzar | Suele ser falta de cupo o un run que se cancela. Espera a que se reinicie la ventana de cupo, y deja el estado como única etiqueta |
| La última etiqueta la puso alguien sin escritura, o no se sabe quién | Comprueba el historial del issue. Si es de fiar, ponla tú |
| No encuentra el PR fusionado, o el verificador no lo acepta | El PR no lo abrió la aplicación, no fue a `main` o no es de `factory/tarea-<n>`. Verifica `main` a mano y deja `factory:hecha` |
| Especificación en `factory:en-curso` atascada (no se sabe qué tarea toca, o una tarea no es de esta especificación) | Corrige las tareas según dice el comentario y deja `factory:plan-aprobado` en la especificación |

Si `reconciliar` termina en rojo, uno de los issues falló, pero los demás se atendieron. El registro del run dice cuál.

## Añadir una persona colaboradora

Hay dos niveles:

1. **Que pueda pedir trabajo** (escribir especificaciones, poner etiquetas, comentar para los agentes): necesita **escritura** en el repositorio.
   ```
   gh api -X PUT repos/$R/collaborators/<login> -f permission=push
   ```
   La persona tiene que aceptar la invitación. Con escritura recibe también, en la práctica, los secretos del repositorio: los puede usar cualquier flujo que escriba. Dala solo a quien confíes.
2. **Que pueda aprobar PR**: además, su cuenta en `.factory/aprobadoras.txt`, una por línea. Ese archivo no lo puede cambiar un agente: lo cambia una persona con un PR que se fusiona por la [salida de emergencia](#salida-de-emergencia). Si alguna línea no es una cuenta válida (por ejemplo `@ana` o `x[bot]`), no vale ninguna y la puerta no aprueba nada.

Para quitar a alguien, haz lo contrario: sácalo de `aprobadoras.txt` y después quita su acceso (`gh api -X DELETE repos/$R/collaborators/<login>`).

## Aprobación delegada

Con `FACTORY_APROBACION_DELEGADA=true` en un proyecto, la puerta aprueba sola un PR si:

- es el PR de una tarea (`factory/tarea-<n>`);
- el riesgo es bajo (no toca `.github/`, `.factory/`, `.claude/`, `AGENTS.md`, `CLAUDE.md`, `docs/agentes/`, migraciones, `package.json`, el lockfile ni las `rutasSensibles` de `.factory/config.json`);
- todos los checks obligatorios están en `success`;
- la tarea está en `factory:esperando-aprobacion`;
- `factory/revisor` de la aplicación está en `success` sobre la cabeza;
- y no hay una petición de cambios pendiente de una persona.

Lo de riesgo alto sigue esperando a una persona.

**Cuándo activarla.** Cuando `metricas.json` del proyecto diga `"cumple": true`: al menos 20 tareas de riesgo bajo, el 90 % o más aprobadas sin cambios y ningún problema tras el merge.

```
gh variable set FACTORY_APROBACION_DELEGADA -R $R --body true
```

Para desactivarla, `--body false`. La puerta solo la aplica si el valor es exactamente `true`.

Un PR aprobado por la vía delegada no tiene ninguna revisión de una persona. La entrada de la puerta en el índice lleva `via: "delegada"`. Se probó en vivo en el Step 7 de [pruebas-fase-2.md](pruebas-fase-2.md).

## Métricas y criterio de delegación

Cada vez que `registrar` añade una entrada al índice, escribe `ejecuciones/metricas.json` en la rama `factory-datos` del proyecto, en el mismo commit.

```
gh api "repos/$R/contents/ejecuciones/metricas.json?ref=factory-datos" -H "Accept: application/vnd.github.raw"
```

El índice completo, una entrada por ejecución, está en `ejecuciones/indice.json` de la misma rama.

| Campo | Significado |
|---|---|
| `metricas.tareasHechas` | Tareas cuyo último estado registrado es `factory:hecha` |
| `metricas.tareasBloqueadas` | Tareas cuyo último estado registrado es `factory:bloqueada` |
| `metricas.rondasPorTarea` | Media de veces que terminó el implementador en las tareas hechas. Una tarea sin cambios pedidos da 1 |
| `metricas.costoEstimadoPorTareaUsd` | Media del costo estimado (`total_cost_usd` de Claude Code) de las tareas hechas. Es una estimación: con la suscripción no se paga por uso |
| `metricas.turnosPorTarea` | Media de turnos de agente de las tareas hechas |
| `metricas.pausasPorCupo` | Ejecuciones de agente que acabaron en pausa: cupo agotado o trabajo cancelado sin salida. Cuenta también las de especificaciones |
| `metricas.problemasTrasMerge` | Tareas en las que el verificador encontró `main` mal |
| `metricas.cupo.cincoHoras`, `metricas.cupo.sieteDias` | Utilización de cada ventana del cupo, de 0 a 1: `media`, `maximo` y cuántas ejecuciones la midieron (`mediciones`). `null` si ninguna. Cuenta también las de especificaciones |
| `criterio.tareasRiesgoBajo` | Tareas verificadas en las que todas las entradas de la puerta dicen riesgo bajo |
| `criterio.aprobadasSinCambios` | De esas, las que aprobó una persona sin pedir cambios |
| `criterio.porcentaje` | `aprobadasSinCambios / tareasRiesgoBajo`, truncado a un decimal |
| `criterio.problemasTrasMerge` | Problemas tras el merge entre las tareas de riesgo bajo |
| `criterio.cumple` | Si se cumplen los tres umbrales |
| `criterio.minimoTareas`, `criterio.minimoPorcentaje` | Los umbrales: 20 y 90 |

**Límites de las métricas:**

- **Los cambios de etiqueta a mano no dejan entrada.** Si el verificador bloquea una tarea y una persona la da por hecha, las métricas la siguen contando como bloqueada y sus costos y rondas quedan fuera de las medias. El criterio sigue contando el problema.
- **Una tarea solo cuenta para el criterio si el verificador miró `main`** (`sana` en `true` o `false`). Una tarea cerrada a mano, o cuyo verificador falló después de decidir, no cuenta.
- **`cumple` baja después de activar la delegación.** Las tareas aprobadas por la vía delegada no cuentan como aprobadas por una persona. El criterio sirve para decidir si se activa, no para vigilarla después.
- **«Aprobadas por la persona operadora» significa «aprobadas por cualquier persona de `aprobadoras.txt`».** La puerta no guarda quién aprobó.
- **El archivo solo se reescribe cuando entra una entrada nueva.** Si cambia la fórmula, no se actualiza hasta la siguiente.
- **El cupo se mide al empezar cada rol, no lo que gasta**, y lo contamina el uso interactivo de la misma cuenta. La media y el máximo son de todo el índice. El valor de cada ejecución, con la hora en que se reinicia cada ventana, está en `datos.cupo` de su entrada.

**Modelos.** `modelo` de cada entrada del índice es el alias configurado (`opus`, `sonnet`). `datos.modelos` dice qué modelos respondieron de verdad, por ejemplo `["claude-opus-5-6"]`. Lo normal es uno; hay más si Claude Code cambió de modelo a mitad. No está si ninguno llegó a responder, ni en las entradas anteriores a este cambio. Un alias puede pasar a otro modelo al subir la versión de Claude Code: compara `datos.modelos` antes y después.

**Permisos denegados.** `permisosDenegados` de cada entrada del índice dice qué herramienta se denegó, y `datos.denegaciones`, cuántas veces de cada tipo: `heredoc`, `codigo-salida`, `cambio-carpeta`, `git-escritura`, `git`, `archivos`, `otro` y `otra-herramienta`. Solo está si hubo alguna. La orden no se guarda, porque el índice es público. Si una orden encaja en varios tipos, cuenta en el primero de esa lista.

## Revisor externo

El hueco está vacío: `"revisorExterno": "ninguno"` en `.factory/config.json`, y `REVISORES` en `scripts/lib/revisor-externo/indice.ts` no tiene ninguno. Copilot del plan de estudiante no revisa PR: acepta la petición y no hace nada ([supuestos.md, supuesto 3](supuestos.md#resumen)).

Para conectar uno:

1. En la factory, crea `scripts/lib/revisor-externo/<nombre>.ts` con un objeto que cumpla `RevisorExterno` (`tipos.ts`): `solicitar` pide la revisión y `recoger` devuelve sus comentarios sobre un commit, o `null` si aún no ha respondido. Si el proveedor puede aceptar la petición sin hacer nada, `solicitar` tiene que comprobar después que la petición existe.
2. Regístralo en `REVISORES` de `indice.ts`, con sus tests, como cualquier cambio de la factory.
3. Si necesita una credencial, créala tú (ver [identidades.md](identidades.md)). El trabajo `revisar-externo` usa el token de la aplicación con `pull-requests: write` para pedir la revisión, y su clave no puede llegar a los trabajos de agente. Para que llegue al trabajo hace falta:
   - declararla en `workflow_call.secrets` de `despachador.yml` y pasarla solo a `revisar-externo`;
   - pasarla en el bloque `secrets:` del `factory.yml` de la plantilla;
   - guardarla en cada proyecto y añadirla a `SECRETOS_PRODUCTO` de `scripts/cli/crear-proyecto.ts` y a `nuevo-proyecto.yml`, para los proyectos nuevos;
   - anotarla en `identidades.md`.
4. Actualiza el despachador del proyecto (ver abajo).
5. En el proyecto, cambia `revisorExterno` a `<nombre>`. Es `.factory/`: lo cambia una persona con un PR que se fusiona por la [salida de emergencia](#salida-de-emergencia).

El revisor externo es consultivo: sus comentarios llegan al revisor de Claude, que es quien da el veredicto.

## Actualizar el despachador de los proyectos

Cada proyecto fija el despachador a un commit de la factory en su `factory.yml`. Para llevarle un commit nuevo de `main`:

```
gh workflow run actualizar-despachador.yml -R jordin-garcia/software-factory -f sha=<commit completo>
```

`sha` es opcional: vacío, usa el último commit de `main`. Si lo das, tiene que ser el SHA completo, de 40 caracteres en minúsculas: con uno abreviado, como `b627cbb`, el flujo falla. Sácalo con `git rev-parse <commit>`.

Si responde HTTP 500, con la API:

```
gh api -X POST repos/jordin-garcia/software-factory/actions/workflows/actualizar-despachador.yml/dispatches -f ref=main -f "inputs[sha]=<commit completo>"
```

Abre en cada proyecto de `proyectos.json` un PR `factory/despachador-<7 primeros caracteres del commit>` que escribe la plantilla de `factory.yml` de ese commit. Toca `.github/**`, así que lo aprueba una persona; la puerta lo atiende aunque no sea una tarea. No tiene fusión automática: cuando la puerta publique `success`, fusiónalo tú con `gh pr merge <pr> -R $R --squash`. No necesita la salida de emergencia. Revisa el diff: reescribe cualquier cambio a mano en el `factory.yml` del proyecto.

**Si la plantilla de `factory.yml` cambia**, el despachador de `main` del proyecto no la reconoce. Deja el PR en `failure` cada vez que corre por `workflow_run`, `status`, `schedule` o `encender`. Gana el último en publicar: si después de tu aprobación corre uno de esos, vuelve a aprobar. Mejor no lanzar `encender` mientras haya un PR del despachador abierto.

## Actualizar Claude Code

`actualizar-claude-code.yml` corre cada lunes (y a mano). Si hay una versión más nueva que `VERSION_CLAUDE_CODE`, la instala, pasa los tests y una prueba mínima en el sandbox, y abre en la factory el PR `factory/claude-code-<versión>`, que solo cambia esa constante. Si falla la instalación, los tests o la prueba, abre un issue con el paso que falló. Al abrir o actualizar un PR, cierra sin fusionar los que abrió la aplicación para versiones anteriores y borra sus ramas.

Para aceptarla: revisa el PR, fusiónalo y lleva el commit a los proyectos con `actualizar-despachador`. Hasta entonces, cada proyecto sigue con la versión de su commit fijado.

## Rotar secretos

Cómo se crea cada credencial y su calendario: [identidades.md](identidades.md). Lo que hay que añadir al rotar:

- **`CLAUDE_CODE_OAUTH_TOKEN` y `FACTORY_APP_PRIVATE_KEY` viven también en cada proyecto.** Al rotarlos, actualiza el secreto en la factory y en **cada repositorio de `proyectos.json`**:
  ```
  gh secret set CLAUDE_CODE_OAUTH_TOKEN -R jordin-garcia/software-factory
  gh secret set CLAUDE_CODE_OAUTH_TOKEN -R $R
  ```
  `gh` pide el valor por consola: no lo pegues en el comando. La clave de la aplicación tiene varias líneas y no se puede pegar así: léela del archivo, como en [identidades.md](identidades.md#1-aplicación-de-github-factory_app_id-factory_app_login-factory_app_private_key):
  ```
  Get-Content -Raw ruta\al\archivo.pem | gh secret set FACTORY_APP_PRIVATE_KEY -R $R
  ```
  En Git Bash: `gh secret set FACTORY_APP_PRIVATE_KEY -R $R < ruta/al/archivo.pem`.
  Primero genera la nueva, actualízala en todos los repositorios y **después** borra la vieja en la configuración de la aplicación.
- **`FACTORY_ADMIN_TOKEN` y `FACTORY_TABLERO_TOKEN` solo viven en la factory.** Crea el nuevo, reemplaza el secreto y revoca el viejo.
- Mientras un secreto de un proyecto es inválido, sus trabajos fallan. Para `CLAUDE_CODE_OAUTH_TOKEN`, apaga la factory del proyecto antes de rotar y enciéndela después. Para `FACTORY_APP_PRIVATE_KEY` no basta: la puerta, el verificador y la reconciliación la usan aunque la factory esté apagada. Por eso se rota sin borrar la vieja hasta el final.

### En los proyectos con servidor

Estas credenciales solo viven en el entorno de su proyecto o en su Worker. Primero se crea la nueva, luego se sustituye, se comprueba y **al final** se revoca la vieja. Dónde se crea cada una: [Preparar un proyecto con servidor](#preparar-un-proyecto-con-servidor).

| Credencial | Cómo se rota | Cómo se comprueba |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` de `produccion` | Token nuevo limitado a `<nombre>`; `gh secret set … --env produccion` | Lanza `desplegar` |
| `CLOUDFLARE_API_TOKEN` de `vista-previa` | Token nuevo limitado a `<nombre>-pruebas`; `gh secret set … --env vista-previa` | Relanza `vista-previa` en un PR abierto |
| `NEON_API_KEY` | Clave nueva limitada a `<nombre>-pruebas`; `gh secret set … --env vista-previa` | Relanza `vista-previa` en un PR abierto |
| `BASE_MIGRACION_URL` | Cambia en Neon la contraseña del dueño de la base de producción. La vieja ya no sirve para entrar, pero la aplicación no la usa. Si se ha filtrado, cierra además las sesiones abiertas, como se explica abajo. Guarda la dirección nueva, también la directa | Lanza `desplegar` |
| `BASE_URL` | Ver abajo | Lanza `desplegar` |

Se lanza con `gh workflow run desplegar.yml -R $R`. Para revocar sin sustituir, borra el token en Cloudflare o la clave en Neon: los flujos fallan, pero la aplicación publicada sigue funcionando.

**`BASE_URL`** corta el servicio entre los pasos 4 y 5. Sigue el orden: después del paso 4, `desplegar` no puede ir bien hasta que termine el 5. Antes de empezar, entra en Cloudflare con `npx wrangler@4.177.0 login`; al terminar, `npx wrangler@4.177.0 logout`.

**Los pasos 2 y 6 publican `main`.** Si se ha vuelto atrás, con `revertir` o solo al fallar un `desplegar`, y `main` conserva el fallo, volvería a producción aunque `desplegar` salga en verde: `/salud` no ve todos los fallos. Corrige antes `main`, por la [salida de emergencia](#salida-de-emergencia). Si la contraseña se ha filtrado, corta antes el acceso, como se dice más abajo.

1. [Para las fusiones](#parar-las-fusiones) hasta el final.
2. Lanza `desplegar` y sigue solo si termina en verde. Así la última versión es la publicada: si no, Cloudflare rechaza el paso 5. Si sale en rojo, arregla antes la causa.
3. Genera otra contraseña y prepara la dirección, como en los pasos [5](#5-la-base-de-producción) y [6](#6-la-conexión-de-la-aplicación) de la preparación.
4. Ejecuta otra vez el SQL de la preparación con la contraseña nueva. La vieja ya no sirve para entrar.
5. Cambia el secreto enseguida:
   ```
   npx wrangler@4.177.0 secret put BASE_URL --name <nombre>
   ```
6. Lanza `desplegar`. Cambiar el secreto crea una versión que no publicó la factory: si este despliegue falla, no hay vuelta atrás automática. Con él en verde, reanuda las fusiones.

**Si el paso 5 responde `Secret edit failed`,** la última versión no es la publicada. No lances `desplegar`: fallaría, porque la contraseña vieja ya no vale. Crea una versión con el secreto nuevo y publícala, con estas órdenes o en Cloudflare. De las dos formas lleva el código de la **última versión subida**, no el que está publicado: si se volvió atrás por un fallo de ese código, corrige antes `main`. Su `desplegar` saldrá en rojo, pero deja subida la versión corregida: espera a que termine antes de seguir.

```
npx wrangler@4.177.0 versions secret put BASE_URL --name <nombre>
npx wrangler@4.177.0 versions deploy <identificador>@100% --name <nombre>
```

El identificador lo escribe la primera orden. Después, sigue en el paso 6.

**Si la contraseña se ha filtrado,** no esperes: para las fusiones y haz ya los pasos 3 y 4. Reinicia después en Neon el cómputo de la rama principal de producción: cambiar la contraseña no cierra las sesiones abiertas, y el reinicio sí. Con el acceso cortado, la aplicación no funciona hasta el paso 5. Si se había vuelto atrás y `main` conserva el fallo, corrígelo ahora y espera a que termine su `desplegar`. Después, el 5, con la salida de arriba si lo rechaza, y el 6.

**No reviertas a una versión anterior al cambio de `BASE_URL`.** Cada versión conserva el secreto que tenía, así que volvería el viejo: `/salud` falla y `revertir` intenta volver a la versión que había. Para recuperar un código anterior, deshaz el cambio en `main` y despliega. No lo lances sin versión entre los pasos 5 y 6: elegiría una versión con el secreto anterior.

## Crear un proyecto

```
gh workflow run nuevo-proyecto.yml -R jordin-garcia/software-factory -f nombre=<nombre> -f descripcion="<una frase>" -f plantilla=web-estatica
```

| Plantilla | Para qué | Nombre |
|---|---|---|
| `web-estatica` (por defecto) | Un sitio sin servidor, publicado en GitHub Pages. Queda listo al terminar el flujo | Hasta 60 caracteres |
| `web-servidor` | Una aplicación con servidor (Cloudflare Workers) y base de datos (Neon). Después hay que [prepararla](#preparar-un-proyecto-con-servidor) | Hasta 40 caracteres |

Crea el repositorio público desde la plantilla, con `main` protegida, sus secretos y variables, las etiquetas, el primer issue y el registro en `proyectos.json`. El nombre lleva minúsculas, dígitos y guiones. La descripción no admite comillas dobles, barras invertidas, `<`, `>`, llaves, acentos graves ni saltos de línea, ni más de 200 caracteres.

Si falla a medias, relánzalo con los mismos datos: continúa donde estaba. Con otra plantilla se niega.

## Preparar un proyecto con servidor

De las cuentas vacías a `desplegar` en verde. Sigue el orden. Ningún secreto se escribe en un issue, en un commit ni en un comando. Qué puede hacer cada credencial está en [identidades.md](identidades.md#proyectos-con-servidor).

En los ejemplos el proyecto se llama `<nombre>`, y `R` es `jordin-garcia/<nombre>`. Hacen falta Node 22 y `gh`. De las consolas de Cloudflare y Neon se dice qué hay que conseguir, no qué botón pulsar: cambian.

### 1. Las cuentas y la factory (una sola vez)

1. Crea una cuenta de Cloudflare y otra de Neon. Basta con sus planes gratuitos.
2. En Cloudflare, elige el subdominio `workers.dev` de la cuenta. No lo cambies después: está en la dirección de cada proyecto.
3. Guarda en la factory el identificador de la cuenta de Cloudflare (32 caracteres hexadecimales) y el subdominio, sin `.workers.dev`. No son secretos:
   ```
   gh variable set CLOUDFLARE_ACCOUNT_ID -R jordin-garcia/software-factory --body <identificador>
   gh variable set CLOUDFLARE_SUBDOMINIO -R jordin-garcia/software-factory --body <subdominio>
   ```

### 2. El repositorio

[Crea el proyecto](#crear-un-proyecto) con `-f plantilla=web-servidor`. El flujo crea los entornos `produccion` y `vista-previa`, con sus reglas de rama y sin credenciales. La primera ejecución de `desplegar` termina en rojo y dice cuáles faltan: es lo esperado.

### 3. Los dos Workers

En Cloudflare, crea dos Workers vacíos, con el ejemplo más sencillo que ofrezca y sin conectarlos a un repositorio:

- `<nombre>`, el de producción;
- `<nombre>-pruebas`, el de las vistas previas.

Los nombres tienen que ser exactos. Los flujos no pueden crearlos: su token solo sirve para un Worker que ya existe.

### 4. Los dos proyectos de Neon

En Neon, crea dos proyectos, `<nombre>` y `<nombre>-pruebas`. Deja en cada uno la base que trae y no añadas otra: el de pruebas debe tener una sola. No crees en la consola el usuario `aplicacion`.

### 5. La base de producción

1. En el proyecto `<nombre>` de Neon, copia la dirección de conexión de la rama principal con el usuario dueño de la base. Tiene que ser la **directa**: sin agrupador de conexiones («connection pooling») y sin `-pooler` en el nombre del servidor.
2. Guárdala en el entorno `produccion`. `gh` pide el valor por consola. **En Windows, guarda los secretos de esta guía desde la web:** Settings → Environments → el entorno → Add environment secret. En una ventana de `cmd`, los secretos pegados quedaron guardados sin valor y sin ningún aviso:
   ```
   gh secret set BASE_MIGRACION_URL -R $R --env produccion
   ```
3. Genera la contraseña del usuario `aplicacion`: 64 caracteres hexadecimales. En el historial queda la orden, no el valor. Guárdala en tu gestor de contraseñas:
   ```
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```
4. Abre el editor de SQL de Neon en el proyecto `<nombre>`, en la misma rama y la misma base. Comprueba con quién trabaja:
   ```
   select current_user, current_database();
   ```
   Tienen que ser el usuario y la base de la dirección del punto 1 (`postgresql://usuario:contraseña@servidor/base`). Con otro usuario, la aplicación no tendría permiso sobre las tablas.
5. Ejecuta este SQL con la contraseña en lugar de `CLAVE`. Se puede repetir:

```sql
do $$ begin
  if not exists (select from pg_roles where rolname = 'aplicacion') then create role aplicacion login; end if;
end $$;
alter role aplicacion password 'CLAVE';
grant usage on schema public to aplicacion;
alter default privileges in schema public grant select, insert, update, delete on tables to aplicacion;
alter default privileges in schema public grant usage, select on sequences to aplicacion;
```

El editor de Neon guarda en su historial lo que se ejecuta, también la contraseña. La ve quien pueda entrar en el proyecto de Neon, que ya podría cambiarla.

`aplicacion` se crea así y no en la consola porque los usuarios de la consola pertenecen a `neon_superuser`: con uno de ellos, `desplegar` se niega a migrar.

### 6. La conexión de la aplicación

La dirección de la aplicación es la del paso 5, cambiando solo el usuario por `aplicacion` y la contraseña por la que has generado. Móntala en un editor de texto, sin guardar el archivo, y ponla como secreto del Worker de producción:

```
npx wrangler@4.177.0 login
npx wrangler@4.177.0 secret put BASE_URL --name <nombre>
npx wrangler@4.177.0 logout
```

`secret put` pide el valor por consola. Si pregunta si quieres crear un Worker nuevo, di que no: el nombre está mal. También se puede hacer en Cloudflare, en la configuración del Worker, como secreto y no como variable de texto. En Windows, hazlo así: al pegarlo en `cmd` puede quedar vacío. El Worker de pruebas no lleva este secreto: cada vista previa recibe el suyo.

### 7. Los tokens de Cloudflare

En Cloudflare, crea dos tokens de API **de la cuenta**, no de tu usuario. Cada uno con el rol `Editor` y limitado a un solo Worker:

| Limitado a | Se guarda en |
|---|---|
| `<nombre>` | Entorno `produccion` |
| `<nombre>-pruebas` | Entorno `vista-previa` |

Los dos secretos se llaman igual. Fíjate en el entorno:

```
gh secret set CLOUDFLARE_API_TOKEN -R $R --env produccion
gh secret set CLOUDFLARE_API_TOKEN -R $R --env vista-previa
```

No los guardes sin `--env`: los podría leer cualquier flujo del repositorio.

### 8. El acceso a la base de pruebas

En Neon, crea una clave de API limitada al proyecto `<nombre>-pruebas`. Una clave personal o de toda la organización también llegaría a producción. Copia además el identificador de ese proyecto, que no es su nombre:

```
gh secret set NEON_API_KEY -R $R --env vista-previa
gh variable set NEON_PROYECTO_PRUEBAS -R $R --env vista-previa --body <identificador>
```

### 9. Comprobar y desplegar

1. Comprueba que están todos. Solo se ven los nombres de los secretos:
   ```
   gh secret list -R $R --env produccion
   gh secret list -R $R --env vista-previa
   gh variable list -R $R --env vista-previa
   ```
   En `produccion`, `BASE_MIGRACION_URL` y `CLOUDFLARE_API_TOKEN`. En `vista-previa`, `CLOUDFLARE_API_TOKEN` y `NEON_API_KEY`, y la variable `NEON_PROYECTO_PRUEBAS`.
2. Relanza la ejecución de `desplegar` que falló:
   ```
   gh run list -R $R --workflow desplegar.yml
   gh run rerun <id> -R $R
   ```
   Si tiene más de 30 días, GitHub no deja: lanza otra con `gh workflow run desplegar.yml -R $R`.
3. Cuando esté en verde, `https://<nombre>.<subdominio>.workers.dev/salud` contesta 200 con el commit. Si termina en rojo, mira [Si falla `desplegar`](#si-falla-desplegar).
4. Escribe la especificación en el primer issue. Borra la lista de preparativos antes de ponerle `factory:lista`.

Las credenciales de `vista-previa` se comprueban con el primer PR.

## Operar un proyecto con servidor

Al fusionar en `main`, `desplegar` aplica las migraciones, publica y pide `/salud`. Si en 2 minutos no lleva 30 segundos seguidos contestando 200 con el commit nuevo, vuelve a la versión anterior y termina en rojo.

Las órdenes de `wrangler` de esta sección usan tu sesión de Cloudflare: `npx wrangler@4.177.0 login` antes y `npx wrangler@4.177.0 logout` al terminar.

### Si falla `desplegar`

Lee el resumen de la ejecución: dice qué ha pasado y qué versión queda publicada. Arregla la causa y relanza **la última** ejecución entera, con `gh run rerun <id> -R $R`. Después sigue lo de [`main` no está sana](#qué-hacer-en-factorybloqueada).

| Dice | Qué hacer |
|---|---|
| Faltan variables o secretos | Si `gh secret list -R $R --env <entorno>` los muestra, están guardados sin valor: guárdalos otra vez desde la web. Si no, guarda los que nombra, en [su entorno](#9-comprobar-y-desplegar). `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_SUBDOMINIO` son variables del repositorio: `gh variable set <variable> -R $R --body <valor>` |
| Falta el usuario `aplicacion`, le faltan permisos o tiene permiso sobre el registro | Repite el [paso 5](#5-la-base-de-producción). Si lo creaste en la consola de Neon, bórralo allí antes |
| No se ha podido conectar con la base | Revisa `BASE_MIGRACION_URL`. Con un código que empieza por `28`, el usuario o la contraseña están mal |
| Una migración falló con un código | [Una migración que falla](#una-migración-que-falla) |
| `wrangler … ha fallado` | El registro solo dice la orden y el código, porque el resto puede llevar datos. Para saber la causa, repítela a mano con tu sesión, por ejemplo `npx wrangler@4.177.0 versions list --name <nombre>`. Lo más común es un token caducado o limitado a otro Worker |
| La versión nueva no está sana y contesta 503 | La aplicación no llega a la base: revisa el secreto `BASE_URL` del Worker. Puede existir y estar vacío |

No se vuelve sola a la versión anterior si esa versión no la publicó la factory. Pasa en el primer despliegue y después de cambiar un secreto del Worker.

### Una migración que falla

La que falla se deshace entera. Las anteriores se quedan aplicadas y la versión publicada no cambia. El registro solo dice su nombre y el [código de Postgres](https://www.postgresql.org/docs/current/errcodes-appendix.html): el mensaje puede llevar datos.

Para ver el mensaje, crea en Neon una rama de la base de producción, ejecuta allí la migración y borra la rama después. No la pruebes en la principal.

| Causa | Qué hacer |
|---|---|
| Una tabla en uso (`55P03`) o la conexión cortada | Relanza `desplegar` |
| Un dato de producción que no cumple lo que pide la migración | Corrígelo en Neon y relanza `desplegar` |
| La migración está mal | Corrígela en `main` con un PR tuyo y la [salida de emergencia](#salida-de-emergencia). El check `migraciones` sale en rojo, porque ya está en `main`: solo vale si **no** se llegó a aplicar. Añadir otra detrás no sirve, porque se aplican en orden. Después, actualiza los PR abiertos |
| «Cerró la transacción por su cuenta» | La base puede haber quedado a medias. Revísala antes de relanzar |

Las migraciones no se deshacen solas. En el plan gratuito, Neon solo permite recuperar las últimas 6 horas.

### Revertir

Vuelve a una versión anterior del código. No toca la base.

```
gh workflow run revertir.yml -R $R
gh workflow run revertir.yml -R $R -f version=<identificador>
```

- **Sin versión**, elige la que se publicó antes de la activa con otro commit. Puede ser una que ya falló.
- **Para ver a cuáles se puede volver**, pide una que no exista (`-f version=lista`): termina en rojo sin cambiar nada y las escribe. Solo están las 10 últimas, y solo las que publicó la factory.
- Si la elegida no está sana, vuelve a la que había y termina en rojo con la misma lista.

**Comprueba que terminó.** `desplegar` y `revertir` van de uno en uno, y GitHub solo guarda una ejecución en espera: si `revertir` está esperando y se fusiona un PR, queda cancelado. [Para las fusiones](#parar-las-fusiones) antes de lanzarlo, hasta verlo terminado:

```
gh run list -R $R --workflow revertir.yml
```

La siguiente fusión vuelve a publicar `main`: corrige antes el fallo. Y si `revertir` canceló un `desplegar` que esperaba, ese commit está sin publicar.

### Parar las fusiones

Apagar la factory no basta: la puerta sigue funcionando.

1. No apruebes ningún PR ni fusiones a mano.
2. Si la aprobación delegada está activa, apágala:
   ```
   gh variable set FACTORY_APROBACION_DELEGADA -R $R --body false
   ```
3. Un PR ya aprobado se fusiona solo en cuanto sus checks estén en verde. Quita la fusión automática a cada uno que tenga `factory/aprobacion` en verde:
   ```
   gh pr merge <pr> -R $R --disable-auto
   ```
4. Comprueba que no quede ningún `desplegar` en cola o en curso: `gh run list -R $R --workflow desplegar.yml`.

Para reanudarlas: `gh pr merge <pr> -R $R --auto --squash` en esos PR, y la aprobación delegada otra vez a `true` si lo estaba.

### Vistas previas

Cada PR se publica en el Worker `<nombre>-pruebas` con su propia rama de Neon, las dos con el nombre `pr-<n>`. Al cerrarlo se borran.

- **Relanza siempre `vista-previa` entero**, con `gh run rerun <id> -R $R`, nunca solo los trabajos fallidos. Todas las ejecuciones de un PR usan la misma dirección, y las pruebas podrían correr contra otro commit.
- **No se puede crear la rama.** El plan gratuito de Neon admite 10 por proyecto. Cierra algún PR o borra en Neon las que sobren.
- **Falla la limpieza al cerrar un PR.** Si queda la rama `pr-<n>` en Neon, la limpieza diaria lo vuelve a intentar. Si ya no queda, no la encuentra: relánzala a mano.
  ```
  gh run list -R $R --workflow limpiar-vistas-previas.yml
  gh run rerun <id> -R $R
  ```
  Si ya no se puede relanzar, borra la vista previa con tu sesión: `npx wrangler@4.177.0 preview delete --worker-name <nombre>-pruebas --name pr-<n>`.

### Permitir una migración que el check rechaza

Solo si de verdad hace falta, por ejemplo para borrar una columna que el código ya no usa. Las reglas y el formato están en `docs/calidad.md` del proyecto. El orden importa:

1. Abre un PR tuyo que añada la excepción a `.github/despliegue/excepciones.json`, con la migración, la regla que nombra el check y el motivo.
2. Fusiónalo por la [salida de emergencia](#salida-de-emergencia).
3. **Después**, actualiza el PR de la migración. El check lee las excepciones de su rama:
   ```
   gh pr update-branch <pr> -R $R
   ```
4. Espera a los checks del commit nuevo y a que pase más de un minuto desde el paso 3, y apruébalo. Una aprobación anterior [no cuenta](#revisar-y-aprobar-un-pr).

### Llevar a un proyecto los arreglos del despliegue

`actualizar-despachador` solo cambia `factory.yml`. Los arreglos de `.github/despliegue/` y de sus flujos se llevan a mano. Desde este repositorio, en el commit que quieras llevar y con el proyecto clonado al lado (en Windows, con Git Bash):

```
npx tsx scripts/cli/copiar-plantilla.ts --plantilla web-servidor --destino ../plantilla-nueva --propietario jordin-garcia --nombre <nombre> --descripcion x --repo-factory software-factory --sha-factory "$(git rev-parse HEAD)" --subdominio <subdominio>
cd ../<nombre>
git switch main && git pull && git switch -c arreglos-despliegue
rm -r .github/despliegue/lib
cp -R ../plantilla-nueva/.github/despliegue .github/
git checkout -- .github/despliegue/excepciones.json
for f in desplegar revertir vista-previa limpiar-vistas-previas; do cp ../plantilla-nueva/.github/workflows/$f.yml .github/workflows/; done
git add -A && git diff --cached
git diff --no-index .github/workflows/ci.yml ../plantilla-nueva/.github/workflows/ci.yml
```

El `git checkout` conserva las excepciones del proyecto. `ci.yml` no se copia, porque el proyecto puede tener cambios suyos: la última orden enseña en qué se diferencia del de la plantilla. Pasa a mano lo que falte, sobre todo en el trabajo `migraciones`.

Revisa el diff, borra `../plantilla-nueva`, abre el PR y fusiónalo por la [salida de emergencia](#salida-de-emergencia).

## Cambios hechos por una persona

La factory solo fusiona sus propios PR. Un cambio que hace una persona (la lista de aprobadoras, la configuración de `.factory/`, un arreglo que no quiere pasar por un agente) va en un PR de otra rama. Nadie puede aprobarlo por la puerta: no lo atiende, y GitHub tampoco deja aprobar un PR propio. Se fusiona por la salida de emergencia, que sigue. Si el cambio lo puede hacer un agente, es mejor escribirlo como tarea.

## Salida de emergencia

`main` de cada proyecto está protegida también para administradores (`enforce_admins`), y `factory/clasificador` y `factory/aprobacion` son checks obligatorios que solo publica la aplicación. La puerta solo atiende los PR de `factory/tarea-<n>` y `factory/despachador-<commit>`. Un PR de cualquier otra rama (un cambio en `aprobadoras.txt`, en `.factory/config.json`, un arreglo urgente o un check obligatorio roto) no recibe esos checks y solo se fusiona con una ventana corta que abre la persona operadora:

```
gh api -X DELETE repos/$R/branches/main/protection/enforce_admins
```

```
gh pr merge <pr> -R $R --squash --admin
```

```
gh api -X POST repos/$R/branches/main/protection/enforce_admins
```

Comprueba al final que quedó activa:

```
gh api repos/$R/branches/main/protection/enforce_admins --jq .enabled
```

Esto solo lo hace una persona, con su propia sesión. Ninguna credencial que llegue a un agente puede cambiar la protección. Anota en `supuestos.md` cuánto duró la ventana.

## La protección de este repositorio

`main` de `software-factory` está protegida desde el 2026-12-30, con menos que la de los proyectos:

- Los cambios entran por PR, con `verificar`, `plantilla web-estatica` y `plantilla web-servidor` en verde. No se exige aprobación: GitHub no deja aprobar un PR propio.
- No se puede borrar `main` ni reescribir su historial.
- **No se aplica a los administradores** (`enforce_admins` desactivado). [Crear un proyecto](#crear-un-proyecto) sube el registro en `proyectos.json` directamente a `main` con `FACTORY_ADMIN_TOKEN`: con `enforce_admins`, el flujo fallaría con el proyecto ya creado y sin registrar. Antes de activarlo, haz que ese paso abra un PR.

Por eso frena errores y credenciales con menos permisos, como la de la aplicación, pero no a quien tenga el token de administración.

La pone o la cambia una persona, con su propia sesión. En una sola línea, que vale también en PowerShell:

```
gh api -X PUT repos/jordin-garcia/software-factory/branches/main/protection -F "required_status_checks[strict]=false" -f "required_status_checks[contexts][]=verificar" -f "required_status_checks[contexts][]=plantilla web-estatica" -f "required_status_checks[contexts][]=plantilla web-servidor" -F "required_pull_request_reviews[required_approving_review_count]=0" -F "enforce_admins=false" -F "restrictions=null" -F "allow_force_pushes=false" -F "allow_deletions=false"
```

Si cambias el nombre de un trabajo de `ci.yml` o añades una plantilla, actualiza aquí y en la protección la lista de checks: uno que ya no existe deja los PR esperando para siempre.

Para quitarla:

```
gh api -X DELETE repos/jordin-garcia/software-factory/branches/main/protection
```

## Qué se sabe que no funciona del todo

Los riesgos aceptados y lo que no se ha visto en vivo están en [supuestos.md](supuestos.md) y en [pruebas-fase-2.md](pruebas-fase-2.md). Los más prácticos:

- Los `schedule` de GitHub llegan con horas de retraso: no cuentes con la reconciliación cada 30 minutos. `encender` la adelanta.
- Un despliegue cancelado por concurrencia hace que el verificador bloquee la tarea con un aviso falso.
- Si `registrar` falla, relanza con «Re-run failed jobs», no el run entero: si no, falta la entrada.
