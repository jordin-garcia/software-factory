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
