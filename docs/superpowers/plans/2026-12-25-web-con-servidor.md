# Aplicaciones web con servidor y base de datos: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la factory pueda crear proyectos con servidor y base de datos, con vista previa por PR, migraciones controladas, despliegue comprobado y reversión.

**Architecture:** Una segunda plantilla, `web-servidor`, con la aplicación, sus flujos y unos scripts de despliegue en `.github/despliegue/`, donde ningún agente puede escribir. Un trabajo sin secretos compila; otro con secretos despliega el artefacto sin ejecutar código del proyecto. La factory aprende a elegir plantilla al crear proyectos y en la puerta.

**Tech Stack:** Lo que ya usa la factory, más Cloudflare Workers, Neon (Postgres), `wrangler` 4.177.0, `squawk-cli` 2.77.0, `pg` 8.23.1, `@neondatabase/serverless` 1.2.2 y `@electric-sql/pglite` 0.6.4.

**Spec:** [`docs/superpowers/specs/2026-12-25-web-con-servidor-design.md`](../specs/2026-12-25-web-con-servidor-design.md). Quien ejecute este plan debe leerla entera antes.

## Global Constraints

- Valen todas las reglas de `AGENTS.md`: test antes que código, un commit por tarea, todo en español y acciones fijadas por hash con la versión en un comentario.
- Tras cada tarea: commit, push y CI en verde antes de la siguiente.
- **Ningún trabajo con secretos ejecuta código del proyecto.** Solo puede instalar con `npm ci --ignore-scripts` y ejecutar `node <script>.ts`, siempre dentro de `.github/despliegue/`. No usa caché de npm.
- No se usa `psql`.
- Ningún registro muestra credenciales, cadenas de conexión ni mensajes de error de Postgres, que pueden contener datos. De un error de base solo se escribe el código SQLSTATE y el nombre de la migración.
- La persona operadora crea cuentas, Workers, bases y credenciales. Quien ejecute el plan nunca las pide en el chat ni las escribe.
- Crear o borrar repositorios requiere su permiso cada vez.
- `web-estatica`, `panel` y `proyecto-prueba` siguen funcionando sin cambios.
- Límites de la spec: nombre de hasta 40 caracteres en `web-servidor`; `/salud` se espera hasta 2 minutos; `maxLineasDiff` 400.
- Los scripts de `.github/despliegue/` se ejecutan con `node`, sin compilar: importan con extensión `.ts` y no usan `enum`, `namespace` ni propiedades en el constructor.

## Review Focus

1. **La compilación falla y el trabajo `vista-previa` se salta.** GitHub da por bueno un check obligatorio saltado, así que el PR se podría fusionar. Debe quedar en rojo. Tarea 7.
2. **Una migración lleva `-- squawk-ignore`.** Comprobado el 2026-12-25: silencia el análisis y deja pasar un borrado de columna. El check debe rechazarla. Tarea 4.
3. **Una migración es un enlace simbólico** a un archivo del runner. No debe leerse. Tarea 4.
4. **Una migración falla por un dato de producción**, y el error de Postgres incluye ese dato. No debe llegar al registro público. Tarea 5.
5. **Falla el primer despliegue, o la versión anterior es el Worker vacío que creó la persona operadora.** No debe volver a él. Tarea 6.

---

## Estructura de archivos

En `plantillas/web-servidor/`. Lo que no se nombra se copia de `web-estatica`.

| Ruta | Responsabilidad |
|---|---|
| `src/datos/conexion.ts` | Tipo `Consultar` y conexión con Neon |
| `src/servidor/manejador.ts` | Rutas: de `Request` a `Response` |
| `src/servidor/worker.ts` | Punto de entrada de Cloudflare |
| `pruebas/base.ts` | Base PGlite con las migraciones reales |
| `pruebas/servidor.ts` | Servidor local para los e2e |
| `.github/despliegue/lib/migraciones.ts` | Reglas y aplicación de migraciones |
| `.github/despliegue/lib/rol.ts` | SQL del usuario `aplicacion` |
| `.github/despliegue/lib/cloudflare.ts` | Configuración y versiones de Wrangler |
| `.github/despliegue/lib/salud.ts` | Espera a `/salud` |
| `.github/despliegue/lib/despliegue.ts` | Orden de un despliegue y de una reversión |
| `.github/despliegue/lib/errores.ts` | El error propio, cuyo mensaje se puede publicar |
| `.github/despliegue/lib/neon.ts` | Ramas de la base de pruebas |
| `.github/despliegue/lib/io.ts` | Entorno, Wrangler y conexión con `pg` |
| `.github/despliegue/*.ts` | Un punto de entrada por operación: `revisar-migraciones`, `desplegar`, `revertir`, `vista-previa`, `limpiar` |

En la factory cambian `scripts/lib/{proyecto,plantilla,config}.ts`, `scripts/cli/{crear-proyecto,copiar-plantilla,puerta,puerta-io}.ts`, `nuevo-proyecto.yml`, `ci.yml` y la documentación.

### Nombres fijados

