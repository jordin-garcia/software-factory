import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { sentenciasRol } from '../.github/despliegue/lib/rol.ts';
import { TIPOS, type Consultar } from '../src/datos/conexion';

// PGlite convierte los valores a su manera (un `bigint`, a número). Aquí se convierten todos como en producción.
const parsers = new Proxy<Record<number, (texto: string) => unknown>>({}, { get: (_, tipo) => TIPOS.getTypeParser(Number(tipo)) });

/** Una base en memoria con las migraciones reales y los permisos que tiene la aplicación en producción. Hay que cerrarla al terminar. */
export async function crearBaseDePruebas(migraciones = 'migraciones'): Promise<{ consultar: Consultar; cerrar: () => Promise<void> }> {
  const base = new PGlite();
  await base.exec(sentenciasRol(null));
  // La carpeta no existe hasta la primera migración.
  const archivos = existsSync(migraciones) ? readdirSync(migraciones).filter(n => n.endsWith('.sql')).sort() : [];
  for (const archivo of archivos) await base.exec(readFileSync(join(migraciones, archivo), 'utf8'));
  await base.exec('set role aplicacion');
  return {
    consultar: async <F extends Record<string, unknown>>(texto: string, valores?: unknown[]) => (await base.query<F>(texto, valores, { parsers })).rows,
    cerrar: () => base.close(),
  };
}
