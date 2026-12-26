import type { ConfigClasificador } from './clasificador.js';
import { type Plantilla, validarPlantilla } from './proyecto.js';

/**
 * La plantilla del proyecto, de la clave `plantilla` de `.factory/config.json`. Sin la clave es web-estatica: los proyectos de antes no la
 * tienen. Si la configuración falta, no se entiende o nombra otra cosa, lanza: no se adivina qué checks exigir.
 */
export function plantillaDeConfig(contenido: string | null): Plantilla {
  try {
    const v: unknown = JSON.parse(contenido ?? '');
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('No es un objeto');
    const { plantilla = 'web-estatica' } = v as { plantilla?: unknown };
    if (typeof plantilla !== 'string') throw new Error('La plantilla no es un texto');
    return validarPlantilla(plantilla);
  } catch {
    throw new Error('.factory/config.json no es una configuración válida');
  }
}

/** La parte de `.factory/config.json` que usa el clasificador. Si falta o no se entiende, lanza: no se publica sin límites. */
export function leerConfig(contenido: string | null): ConfigClasificador {
  let v: { rutasSensibles?: unknown; maxLineasDiff?: unknown } | null;
  try {
    v = JSON.parse(contenido ?? '');
  } catch {
    v = null;
  }
  const rutas = v?.rutasSensibles;
  const maximo = v?.maxLineasDiff;
  if (!Array.isArray(rutas) || !rutas.every(r => typeof r === 'string')
    || typeof maximo !== 'number' || !Number.isInteger(maximo) || maximo <= 0) {
    throw new Error('.factory/config.json no es una configuración válida');
  }
  return { rutasSensibles: rutas, maxLineasDiff: maximo };
}

/** La parte de `.factory/config.json` que usa el revisor. `maxRondas` es el máximo de rondas automáticas con el implementador. */
export interface ConfigRevision { maxRondas: number; revisorExterno: string }

/** Se lee siempre de main. Si falta o no se entiende, lanza: no se revisa sin límite de rondas. */
export function leerConfigRevision(contenido: string | null): ConfigRevision {
  let v: { maxRondas?: unknown; revisorExterno?: unknown } | null;
  try {
    v = JSON.parse(contenido ?? '');
  } catch {
    v = null;
  }
  const maxRondas = v?.maxRondas;
  const revisorExterno = v?.revisorExterno;
  if (typeof maxRondas !== 'number' || !Number.isInteger(maxRondas) || maxRondas < 0 || typeof revisorExterno !== 'string') {
    throw new Error('.factory/config.json no es una configuración válida');
  }
  return { maxRondas, revisorExterno };
}

// Una letra o un dígito, y después también guiones. El guion bajo lo llevan las cuentas gestionadas por una empresa.
const LOGIN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,38}$/;

/**
 * Las personas de `.factory/aprobadoras.txt`: una cuenta por línea, sin contar las vacías ni las que empiezan por `#`. Se lee siempre
 * de main. Si falta, está vacía o tiene una línea que no es una cuenta de persona, lanza: no se adivina quién puede aprobar.
 */
export function leerAprobadoras(contenido: string | null): string[] {
  // trim quita también el retorno de carro y la marca de orden de bytes.
  const lineas = (contenido ?? '').split('\n').map(l => l.trim());
  const logins = lineas.filter(l => l !== '' && !l.startsWith('#'));
  if (logins.length === 0 || !logins.every(l => LOGIN.test(l))) throw new Error('.factory/aprobadoras.txt no es una lista válida');
  return logins.filter((l, i) => logins.findIndex(x => x.toLowerCase() === l.toLowerCase()) === i);
}