| Dónde | Nombre | Quién lo crea |
|---|---|---|
| Variables de la factory y de cada proyecto | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_SUBDOMINIO` | Persona en la factory; `nuevo-proyecto` las copia |
| Entorno `produccion` | Secretos `CLOUDFLARE_API_TOKEN`, `BASE_MIGRACION_URL` | Persona |
| Entorno `vista-previa` | Secretos `CLOUDFLARE_API_TOKEN`, `NEON_API_KEY`; variable `NEON_PROYECTO_PRUEBAS` | Persona |
| Worker de producción | Secreto `BASE_URL`, con el usuario `aplicacion` | Persona |
| Vistas previas | Preview y rama de Neon `pr-<número>` | Flujo |

## Orden

La tarea 1 es un **punto de decisión** y necesita las cuentas. Las tareas 2 a 5 no dependen de ella y se pueden hacer mientras tanto. Las tareas 6 en adelante, no.

---

### Tarea 1: Comprobar los supuestos

**Files:**
- Modify: `docs/supuestos.md` (sección nueva «Workers y Neon (fase 4)»)
- Create: `tests/fixtures/wrangler/{versions-list,deployments-status,preview,preview-delete-inexistente}.json`

**Interfaces:**
- Produces: las cuatro salidas reales de Wrangler, sin identificadores de cuenta. Las usan las tareas 6 y 7.

- [x] **Step 1:** La persona operadora crea un Worker vacío `supuestos-pruebas`, un token de Cloudflare con rol `Editor` solo sobre él, un proyecto de Neon desechable y su clave de proyecto. Pedir permiso para crear el repositorio público desechable `supuestos-servidor`; ella guarda ahí las credenciales, en un entorno `vista-previa`.
- [x] **Step 2:** Configurar ese entorno con las reglas de rama `main` y `refs/pull/*/merge`. Lanzar un flujo desde un PR, al cerrarlo y desde otra rama. Expected: los dos primeros reciben los secretos y el tercero es rechazado. El caso del fork se comprueba con la documentación y los tests: no hay segunda cuenta.
- [x] **Step 3:** Con el token `Editor`, ejecutar `wrangler preview --name pr-1 --secrets-file <json> --var COMMIT:<sha> --json`, y después `wrangler preview delete`. Expected: código 0, y la vista previa lee el secreto y la variable. La CLI admite las dos opciones aunque la página de documentación no las lista. Si falla: `wrangler versions upload --preview-alias pr-1 --secrets-file <json>`.
- [x] **Step 4:** Desplegar dos veces con `wrangler deploy --message <sha>` y ejecutar `wrangler rollback <id> --message prueba --yes`. Expected: vuelve la primera, `versions list --json` contiene el mensaje de cada una y el secreto del Worker se conserva.
- [x] **Step 5:** Crear con la clave de proyecto una rama de Neon con cómputo, y pedir su `connection_uri`. Con ella, ejecutar el SQL que describe el paso 4 de la tarea 3. Expected: el usuario `aplicacion` lee y escribe, y recibe `42501` al crear una tabla.
- [x] **Step 6:** Publicar una ruta que lee 50 filas con `@neondatabase/serverless` y hacer 500 peticiones, 10 a la vez. Expected: ninguna responde 1102. **Si alguna lo hace, parar y preguntar a la persona operadora: plan de pago u otro proveedor.**
- [x] **Step 7:** Guardar las cuatro salidas como fixtures y anotar resultados y enlaces en `docs/supuestos.md`. Confirmar con la persona la lista de restos y borrarlos.
- [x] **Step 8:** Commit `docs: supuestos de Workers y Neon`.

### Tarea 2: La factory distingue plantillas

**Files:**
- Modify: `scripts/lib/proyecto.ts`, `scripts/lib/config.ts`, `scripts/cli/puerta.ts`, `scripts/cli/puerta-io.ts`
- Test: `tests/proyecto.test.ts`, `tests/puerta.test.ts`, `tests/atender-puerta.test.ts`

**Interfaces:**
- Produces, en `proyecto.ts`:

```ts
export const PLANTILLAS = ['web-estatica', 'web-servidor'] as const;
export type Plantilla = (typeof PLANTILLAS)[number];          // Proyecto.plantilla pasa a ser Plantilla
export function validarPlantilla(valor: string): Plantilla;   // lanza Error
export function checksObligatorios(plantilla: Plantilla): string[];   // sustituye a CHECKS_OBLIGATORIOS
export function validarNombreProyecto(nombre: string, registro: Proyecto[], plantilla?: Plantilla): void;
```

- Produces, en `config.ts`: `plantillaDeConfig(contenido: string | null): Plantilla`. Lee la clave `plantilla` de `.factory/config.json`. Si falta la clave, `web-estatica`.
- `EntradaAtender.plantilla` pasa a `leerPlantilla?: (p: Plantilla) => string | null`.

La puerta lee la plantilla del proyecto y no de `proyectos.json`: el proyecto usa la factory en un commit anterior a su propio registro.

- [x] **Step 1: Escribir los tests**

```ts
test('web-servidor añade dos checks y web-estatica conserva los suyos', () => {
  expect(checksObligatorios('web-estatica')).toEqual(
    ['tipos', 'lint', 'tests', 'e2e', 'estatico', 'secretos', 'factory/clasificador', 'factory/aprobacion']);
  expect(checksObligatorios('web-servidor')).toEqual([...checksObligatorios('web-estatica'), 'migraciones', 'vista-previa']);
});
test('el nombre de web-servidor admite 40 caracteres', () => {
  expect(() => validarNombreProyecto('a'.repeat(40), [], 'web-servidor')).not.toThrow();
  expect(() => validarNombreProyecto('a'.repeat(41), [], 'web-servidor')).toThrow(/40/);
  expect(() => validarNombreProyecto('a'.repeat(60), [], 'web-estatica')).not.toThrow();
});
test('una plantilla desconocida lanza', () => expect(() => validarPlantilla('../otra')).toThrow(/plantilla/));
test('sin la clave, el proyecto es web-estatica', () => expect(plantillaDeConfig('{}')).toBe('web-estatica'));
test.each([null, '[]', '{"plantilla":"otra"}', '{"plantilla":7}'])('una configuración que no vale (%j) lanza', c =>
  expect(() => plantillaDeConfig(c)).toThrow(/config/));
```

En `atender-puerta.test.ts`, con delegación activada y todos los checks de `web-estatica` en verde:

```ts
test('en web-servidor no se delega sin vista-previa ni migraciones', …)   // conclusión 'pending'
test('en web-servidor se delega con los dos en verde', …)                 // conclusión 'success'
test('una plantilla desconocida en config.json impide aprobar', …)        // conclusión 'failure'
test('un PR del despachador se compara con la plantilla del proyecto', …) // leerPlantilla recibe 'web-servidor'
```

- [x] **Step 2:** Run `npx vitest run tests/proyecto.test.ts tests/puerta.test.ts tests/atender-puerta.test.ts`. Expected: FAIL.
- [x] **Step 3:** Implementar las funciones. `puerta-io.ts` lee la plantilla de la configuración de `main` que ya pide, y usa `checksObligatorios` en `checks` y `checksRequeridos`.
- [x] **Step 4:** Run `npm run tipos` y `npm test`, repartido con `--shard`. Expected: PASS.
- [x] **Step 5:** Commit `feat: la factory distingue plantillas en los checks y en la puerta`.

### Tarea 3: La aplicación de la plantilla

**Files:**
- Create: `plantillas/web-servidor/` con la aplicación, `.factory/`, `docs/`, `AGENTS.md`, `ci.yml` y `factory.yml`; `.github/despliegue/lib/rol.ts`
- Modify: `.github/workflows/ci.yml`, `scripts/lib/plantilla.ts`, `scripts/cli/copiar-plantilla.ts`, `tsconfig.json`, `package.json`
- Test: `tests/plantilla.test.ts`, y en la plantilla `src/servidor/manejador.test.ts`, `src/App.test.tsx`, `e2e/inicio.spec.ts`

**Interfaces:**
- Produces:

```ts
// src/datos/conexion.ts
export type Consultar = <F extends Record<string, unknown>>(texto: string, valores?: unknown[]) => Promise<F[]>;
export function conectar(url: string): Consultar;              // neon(url).query

// src/servidor/manejador.ts
export function crearManejador(p: { consultar: Consultar; commit: string; esperaSaludMs?: number }): (peticion: Request) => Promise<Response>;

// pruebas/base.ts
export function crearBaseDePruebas(): Promise<{ consultar: Consultar; cerrar: () => Promise<void> }>;

// .github/despliegue/lib/rol.ts
export function sentenciasRol(clave: string | null): string;   // null: sin contraseña, para PGlite
```

- `npm run build` deja `dist/interfaz/` y `dist/servidor/index.js`, un solo módulo que exporta `{ fetch }`. El Worker lee `BASE_URL` y `COMMIT`.
- Marcador nuevo: `__SUBDOMINIO__`. `copiar-plantilla` acepta `--subdominio`, opcional.

- [x] **Step 1: Escribir los tests del servidor**

```ts
test('/salud responde 200 con el commit si la base contesta', async () => {
  const r = await crearManejador({ consultar: async () => [], commit: 'abc' })(new Request('https://x/salud'));
  expect([r.status, r.headers.get('cache-control'), await r.json()]).toEqual([200, 'no-store', { estado: 'bien', commit: 'abc' }]);
});
test('/salud responde 503 sin detalles si la base falla', async () => {
  const consultar = async () => { throw new Error('postgres://usuario:clave@servidor'); };
  const r = await crearManejador({ consultar, commit: 'abc' })(new Request('https://x/salud'));
  expect([r.status, await r.json()]).toEqual([503, { estado: 'sin-base', commit: 'abc' }]);
});
test('/salud responde 503 si la base no contesta a tiempo', …)       // consulta que no termina, esperaSaludMs: 10
test('una ruta de /api/ que no existe responde 404 en JSON', …)      // { error: 'No existe' }
test('un error en una ruta responde 500 sin su mensaje', …)          // { error: 'Error interno' }
test('el usuario de la aplicación no puede cambiar el esquema', async () => {
  const { consultar, cerrar } = await crearBaseDePruebas();
  await expect(consultar('create table z (a int)')).rejects.toMatchObject({ code: '42501' });
  await cerrar();
});
```

- [x] **Step 2: Ampliar `tests/plantilla.test.ts`.** Convertir en `describe.each(PLANTILLAS)` lo que vale para las dos y añadir, para `web-servidor`:

```ts
expect(Object.keys(ci.jobs).sort()).toEqual(['e2e', 'estatico', 'lint', 'secretos', 'tests', 'tipos']);
expect(factory.on.workflow_run).toEqual({ workflows: ['ci', 'vista-previa'], types: ['completed'] });
expect(config).toMatchObject({ plantilla: 'web-servidor', urlDespliegue: 'https://__NOMBRE__.__SUBDOMINIO__.workers.dev/salud' });
```

- [x] **Step 3:** Run. Expected: FAIL.
- [x] **Step 4:** Implementar `sentenciasRol`: crea el usuario `aplicacion` si no existe, le da la clave si se pasa, y concede `usage` en `public` y, por defecto en lo que se cree después, `select, insert, update, delete` en tablas y `usage, select` en secuencias. La clave solo admite `[0-9a-f]{64}`; con otra cosa lanza.
- [x] **Step 5:** Implementar la aplicación. `/salud` hace `select 1` y espera 5 segundos por defecto. `crearBaseDePruebas` ejecuta `sentenciasRol(null)`, aplica `migraciones/*.sql` en orden, si la carpeta existe, y termina con `set role aplicacion`.
- [x] **Step 6:** Los e2e usan `tsx pruebas/servidor.ts`, que sirve `dist/interfaz` y el manejador con PGlite. Si existe la variable `URL_BASE`, se ejecutan contra esa dirección y no arrancan nada. Comprueban el título y que `/salud` responde 200.
- [x] **Step 7:** Reglas de `.dependency-cruiser.cjs`: la interfaz no importa `src/servidor/` ni `src/datos/`; `src/logica/` no importa ninguna otra capa; solo `src/servidor/` importa `src/datos/`; nada de `src/` salvo los tests importa `pruebas/`. ESLint ignora `.github/`.
- [x] **Step 8:** Documentar en `AGENTS.md` y `docs/arquitectura.md`: las capas; todo el SQL en `src/datos/` y con parámetros; una migración nueva por archivo `0001_nombre.sql`; nunca editar una publicada; deben funcionar con la versión anterior del código; y no pueden llevar `begin`, `commit` ni comentarios de Squawk.
- [x] **Step 9:** En la factory: añadir `allowImportingTsExtensions` a `tsconfig.json` y `pg`, `@types/pg` y `@electric-sql/pglite` a las dependencias de desarrollo. Convertir el trabajo `plantilla` del CI en una matriz con las dos plantillas.
- [x] **Step 10:** Run en la plantilla renderizada `npm run verificar` y `npm run e2e`, y `npm test` en la factory. Expected: PASS.
- [x] **Step 11:** Commit `feat: aplicación de la plantilla web-servidor`.

### Tarea 4: El check de migraciones

**Files:**
- Create, en `plantillas/web-servidor/.github/despliegue/`: `package.json`, `package-lock.json`, `squawk.toml`, `excepciones.json` (`[]`), `lib/migraciones.ts`, `revisar-migraciones.ts`
- Modify: `plantillas/web-servidor/.github/workflows/ci.yml`
- Test: `tests/migraciones.test.ts`

**Interfaces:**
- Produces, en `lib/migraciones.ts`:

```ts
export interface EntradaGit { ruta: string; modo: string; blob: string }     // de `git ls-tree -r`
export interface Hallazgo { archivo: string; regla: string }                 // file y rule_name del JSON de Squawk
export interface Excepcion { migracion: string; regla: string; motivo: string }
export function leerArbol(salida: string): EntradaGit[];
export function revisarArbol(main: EntradaGit[], pr: EntradaGit[]): string[];      // problemas, vacío si está bien
export function revisarContenido(nombre: string, sql: string): string[];
export function sinExcepciones(hallazgos: Hallazgo[], excepciones: Excepcion[]): Hallazgo[];
```

- [x] **Step 1: Escribir los tests**

```ts
const e = (n: string, blob = n, modo = '100644') => ({ ruta: `migraciones/${n}`, modo, blob });
test('acepta una migración nueva al final', () => expect(revisarArbol([e('0001_a.sql')], [e('0001_a.sql'), e('0002_b.sql')])).toEqual([]));
test('acepta un proyecto sin migraciones', () => expect(revisarArbol([], [])).toEqual([]));
test.each([
  ['cambiada', [e('0001_a.sql', 'otro')]], ['borrada', []], ['renombrada', [e('0001_z.sql', '0001_a.sql')]],
  ['número repetido', [e('0001_a.sql'), e('0001_b.sql')]], ['hueco', [e('0001_a.sql'), e('0003_c.sql')]],
  ['enlace simbólico', [e('0001_a.sql'), e('0002_b.sql', 'x', '120000')]],
  ['nombre que no vale', [e('0001_a.sql'), e('0002-B.sql')]], ['subcarpeta', [e('0001_a.sql'), e('sub/0002_b.sql')]],
])('rechaza: %s', (_, pr) => expect(revisarArbol([e('0001_a.sql')], pr)).not.toEqual([]));
test.each(['-- squawk-ignore ban-drop-column', '/* SQUAWK-IGNORE-FILE */', '-- squawk-disable-assume-in-transaction'])('rechaza %s', c =>
  expect(revisarContenido('0002_b.sql', `${c}\nselect 1;`)).toHaveLength(1));
