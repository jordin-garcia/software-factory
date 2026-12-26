# Fase 4: aplicaciones web con servidor y base de datos

**Estado:** aprobada por la persona operadora el 2026-12-25. Plan: [2026-12-25-web-con-servidor.md](../plans/2026-12-25-web-con-servidor.md). Desarrolla la sección 6.12 del [diseño](2026-11-24-software-factory-design.md).

**Decidido** marca lo que eligió la persona operadora o ya fijaba el diseño. **Propuesta** es una decisión de este documento que se puede corregir.

## 1. Intención

La factory solo puede entregar sitios estáticos. Con esta fase, un proyecto nuevo puede nacer con servidor y base de datos, y cada cambio llega a producción con las mismas garantías que hoy: plan aprobado, PR pequeño, checks, aprobación humana y verificación.

### Objetivos

- Una segunda plantilla, `web-servidor`, que se elige al crear el proyecto.
- Vista previa por PR con su propia base de datos, sin datos ni credenciales de producción.
- Despliegue, comprobación de salud y reversión sin intervención de agentes.
- Migraciones analizadas en el PR, siempre de riesgo alto y aprobadas por una persona.

### No objetivos

- Login de usuarios, almacenamiento de archivos, tiempo real y tareas programadas.
- Páginas generadas en el servidor: el límite de 10 ms de CPU lo desaconseja.
- Dominios propios, repositorios privados y migrar los proyectos existentes.
- Un segundo proveedor. El despliegue queda aislado para poder cambiarlo, pero no se construye la alternativa.

### Sería un fracaso aunque funcione

- Que código escrito por un agente se ejecute en un trabajo con credenciales de despliegue.
- Que una vista previa pueda leer o cambiar producción.
- Que haya que desplegar a mano para terminar una tarea normal.

## 2. Restricciones

- **Decidido:** Cloudflare Workers para la aplicación y Neon para la base de datos (Postgres), en sus planes gratuitos.
- **Decidido:** las cuentas y credenciales las crea la persona operadora. Ningún agente las recibe.
- El implementador trabaja sin red, no puede instalar dependencias ni tocar `.github/` o `.factory/`.
- Los repositorios y sus registros son públicos.

Límites consultados el 2026-12-25; pueden cambiar:

| Servicio | Límite gratuito | Al pasarse |
|---|---|---|
| Workers | 100.000 peticiones al día y 10 ms de CPU por petición. Esperar a la base no cuenta | Error |
| Neon | Por proyecto: 1 GB, 100 horas de cómputo al mes y 10 ramas | La base se para, no admite escrituras o no crea ramas; no borra datos |

Neon desaconseja su plan gratuito si la disponibilidad es importante. Un producto que la necesite tendrá que pagar.

## 3. Enfoques considerados

### Quién construye la plantilla

El diseño dice que la construye la propia factory. Tal cual no es posible: una plantilla con despliegue es sobre todo flujos, configuración y dependencias, justo lo que un agente no puede tocar.

| Enfoque | A favor | En contra |
|---|---|---|
| **A. Todo desde este repositorio**, como las fases 0 a 2 | Sencillo | No demuestra que la factory pueda construir estos productos |
| **B. Mixto** | Lo sensible se escribe con control y el producto lo construye la factory | Dos partes que coordinar |
| **C. Dar a los agentes acceso a flujos y dependencias** | Cumple el diseño al pie de la letra | Rompe la separación que protege las credenciales |

**Propuesta: B.** La parte 1 es la base: plantilla y cambios de la factory, con un plan y tests en este repositorio. La parte 2 es un producto de prueba construido por la factory. Precisa el diseño, así que requiere tu visto bueno.

### Cómo se aíslan las vistas previas

**Propuesta: un segundo Worker y un segundo proyecto de Neon.** Usar el Worker de producción obligaría a dar a las vistas previas una credencial que también despliega en producción.

## 4. La plantilla

| Parte | Contenido |
|---|---|
| Interfaz | Vite, React y TypeScript, como `web-estatica`. Se sirve como archivos estáticos del Worker |
| `src/servidor/` | Rutas bajo `/api/` y `/salud`. Una función que recibe una `Request` y devuelve una `Response` |
| `src/datos/` | Único lugar con SQL. Recibe la conexión como parámetro |
| `src/logica/` | Funciones puras, compartidas por interfaz y servidor |
| `migraciones/` | Archivos SQL numerados: `0001_nombre.sql` |
| `.github/despliegue/` | Configuración de Wrangler y scripts de migración y despliegue, con su propio `package-lock.json` |

