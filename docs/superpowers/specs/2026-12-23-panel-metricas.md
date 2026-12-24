### Qué debe hacer

El panel muestra hoy dónde está cada issue y qué agente trabaja, pero no cuánto cuesta ni con qué se hace. Con esta especificación, la tercera y última, cada proyecto tiene debajo de su línea una sección de métricas con tres bloques: el costo, las herramientas que usan los agentes y cuánto le falta para que se pueda proponer la aprobación delegada. También se corrigen tres defectos de «En vivo».

**Hazlo en 7 tareas, en este orden. Cada una, de 300 líneas cambiadas como mucho contando los tests:** el límite de la factory es de 400 para el PR entero y hay que dejar sitio para una ronda de cambios.

1. **Arreglos de la lectura:** el agente que sigue «trabajando» y la primera lectura con la pestaña oculta.
2. **Arreglo de la animación** que se corta.
3. **Lógica del costo y de las herramientas** en `src/logica/`: validar los campos nuevos del índice y calcular los totales. Sin interfaz.
4. **Bloque «Costo»**, con la sección de métricas y las barras.
5. **Bloque «Herramientas»**, con las mismas barras.
6. **Lectura de `metricas.json`:** validarlo, pedirlo y refrescarlo. Sin interfaz.
7. **Bloque «Delegación».**

**Los arreglos**

- **Agente que sigue «trabajando» (tarea 1).** Hoy, si la lectura de los issues falla, o no se hace porque se agotó el cupo de la API, el agente que trabajaba sigue marcado hasta la siguiente lectura buena, que puede tardar una hora. Debe dejar de estarlo en ese mismo refresco: si en un refresco no se pueden leer los issues, ningún agente aparece trabajando. Las fichas y la cabecera siguen como hasta ahora, con el último estado leído.
- **Pestaña oculta al abrir (tarea 1).** Hoy, si el panel se abre en una pestaña oculta, hace igualmente la primera lectura. No debe pedir nada, tampoco `proyectos.json`, hasta que la pestaña se vea por primera vez; entonces lee enseguida. Lo mismo vale si el proyecto elegido cambia con la pestaña oculta: sus datos se piden al volver.
- **Animación cortada (tarea 2).** En un refresco, los issues y el índice se piden a la vez. Si el índice llega justo después de los issues y trae cambios, hoy se corta la animación de todas las fichas. Debe seguir la de cada ficha que el índice no cambia de sitio. Los cambios que trae el índice por sí solo se siguen mostrando sin animación.

**De dónde salen los datos.** Todo se lee de raw.githubusercontent.com, que no gasta el cupo de la API:

- **Costo y herramientas:** `indice.json`, que el panel ya lee. De cada entrada se usan además `costoEstimadoUsd` (número o `null`) y `herramientas` (objeto con el nombre de cada herramienta y sus usos, por ejemplo `{"Read": 8, "Edit": 15}`).
- **Delegación:** `https://raw.githubusercontent.com/<repo>/factory-datos/ejecuciones/metricas.json`. Solo se usa su objeto `criterio`:

```json
{
  "criterio": {
    "tareasRiesgoBajo": 14,
    "aprobadasSinCambios": 11,
    "porcentaje": 78.5,
    "problemasTrasMerge": 0,
    "cumple": false,
    "minimoTareas": 20,
    "minimoPorcentaje": 90
  }
}
```

La factory ya calcula ese criterio. El panel muestra lo que dice el archivo y no lo vuelve a calcular a partir del índice.

**Los datos que no valen**

- Un `costoEstimadoUsd` que no es un número finito mayor o igual que 0 cuenta como «sin costo». Un `herramientas` que no es un objeto cuenta como vacío, y dentro de él se ignoran los usos que no son enteros mayores que 0. En ningún caso se descarta la entrada: la línea la sigue necesitando.
- `metricas.json` no vale si no tiene el objeto `criterio`, si alguno de sus seis números falta o no es finito y mayor o igual que 0, o si `cumple` no es un booleano. Se trata como un fallo de lectura.

**La sección.** Va debajo de la línea, con el encabezado «Métricas de <nombre del proyecto>» y los tres bloques, cada uno con su encabezado. Desde 720 px de ancho, «Costo» va a la izquierda y «Herramientas» y «Delegación», a la derecha, una sobre otra. Por debajo de 720 px se apilan en ese orden.

**Los agentes en las barras.** «Costo» y «Herramientas» reparten cada barra entre los agentes, siempre en este orden y con el color que ya tienen en la línea: Planificador, Implementador y Revisor. Lo que venga de una entrada con otro `rol` se suma en «Otros», con el color de texto tenue. Un agente sin nada que sumar no aparece.

**Bloque «Costo»**

