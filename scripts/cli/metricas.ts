// Escribe `ejecuciones/metricas.json` en un clon de la rama de datos: las métricas del proyecto y el estado del criterio de la
// aprobación delegada, calculados sobre el índice. Lo usa registrar.ts para que vayan en el mismo commit que la entrada nueva.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RUTA_METRICAS, contenidoMetricas } from '../lib/metricas.js';
import type { ResumenEjecucion } from '../lib/tipos.js';

export function escribirMetricas(dir: string, indice: ResumenEjecucion[]): void {
  writeFileSync(join(dir, RUTA_METRICAS), `${JSON.stringify(contenidoMetricas(indice), null, 2)}\n`);
}
