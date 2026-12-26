import type { Consultar } from '../datos/conexion';
import { RUTAS, type Ruta } from './rutas';

interface Opciones {
  consultar: Consultar;
  /** El commit desplegado: `/salud` lo devuelve para saber qué versión responde. */
  commit: string;
  esperaSaludMs?: number;
  rutas?: Record<string, Ruta>;
}

/** Atiende `/salud` y las rutas de la API. Nunca muestra el mensaje de un error: puede llevar datos o la dirección de la base. */
export function crearManejador({ consultar, commit, esperaSaludMs = 5000, rutas = RUTAS }: Opciones): (peticion: Request) => Promise<Response> {
  return async peticion => {
    const { pathname } = new URL(peticion.url);
    if (pathname === '/salud') {
      const bien = await contesta(consultar, esperaSaludMs);
      return Response.json({ estado: bien ? 'bien' : 'sin-base', commit }, { status: bien ? 200 : 503, headers: { 'cache-control': 'no-store' } });
    }
    const ruta = rutas[`${peticion.method} ${pathname}`];
    if (!ruta) return Response.json({ error: 'No existe' }, { status: 404 });
    try {
      return await ruta(peticion, consultar);
    } catch {
      return Response.json({ error: 'Error interno' }, { status: 500 });
    }
  };
}

/** Si la base responde a una consulta mínima antes de que pase la espera. */
async function contesta(consultar: Consultar, esperaMs: number): Promise<boolean> {
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const espera = new Promise<false>(resolver => { reloj = setTimeout(() => resolver(false), esperaMs); });
  try {
    return await Promise.race([consultar('select 1').then(() => true), espera]);
  } catch {
    return false;
  } finally {
    clearTimeout(reloj);
  }
}
