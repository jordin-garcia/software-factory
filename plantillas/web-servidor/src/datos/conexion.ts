import { neon } from '@neondatabase/serverless';

/** Ejecuta una consulta y devuelve sus filas. Los valores van siempre aparte, como `$1`, `$2`…, nunca dentro del texto. */
export type Consultar = <F extends Record<string, unknown>>(texto: string, valores?: unknown[]) => Promise<F[]>;

/** La conexión con Neon, por HTTP. No falla al crearla: si la dirección falta o no vale, falla cada consulta. */
export function conectar(url: string): Consultar {
  return async <F extends Record<string, unknown>>(texto: string, valores?: unknown[]) =>
    (await neon(url).query(texto, valores)) as F[];
}