- `arquitectura` impide que la interfaz importe `src/servidor/` o `src/datos/`.
- Todo el SQL lleva parámetros; nunca se construye uniendo texto.
- `/salud` hace una consulta mínima y devuelve 200 con el commit desplegado, o 503 si la base no responde. No muestra errores internos.
- **Tests sin red (propuesta):** los unitarios y `npm run e2e` usan PGlite, un Postgres embebido, con las migraciones reales. Así funcionan en el sandbox del implementador. La combinación real de Workers y Neon la prueba la vista previa.

## 5. Entornos y credenciales

| | Producción | Vista previa |
|---|---|---|
| Worker | `<proyecto>` | `<proyecto>-pruebas` |
| Proyecto de Neon | `<proyecto>` | `<proyecto>-pruebas` |
| Entorno de GitHub | `produccion`, solo desde `main` | `vista-previa`, solo desde PR del propio repositorio y desde `main` para la limpieza |
| Credencial de Cloudflare | Rol `Editor` solo sobre su Worker | Rol `Editor` solo sobre su Worker |
| Credencial de Neon | Conexión para migrar | Clave limitada al proyecto de pruebas |

- La aplicación se conecta con un usuario que lee y escribe datos, pero no cambia el esquema. Las migraciones usan otro.
- La conexión de producción de la aplicación vive como secreto del Worker, no en GitHub.
- La persona operadora crea los dos Workers vacíos: el rol `Editor` no puede crearlos y así no hace falta guardar un token con más permiso.

**Regla central: compilar y desplegar son trabajos distintos.**

1. **Compilar** ejecuta el código del PR, sin secretos, y deja un artefacto.
2. **Desplegar** tiene los secretos y no ejecuta en el runner nada que pueda cambiar un agente. Usa Wrangler y los scripts de `.github/despliegue/`, instala con `npm ci --ignore-scripts` y trata el artefacto y las migraciones como datos.

Las migraciones se envían con un cliente de Postgres, **no con `psql`**: sus metacomandos, como `\!`, ejecutan órdenes en el runner.

Los e2e contra la vista previa también ejecutan código del PR, así que van en un tercer trabajo sin secretos, que solo recibe la dirección.

## 6. Flujos

### En cada PR: `vista-previa`

1. Crea una rama de Neon para el PR en el proyecto de pruebas, o la recrea si ya existía. Nunca contiene datos de producción.
2. Aplica las migraciones de `main` y después las del PR.
3. Despliega la vista previa y comprueba `/salud`.
4. Ejecuta los e2e contra ella.
5. Al cerrar el PR, borra la vista previa y la rama. Una limpieza diaria borra las que queden de PR cerrados.

La dirección es pública y solo muestra datos de prueba. `vista-previa` es un check obligatorio de esta plantilla. En los PR de forks no se ejecuta, porque no reciben secretos.

### En cada PR: `migraciones`

Es un check obligatorio que falla si:

- se cambia, renombra o borra una migración que ya está en `main`;
- la numeración se repite o deja huecos;
- Squawk encuentra una operación peligrosa, como borrar o renombrar una columna o tabla.

**Toda migración debe funcionar también con la versión anterior de la aplicación.** Es lo que permite revertir el código sin tocar la base. Para quitar algo, primero se deja de usar y se borra en otra especificación, con una excepción escrita en `.github/despliegue/` por una persona.

### Al fusionar en `main`: `desplegar`

1. Compila sin secretos.
2. Aplica las migraciones pendientes, cada una en una transacción y anotada en la base. Si una falla, no se despliega.
3. Despliega la versión nueva.
4. Pide `/salud` hasta 2 minutos. Debe responder 200 con el commit nuevo.
5. Si no lo hace, vuelve a la versión anterior y termina en rojo. El verificador actual lo detecta y abre la incidencia. En el primer despliegue no hay versión anterior: solo termina en rojo.

Los despliegues van de uno en uno. Las migraciones no se revierten solas.

### A mano: `revertir`

La persona operadora elige una versión, o deja el campo vacío para volver a la anterior. El flujo revierte, comprueba `/salud` y escribe en el resumen qué versión queda. La siguiente fusión en `main` vuelve a desplegar `main`, así que hay que corregir el fallo antes.