test('una excepción solo vale para su migración, su regla y con motivo', …)
```

Un test más ejecuta Squawk de verdad con `squawk.toml`, instalado como dependencia de desarrollo de la factory:

| SQL | Reglas esperadas |
|---|---|
| `alter table v add column m bigint;` | ninguna |
| `create index i on v (total);` | ninguna |
| `alter table v drop column m;` | `ban-drop-column` |
| `drop table v;` | `ban-drop-table` |
| `alter table v rename column a to b;` | `renaming-column` |
| `alter table v add y bigint not null;` | `adding-required-field` |
| `commit; select 1;` | `transaction-nesting` |

En `tests/plantilla.test.ts`, los trabajos esperados del `ci.yml` de `web-servidor` pasan a incluir `migraciones`.

- [x] **Step 2:** Run. Expected: FAIL.
- [x] **Step 3:** Escribir `squawk.toml`. Probado con esta versión:

```toml
assume_in_transaction = true
pg_version = "17.0"
# Los límites de tiempo los pone el script que aplica. Un índice «concurrently» no puede ir en una transacción.
excluded_rules = ["require-lock-timeout", "require-statement-timeout", "require-concurrent-index-creation", "prefer-robust-stmts"]
```

- [x] **Step 4:** Implementar `lib/migraciones.ts` y `revisar-migraciones.ts`. El script compara `HEAD` con `origin/main`, lee el SQL con `git show` y no del disco, y pasa Squawk con `--config` y `--reporter json`, solo a las migraciones que no están en `main`. Si Squawk no devuelve JSON, falla.
- [x] **Step 5:** Añadir a `ci.yml` el trabajo `migraciones`, sin secretos y con `fetch-depth: 0`.
- [x] **Step 6:** Run. Expected: PASS. Commit `feat: check de migraciones en la plantilla web-servidor`.

### Tarea 5: Aplicar migraciones

**Files:**
- Modify: `plantillas/web-servidor/.github/despliegue/lib/migraciones.ts`
- Create: `plantillas/web-servidor/.github/despliegue/lib/io.ts`
- Test: `tests/aplicar-migraciones.test.ts` (con PGlite)

**Interfaces:**
- Produces:

```ts
export interface Conexion { ejecutar(sql: string): Promise<void>; consultar(sql: string, valores?: unknown[]): Promise<Record<string, unknown>[]> }
export interface Migracion { nombre: string; sql: string }
export function leerMigraciones(dir: string): Migracion[];     // en orden; lanza si algo no es un archivo normal
export async function aplicarMigraciones(c: Conexion, migraciones: Migracion[]): Promise<string[]>;   // nombres aplicados
export class ErrorMigracion extends Error {}                   // mensaje: `<nombre>: falló con el código <SQLSTATE>`
// lib/io.ts
export function requeridas<N extends string>(...nombres: N[]): Record<N, string>;   // lanza con la lista de las que faltan
export function conPg<T>(url: string, hacer: (c: Conexion) => Promise<T>): Promise<T>;
```

- [x] **Step 1: Escribir los tests**

```ts
test('aplica las pendientes en orden y, repetida, no hace nada', …)          // ['0001_a.sql','0002_b.sql'] y después []
test('si una falla, no deja nada suyo y conserva las anteriores', …)
test('una migración aplicada cuyo contenido cambió lanza', …)                // /cambió después de aplicarse/
test('sin el usuario aplicacion lanza antes de tocar nada', …)               // /usuario aplicacion/
test('aplicacion no puede leer factory.migraciones', …)                      // código 42501
test('el error no contiene el dato que lo causó', async () => {
  const m = { nombre: '0002_b.sql', sql: "insert into v values ('dato-privado')" };   // v.a es entero
  const error = await aplicarMigraciones(c, [m1, m]).catch(x => x);
  expect(error.message).toBe('0002_b.sql: falló con el código 22P02');
  expect(JSON.stringify([error, error.cause])).not.toContain('dato-privado');
});
```

- [x] **Step 2:** Run. Expected: FAIL.
- [x] **Step 3:** Implementar. El registro es la tabla `factory.migraciones (nombre text primary key, huella text not null, aplicada timestamptz not null default now())`, con la huella SHA-256 del SQL. Cada migración va en su transacción, con `set local lock_timeout = '5s'` y `set local statement_timeout = '60s'`, y se anota dentro de ella.
- [x] **Step 4:** `conPg` reintenta la conexión 5 veces, cada 3 segundos, porque la base puede estar dormida. Sus errores tampoco incluyen la dirección.
- [x] **Step 5:** Run. Expected: PASS. Commit `feat: aplicar migraciones con registro y sin filtrar datos`.

### Tarea 6: Desplegar y revertir

**Files:**
- Create, en `plantillas/web-servidor/.github/`: `despliegue/lib/{cloudflare,salud}.ts`, `despliegue/{desplegar,revertir}.ts`, `workflows/{desplegar,revertir}.yml`
- Test: `tests/despliegue.test.ts`, `tests/flujos-con-secretos.test.ts`

**Interfaces:**
- Consumes: `aplicarMigraciones`, `leerMigraciones`, `conPg`, `requeridas`; fixtures de la tarea 1.
- Produces:

```ts
// lib/cloudflare.ts
export interface Version { id: string; commit: string | null; creada: string }   // commit: el mensaje, si es un SHA de 40
export function configuracion(p: { worker: string; artefacto: string; commit: string }): object;   // wrangler.json
export function leerVersiones(json: string): Version[];
export function versionActiva(json: string): string | null;              // de `deployments status --json`
export function versionAnterior(versiones: Version[], activa: string | null): Version | null;
// lib/salud.ts
export function esperarSalud(p: { url: string; commit: string; pedir: (url: string) => Promise<{ estado: number; commit: string | null } | null>;
  dormir: (ms: number) => Promise<void>; ahora: () => number; limiteMs?: number }): Promise<{ bien: boolean; motivo: string }>;
