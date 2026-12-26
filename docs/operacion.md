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
- **`metricas.json` no trae el cupo**, aunque la respuesta 2 de la persona operadora y la Tarea 19 lo preveían ([supuestos.md](supuestos.md#respuestas-de-la-persona-operadora-2026-11-26)). Queda pendiente. La utilización de las ventanas de 5 horas y 7 días está en `datos.cupo` de cada entrada del índice. Se mide al empezar cada rol, no lo que gasta, y la contamina el uso interactivo de la misma cuenta.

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

## Crear un proyecto

```
gh workflow run nuevo-proyecto.yml -R jordin-garcia/software-factory -f nombre=<nombre> -f descripcion="<una frase>"
```

Crea el repositorio público desde la plantilla, con `main` protegida, sus secretos y variables, las etiquetas, el primer issue y el registro en `proyectos.json`. La descripción no admite comillas dobles, barras invertidas, `<`, `>`, llaves, acentos graves ni saltos de línea, ni más de 200 caracteres.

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

## Qué se sabe que no funciona del todo

Los riesgos aceptados y lo que no se ha visto en vivo están en [supuestos.md](supuestos.md) y en [pruebas-fase-2.md](pruebas-fase-2.md). Los más prácticos:

- Los `schedule` de GitHub llegan con horas de retraso: no cuentes con la reconciliación cada 30 minutos. `encender` la adelanta.
- Un despliegue cancelado por concurrencia hace que el verificador bloquee la tarea con un aviso falso.
- Si `registrar` falla, relanza con «Re-run failed jobs», no el run entero: si no, falta la entrada.
