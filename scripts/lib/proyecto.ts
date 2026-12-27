import { renderizarPlantilla } from './plantilla.js';

export { renderizarPlantilla };

/** Las carpetas de plantillas/ con las que se puede crear un proyecto. */
export const PLANTILLAS = ['web-estatica', 'web-servidor'] as const;
export type Plantilla = (typeof PLANTILLAS)[number];

export function validarPlantilla(valor: string): Plantilla {
  const plantilla = PLANTILLAS.find(p => p === valor);
  if (!plantilla) throw new Error(`No hay ninguna plantilla llamada ${JSON.stringify(valor)}`);
  return plantilla;
}

export interface Proyecto { nombre: string; repo: string; descripcion: string; plantilla: Plantilla; creado: string }

/** Id de la aplicación GitHub Actions: los checks de ci solo valen si los publica ella. */
export const ID_APP_GITHUB_ACTIONS = 15368;

// Los seis primeros son los trabajos de ci.yml de todas las plantillas; los dos últimos los publica la factory.
const CHECKS_COMUNES = ['tipos', 'lint', 'tests', 'e2e', 'estatico', 'secretos', 'factory/clasificador', 'factory/aprobacion'];
/** Los trabajos que cada plantilla tiene además de los comunes. */
const CHECKS_PROPIOS: Record<Plantilla, string[]> = { 'web-estatica': [], 'web-servidor': ['migraciones', 'vista-previa'] };

/** Los checks que protegen main en un proyecto de esa plantilla y que la puerta exige. */
export const checksObligatorios = (plantilla: Plantilla): string[] => [...CHECKS_COMUNES, ...CHECKS_PROPIOS[plantilla]];

// En web-servidor el nombre va también en las direcciones de vista previa, que admiten 63 caracteres en total.
const LARGO_MAXIMO_NOMBRE: Record<Plantilla, number> = { 'web-estatica': 60, 'web-servidor': 40 };

export function validarNombreProyecto(nombre: string, registro: Proyecto[], plantilla: Plantilla = 'web-estatica'): void {
  const maximo = LARGO_MAXIMO_NOMBRE[plantilla];
  if (nombre.length > maximo || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(nombre)) {
    throw new Error(`El nombre solo admite minúsculas, dígitos y guiones, sin guion al principio ni al final, y hasta ${maximo} caracteres`);
  }
  if (registro.some(p => p.nombre === nombre)) throw new Error(`El proyecto ${nombre} ya existe en el registro`);
}

export function validarCuentaCloudflare(cuenta: string): void {
  if (!/^[0-9a-f]{32}$/.test(cuenta)) throw new Error('CLOUDFLARE_ACCOUNT_ID debe tener 32 caracteres hexadecimales en minúsculas');
}

/** Se sustituye tal cual en los archivos de la plantilla. */
export function validarSubdominio(subdominio: string): void {
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(subdominio)) {
    throw new Error('CLOUDFLARE_SUBDOMINIO es solo la parte de la cuenta, sin «.workers.dev»: minúsculas, dígitos y guiones, hasta 63 caracteres');
  }
}

/** La descripción se sustituye tal cual en package.json, AGENTS.md y README.md: no puede romper esos formatos. */
export function validarDescripcion(descripcion: string): void {
  if (!descripcion.trim()) throw new Error('La descripción no puede estar vacía');
  if (descripcion.length > 200) throw new Error('La descripción admite hasta 200 caracteres');
  if (/["\\<>{}`]|[\u0000-\u001f\u007f]/.test(descripcion)) {
    throw new Error('La descripción no admite comillas dobles, barras invertidas, <, >, {, }, acentos graves ni saltos de línea');
  }
}

export function validarSha(sha: string): void {
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`El SHA debe tener 40 caracteres hexadecimales en minúsculas: ${sha}`);
}

// Un PR se ejecuta en `refs/pull/<número>/merge`. `main` está en vista-previa por la limpieza diaria.
const ENTORNOS: Record<Plantilla, { nombre: string; ramas: string[] }[]> = {
  'web-estatica': [],
  'web-servidor': [{ nombre: 'produccion', ramas: ['main'] }, { nombre: 'vista-previa', ramas: ['main', 'refs/pull/*/merge'] }],
};