// lib/despliegue: las operaciones reciben sus efectos, para probarlas sin red
export function desplegar(e: EfectosDespliegue, commit: string): Promise<{ bien: boolean; motivo: string; version: string | null }>;
export function revertir(e: EfectosDespliegue, version: string): Promise<{ bien: boolean; motivo: string; version: string | null }>;
export interface EfectosDespliegue {
  migrar(): Promise<string[]>; versiones(): Promise<Version[]>; activa(): Promise<string | null>;
  publicar(commit: string): Promise<void>; volverA(id: string): Promise<void>; salud(commit: string): Promise<{ bien: boolean; motivo: string }>;
}
```

`desplegar`, `revertir` y `EfectosDespliegue` van en `despliegue/lib/despliegue.ts`.

- [x] **Step 1: Escribir los tests de despliegue**, con efectos falsos que anotan las llamadas:

```ts
test('migra, publica y comprueba, en ese orden', …)                          // bien: true
test('si la migración falla, no publica', …)
test('si la salud falla, vuelve a la versión activa de antes y termina mal', …)   // volverA(id de antes), bien: false
test('si la versión de antes no la publicó la factory, no vuelve a ella', …)      // commit null: no llama a volverA
test('si la vuelta atrás tampoco está sana, el motivo lo dice', …)
test('revertir sin versión elige la anterior a la activa', …)
test('revertir después de revertir retrocede una más', …)
test('revertir a una versión sin commit, o que no está entre las 10 últimas, lanza', …)   // Wrangler solo lista 10
test('salud: 200 con otro commit no vale y sigue esperando', …)
test('salud: se rinde a los 120 s', …)                                       // reloj falso; pide cada 5 s
test('la configuración no compila nada y solo pasa por el Worker /api/ y /salud', () =>
  expect(configuracion({ worker: 'x', artefacto: '/a', commit: 'c' })).toMatchObject({
    name: 'x', main: '/a/servidor/index.js', no_bundle: true, workers_dev: true, vars: { COMMIT: 'c' }, previews: { vars: { COMMIT: 'c' } },
    assets: { directory: '/a/interfaz', not_found_handling: 'single-page-application', run_worker_first: ['/api/*', '/salud'] } }));
