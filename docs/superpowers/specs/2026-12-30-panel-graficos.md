# Panel: gráficos nuevos

**Estado:** aprobado el 2026-12-30. La persona operadora vio la maqueta el 2026-12-30 y pidió cambios en el título y la hora, ya incluidos.

**Referencia visual:** [maqueta.html](2026-12-30-panel-graficos/maqueta.html), que se abre en el navegador. Su código de dibujo está en [orquestador.js](2026-12-30-panel-graficos/orquestador.js), [graficos.js](2026-12-30-panel-graficos/graficos.js) y [estilos.css](2026-12-30-panel-graficos/estilos.css). Es desechable: sirve para copiar formas, medidas y colores, no como código de producción.

## Por qué

Los gráficos del panel se ven básicos: formas planas, sin luz ni profundidad. La persona operadora quiere que se parezcan a una imagen de referencia (tablero oscuro con una esfera luminosa en el centro) **sin perder ninguna parte del panel actual**.

- **Objetivo:** el acabado de la maqueta en todos los gráficos, con los datos de siempre.
- **Fuera de alcance:** pestañas, secciones nuevas (actividad, alertas) y las plantillas de la factory.
- **Sería un fracaso:** que se pierda un bloque o un texto, que un gráfico muestre datos inventados o que el panel deje de funcionar a 320 px.

## Formas de hacerlo

| Opción | A favor | En contra |
|---|---|---|
| **SVG y CSS (elegida)** | Nítido en cualquier pantalla, datos reales, sin dependencias, reacciona a los agentes | No llega al detalle fotográfico de la imagen |
| Imagen de fondo con datos encima | Lo más parecido a la imagen | Pesa más, se adapta mal al móvil y la esfera no reacciona |
| 3D con Three.js | Lo más vistoso | Dependencia pesada, más batería y difícil de probar |

La persona operadora dio por buena la maqueta, hecha con la primera.

## Antes de crear el issue

El implementador no tiene red y solo lee el repositorio del panel y su tarea. Por eso los tres archivos de dibujo (no `maqueta.html`) se copian antes a `docs/referencia-graficos/` del panel, con un PR aparte. El texto que sigue es el del issue.

---

### Qué debe hacer

El panel conserva todos sus bloques, datos y textos, y cambia el dibujo de sus gráficos por el de `docs/referencia-graficos/`: `orquestador.js` (la esfera y los agentes), `graficos.js` (los demás) y `estilos.css`. Son una referencia de formas, medidas y colores: se reescriben como componentes de React, sin copiar su manipulación del DOM ni su `innerHTML`.

**Hazlo en 10 tareas, en este orden. Cada una, de 300 líneas cambiadas como mucho contando los tests:** el límite de la factory es de 400 para el PR entero y hay que dejar sitio para una ronda de cambios. Plan breve: tiene que caber entero en un comentario. Cada tarea debe nombrar el archivo de `docs/referencia-graficos/` que necesita.

1. **Textos de la cabecera y de la hora.**
2. **Tarjetas y ancho de la página.**
3. **Hexágono de vidrio** compartido, en la tarjeta «Agentes» y en las cifras clave.
4. **Orquestador, geometría** en `src/logica/`: puntos y enlaces de la esfera, rayos y circuitos. Sin interfaz.
5. **Orquestador, dibujo** y animaciones.
6. **Donas** de «Avance» y de costo por agente, con un componente común.
7. **Gráfica de costo** y curva de la cifra «Costo estimado».
8. **Costo, recuadro y tabla:** el recuadro al recorrer la gráfica y la tabla desplegable.
9. **Barras y medidor** de «Delegación».
10. **Línea de estaciones** y barra inferior.

**1. Textos**

- La cabecera tiene un solo texto: el `h1` «IA Software Factory». Desaparecen «Planta de la factory» y el rótulo aparte. El `h1` conserva la fuente que tenía el rótulo (mayúsculas por CSS, peso 600, espaciado de 0.12em, color `--rotulo`) con un tamaño de `clamp(1.25rem, 5vw, 2rem)`.
- El `<title>` de `index.html` pasa a «IA Software Factory».
- «(hora de Guatemala)» pasa a «(UTC-6)» en todos los textos con hora: «En vivo · leído a las 20:20 (UTC-6)», «Actualizado 05/03 a las 01:04 (UTC-6)» y «Sin datos en vivo hasta las 01:00 (UTC-6): se agotó el cupo de la API de GitHub.» La hora se calcula igual que ahora.
- En la barra inferior, «Zona horaria» dice «UTC-6», sin paréntesis.

**2. Tarjetas y ancho**

