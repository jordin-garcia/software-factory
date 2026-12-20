function partes(version: string): number[] {
  // La versión acaba en un comando de npm y en un nombre de rama: solo x.y.z.
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('La versión no tiene el formato x.y.z');
  return version.split('.').map(Number);
}

export function validarVersion(version: string): void {
  partes(version);
}

/** Solo propone subir: nunca bajar ni quedarse igual. */
export function decidirActualizacion(actual: string, ultima: string): boolean {
  const a = partes(actual);
  const u = partes(ultima);
  const i = a.findIndex((n, k) => n !== u[k]);
  return i !== -1 && u[i] > a[i];
}

const CONSTANTE = /(export const VERSION_CLAUDE_CODE = ')[^']*(';)/;

/** Cambia VERSION_CLAUDE_CODE en el contenido de scripts/lib/roles.ts. */
export function cambiarVersion(contenido: string, version: string): string {
  partes(version);
  if (!CONSTANTE.test(contenido)) throw new Error('No se encuentra VERSION_CLAUDE_CODE');
  return contenido.replace(CONSTANTE, (_, antes: string, despues: string) => `${antes}${version}${despues}`);
}

/** El primer paso que no terminó en `success`, o null si todos pasaron. */
export function pasoFallido(pasos: [nombre: string, resultado: string][]): string | null {
  return pasos.find(([, r]) => r !== 'success')?.[0] ?? null;
}

export interface PrVersion { numero: number; rama: string; autor: string }

const RAMA_VERSION = /^factory\/claude-code-(\d+\.\d+\.\d+)$/;

/**
 * Los PR abiertos que la aplicación propuso para una versión anterior a `version`: el PR nuevo los sustituye.
 * No toca los de otras personas ni los de versiones iguales o más nuevas.
 */
export function prsSustituidos(prs: PrVersion[], version: string, appLogin: string): number[] {
  partes(version);
  if (appLogin === '') return [];
  return prs.filter(p => {
    const v = RAMA_VERSION.exec(p.rama)?.[1];
    return p.autor === appLogin && v !== undefined && decidirActualizacion(v, version);
  }).map(p => p.numero);
}