```

- [x] **Step 2: Escribir `tests/flujos-con-secretos.test.ts`.** Para cada flujo de `web-servidor` salvo `factory.yml`, y cada trabajo con `environment` o `secrets.`:

```ts
expect(ordenes.filter(o => !/^(npm ci --ignore-scripts|node [a-z-]+\.ts)$/.test(o.run) || o.carpeta !== '.github/despliegue')).toEqual([]);
expect(checkout.with).toMatchObject({ 'persist-credentials': false, 'sparse-checkout': '.github/despliegue\nmigraciones\n' });
expect(setupNode.with.cache).toBeUndefined();
expect(acciones.filter(a => !['actions/checkout', 'actions/setup-node', 'actions/download-artifact'].includes(a))).toEqual([]);
```

Otro test comprueba que ningún trabajo sin `environment` menciona `secrets.` y que `psql` no aparece en ningún flujo ni script.

- [x] **Step 3:** Run. Expected: FAIL.
- [x] **Step 4:** Implementar las librerías. `io.ts` gana `wrangler(args: string[]): string`: usa el binario local, con `WRANGLER_SEND_METRICS=false`, y no escribe su salida; si falla, lanza con el comando y el código, sin argumentos.
- [x] **Step 5:** Escribir `desplegar.yml`: `push` a `main` y `workflow_dispatch`. `compilar` no tiene secretos, comprueba que `dist/` no contiene enlaces simbólicos y sube el artefacto. `publicar` usa el entorno `produccion`.
- [x] **Step 6:** Escribir `revertir.yml`: `workflow_dispatch` con la entrada opcional `version`, pasada por variable de entorno. Los dos flujos comparten `concurrency: { group: produccion, cancel-in-progress: false }` y escriben en el resumen el identificador de la versión que queda.
- [x] **Step 7:** En el CI de la factory, ejecutar cada script sin credenciales. Expected: termina con código 1 y la lista de las que faltan. Comprueba también que `node` los ejecuta sin compilar.
- [x] **Step 8:** Run. Expected: PASS. Commit `feat: desplegar con comprobación de salud y revertir`.

**Notas de lo ya construido**

- `leerMigraciones` devuelve `[]` si la carpeta no existe. La ruta se resuelve con `import.meta.dirname` y se prueba en un test: con una ruta mala, el primer despliegue saldría en verde sin aplicar nada.
- `/salud` hace `select 1`: no demuestra que haya tablas ni permisos.
- Solo se publica el `message` de `ErrorMigracion`, de `ErrorBase` y de los errores propios. De un error desconocido, nunca.
- `revertir` no llama a `aplicarMigraciones`, que con una carpeta más antigua que la base falla a propósito.
- Si otro despliegue tiene el bloqueo de las migraciones, falla sin esperar: por eso los flujos llevan `concurrency`.
- El verificador solo cuenta las ejecuciones por `push` de `desplegar.yml` y espera 15 minutos: tras un fallo se relanza esa misma ejecución, no una nueva con `workflow_dispatch`.
- Fijar `timeout-minutes` en cada trabajo.
- Tras desplegar, la versión anterior del Worker siguió contestando hasta 17,7 segundos después de la primera respuesta buena ([supuestos](../../supuestos.md#workers-y-neon-fase-4-2026-12-26)). `esperarSalud` no se fía de una sola: da por bueno el despliegue cuando `/salud` lleva 30 segundos seguidos contestando bien y con el commit nuevo, y una respuesta de otra versión reinicia la cuenta. El límite de 120 segundos no cambia.
- `versions list --json` va de la más antigua a la más nueva. La versión creada en el panel no tiene `annotations["workers/message"]`: su commit es `null`.

### Tarea 7: Vista previa por PR

**Files:**
- Create, en `plantillas/web-servidor/.github/`: `despliegue/lib/neon.ts`, `despliegue/{vista-previa,limpiar}.ts`, `workflows/{vista-previa,limpiar-vistas-previas}.yml`
- Test: `tests/vista-previa.test.ts`; ampliar `tests/flujos-con-secretos.test.ts`

**Interfaces:**
- Produces:

```ts
// lib/neon.ts
export interface ClienteNeon { ramas(): Promise<{ id: string; nombre: string }[]>; borrar(id: string): Promise<void>; crear(nombre: string): Promise<string>; conexion(id: string): Promise<string> }
export function crearClienteNeon(p: { clave: string; proyecto: string; fetch?: typeof fetch }): ClienteNeon;
export function conUsuario(url: string, usuario: string, clave: string): string;
export function ramasSobrantes(nombres: string[], abiertos: number[]): number[];   // solo mira `pr-<número>`
// lib/cloudflare.ts
export function urlVistaPrevia(json: string): string;           // preview.urls[0]; lanza si no es https y de workers.dev
export function esVistaPreviaInexistente(salida: string): boolean;
```

- [x] **Step 1: Escribir los tests**

```ts
test('recrea la rama si ya existía', …)                              // borrar antes de crear
test('ramasSobrantes nunca devuelve la principal ni otros nombres', () =>
  expect(ramasSobrantes(['main', 'pr-3', 'pr-4', 'pr-x', 'otra-pr-5'], [4])).toEqual([3]));