- La página mide 1440 px de ancho como mucho, también la cabecera.
- Las tarjetas pasan de placas biseladas con corchetes a rectángulos de 10 px de radio, con borde `#16386a`, fondo en degradado y brillo tenue. El orquestador no lleva tarjeta.
- Desde 1200 px, el tablero tiene tres columnas: 300 px, el resto y 300 px, centradas en vertical.

**3. Hexágono de vidrio**

- Borde exterior azul, interior del color del agente e icono claro con brillo. Si el agente trabaja, el halo es intenso y late; si no, es tenue y fijo.
- Las tres primeras cifras clave llevan un hexágono decorativo: controles (azul), marca de verificación (verde) y procesador (azul claro: el ámbar es del Revisor), que solo brilla si trabaja algún agente. Por debajo de 720 px no se muestran.

**4 y 5. Orquestador**

- Agentes en el sentido de las agujas del reloj y en el orden de la línea: Planificador (abajo a la izquierda), Implementador (arriba a la izquierda), Revisor (arriba), Puerta (arriba a la derecha) y Verificador (abajo a la derecha).
- Esfera con 230 puntos enlazados, hexágono biselado con «IA», circuitos a los lados, haz de luz, partículas y plataforma con anillos.
- El rayo de un agente va al 100 % de opacidad y lo recorre una luz si trabaja; si no, va al 28 % y sin luz. Junto al modelo se lee «· trabajando».
- La geometría sale de una función pura con semilla fija: el mismo dibujo en cada carga. No usa `Math.random`.
- La placa inferior dice «Planta en vivo» o «Planta sin datos en vivo», como ahora.

**6. Donas:** segmentos separados, con degradado, brillo y borde claro, y un anillo exterior punteado. Un valor de 0 no dibuja segmento. Con un solo valor, el anillo se ve completo.

**7 y 8. Costo**

- La gráfica muestra **todos** los issues con costo, del número más bajo al más alto, no solo los 15 de la lista. Lleva eje vertical en USD, números de issue en el horizontal, el total (`#e3f6ff` con halo azul y relleno tenue) y la parte del Revisor (`#fbbf24`), con una leyenda en texto: «Total por issue, en USD» y «Parte del Revisor».
- Las marcas de los ejes se adaptan a los datos: entre 3 y 6 en el vertical y 10 como mucho en el horizontal. Con un solo issue se ve un punto. En pantalla, sus números miden 10 px o más, también a 390 px: ahí se muestran menos.
- Las especificaciones no pasan por el Revisor: no tienen punto en su línea, que sigue hasta la tarea siguiente en lugar de caer a 0.
- El issue más caro lleva escrito su número y su costo, y el último, un punto.
- Al pasar el ratón, tocar o recorrer la gráfica con las flechas del teclado, una línea vertical marca el issue más cercano y un recuadro muestra su nombre, el total y la parte del Revisor. Escape lo cierra. El recuadro se escribe como texto, nunca como HTML.
- Debajo, «Ver los N issues en una tabla» despliega todos los issues con su total y su parte del Revisor («—» en las especificaciones), del más reciente al más antiguo.
- La cifra «Costo estimado» lleva una curva decorativa con el costo acumulado por issue, en ese mismo orden. Con menos de dos issues no aparece.
- La lista de los 15 más recientes sigue igual y, desde 1200 px, va en dos columnas.

**9. Barras y medidor**

- Todas las barras (costo, herramientas y delegación) son continuas, de 10 px de alto, con brillo y el extremo final redondeado, sobre una pista oscura con trama inclinada que ocupa todo el ancho. La trama va solo en la pista: encima de los datos taparía los tramos pequeños.
- Entre dos tramos hay 2 px de separación, y todo tramo con valor mide 2 px como mínimo. Las proporciones no cambian.
- El medidor lleva escala, aguja en el porcentaje y una marca blanca en el mínimo, con su texto: «mín. 90 %».

**10. Línea y barra inferior**

- Estaciones y ramas de vidrio con degradado de su color. Las que tienen issues llevan más brillo y esquinas marcadas; las vacías se atenúan.
- La línea horizontal ajusta su altura al contenido: las ramas se dibujan justo debajo de las fichas de Implementar y Aprobar, con `y` de 285 como mínimo, y el dibujo termina 10 px después de lo último que se ve. Nunca se superponen fichas y ramas.
- La barra inferior es una sola pieza con las cinco tarjetas dentro.

**Los colores** de cada agente y estación no cambian.

**Las animaciones** se hacen con CSS y solo animan `transform`, `opacity` y `stroke-dashoffset`. Con `prefers-reduced-motion: reduce` no hay ninguna.

### Criterios de aceptación

**Textos**
- Hay un solo `h1`, «IA Software Factory», y ese texto aparece una vez en la página. «Planta de la factory» y «Guatemala» no aparecen en ningún texto visible ni en `<title>`.
- Los tres textos con hora llevan «(UTC-6)» justo después de la hora, con cualquier zona horaria del navegador.

