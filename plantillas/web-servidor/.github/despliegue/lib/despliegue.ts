// El orden de un despliegue y de una reversión. Los efectos llegan como parámetro, para probarlo sin red.
// Las dos funciones lanzan solo antes de cambiar la versión publicada. Después, todo fallo se devuelve con `bien: false`.
import { versionAnterior, type Version } from './cloudflare.ts';
import { ErrorDespliegue } from './errores.ts';

export interface EfectosDespliegue {
  migrar(): Promise<string[]>;
  versiones(): Promise<Version[]>;
  activa(): Promise<string | null>;
  publicar(commit: string): Promise<void>;
  volverA(id: string): Promise<void>;
  salud(commit: string): Promise<{ bien: boolean; motivo: string }>;
}
type EfectosReversion = Pick<EfectosDespliegue, 'versiones' | 'activa' | 'volverA' | 'salud'>;

/** `version` es la que queda publicada, o null si no se sabe. */
export interface Resultado { bien: boolean; motivo: string; version: string | null }

/** Una versión que publicó la factory. Solo se vuelve a estas: la que creó la persona operadora está vacía. */
type Publicada = Version & { commit: string };
const esPublicada = (v: Version): v is Publicada => v.commit !== null;

const leerActiva = (e: EfectosReversion) => e.activa().catch(() => null);
const mensajeDe = (error: unknown) => (error instanceof ErrorDespliegue ? error.message : 'ha pasado algo inesperado');

/** Lo que había antes de cambiar nada. */
interface Antes { activa: string | null; versiones: Version[] }
interface Cambio { hacer: () => Promise<void>; commit: string; destino?: string; siFalla: string; siNoEstaSana: string }

/**
 * Cambia la versión publicada y la comprueba. Si no se queda sana, vuelve a la que había y termina mal.
 * Wrangler puede terminar bien sin haber cambiado nada: la salud lo descubre, porque mira el commit.
 */
async function cambiar(e: EfectosReversion, antes: Antes, { hacer, commit, destino, siFalla, siNoEstaSana }: Cambio): Promise<Resultado> {
  let fallo: string;
  try {
    await hacer();
    const salud = await e.salud(commit);
    if (salud.bien) return { ...salud, version: destino ?? await leerActiva(e) };
    fallo = `${siNoEstaSana}: ${salud.motivo}`;
  } catch (error) {
    fallo = `${siFalla}: ${mensajeDe(error)}`;
    // Wrangler puede fallar después de activar la versión nueva. Si no se sabe, se vuelve atrás: con la misma versión no cambia nada.
    if (antes.activa !== null && await leerActiva(e) === antes.activa) return { bien: false, motivo: `${fallo}. Sigue la versión de antes`, version: antes.activa };
  }
  const vuelta = destino !== undefined && destino === antes.activa
    ? { motivo: 'Ya era la versión publicada: no hay otra a la que volver', version: await leerActiva(e) }
    : await volver(e, antes);
  return { bien: false, motivo: `${fallo}. ${vuelta.motivo}`, version: vuelta.version };
}

/** Un solo intento de volver a la versión que había, si la publicó la factory. */
async function volver(e: EfectosReversion, { activa, versiones }: Antes): Promise<Omit<Resultado, 'bien'>> {
  const anterior = versiones.find(v => v.id === activa);
  if (!anterior || !esPublicada(anterior)) {
    const porque = anterior ? 'no la publicó la factory' : activa === null ? 'no se conoce: ninguna versión recibía todo el tráfico' : 'no está entre las 10 últimas';
    return { motivo: `No se ha vuelto a la versión de antes, porque ${porque}`, version: await leerActiva(e) };
  }
  const { id, commit } = anterior;
  try {
    await e.volverA(id);
  } catch (error) {
    return { motivo: `No se ha podido volver a la versión ${id}: ${mensajeDe(error)}`, version: await leerActiva(e) };
  }
  const { bien, motivo } = await e.salud(commit);
  if (bien) return { motivo: `Se ha vuelto a la versión ${id}: ${motivo}`, version: id };
  return { motivo: `Se ha pedido volver a la versión ${id}, pero tampoco está sana: ${motivo}`, version: await leerActiva(e) };
}

/** Migra, publica y comprueba. Si la versión nueva no está sana, vuelve a la que había y termina mal. */
export async function desplegar(e: EfectosDespliegue, commit: string): Promise<Resultado> {
  // Antes de migrar: si Cloudflare no contesta, la base se queda como estaba.
  const antes = { activa: await e.activa(), versiones: await e.versiones() };
  await e.migrar();
  return cambiar(e, antes, { hacer: () => e.publicar(commit), commit, siFalla: 'No se ha podido publicar', siNoEstaSana: 'La versión nueva no está sana' });
}

/**
 * Pasa a `version`, o a la anterior a la activa si está vacía, y la comprueba. No toca la base.
 * La anterior puede ser una que ya falló al desplegarse: si no está sana, vuelve a la que había y no prueba más.
 */
export async function revertir(e: EfectosReversion, version: string): Promise<Resultado> {
  const antes = { activa: await e.activa(), versiones: await e.versiones() };
  const pedida = version.trim();
  const candidatas = antes.versiones.filter(esPublicada);
  const id = pedida === '' ? versionAnterior(antes.versiones, antes.activa)?.id : pedida;
  const destino = candidatas.find(v => v.id === id);
  const cuales = candidatas.map(v => `\n- ${v.id}: commit ${v.commit}, del ${v.creada}`).join('') || ' ninguna';
  if (!destino) {
    throw new ErrorDespliegue(`${pedida === '' ? 'No hay una versión anterior a la activa'
      : 'La versión pedida no está entre las 10 últimas o no la publicó la factory'}. Se puede volver a estas:${cuales}`);
  }
  const r = await cambiar(e, antes, {
    hacer: () => e.volverA(destino.id), commit: destino.commit, destino: destino.id,
    siFalla: `No se ha podido volver a la versión ${destino.id}`, siNoEstaSana: `La versión ${destino.id} no está sana`,
  });
  if (r.bien) return { ...r, motivo: `Se ha vuelto a la versión ${destino.id}: ${r.motivo}` };
  return { ...r, motivo: `${r.motivo}. Se puede lanzar otra vez con el identificador de otra versión:${cuales}` };
}
