import type { ConfigClasificador } from './clasificador.js';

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