**Nada se pierde**
- Siguen a la vista las cuatro cifras clave, «Agentes», el orquestador, «Avance», «Especificaciones en curso», las siete estaciones, las dos ramas, «Costo», «Herramientas», «Delegación» y las cinco tarjetas de la barra inferior.
- Los nombres accesibles de estaciones, ramas, fichas y agentes no cambian.
- Todo dato de un gráfico está también en texto: a la vista o en la tabla desplegable de costo. Los dibujos nuevos llevan `aria-hidden`; el contenedor de la gráfica de costo recibe el foco y tiene nombre accesible.

**Gráficos**
- La función de geometría del orquestador devuelve lo mismo en dos llamadas y todos los puntos caen dentro de la esfera.
- Con el Revisor trabajando, solo su rayo lleva luz. Sin agentes trabajando, ninguno.
- Con 16 issues con costo, la gráfica tiene 16 puntos y la lista, 15 barras. Una tarea sin ejecuciones del Revisor vale 0 en su línea; una especificación no tiene punto en ella.
- La tabla de costo tiene una fila por issue, también los que no salen en la lista de 15.
- Con el foco en la gráfica, la flecha izquierda muestra el issue anterior y Escape cierra el recuadro.
- Con 11, 3 y 5 usos en una herramienta frente a 633 en otra, los tres tramos se ven a 390 px.
- Con todos los costos a 0, con un solo issue y sin costos no hay `NaN` ni errores en el dibujo.
- Con un porcentaje de 0, 63,8 y 100, la aguja apunta a la izquierda, a su valor y a la derecha.
- Con 16 issues en Implementar y 1 en Bloqueada no se superponen las fichas y la rama. Con una ficha en cada una, la línea mide menos de alto que hoy.

**Página**
- A 320, 390, 768, 1024 y 1440 px no hay desplazamiento horizontal. Lo comprueba el e2e.
- A 390 px, los nombres de los agentes en el orquestador miden 10 px o más en pantalla y no se cortan.
- Con movimiento reducido, `document.getAnimations()` está vacío.
- El contraste de los textos cumple WCAG AA.
- `docs/diseno.md` describe el estilo nuevo y deja de hablar de placas biseladas, corchetes y «Planta de la factory».

**Tests actuales.** Los que comprueban textos o estilos que esta especificación cambia (título, «hora de Guatemala», placas biseladas, posiciones de la línea y puntos de la gráfica) se actualizan en la tarea que hace el cambio. No se quita ninguna otra comprobación.

### Qué no debe tocar

- `.github/` y `.factory/`.
- `package.json` y `package-lock.json`: no se añaden dependencias.
- `docs/referencia-graficos/`: solo se lee.
- Las lecturas de datos, el refresco, el cupo de la API y el selector de proyectos.
- Los cálculos de costos, herramientas, avance y delegación. Se puede añadir lo que necesita la gráfica.
- Los tiempos y los tipos de las animaciones de las fichas.
- No se cargan fuentes, imágenes ni scripts de otros dominios.

---

## Decisiones tomadas al escribirlo

Se pueden corregir antes de aprobar:

- «Zona horaria» de la barra inferior y el título de la pestaña cambian también, para que digan lo mismo que la cabecera.
- El título usa el estilo del rótulo pequeño, más grande por ser ahora el único.
- El tamaño de las fichas y el límite de 15 visibles se quedan como están.

## Revisión de los gráficos

La maqueta se revisó con la guía `dataviz` el 2026-12-30. De ahí salen las barras continuas, la tabla, el recuadro, los números legibles en móvil y el hueco del Revisor en las especificaciones.

- **Contraste de los textos:** 6,6:1 como mínimo sobre el fondo de tarjeta más claro (AA pide 4,5:1). No incluye el texto sobre rellenos de color.
- **Planificador, Implementador y Revisor** se distinguen también con daltonismo (diferencia mínima de 12; el objetivo es 8).
- **Aviso en «Avance»:** el verde y el naranja quedan en 7,3 con daltonismo. Vale porque cada valor lleva su nombre al lado; ese texto no se puede quitar.
- **Los cinco agentes no se distinguen solo por el color** (Implementador y uno de los otros dos son casi iguales con daltonismo). El nombre y el icono van siempre con el color.
- **Los colores son más claros** de lo que recomienda la guía para fondo oscuro. Se dejan así: es el aspecto de neón pedido.

## Sin comprobar

- La fluidez en un móvil real: la maqueta va a unos 60 fotogramas por segundo en el entorno de pruebas.
- Las fuentes de Windows (Bahnschrift y Segoe UI): la maqueta se vio con la de reserva.
