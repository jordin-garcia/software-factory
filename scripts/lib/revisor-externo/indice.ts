import type { ClienteGitHub } from '../github.js';
import type { ComentarioExterno, RevisionExterna, RevisorExterno } from './tipos.js';

// El hueco está vacío (docs/supuestos.md, respuesta 4). Para conectar un revisor basta con añadirlo aquí.
const REVISORES: ReadonlyMap<string, RevisorExterno> = new Map();

/** El revisor de `revisorExterno` en `.factory/config.json`, o null si es `ninguno` o no existe. */
export function obtenerRevisorExterno(nombre: string): RevisorExterno | null {
  return REVISORES.get(nombre) ?? null;
}

/** Espera a que responda. Si no lo hace en los intentos que se le dan, null: la revisión sigue sin él. */
export async function esperarRevision(
  r: RevisorExterno, gh: ClienteGitHub, pr: number, sha: string,
  o: { intentos: number; intervaloMs: number; dormir: (ms: number) => Promise<void> },
): Promise<ComentarioExterno[] | null> {
  for (let i = 0; i < o.intentos; i++) {
    const comentarios = await r.recoger(gh, pr, sha);
    if (comentarios !== null) return comentarios;
    await o.dormir(o.intervaloMs);
  }
  return null;
}

const esComentario = (c: unknown): c is ComentarioExterno => {
  const v = c as ComentarioExterno | null;
  return typeof v === 'object' && v !== null && typeof v.texto === 'string'
    && (v.archivo === null || typeof v.archivo === 'string') && (v.linea === null || Number.isInteger(v.linea));
};

/** Lee lo que dejó el trabajo del revisor externo. Si falta o no se entiende, es como si no hubiera respondido. */
export function leerRevisionExterna(contenido: string | null): RevisionExterna {
  try {
    const v = JSON.parse(contenido ?? '') as RevisionExterna | null;
    if (typeof v?.nombre === 'string' && Array.isArray(v.comentarios) && v.comentarios.every(esComentario)) {
      return { nombre: v.nombre, comentarios: v.comentarios.map(({ archivo, linea, texto }) => ({ archivo, linea, texto })) };
    }
  } catch {
    // Sigue sin él: el revisor externo es consultivo.
  }
  return { nombre: 'ninguno', comentarios: null };
}

/** Añade a lo que lee el agente lo que dijo el revisor externo, si respondió. */
export const conRevisionExterna = <T extends object>(tarea: T, externo: RevisionExterna): T & { externo?: RevisionExterna } =>
  (externo.comentarios === null ? tarea : { ...tarea, externo });
