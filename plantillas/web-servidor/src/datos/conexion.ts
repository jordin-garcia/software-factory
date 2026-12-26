import { neon, types } from '@neondatabase/serverless';

/** Ejecuta una consulta y devuelve sus filas. Los valores van siempre aparte, como `$1`, `$2`…, nunca dentro del texto. */
export type Consultar = <F extends Record<string, unknown>>(texto: string, valores?: unknown[]) => Promise<F[]>;

const TEXTO = 25;
const LISTA_DE_TEXTO = 1009;
/**
 * Tipos de Postgres, por su número, que se leen como otro. `date` y `timestamp` no llevan zona: como `Date` cambiarían con la de la máquina.
 * `numeric[]` perdería decimales; `numeric` ya llega como texto.
 */
const SE_LEE_COMO: Record<number, number> = {
  1082: TEXTO, 1182: LISTA_DE_TEXTO, // date
  1114: TEXTO, 1115: LISTA_DE_TEXTO, // timestamp
  1231: LISTA_DE_TEXTO, // numeric[]
};

/** Cómo se convierte el texto que da Postgres para cada tipo. La base de pruebas usa lo mismo, para que un test no vea otro valor. */
export const TIPOS = {
  getTypeParser: (tipo: number): ((texto: string) => unknown) => types.getTypeParser(SE_LEE_COMO[tipo] ?? tipo),
};

/** La conexión con Neon, por HTTP. No falla al crearla: si la dirección falta o no vale, falla cada consulta. */
export function conectar(url: string): Consultar {
  return async <F extends Record<string, unknown>>(texto: string, valores?: unknown[]) =>
    // `types` va en la consulta: en `neon(url, { types })` la versión 1.2.2 no le hace caso, aunque su documentación diga que sí.
    (await neon(url).query(texto, valores, { types: TIPOS })) as F[];
}
