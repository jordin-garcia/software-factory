# Arquitectura

Las reglas de importación de este documento las impone `.dependency-cruiser.cjs` y se comprueban con `npm run arquitectura`.

## Capas

| Carpeta | Contiene | Puede importar |
|---|---|---|
| `src/logica/` | Funciones puras: cálculos, validaciones, transformaciones de datos. Las comparten la interfaz y el servidor | Solo otros módulos de `src/logica/` |
| `src/datos/` | Las consultas a la base. Es el único lugar con SQL | `src/logica/` y otros módulos de `src/datos/` |
| `src/servidor/` | Las rutas de la API y `/salud` | `src/datos/`, `src/logica/` y otros módulos de `src/servidor/` |
| `src/componentes/` | Componentes de React | `src/logica/` y otros componentes |
| `src/App.tsx` | La composición de la página | Componentes y `src/logica/` |
| `src/main.tsx` | El punto de entrada de la interfaz: monta `App` en `#raiz` | `App` |
| `pruebas/` | La base en memoria de los tests y el servidor local de las pruebas de extremo a extremo | Cualquier capa |
| `migraciones/` | Los cambios del esquema, en SQL | — |

Las carpetas se crean cuando hacen falta.

## Reglas

- **Sin ciclos.** Ningún módulo depende de sí mismo a través de otros.
- **La lógica no conoce ninguna otra capa.** Tampoco React. Así se prueba sin navegador ni base.
- **La interfaz no importa el servidor ni los datos.** Pide lo que necesita con `fetch` a `/api/`.
- **Solo el servidor importa los datos.**
- **Solo `src/datos/` importa `@neondatabase/serverless`.**
- **El servidor y los datos no importan nada de la interfaz.**
- **Nadie importa el punto de entrada de la interfaz.**
- **El código de producción no importa tests ni `pruebas/`.**
- **Toda importación se resuelve.**

## Servidor

- Cada ruta es una función de tipo `Ruta` (`src/servidor/ruta.ts`), en su propio archivo de `src/servidor/`, y se registra en `RUTAS`, en `src/servidor/rutas.ts`, con su método y su dirección: `'GET /api/visitas'`. Todas empiezan por `/api/`: el resto de direcciones, salvo `/salud`, son de la interfaz.
- La dirección tiene que coincidir entera: no hay partes variables, y `DELETE /api/tareas/3` da 404. Los identificadores van en la consulta (`/api/tareas?id=3`) o en el cuerpo.
- Una ruta recibe la `Request` y la conexión y devuelve una `Response` en JSON. Valida lo que llega de fuera. Si lanza, quien llama recibe un 500 sin detalles, y en el registro quedan solo la ruta y el código SQLSTATE o el nombre del error.
- El servidor corre en Cloudflare Workers: no puede importar módulos de Node, y `npm run build` falla si lo hace. Cada petición tiene 10 ms de CPU; esperar a la base no cuenta.
- `/salud` responde 200 con el commit desplegado, o 503 si la base no contesta. El despliegue depende de ella: no se cambia. Si tras publicar no contesta 200 con el commit nuevo durante 30 segundos seguidos, en un máximo de 2 minutos, el flujo `desplegar` vuelve solo a la versión anterior. Mientras tanto pueden contestar las dos versiones.

## Datos

- Todo el SQL va en `src/datos/`. Cada función recibe la conexión como primer parámetro, de tipo `Consultar`.
- Los valores van siempre como parámetros: `consultar('select total from visitas where dia = $1', [dia])`. Nunca se une texto para formar SQL.
- **Tipos que llegan como texto**, también dentro de una lista: `bigint` (y con él `count(*)` y la suma de enteros), `numeric`, `date` (`'2026-01-02'`) y `timestamp` (`'2026-01-02 03:04:05'`). Para sumar un contador, antes `Number(total)`: si no, `'7' + 1` da `'71'`. `timestamptz` llega como `Date`. La base de pruebas devuelve lo mismo que producción.
- **Al enviar valores**, el JSON va con `JSON.stringify(valor)` y las fechas como texto. Una lista de JavaScript se envía como lista de Postgres: en una columna `jsonb` la base de pruebas la acepta, pero Neon la rechaza.
- La aplicación se conecta con el usuario `aplicacion`, que lee y escribe datos, pero no puede cambiar el esquema. Eso solo lo hacen las migraciones.

## Migraciones

