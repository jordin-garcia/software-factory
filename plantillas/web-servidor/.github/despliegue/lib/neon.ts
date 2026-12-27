// Las ramas del proyecto de Neon de las pruebas: una por PR. Las rutas y los campos son los de la definición de la API de Neon,
// que publica el paquete @neondatabase/api-client 2.7.3.
import { setTimeout as esperar } from 'node:timers/promises';
import { ErrorDespliegue } from './errores.ts';

export interface Rama { id: string; nombre: string }
/** `crear` y `borrar` vuelven cuando Neon ha terminado. `conexion` da la dirección directa, con el usuario dueño de la base. */
export interface ClienteNeon {
  ramas(): Promise<Rama[]>;
  borrar(id: string): Promise<void>;
  crear(nombre: string): Promise<string>;
  conexion(id: string): Promise<string>;
}

const API = 'https://console.neon.tech/api/v2';
const CADA_MS = 2_000;
const LIMITE_PETICION_MS = 30_000;
/** Lo que puede durar cada función del cliente, con las esperas. En las pruebas, crear una rama tardó menos de 2 segundos. */
const LIMITE_MS = 120_000;
/** 423: otra operación en marcha en el proyecto. Con estos códigos Neon no ha hecho nada, y se puede repetir cualquier petición. */
const OCUPADO = [423, 429, 503];

const LIMITE_RAMAS = '. Puede que el proyecto ya tenga 10 ramas, el límite del plan gratuito: cierra algún PR, o borra en la consola de Neon las que sobren';

/** Un identificador de Neon, que se usa en la ruta de otras peticiones. */
function id(v: unknown): string {
  if (typeof v !== 'string' || !/^[a-z0-9-]{1,60}$/.test(v)) throw new TypeError('No es un identificador');
  return v;
}

function texto(v: unknown): string {
  if (typeof v !== 'string' || v === '') throw new TypeError('No es un texto');
  return v;
}

interface Operacion { id: string; estado: string }
const operacion = (o: any): Operacion => ({ id: id(o.id), estado: texto(o.status) });

