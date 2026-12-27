import type { Consultar } from '../datos/conexion';
import type { Ruta } from './ruta';
import { RUTAS } from './rutas';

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
    const registrar = (error: unknown) => console.error(`${peticion.method} ${pathname}: ${claseDeError(error)}`);
    if (pathname === '/salud') {
      const bien = await contesta(consultar, esperaSaludMs).then(() => true, error => { registrar(error); return false; });
      return Response.json({ estado: bien ? 'bien' : 'sin-base', commit }, { status: bien ? 200 : 503, headers: { 'cache-control': 'no-store' } });
    }
    const ruta = rutas[`${peticion.method} ${pathname}`];
    if (!ruta) return Response.json({ error: 'No existe' }, { status: 404 });
    try {
      return await ruta(peticion, consultar);
    } catch (error) {
      registrar(error);
      return Response.json({ error: 'Error interno' }, { status: 500 });
    }
  };
}

/** Lo único de un error que se puede registrar: su SQLSTATE, o su nombre si no lo tiene. El mensaje puede llevar datos. */
function claseDeError(error: unknown): string {
  if (!(error instanceof Error)) return 'desconocido';
  const { code } = error as { code?: unknown };
  return typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? code : error.name;
}

/** Hace una consulta mínima. Lanza si la base falla o no contesta antes de que pase la espera. */
async function contesta(consultar: Consultar, esperaMs: number): Promise<void> {
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const espera = new Promise<never>((_, rechazar) => {
    reloj = setTimeout(() => rechazar(new DOMException('La base no contesta', 'TimeoutError')), esperaMs);
  });
  try {
    await Promise.race([consultar('select 1'), espera]);
  } finally {
    clearTimeout(reloj);
  }
}