- Arriba, el total: «<total> USD en <n> ejecuciones», donde n son las entradas con costo. Debajo, el total de cada agente con su color, que sirve de leyenda.
- La nota «Es una estimación: con la suscripción no se paga por uso.»
- Una barra horizontal por issue con alguna entrada con costo, con el nombre «Tarea #<n>» o «Especificación #<n>», su costo total y, debajo, el reparto escrito: «Implementador 0,72 · Revisor 1,20». Cuentan todas las ejecuciones del issue, también las que acabaron bloqueadas.
- Van del número de issue más alto al más bajo, y solo los 15 primeros. Si hay más, al final: «Se muestran los 15 más recientes de <total>.» El total y el reparto por agente de arriba cuentan todos los issues.
- La barra más larga es la del issue más caro de los que se ven, y las demás van en proporción, desde cero.
- Los importes llevan coma decimal y dos decimales. Uno mayor que 0 que se redondearía a 0,00 se escribe «< 0,01». Se redondea al mostrar, no antes de sumar.

**Bloque «Herramientas»**

- Una barra horizontal por herramienta, con su nombre, sus usos y, debajo, el reparto escrito: «Planificador 36 · Implementador 42 · Revisor 137». De más a menos usos y, si empatan, por orden alfabético.
- La barra más larga es la de la herramienta más usada, y las demás van en proporción, desde cero.
- `StructuredOutput` no se cuenta: es la forma en que cada agente entrega su resultado, una vez por ejecución, y no dice nada de cómo trabaja.

**Bloque «Delegación»**

- La conclusión, según `cumple`: «Cumple el criterio para proponer la aprobación delegada.» o «Todavía no cumple el criterio para proponer la aprobación delegada.»
- Las tres condiciones, cada una con el texto «Cumplida» o «Falta»:

| Condición | Texto | Cumplida si | Barra |
|---|---|---|---|
| Tareas de riesgo bajo | «<tareasRiesgoBajo> de <minimoTareas>» | llega al mínimo | De 0 a `minimoTareas`; llena si lo pasa |
| Aprobadas sin cambios | «<porcentaje> % (mínimo <minimoPorcentaje> %)» y «<aprobadasSinCambios> de <tareasRiesgoBajo>» | el porcentaje llega al mínimo | De 0 a 100, con una marca en `minimoPorcentaje` |
| Problemas tras el merge | «<problemasTrasMerge>» | es 0 | Sin barra |

- El porcentaje lleva coma decimal y, como mucho, un decimal: «78,5 %», «90 %».
- Una condición cumplida usa el verde de la estación Hecha; una que falta, el color de texto tenue.
- La nota «Solo informa: la aprobación delegada la activa una persona, y el panel no sabe si está activada.»

**Lectura y refresco**

- `metricas.json` se pide a la vez que `indice.json`: al abrir un proyecto y en cada refresco de 3 minutos, con las mismas reglas para la pestaña oculta, el cambio de proyecto y las respuestas que llegan tarde. Se sigue pidiendo aunque la API de GitHub esté sin cupo.
- La línea, el costo y las herramientas no esperan a `metricas.json`.
- Si un refresco de `metricas.json` falla, se conserva lo último leído de ese proyecto, sin avisar.

| Situación | Qué se ve |
|---|---|
| `indice.json` todavía no ha llegado, o falló y no hay uno anterior | Los bloques «Costo» y «Herramientas» no aparecen: ya lo dice el mensaje actual |
| `indice.json` responde 404 o ninguna entrada tiene costo | En «Costo»: «Todavía no hay costos registrados.» |
| `indice.json` responde 404 o no hay ninguna herramienta que contar | En «Herramientas»: «Todavía no hay herramientas registradas.» |
| `metricas.json` todavía no ha llegado | En «Delegación»: «Leyendo métricas…» |
| `metricas.json` responde 404 | En «Delegación»: «Este proyecto todavía no tiene métricas.» |
| `metricas.json` falla y no hay uno anterior | En «Delegación»: «No se pudieron leer las métricas. Se volverá a intentar en 3 minutos.» |

**Las barras**

- Se hacen con HTML y CSS, sin animación. Entre dos tramos de color hay 2 px de separación.
- Son decorativas para un lector de pantalla: todo lo que dicen está también en texto a la vista. No hace falta pasar el ratón ni pulsar nada para leer un dato.
- Las cifras usan la fuente de las cifras. El texto usa los colores de texto, no el del agente.

### Criterios de aceptación

Los tests usan datos de ejemplo y un reloj simulado. El e2e intercepta también `metricas.json`: ningún test sale a la red.

