// El resumen que deja todo trabajo de publicación de un rol: es lo que registra la rama de datos.
import { writeFileSync } from 'node:fs';
import type { Ejecucion } from '../lib/publicacion.js';
import { construirResumen } from '../lib/resumen.js';
import type { Resultado, ResumenEjecucion } from '../lib/tipos.js';

/** Publica y escribe el resumen. Si la publicación falla, también lo escribe, con el estado que deje `alFallar`, y relanza. */
export async function conResumen(
  p: {
    ruta: string; base: Pick<ResumenEjecucion, 'proyecto' | 'issue' | 'tipo' | 'rol' | 'urlEjecucion'>;
    ejecucion: Ejecucion<unknown> | null; alFallar: () => Promise<string>;
    /** Los datos propios del rol si la publicación falla. Si termina, los da ella. */
    datos?: Record<string, unknown>;
  },
  publicar: () => Promise<{ estado: string; resultado: Resultado; motivo: string; datos?: object }>,
): Promise<void> {
  const ahora = new Date().toISOString();
  const { ejecucion } = p;
  const escribir = (estado: string, resultado: Resultado, datos: object | undefined = p.datos) => writeFileSync(p.ruta, JSON.stringify(construirResumen({
    base: { ...p.base, modelo: ejecucion?.modelo ?? null, inicio: ejecucion?.inicio ?? ahora, fin: ejecucion?.fin ?? ahora },
    eventos: ejecucion?.eventos ?? [], resultado, estadoResultante: estado, datos: { ...datos },
  })));

  try {
    const r = await publicar();
    escribir(r.estado, r.resultado, r.datos);
    console.log(`- #${p.base.issue}: ${r.estado} (${r.motivo})`);
  } catch (e) {
    // Antes de intentar nada más: si `alFallar` también falla, queda este.
    escribir('desconocido', 'fallo');
    escribir(await p.alFallar(), 'fallo');
    throw e;
  }
}