/** Los entornos de GitHub de esa plantilla y las ramas que pueden usarlos. */
export const entornosDe = (plantilla: Plantilla): { nombre: string; ramas: string[] }[] => ENTORNOS[plantilla];

/** Las ramas que faltan en un entorno, y las reglas que nadie espera, listas para escribirlas en el registro. */
export function compararRamas(esperadas: string[], reglas: { name?: string; type?: string }[]): { faltan: string[]; sobran: string[] } {
  const esRama = (r: { type?: string }) => r.type !== 'tag';
  return {
    faltan: esperadas.filter(e => !reglas.some(r => esRama(r) && r.name === e)),
    sobran: reglas.filter(r => !esRama(r) || !esperadas.includes(r.name ?? '')).map(r => `${JSON.stringify(r.name)}${esRama(r) ? '' : ' (etiqueta)'}`),
  };
}

/** Lo que interesa de un entorno, como lo da la API. */
interface Entorno {
  deployment_branch_policy?: { custom_branch_policies: boolean } | null;
  protection_rules?: { type: string; wait_timer?: number; prevent_self_review?: boolean; reviewers?: { type?: 'User' | 'Team'; reviewer?: { id: number } }[] }[];
}

/**
 * Lo que hay que escribir en un entorno para que solo lo usen las ramas que diga su lista, o null si ya es así. Repite la espera y quién lo
 * aprueba: la documentación de GitHub no dice si se pierden al no mandarlas.
 */
export function reglasDeEntorno(actual: Entorno | null) {
  if (actual?.deployment_branch_policy?.custom_branch_policies) return null;
  const reglas = actual?.protection_rules ?? [];
  const espera = reglas.find(r => r.type === 'wait_timer');
  const personas = reglas.find(r => r.type === 'required_reviewers');
  return {
    ...(espera && { wait_timer: espera.wait_timer }),
    ...(personas && { prevent_self_review: personas.prevent_self_review, reviewers: personas.reviewers?.map(r => ({ type: r.type, id: r.reviewer?.id })) }),
    deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
  };
}

export function agregarAlRegistro(registro: Proyecto[], p: Proyecto): Proyecto[] {
  const resto = registro.filter(r => r.nombre !== p.nombre);
  const existente = registro.find(r => r.nombre === p.nombre);
  return [...resto, existente ?? p].sort((a, b) => a.nombre.localeCompare(b.nombre));
}

/** La única aplicación de la que vale un check: la de la factory para los suyos y GitHub Actions para los de ci. */
export const fuenteDeCheck = (nombre: string, appId: number): number => (nombre.startsWith('factory/') ? appId : ID_APP_GITHUB_ACTIONS);

/** Cuerpo de PUT /repos/{owner}/{repo}/branches/main/protection. */
export function proteccionRama(checks: string[], appId: number): object {
  return {
    required_status_checks: {
      strict: true,
      checks: checks.map(context => ({ context, app_id: fuenteDeCheck(context, appId) })),
    },
    enforce_admins: true,
    required_pull_request_reviews: null,
    restrictions: null,
    allow_force_pushes: false,
    allow_deletions: false,
  };
}

const USES_DESPACHADOR = /(uses:\s*\S+\/\.github\/workflows\/despachador\.yml@)[0-9a-f]{40}/g;
const VERSION_FACTORY = /(version_factory:\s*)[0-9a-f]{40}/g;

/** Cambia el commit de la factory al que apunta el factory.yml de un producto. */
export function actualizarShaDespachador(contenido: string, sha: string): string {
  validarSha(sha);
  const usos = contenido.match(USES_DESPACHADOR)?.length ?? 0;
  const versiones = contenido.match(VERSION_FACTORY)?.length ?? 0;
  if (usos !== 1 || versiones !== 1) {
    throw new Error('factory.yml no tiene exactamente un uses del despachador y un version_factory fijados por SHA');
  }
  return contenido.replace(USES_DESPACHADOR, `$1${sha}`).replace(VERSION_FACTORY, `$1${sha}`);
}

