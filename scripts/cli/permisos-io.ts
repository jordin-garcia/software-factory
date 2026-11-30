// Permiso de quien escribe, contando la aplicación de la factory como una cuenta con escritura.
import type { ClienteGitHub } from '../lib/github.js';
import type { Permiso } from '../lib/tipos.js';

export function validarAppLogin(appLogin: string): void {
  // Los corchetes no caben en el login de una persona: así nadie recibe los permisos de la aplicación por llamarse igual.
  if (!/^[A-Za-z0-9-]+\[bot\]$/.test(appLogin)) throw new Error('FACTORY_APP_LOGIN no tiene el formato <slug>[bot]');
}

export function crearPermisoDe(gh: ClienteGitHub, appLogin: string): (login: string) => Promise<Permiso> {
  validarAppLogin(appLogin);
  const vistos = new Map<string, Permiso>();
  return async login => {
    // La aplicación crea las tareas y mueve las etiquetas, pero no es colaboradora: la API no le da permiso.
    if (login === appLogin) return 'write';
    if (login === '') return 'none';
    const visto = vistos.get(login);
    if (visto) return visto;
    const permiso = await gh.leerPermiso(login);
    vistos.set(login, permiso);
    return permiso;
  };
}

export const puedeEscribir = (p: Permiso) => p === 'admin' || p === 'write';