- Una migración nueva es un archivo nuevo en `migraciones/`, con el número siguiente y sin huecos: `0001_nombre.sql`, `0002_otro_nombre.sql`. El nombre lleva minúsculas, números y guiones bajos. En la carpeta no puede haber nada más: ni otros archivos, ni subcarpetas, ni enlaces, ni archivos ejecutables.
- Una migración publicada, que ya está en `main`, nunca se edita, renombra ni borra. Para corregirla se añade otra.
- **Debe funcionar también con la versión anterior del código**: se aplica antes de desplegar la nueva, y permite volver atrás sin tocar la base. Por eso no borra ni renombra tablas o columnas, y una columna nueva es opcional o tiene un valor por defecto.
- No puede llevar `begin` ni `commit`: cada migración ya va en su propia transacción.
- Al desplegar, cada sentencia tiene 60 segundos, y espera como mucho 5 a que se libere una tabla en uso. Si se pasa o falla, la migración se deshace entera, las anteriores se quedan y no se despliega. En el registro solo salen su nombre y el código SQLSTATE: el mensaje de Postgres puede llevar datos.
- Las aplicadas quedan anotadas en `factory.migraciones`, que la aplicación no puede leer. Una migración que nombre el esquema `factory`, cambie ese registro o dé a la aplicación acceso a él falla.
- Las fechas sin zona horaria se leen en UTC, y `'01/02/2026'` es el 2 de enero: mejor `'2026-01-02'`.
- Para enteros, textos y fechas con hora, usa `bigint`, `text` y `timestamptz`, y para los identificadores, `generated always as identity`: Squawk rechaza `int`, `serial`, `varchar(n)` y `timestamp`. Los demás tipos, como `boolean`, `date` o `numeric`, valen.
- Añadir un `check` o una clave ajena a una tabla que ya existe bloquea la tabla mientras lo comprueba, y se rechaza. Se añade con `not valid` y se comprueba en la migración siguiente, con `alter table v validate constraint nombre`.
- **Los índices van sin `concurrently`**: `create index` y `drop index` a secas. Con `concurrently` no caben en la transacción de la migración. La base de los tests sí lo acepta, pero el check lo rechaza.
- **No lleva permisos, dueños ni usuarios**: ni `grant`, ni `revoke`, ni `owner to`, ni `create role`. No hacen falta: `aplicacion` ya puede leer y escribir en cada tabla nueva de `public`.
- No puede contener `squawk-`, ni siquiera en un comentario: así se silencia Squawk. Si una regla estorba, dilo en el resumen: las [excepciones](calidad.md#excepciones-de-migraciones) las escribe una persona.
- **No borra datos**: ni `truncate`, ni `delete from`, ni `merge … then delete`.
- **Solo lleva sentencias que se puedan comprobar.** Se rechazan `do`, `call`, `set`, `reset`, `drop owned` y crear funciones, procedimientos o reglas (`create rule`), porque esconden lo que hacen.
- `update` sí vale, por ejemplo para rellenar una columna nueva. El check no lo mira, y sobrescribir datos no se puede revertir: lo valora quien aprueba el PR. Si tu migración lleva uno, dilo en el resumen.

El check `migraciones` no se puede ejecutar en local. Lo que más se rechaza, y qué escribir:

| Rechazado | Qué escribir |
|---|---|
| `alter column a set not null` | `add constraint v_a check (a is not null) not valid`, y `validate constraint v_a` en la migración siguiente |
| `alter column a drop not null` | Un valor por defecto, `alter column a set default ''`, o una columna nueva opcional |
| `alter column a drop default` | `alter column a set default` con otro valor |
| `add constraint … unique`, `add column … unique` | `create unique index v_a on v (a)` |
| `alter column a type …` | Una columna nueva con el tipo nuevo, y un `update` que la rellene |
| `add constraint … foreign key`, `add column w_id bigint references w (id)` | La columna, sin `references`; `add constraint v_w foreign key (w_id) references w (id) not valid`; y `validate constraint v_w` en la migración siguiente. En un `create table`, `references` vale |
| `char(3)`, `varchar(3)` | `text`, con `check (length(c) = 3)` si importa |
| `add column … generated always as (…) stored` | Calcularlo en la consulta o en una vista. En un `create table` vale |
| `alter type e add value 'x'` | `alter type e add value 'x' after 'y'`. El valor nuevo no se puede usar hasta la migración siguiente |
| `create index concurrently`, `drop index concurrently` | Lo mismo sin `concurrently` |
| `vacuum`, `create database`, `alter system` | Nada: no caben en una transacción |
| `grant`, `revoke`, `owner to`, `create role` | Nada: los permisos ya están puestos |
| `factory.` como esquema o como alias, `U&"…"` | Otro nombre |
| `drop constraint`, `drop column`, `drop table` | Nada. Si la tarea lo necesita, dilo en el resumen |

## Tests

- Los tests unitarios van junto al archivo que prueban: `x.ts` y `x.test.ts`.
- Los de `src/servidor/` y `src/datos/` usan `crearBaseDePruebas`, de `pruebas/base.ts`: una base en memoria con las migraciones reales y los permisos de la aplicación. Se cierra al terminar.
- Las pruebas de extremo a extremo van en `e2e/` y corren contra la compilación local (`npm run e2e`). Con la variable `URL_BASE` corren contra esa dirección, por ejemplo una vista previa, y no arrancan nada.
- El check `vista-previa` las pasa también contra el PR publicado. Cada cambio del PR estrena una base que solo tiene lo que ponen las migraciones, pero dentro de una misma ejecución los datos se quedan: una prueba no puede contar con que la base esté vacía, porque otra, o su propio reintento, puede haber escrito antes.
