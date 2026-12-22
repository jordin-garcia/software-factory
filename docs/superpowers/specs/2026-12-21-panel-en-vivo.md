### Qué debe hacer

El panel muestra hoy el último estado que quedó anotado en el índice de ejecuciones, que se atrasa: no recoge los cambios de etiqueta hechos a mano ni el cierre de una especificación. Con esta especificación, la segunda de tres, el panel muestra el estado real de cada issue, qué agente está trabajando y cómo avanzan las fichas, y se actualiza solo. Los gráficos de métricas llegarán en la tercera.

**Hazlo en 7 tareas, en este orden. Cada una, de 300 líneas cambiadas como mucho contando los tests:** el límite de la factory es de 400 para el PR entero y hay que dejar sitio para una ronda de cambios.

1. **Arreglos de la línea:** la fila de especificaciones, la fuente de las fichas y el ancho en vertical.
2. **Lógica del estado real** en `src/logica/`: validar los issues de la API y combinarlos con el índice. Sin interfaz.
3. **Lógica de los agentes activos** en `src/logica/`: validar las ejecuciones de la API y decidir qué agentes trabajan. Sin interfaz.
4. **Lectura en vivo:** pedir los issues al abrir un proyecto, mostrar su estado real y avisar cuando no se puede.
5. **Refresco automático** y cuidado del cupo de la API.
6. **Agentes activos en la línea**, con su animación.
7. **Movimiento de las fichas** entre estaciones.

**De dónde salen los datos.** Se siguen leyendo `proyectos.json` y `indice.json` como hasta ahora. Se añaden dos lecturas de la API pública de GitHub, sin autenticación:

- **Issues:** `https://api.github.com/repos/<repo>/issues?state=all&sort=updated&direction=desc&per_page=100`. Es una lista. De cada elemento se usan `number`, `title`, `state` (`open` o `closed`) y `labels` (lista de objetos con `name`). Los elementos con `pull_request` son PR y se ignoran. Solo se pide esta página.
- **Ejecuciones en marcha:** `https://api.github.com/repos/<repo>/actions/runs?status=in_progress&per_page=100`. Es un objeto con la lista `workflow_runs`. De cada una se usan `name`, `event`, `display_title` y `head_branch`.

**El cupo de la API** es de 60 peticiones por hora y por dirección IP. Una respuesta 304 también lo gasta. Las respuestas traen `X-RateLimit-Remaining` y `X-RateLimit-Reset` (segundos desde 1970), y el navegador puede leer las dos. Las lecturas de raw.githubusercontent.com no gastan este cupo.

**Estado real de un issue**

| Caso | Dónde aparece |
|---|---|
| Está en la respuesta, abierto y con una sola etiqueta `factory:*` | Donde diga esa etiqueta, con la tabla de estaciones actual |
| Está en la respuesta, abierto y con dos o más etiquetas `factory:*` | Bloqueada |
| Está en la respuesta, cerrado y con `factory:hecha` | Hecha |
| Está en la respuesta, cerrado y sin `factory:hecha` | No se muestra: se abandonó |
| Está en la respuesta y no tiene ninguna etiqueta `factory:*` | No se muestra |
| No está en la respuesta, pero sí en el índice | Donde diga su última entrada en el índice, como hasta ahora |

**Tarea o especificación:** lo que diga el `tipo` de su última entrada en el índice. Si no tiene ninguna, es una especificación cuando su etiqueta es `factory:lista`, `factory:plan-propuesto`, `factory:plan-aprobado` o `factory:en-curso`, y una tarea en los demás casos.

**Un agente está trabajando** cuando hay un issue abierto en uno de sus estados y una ejecución en marcha con `name` igual a `factory`, el evento de la tabla y que corresponda a ese issue:

| Agente | Estado del issue | `event` | La ejecución corresponde al issue si |
|---|---|---|---|
| Planificador | `factory:lista` | `issues` | `display_title` es igual al título del issue |
| Implementador | `factory:implementar`, `factory:cambios-pedidos` | `issues` | `display_title` es igual al título del issue |
| Revisor | `factory:en-revision` | `issues` | `display_title` es igual al título del issue |
| Puerta | `factory:esperando-aprobacion` | `pull_request_review` | `head_branch` es `factory/tarea-<número>` |
| Verificador | `factory:fusionada` | `pull_request` | `head_branch` es `factory/tarea-<número>` |

El título solo se usa para esta comparación: no se muestra.

**Al abrir un proyecto,** la línea se dibuja con el índice en cuanto llega, sin esperar a la API. Cuando llegan los issues, el estado real sustituye al del índice.

**El refresco**

- Cada 3 minutos se vuelven a leer los issues y `indice.json` del proyecto elegido.
- Las ejecuciones en marcha solo se piden, justo después de los issues, si hay algún issue abierto en un estado de la tabla de agentes. Así se gastan 40 peticiones por hora como mucho, y 20 si no hay nada en marcha.
- Con la pestaña oculta no se pide nada. Al volver a ella, se lee enseguida si han pasado 3 minutos o más desde la última lectura; si no, cuando se cumplan.
- Al cambiar de proyecto se leen los datos del nuevo y la cuenta de 3 minutos empieza otra vez. Una respuesta del proyecto anterior que llegue tarde se descarta.
- Durante un refresco se sigue viendo lo último que se leyó: no vuelve a aparecer «Leyendo datos…». Si el refresco de `indice.json` falla, se conserva el índice anterior sin avisar.
- Si `X-RateLimit-Remaining` llega a 0, o la API responde 403 o 429 con ese valor a 0, no se vuelve a pedir nada a la API, de ningún proyecto, hasta la hora de `X-RateLimit-Reset`.

**La cabecera** dice de cuándo son los datos:

| Situación | Texto |
|---|---|
| Los issues se leyeron bien | «En vivo · leído a las <hh:mm> UTC», con la hora de esa lectura |
| Todavía no se han leído, o no se han podido leer nunca en este proyecto | «Actualizado <dd/mm> a las <hh:mm> UTC», como hasta ahora |
| Cupo agotado, además del texto anterior que toque | «Sin datos en vivo hasta las <hh:mm> UTC: se agotó el cupo de la API de GitHub.» |
| Otro fallo al leer los issues, además del texto anterior que toque | «No se pudo leer el estado en vivo. Se volverá a intentar en 3 minutos.» |

Tras un fallo se conserva el último estado real leído de ese proyecto; si no hay ninguno, se muestra el del índice. Si solo falla la lectura de ejecuciones, ningún agente aparece trabajando y no se avisa.

**Las animaciones**

- **Agente trabajando:** un halo del color del agente late alrededor de su núcleo, en ciclos de 2 segundos, y debajo del modelo se lee «trabajando».
- **Pista:** mientras trabaja algún agente, una luz recorre la pista en el sentido de la línea, en ciclos de 3 segundos.
- **Fichas:** cuando un refresco cambia un issue de estación, su ficha se desplaza en 600 ms desde la placa de la estación anterior hasta su sitio. Una ficha que no estaba antes aparece con un fundido de 600 ms. No se anima la primera vez que se dibuja un proyecto, ni al sustituir los datos del índice por los primeros datos reales, ni al cambiar de proyecto.
- Se hacen con CSS y solo animan `transform`, `opacity` y `stroke-dashoffset`.
- Con `prefers-reduced-motion: reduce` no se mueve nada: las fichas cambian de sitio al instante, el halo queda fijo y la pista no lleva luz.

**Los arreglos de la tarea 1**

- La fila «Especificaciones en curso» tiene hoy un ancho fijo y se sale de la pantalla a 320 px con 6 especificaciones o más. Sus fichas deben pasar a la línea siguiente cuando no caben.
- El número de las fichas (`#12`), tanto en la línea como en esa fila, y el texto «+<resto>» deben usar la fuente de las cifras.
- En vertical, la línea crece con la ventana hasta hacerse enorme. Debe medir 400 px de ancho como mucho y quedar centrada.

### Criterios de aceptación