test('al limpiar, borra la vista previa y después la rama', …)
test('si no se puede borrar la vista previa, conserva la rama para reintentarlo', …)
test('si la vista previa no existía, borra la rama igual', …)
test('un error de la API de Neon no muestra la clave ni la respuesta', …)
```

Y sobre `vista-previa.yml`:

```ts
expect(final.if).toBe('always()');
expect(final.needs).toEqual(['compilar', 'desplegar']);
expect(final.steps[0].run).toBe('test "$COMPILAR" = success && test "$DESPLEGAR" = success');
expect(final.environment).toBeUndefined();
expect(desplegar.if).toContain('github.event.pull_request.head.repo.full_name == github.repository');
```

- [x] **Step 2:** Run. Expected: FAIL.
- [x] **Step 3:** Implementar `vista-previa.ts` en un solo proceso, para que ninguna clave pase entre pasos: rama `pr-<n>`, clave aleatoria de 32 bytes en hexadecimal registrada con `::add-mask::`, `sentenciasRol(clave)`, migraciones, `wrangler preview` con un archivo de secretos temporal que se borra siempre, y `esperarSalud`. Deja la dirección como salida.
- [x] **Step 4:** Escribir `vista-previa.yml`, con `pull_request` (`opened`, `reopened`, `synchronize`). `compilar` no tiene secretos. `desplegar` usa el entorno `vista-previa`, con la dirección como `url`, que GitHub muestra en el PR. El trabajo `vista-previa` ejecuta los e2e con `URL_BASE`, sin secretos.
- [x] **Step 5:** Escribir `limpiar-vistas-previas.yml`: `pull_request` (`closed`) para ese PR y `schedule` diario para los que queden. Va aparte porque, al cerrarse el PR, dentro de `vista-previa.yml` publicaría un check saltado. Los dos usan `concurrency` por número de PR, sin cancelar. Solo lee los PR abiertos con `pull-requests: read`.
- [x] **Step 6:** Run. Expected: PASS. Commit `feat: vista previa por PR con su propia base`.

**Notas de lo ya construido**

- A Neon se le pide la conexión directa: `conPg` rechaza la del agrupador (`-pooler`).
- `conPg` no reintenta los errores 28xxx ni 3D000. Si la rama o el usuario tardan en estar listos, hay que esperar antes, con la API.
- `sentenciasRol(clave)` y las migraciones van con el mismo usuario: si no, `aplicarMigraciones` falla y lo dice. La clave son 64 hexadecimales en minúscula.
- Basta una llamada a `aplicarMigraciones`, con la carpeta de la fusión del PR.
- El flujo y su trabajo final se llaman `vista-previa`.
- La configuración necesita el bloque `previews`, aunque esté vacío: sin él, `wrangler preview` falla.
- Una vista previa inexistente da código 1 y `[code: 10025]` en la salida de error: `esVistaPreviaInexistente` busca ese código, no el texto.
- `wrangler preview` lee de git el mensaje del último commit y lo manda a Cloudflare: pasar `--message` con el commit.
- Todo trabajo con secretos descarga con `sparse-checkout-cone-mode: false`. Sin eso llegan los archivos de la raíz, y un `package.json` con `workspaces` hace que `npm ci` instale lo que diga el proyecto ([supuestos](../../supuestos.md#desplegar-y-revertir-fase-4-2026-12-26)). `tests/flujos-con-secretos.test.ts` lo exige en todos los flujos de la plantilla.
- `wrangler(args, configuracion)` escribe la configuración en una carpeta temporal, trabaja en ella y la borra. Solo devuelve la salida estándar: para reconocer `[code: 10025]` hará falta leer también la de error, sin publicarla.
- `revisarArtefacto` y `ejecutar`, en `io.ts`, sirven también para la vista previa.

### Tarea 8: Crear proyectos con la plantilla nueva

**Files:**
- Modify: `scripts/cli/crear-proyecto.ts`, `scripts/lib/proyecto.ts`, `.github/workflows/nuevo-proyecto.yml`, `docs/operacion.md`, `docs/identidades.md`, `README.md`
- Test: `tests/proyecto.test.ts`

**Interfaces:**
- Produces:

```ts
export function entornosDe(plantilla: Plantilla): { nombre: string; ramas: string[] }[];
export function cuerpoIssueInicial(plantilla: Plantilla, nombre: string): string;
```

- [x] **Step 1: Escribir los tests**

```ts
test('los entornos solo aceptan las ramas de la spec', () => {
  expect(entornosDe('web-estatica')).toEqual([]);
  expect(entornosDe('web-servidor')).toEqual([
    { nombre: 'produccion', ramas: ['main'] }, { nombre: 'vista-previa', ramas: ['main', 'refs/pull/*/merge'] }]);
});
test('el issue de web-servidor nombra los dos Workers y cada credencial', …)  // panel, panel-pruebas y los 5 nombres que crea la persona
test('el issue de web-estatica no cambia', …)
test('nuevo-proyecto ofrece las plantillas conocidas, con web-estatica por defecto', …)   // options iguales a PLANTILLAS
```

- [x] **Step 2:** Run. Expected: FAIL.
- [x] **Step 3:** Implementar. Con `web-servidor`, `crear-proyecto.ts` exige `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_SUBDOMINIO` y las copia como variables, da `SUBDOMINIO` a la plantilla, crea los entornos con sus reglas de rama, no activa Pages y protege `main` con `checksObligatorios`. Los entornos se crean antes de subir el código. Relanzar con otra plantilla un proyecto ya registrado lanza un error.
- [x] **Step 4:** Documentar: crear, rotar y revocar cada credencial; el SQL exacto de `sentenciasRol` para producción; revertir; qué hacer si falla una migración; escribir una excepción por la salida de emergencia; y que un `revertir` en espera puede cancelarlo una fusión posterior, así que hay que comprobar que terminó.
- [x] **Step 5:** Run `npm test`, `npm run tipos`. Expected: PASS. Commit `feat: crear proyectos con servidor y base de datos`.

**Notas de lo ya construido**

- Pasar la plantilla a `validarNombreProyecto`, `checksObligatorios`, `copiarPlantilla` (con `SUBDOMINIO`) y al registro de proyectos.
- Documentar que `aplicacion` se crea con SQL y no en la consola de Neon, con el mismo usuario y la misma base que `BASE_MIGRACION_URL`, que es la dirección directa. Al de la consola lo rechaza `aplicarMigraciones`, porque pertenece a `neon_superuser`.
- Documentar el orden de una excepción: primero se fusiona en `main` por la salida de emergencia y después se actualiza la rama del PR.
- `actualizar-despachador` solo actualiza `factory.yml`: explicar cómo llevar a mano a un proyecto los arreglos de `.github/despliegue/`.
- `README.md` solo nombra `web-estatica`.
- Documentar `revertir`: sin versión elige la publicada antes de la activa, que puede ser una que ya falló. Si no está sana, vuelve a la que había y termina en rojo con la lista de versiones que se pueden pedir.
- Documentar qué hacer con `revertir` después de rotar `BASE_URL`: Wrangler acepta solo volver a una versión con otro secreto, y no se sabe qué valor queda.
- El Worker de las vistas previas se llama `<proyecto>-pruebas`. Si no existe, `wrangler preview` intenta crearlo, y el rol `Editor` no puede: hay que crearlo antes.
- El proyecto de Neon de las pruebas debe tener una sola base. Con 10 ramas no se pueden crear más: hay que cerrar algún PR.
- Documentar que `vista-previa` se relanza entero, no solo los trabajos fallidos: la dirección es la misma para todas las ejecuciones de un PR, y las pruebas podrían correr contra otro commit.
- Documentar que, si falla la limpieza al cerrar un PR y ya no queda su rama, hay que relanzarla a mano: la diaria busca por ramas.
- Cuando Wrangler falla, el registro solo dice la orden y el código. Para saber la causa hay que repetir la orden a mano.
- Los proyectos nuevos de Neon usan Postgres 18: revisar el `pg_version` de `squawk.toml`, que dice `17.0`.

### Tarea 9: Probar la base con un proyecto real

**Files:**
- Create: `docs/pruebas-fase-4.md`

- [x] **Step 1:** Con permiso de la persona operadora, crear `prueba-servidor` con `nuevo-proyecto`. Ella crea los recursos de la lista del primer issue y relanza `desplegar`. Expected: antes de eso `desplegar` falla con la lista de lo que falta; después, `/salud` responde 200 con el commit de `main`.
- [x] **Step 2:** Abrir a mano un PR con una migración y una ruta de prueba. Expected: todos los checks salvo los de la factory en verde, y la vista previa responde con su base. Cerrarlo sin fusionar. Expected: desaparecen la vista previa y la rama de Neon.
- [x] **Step 3:** Abrir PR que fallen: uno con `drop column`, uno con `-- squawk-ignore` y uno que no compila. Expected: `migraciones` en rojo en los dos primeros y `vista-previa` en rojo en el tercero. Cerrarlos.
- [x] **Step 4:** Con permiso, fusionar por la salida de emergencia un cambio que haga fallar `/salud` solo en producción. Expected: vuelve sola a la versión anterior y `desplegar` termina en rojo. Deshacerlo con otro PR.
- [x] **Step 5:** Lanzar `revertir` sin versión. Expected: `/salud` responde con el commit anterior. Volver a lanzar `desplegar`.
- [x] **Step 6:** Revisar los registros públicos de todas esas ejecuciones. Expected: ninguna credencial, dirección de base ni dato.
- [ ] **Step 7:** Comprobar que `panel` y `proyecto-prueba` siguen con `ci` y `desplegar` en verde tras actualizar su despachador, con permiso.
- [ ] **Step 8:** Commit `docs: pruebas de la fase 4, la plantilla con servidor`.

**Notas de lo ya construido**

- Seguir «Preparar un proyecto con servidor» de `docs/operacion.md` al pie de la letra y corregir lo que no coincida con las consolas.
- Comprobar además lo que dejan pendiente las secciones de la fase 4 de `docs/supuestos.md`.

### Tarea 10: El producto de prueba, construido por la factory

**Files:**
- Modify: `docs/pruebas-fase-4.md`

- [ ] **Step 1:** Escribir como issue en `prueba-servidor` la especificación de la parte 2: tres tareas de 300 líneas como mucho, en el orden de la spec. La persona operadora la revisa, pone `factory:lista` y aprueba el plan y cada PR.
- [ ] **Step 2:** Seguir las tareas hasta `factory:hecha`. Expected: la segunda migración queda clasificada de riesgo alto, espera su aprobación y se aplica sin perder lo contado.
- [ ] **Step 3:** Anotar el total de visitas, lanzar `revertir`, comprobar que se conserva y volver a desplegar. Expected: el total no baja.
- [ ] **Step 4:** Anotar tiempos, coste, intervenciones y órdenes denegadas. Marcar la fase 4 como hecha en el `README.md`. Commit `docs: fase 4 terminada`.

**Fin de la fase 4.** Criterio: los pasos 2 y 3 de la tarea 10.

---

## Decisiones de este plan que precisan la especificación

- La conexión de cada vista previa se entrega con `--secrets-file`, no con `wrangler preview secret put`: es un solo despliegue en lugar de dos.
- La plantilla de un proyecto se guarda también en su `.factory/config.json`, para que la puerta sepa qué checks exigir.
- El usuario `aplicacion` de las vistas previas recibe una clave aleatoria en cada ejecución. En producción la crea la persona operadora.
- Las excepciones a Squawk solo valen en `excepciones.json`. Los comentarios dentro de la migración se rechazan.
- La plantilla no trae ninguna migración: la primera la escribe el primer producto.
- PGlite usa Postgres 19 y puede admitir algo que la versión de Neon no. Lo detecta la vista previa, antes de fusionar.