**Arreglos**
- Con el Revisor trabajando, si en el refresco siguiente los issues responden 500, ya no se lee «trabajando» y las fichas siguen en su sitio.
- Con el Revisor trabajando y una lectura de ejecuciones que deja `X-RateLimit-Remaining` en 0, en el refresco siguiente ya no se lee «trabajando», aunque no se pida nada a la API.
- Tras cualquiera de los dos casos, si una lectura posterior va bien y el Revisor sigue en marcha, «trabajando» vuelve a verse.
- Al abrir el panel con la pestaña oculta no se hace ninguna petición, tampoco a los 10 minutos. Al verse, se pide cada dato una sola vez, y el refresco siguiente llega 3 minutos después.
- Al cambiar de proyecto con la pestaña oculta no se pide nada; al volver, se piden los datos del nuevo.
- En un refresco, los issues mueven la ficha #7 de Implementar a Revisar y después llega el índice con otro issue cambiado de estación: la #7 conserva la animación de desplazamiento y la del otro issue no se anima. Hay un caso igual para una ficha que aparece con fundido.
- Siguen pasando los tests actuales que comprueban que no se anima el primer dibujo, ni los primeros datos reales, ni el cambio de proyecto.

**Costo y herramientas**
- Con dos ejecuciones del Implementador de 0,40 y 0,32 USD y una del Revisor de 1,20 en la tarea #23, se lee «Tarea #23», «1,92 USD» e «Implementador 0,72 · Revisor 1,20».
- Una entrada con `costoEstimadoUsd` a `null`, negativo o de texto no suma ni cuenta en las ejecuciones, y su issue sigue en la línea.
- Una entrada con `herramientas` ausente, `null` o una lista no suma, y su issue sigue en la línea. En `{"Read": 3, "Edit": -1, "Bash": "2"}` solo cuenta Read.
- Una entrada con costo y un `rol` desconocido se suma en «Otros» y en el total.
- Con 16 issues con costo se ven 15 barras, falta la del número más bajo, se lee «Se muestran los 15 más recientes de 16.» y el total incluye los 16.
- Un costo de 0,004 se lee «< 0,01» y uno de 0, «0,00».
- Con 10 usos de Read, 5 de Edit y 5 de Bash, el orden es Read, Bash, Edit, y las barras de Edit y Bash miden la mitad que la de Read.
- `StructuredOutput` no aparece. Si es la única herramienta, se lee «Todavía no hay herramientas registradas.»

**Delegación**
- Con el ejemplo de `criterio` de arriba se lee «Todavía no cumple el criterio para proponer la aprobación delegada.», «14 de 20», «78,5 % (mínimo 90 %)», «11 de 14» y «0»; las dos primeras condiciones dicen «Falta» y la tercera, «Cumplida».
- Con 20 tareas, 90 %, 0 problemas y `cumple: true`, se lee «Cumple el criterio para proponer la aprobación delegada.» y las tres dicen «Cumplida».
- Con 1 problema tras el merge, esa condición dice «Falta».
- La conclusión sale de `cumple`: si el archivo dice `false`, se lee «Todavía no cumple…» aunque las tres condiciones salgan cumplidas.

**Lectura**
- Hay un test por cada fila de la tabla de situaciones.
- A los 3 minutos se vuelve a pedir `metricas.json`. Si falla, se conserva lo anterior sin aviso.
- Con `metricas.json` sin responder, la línea, el costo y las herramientas ya se ven.
- Una respuesta de `metricas.json` del proyecto anterior que llega tarde no cambia lo que se ve.
- Los tests actuales que cuentan peticiones pasan a contar también la de `metricas.json`. No se quita ninguna otra comprobación de esos tests.

**Página y accesibilidad**
- A 320 px, con 16 issues con costo, 6 herramientas y las métricas de ejemplo, no hay desplazamiento horizontal. Lo comprueba el e2e.
- A 1280 px, «Costo» está a la izquierda de «Herramientas» y «Delegación». A 700 px, los tres están uno debajo de otro, en ese orden. Lo comprueba el e2e.
- Los encabezados van en orden: `h1`, `h2` para «Métricas de <nombre>» y `h3` para cada bloque.
- Las barras no aparecen en el árbol de accesibilidad.
- `docs/diseno.md` recoge las barras: el orden y el color de los agentes, la separación, que empiezan en cero y que todo dato está también en texto.

### Qué no debe tocar

- `.github/` y `.factory/`.
- `package.json` y `package-lock.json`: no se añaden dependencias, tampoco para las gráficas.
- No se usa ningún token ni se añade ninguna lectura de la API de GitHub.
- No se muestra el texto, la salida ni el razonamiento de ningún agente, ni el título de los issues.
- La paleta, las estaciones, el selector de proyectos y los textos de la cabecera se quedan como están.
- Los tiempos y los tipos de animación de la línea no cambian.
- El panel no activa, no propone ni recalcula la aprobación delegada.