/** Los errores solo dicen qué se estaba haciendo y el código HTTP: ni la clave ni lo que contestó Neon. */
export function crearClienteNeon({ clave, proyecto, fetch: pedirHttp = fetch, dormir = async ms => { await esperar(ms); }, ahora = Date.now }: {
  clave: string; proyecto: string; fetch?: typeof fetch; dormir?: (ms: number) => Promise<void>; ahora?: () => number;
}): ClienteNeon {
  /** Una petición, o null si no contesta. */
  async function pedirUna(ruta: string, metodo: string, cuerpo?: object): Promise<{ estado: number; cuerpo: string } | null> {
    try {
      const r = await pedirHttp(`${API}/projects/${encodeURIComponent(proyecto)}${ruta}`, {
        method: metodo, body: cuerpo && JSON.stringify(cuerpo), redirect: 'error', signal: AbortSignal.timeout(LIMITE_PETICION_MS),
        headers: { authorization: `Bearer ${clave}`, accept: 'application/json', 'content-type': 'application/json' },
      });
      return { estado: r.status, cuerpo: await r.text() };
    } catch {
      return null;
    }
  }

  /** Lo que comparten las peticiones de una misma tarea: cómo se llama en los errores, la pista si Neon la rechaza y hasta cuándo se puede esperar. */
  function empezar(que: string, pista = '') {
    const limite = ahora() + LIMITE_MS;
    const esperarOtra = async (siNoQueda: string) => {
      if (ahora() + CADA_MS > limite) throw new ErrorDespliegue(siNoQueda);
      await dormir(CADA_MS);
    };

    /** Pide y convierte la respuesta. Un 204, y el 404 de un borrado, dan `undefined`: ya no estaba. */
    async function pedir<T>(ruta: string, convertir: (v: any) => T, metodo = 'GET', cuerpo?: object): Promise<T | undefined> {
      for (;;) {
        const r = await pedirUna(ruta, metodo, cuerpo);
        if (r?.estado === 204 || (r?.estado === 404 && metodo === 'DELETE')) return undefined;
        if (r && r.estado >= 200 && r.estado < 300) {
          try {
            return convertir(JSON.parse(r.cuerpo));
          } catch {
            throw new ErrorDespliegue(`No se entiende lo que ha contestado Neon al ${que}`);
          }
        }
        const rechazada = r !== null && r.estado >= 400 && r.estado < 500 && !OCUPADO.includes(r.estado);
        const fallo = `No se ha podido ${que} en Neon (${r ? `HTTP ${r.estado}` : 'no contesta'})${rechazada ? pista : ''}`;
        // Si se corta un cambio, no se sabe si Neon lo hizo.
        if (r ? !OCUPADO.includes(r.estado) : metodo !== 'GET') throw new ErrorDespliegue(fallo);
        await esperarOtra(fallo);
      }
    }

    async function leer<T>(ruta: string, convertir: (v: any) => T): Promise<T> {
      const r = await pedir(ruta, convertir);
      if (r === undefined) throw new ErrorDespliegue(`No se entiende lo que ha contestado Neon al ${que}`);
      return r;
    }

    /** `failed` no es definitivo: Neon puede reintentar la operación. */
    async function terminar(operaciones: Operacion[]): Promise<void> {
      for (const o of operaciones) {
        for (let { estado } = o; !['finished', 'skipped'].includes(estado);) {
          if (['error', 'cancelled'].includes(estado)) throw new ErrorDespliegue(`Neon no ha podido ${que}: una de sus operaciones ha acabado mal`);
          await esperarOtra(`Neon no ha terminado de ${que} en ${LIMITE_MS / 1000} segundos`);
          estado = await leer(`/operations/${o.id}`, v => operacion(v.operation).estado);
        }
      }
    }
    return { pedir, leer, terminar };
  }

  return {
    async ramas() {
      const { leer } = empezar('leer las ramas');
      const todas: Rama[] = [];
      let cursor: string | null = null;
      do {
        const consulta = new URLSearchParams({ limit: '100', ...(cursor !== null && { cursor }) });
        const pagina: { ramas: Rama[]; siguiente: string | null } = await leer(`/branches?${consulta}`, v => ({
          ramas: (v.branches as any[]).map(b => ({ id: id(b.id), nombre: texto(b.name) })), siguiente: v.pagination?.next ? texto(v.pagination.next) : null,
        }));
        todas.push(...pagina.ramas);
        cursor = pagina.ramas.length > 0 ? pagina.siguiente : null;
      } while (cursor !== null);
      return todas;
    },

    async borrar(rama) {
      const { pedir, terminar } = empezar('borrar la rama');
      await terminar(await pedir(`/branches/${id(rama)}`, v => (v.operations as any[]).map(operacion), 'DELETE') ?? []);
    },

    async crear(nombre) {
      const { pedir, terminar } = empezar('crear la rama', LIMITE_RAMAS);
      // Sin `parent_id`, sale de la rama principal del proyecto. Sin `endpoints`, no tendría cómputo y no se podría conectar.
      const nueva = await pedir('/branches', v => ({ id: id(v.branch.id), operaciones: (v.operations as any[]).map(operacion) }), 'POST',
        { branch: { name: nombre }, endpoints: [{ type: 'read_write' }] });
      if (!nueva) throw new ErrorDespliegue('No se entiende lo que ha contestado Neon al crear la rama');
      await terminar(nueva.operaciones);
      return nueva.id;
    },

    async conexion(rama) {
      const { leer } = empezar('leer la dirección de la rama');
      const bases = await leer(`/branches/${id(rama)}/databases`, v => (v.databases as any[]).map(b => ({ nombre: texto(b.name), dueno: texto(b.owner_name) })));
      if (bases.length !== 1) throw new ErrorDespliegue(`El proyecto de Neon de las pruebas debe tener una sola base, y tiene ${bases.length}`);
      const consulta = new URLSearchParams({ branch_id: rama, database_name: bases[0].nombre, role_name: bases[0].dueno, pooled: 'false' });
      return leer(`/connection_uri?${consulta}`, v => texto(v.uri));
    },
  };
}

/** Borra las ramas que se llamen así, si las hay, y crea una nueva desde la principal. Devuelve su identificador. */
export async function recrearRama(neon: ClienteNeon, nombre: string): Promise<string> {
  for (const rama of await neon.ramas()) if (rama.nombre === nombre) await neon.borrar(rama.id);
  return neon.crear(nombre);
}

/** La misma dirección con otro usuario. */
export function conUsuario(url: string, usuario: string, clave: string): string {
  try {
    const u = new URL(url);
    u.username = usuario;
    u.password = clave;
    return u.href;
  } catch {
    // El error de `URL` lleva dentro la dirección.
    throw new ErrorDespliegue('La dirección de la base que ha dado Neon no es válida');
  }
}

/** Los PR que tienen rama y ya no están abiertos. Solo mira los nombres `pr-<número>`: nunca la principal ni las ramas de otros. */
export function ramasSobrantes(nombres: string[], abiertos: number[]): number[] {
  const numeros = nombres.map(n => (/^pr-[1-9]\d{0,9}$/.test(n) ? Number(n.slice(3)) : null)).filter(n => n !== null);
  return [...new Set(numeros)].filter(n => !abiertos.includes(n));
}
