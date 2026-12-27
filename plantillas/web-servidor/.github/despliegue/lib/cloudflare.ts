// La configuración de Wrangler y lo que se lee de sus salidas. Funciones puras: quien lo ejecuta es io.ts.
import { ErrorDespliegue } from './errores.ts';

/** Una versión del Worker. `commit` es su mensaje si es un SHA: solo lo llevan las que publicó la factory. */
export interface Version { id: string; commit: string | null; creada: string }

/** La fecha fija cómo se comporta Workers. Se cambia a mano: con la de hoy, un despliegue podría fallar sin que cambie el código. */
const FECHA_COMPATIBILIDAD = '2026-12-01';

/** El wrangler.json de un despliegue. El artefacto ya está compilado: Wrangler lo sube tal cual. */
export function configuracion({ worker, artefacto, commit }: { worker: string; artefacto: string; commit: string }): object {
  const vars = { COMMIT: commit };
  return {
    name: worker,
    main: `${artefacto}/servidor/index.js`,
    compatibility_date: FECHA_COMPATIBILIDAD,
    no_bundle: true,
    workers_dev: true,
    vars,
    // Las vistas previas no heredan `vars`, y sin este bloque `wrangler preview` falla.
    previews: { vars },
    assets: { directory: `${artefacto}/interfaz`, not_found_handling: 'single-page-application', run_worker_first: ['/api/*', '/salud'] },
  };
}

export const esCommit = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{40}$/.test(v);

/** Lee una salida de Wrangler. Si no es lo que se espera, lanza sin enseñarla. */
function leer<T>(que: string, json: string, convertir: (v: any) => T): T {
  try {
    return convertir(JSON.parse(json));
  } catch {
    throw new ErrorDespliegue(`No se entiende lo que ha contestado Wrangler al pedirle ${que}`);
  }
}

function texto(v: unknown): string {
  if (typeof v !== 'string' || v === '') throw new TypeError('No es un texto');
  return v;
}

/** De `versions list --json`: las 10 últimas, de la más antigua a la más nueva. */
export function leerVersiones(json: string): Version[] {
  return leer('las versiones', json, (lista: any[]) => lista.map(v => {
    const mensaje: unknown = v.annotations?.['workers/message'];
    return { id: texto(v.id), commit: esCommit(mensaje) ? mensaje : null, creada: texto(v.metadata.created_on) };
  }));
}

/** De `deployments status --json`: la versión que recibe todo el tráfico, o null si está repartido. */
export function versionActiva(json: string): string | null {
  return leer('la versión activa', json, (estado: { versions: { version_id: unknown; percentage: unknown }[] }) => {
    const activa = estado.versions.find(v => v.percentage === 100);
    return activa ? texto(activa.version_id) : null;
  });
}

/** De `preview --json`: la dirección fija de la vista previa. La de `deployment` cambia en cada publicación. */
export function urlVistaPrevia(json: string): string {
  return leer('la vista previa', json, (r: { preview: { urls: unknown[] } }) => {
    const url = texto(r.preview.urls[0]);
    // Se escribe en las salidas del flujo: no puede llevar nada más que el nombre del servidor.
    if (!/^https:\/\/([a-z0-9-]+\.)+workers\.dev$/.test(url)) throw new TypeError('No es una dirección de workers.dev');
    return url;
  });
}

/** Si `preview delete` falló porque no había nada que borrar. Se mira el código, que no cambia con el texto. */
export const esVistaPreviaInexistente = (salida: string): boolean => salida.includes('[code: 10025]');

/** La última versión de la factory antes de la activa, con otro commit: volver al mismo código no arregla nada. */
export function versionAnterior(versiones: Version[], activa: string | null): Version | null {
  const i = versiones.findIndex(v => v.id === activa);
  if (i < 0) return null;
  return versiones.slice(0, i).findLast(v => v.commit !== null && v.commit !== versiones[i].commit) ?? null;
}