Los tests usan datos de ejemplo y un reloj simulado. El e2e intercepta también `api.github.com`: ningún test sale a la red.

**Arreglos**
- Con 8 especificaciones en curso y una ventana de 320 px no hay desplazamiento horizontal y se ven las 8 fichas. Lo comprueba el e2e.
- El número de una ficha de la línea, el de una ficha de «Especificaciones en curso» y el texto «+<resto>» tienen como primera fuente `Bahnschrift`. Lo comprueba el e2e.
- Con una ventana de 700 px, el dibujo de la línea mide 400 px de ancho como mucho. Con 1280 px sigue en horizontal y ocupa el ancho disponible.

**Estado real**
- Hay un test por cada fila de la tabla «Estado real de un issue».
- Un issue que en el índice está en `factory:en-curso` y en la API está cerrado con `factory:hecha` aparece en Hecha y no en «Especificaciones en curso».
- Un issue con `factory:pendiente` que no está en el índice aparece en «En cola» como «Tarea #<n>». Uno con `factory:lista` que no está en el índice aparece en Plan como «Especificación #<n>».
- Un PR con etiquetas no aparece nunca.
- Los elementos sin `number` entero, sin `title` de texto, sin `state` válido o sin lista `labels` se ignoran. Si la respuesta no es una lista, se trata como un fallo de lectura.
- Si `indice.json` responde 404 y la API devuelve issues con etiquetas `factory:*`, se ven sus fichas en la línea.

**Agentes activos**
- Hay un test por cada fila de la tabla de agentes, con un caso que activa al agente y otro en el que la ejecución es de otro issue y no lo activa.
- Una ejecución con `name` distinto de `factory` no activa a ningún agente.
- El núcleo de un agente que trabaja tiene el nombre accesible «Agente <nombre>: <modelo>, trabajando» y se ve el texto «trabajando». El de los demás no cambia.

**Lectura y refresco**
- Con la API sin responder todavía, la línea ya se ve con los datos del índice.
- Tras leer los issues, la cabecera dice «En vivo · leído a las <hh:mm> UTC», en UTC sea cual sea la zona horaria del navegador.
- A los 3 minutos se vuelven a pedir los issues y el índice, sin que aparezca «Leyendo datos…».
- Sin issues abiertos en un estado de la tabla de agentes, no se piden las ejecuciones.
- Con la pestaña oculta durante 10 minutos no se pide nada. Al volver, se pide una vez.
- Si la API responde 403 con `X-RateLimit-Remaining: 0`, se ve el aviso con la hora de `X-RateLimit-Reset`, no se pide nada a la API antes de esa hora, tampoco al cambiar de proyecto, y se vuelve a pedir después.
- Si la API responde 500, se ve «No se pudo leer el estado en vivo. Se volverá a intentar en 3 minutos.» y se conserva la línea. Si la lectura siguiente va bien, el aviso desaparece.
- Al cambiar de proyecto con una petición en marcha, la respuesta del proyecto anterior no cambia lo que se ve.

**Movimiento y accesibilidad**
- Cuando un refresco cambia un issue de Implementar a Revisar, su ficha está en Revisar y lleva la animación de desplazamiento. En el primer dibujo y al cambiar de proyecto, ninguna ficha la lleva.
- Con `prefers-reduced-motion: reduce` no hay ninguna animación en marcha en la página, y «trabajando» se sigue leyendo. Lo comprueba el e2e.
- Un refresco no mueve el foco del teclado de una ficha que sigue en la misma estación.
- `docs/diseno.md` recoge las animaciones, su duración y qué pasa con `prefers-reduced-motion`.

### Qué no debe tocar

- `.github/` y `.factory/`.
- `package.json` y `package-lock.json`: no se añaden dependencias.
- No se usa ningún token. De la API de GitHub solo se leen las dos direcciones de arriba.
- No se muestra el texto, la salida ni el razonamiento de ningún agente, ni el título de los issues.
- La paleta, las estaciones y el selector de proyectos se quedan como están.
- Sin gráficos de costo, herramientas ni métricas: llegan en la siguiente especificación.
