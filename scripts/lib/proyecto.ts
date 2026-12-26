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

/** Primer issue de un proyecto: la plantilla de especificación vacía. */
export function cuerpoIssueInicial(): string {
  return [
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
}