/** Dónde está, dentro de la factory, el factory.yml de una plantilla. */
export const rutaFactoryYmlPlantilla = (plantilla: Plantilla): string => `plantillas/${plantilla}/.github/workflows/factory.yml`;

/**
 * El `owner/repo` de la factory en el uses del despachador. Solo los caracteres de un nombre de GitHub: con `\S+` pasarían un repositorio
 * incompleto o unas comillas, que el render dejaría desparejadas.
 */
const REPO_DESPACHADOR = /uses:\s*([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)\/\.github\/workflows\/despachador\.yml@[0-9a-f]{40}/g;

/**
 * El factory.yml de la plantilla con la factory en ese commit: lo que escribe actualizar-despachador y lo único, además de cambiar el
 * commit, que admite la puerta en un PR del despachador. El repositorio de la factory es el que ya usa el factory.yml de main.
 */
export function plantillaFactoryYml(plantilla: string, main: string, sha: string): string {
  validarSha(sha);
  const usos = [...main.matchAll(REPO_DESPACHADOR)];
  if (usos.length !== 1) throw new Error('El factory.yml de main no tiene exactamente un uses del despachador fijado por SHA');
  const [, propietario, repo] = usos[0];
  const r = renderizarPlantilla(plantilla, { PROPIETARIO: propietario, REPO_FACTORY: repo, SHA_FACTORY: sha });
  // Que tenga un único uses y un único version_factory, y los dos en ese commit.
  if (actualizarShaDespachador(r, sha) !== r) throw new Error('La plantilla no fija el despachador en el commit que se pide');
  return r;
}

/** Lo que tiene que crear la persona en un proyecto con servidor. Los nombres son los que leen sus flujos. */
const preparativos = (nombre: string): string => `## Antes de empezar: lo que tienes que crear

Los pasos exactos están en «Preparar un proyecto con servidor» de \`docs/operacion.md\`, en el repositorio de la factory. Hasta que termines, \`desplegar\` y \`vista-previa\` fallan y dicen qué falta.

**Este issue es público: nunca pegues aquí un valor**, ni en un comentario. Solo marca lo que ya está.

- [ ] El Worker \`${nombre}\`, vacío
- [ ] El Worker \`${nombre}-pruebas\`, vacío
- [ ] En Neon, el proyecto \`${nombre}\`, con el usuario \`aplicacion\` creado con SQL
- [ ] En Neon, el proyecto \`${nombre}-pruebas\`, con una sola base
- [ ] En el Worker \`${nombre}\`, el secreto \`BASE_URL\`
- [ ] En el entorno \`produccion\` de este repositorio, los secretos \`CLOUDFLARE_API_TOKEN\` y \`BASE_MIGRACION_URL\`
- [ ] En el entorno \`vista-previa\`, los secretos \`CLOUDFLARE_API_TOKEN\` (otro distinto) y \`NEON_API_KEY\`, y la variable \`NEON_PROYECTO_PRUEBAS\`
- [ ] \`desplegar\` relanzado y en verde

**Borra esta lista, hasta la línea horizontal, antes de poner \`factory:lista\`:** el planificador lee el issue entero.

---

`;

const ESPECIFICACION_VACIA = [
  'Escribe aquí la primera especificación del proyecto. Cuando esté completa, ponle la etiqueta `factory:lista`.',
  '',
  '### Qué debe hacer',
  '',
  '_El comportamiento que quieres, desde el punto de vista de quien usa la aplicación._',
  '',
  '### Criterios de aceptación',
  '',
  '_Una lista de comprobaciones concretas._',
  '',
  '### Qué no debe tocar',
  '',
  '_Partes del proyecto que deben quedar como están._',
].join('\n');

/** Primer issue de un proyecto: la especificación vacía y, si tiene servidor, antes lo que hay que crear. */
export function cuerpoIssueInicial(plantilla: Plantilla, nombre: string): string {
  return plantilla === 'web-servidor' ? preparativos(nombre) + ESPECIFICACION_VACIA : ESPECIFICACION_VACIA;
}