## 7. Cambios en la factory

- **`nuevo-proyecto`** pide la plantilla, con `web-estatica` por defecto. Para `web-servidor` no activa Pages, crea los dos entornos sin secretos y limita el nombre a 40 caracteres, porque las direcciones de vista previa admiten 63 en total.
- **El primer issue** lista lo que debe crear la persona operadora. Mientras falten credenciales, `desplegar` y `vista-previa` fallan diciendo cuáles.
- **Los checks obligatorios** dependen de la plantilla: `web-servidor` añade `vista-previa` y `migraciones`.
- **La plantilla deja de estar fija** en `crear-proyecto.ts`, `puerta.ts` y el tipo `Proyecto`. `actualizar-despachador` ya usa la de cada proyecto.
- **`urlDespliegue`** apunta a `/salud`. El verificador no cambia.
- **El CI de la factory** comprueba también la plantilla nueva.
- **`operacion.md` e `identidades.md`** explican cómo crear, rotar y revocar cada credencial, y cómo revertir.

`panel` y `proyecto-prueba` deben seguir funcionando sin cambios.

## 8. Orden y criterios de aceptación

### Paso 0. Comprobar los supuestos

Con un Worker y una base desechables que crea la persona operadora. Si uno falla, se usa la alternativa y se anota en `supuestos.md`.

| Supuesto | Si falla |
|---|---|
| `Editor` basta para `wrangler preview` | `wrangler versions upload --preview-alias`, que está documentado para ese rol |
| `Editor` basta para dar a cada vista previa su propia conexión (`wrangler preview secret put`) | `--secrets-file` al subir la versión |
| 500 peticiones a una ruta que lee 50 filas no dan ningún error 1102 (CPU agotada) | Se para y se decide: plan de pago u otro proveedor |
| El entorno `vista-previa` acepta PR del repositorio, también al cerrarlos, y rechaza forks y otras ramas | Se revisa el disparador antes de guardar ninguna credencial |

### Parte 1. La base

- Un proyecto creado con `web-servidor` pasa todos los checks y se despliega; `/salud` responde 200.
- Hay tests que comprueban en los flujos que ningún trabajo con secretos instala dependencias del proyecto, ejecuta sus scripts ni usa `psql`.
- Un PR hecho a mano obtiene su vista previa y su base, y ambas desaparecen al cerrarlo.
- Un cambio que hace fallar `/salud` se revierte solo y deja el flujo en rojo.
- `revertir` vuelve a la versión anterior.
- Las migraciones prohibidas de la sección 6 hacen fallar su check.
- Los registros públicos no contienen ninguna credencial ni cadena de conexión.
- Todos los tests actuales siguen pasando.

### Parte 2. El producto de prueba

`prueba-servidor`: una página que cuenta sus visitas por día. No guarda texto de nadie ni datos personales, así que una página pública no se llena de contenido ajeno. Su especificación se escribe como issue al terminar la parte 1:

1. Una primera migración con una fila por día, `POST /api/visitas` que suma una y `GET /api/visitas` que devuelve los últimos 30 días.
2. La página con el total de hoy y los 30 días.
3. Una segunda migración que añade una columna opcional para separar móvil y escritorio, sin perder lo contado.

**La fase termina cuando** `prueba-servidor` está publicado, su segunda migración ha pasado por la puerta con aprobación humana y se ha revertido y vuelto a desplegar una vez en producción conservando los datos.

## 9. Riesgos aceptados

- **Un fallo de migración en producción lo arregla una persona.** Neon gratis permite recuperar solo las últimas 6 horas.
- **La vista previa es pública** y alguien podría gastar su cupo. Producción tiene otro proyecto de Neon, pero comparte con ella el cupo diario de peticiones de la cuenta de Cloudflare.
- **Si Cloudflare o Neon fallan, no se fusiona nada**, porque `vista-previa` es obligatorio.
- **La primera petición tras un rato sin uso es más lenta**, porque Neon duerme la base a los 5 minutos.
- **El código desplegado lo escribió un agente** y puede usar los datos de la aplicación. Lo limitan la revisión, la aprobación y el usuario sin permisos sobre el esquema.

## 10. Lo que queda para el plan

La librería de rutas, si hace falta; la herramienta que aplica las migraciones; los nombres de secretos y variables; y el reparto en tareas.
