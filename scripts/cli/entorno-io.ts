// Lectura del entorno y escritura de salidas, compartida por los envoltorios.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

export function requerida(nombre: string): string {
  const valor = process.env[nombre];
  if (!valor) throw new Error(`Falta la variable de entorno ${nombre}`);
  return valor;
}

export function numeroIssue(valor: string | undefined): number {
  if (!valor || !/^[1-9]\d*$/.test(valor)) throw new Error('El número de issue no es válido');
  return Number(valor);
}

export function escribirSalida(nombre: string, valor: string): void {
  if (/[\r\n]/.test(valor)) throw new Error(`La salida ${nombre} no puede tener saltos de línea`);
  appendFileSync(requerida('GITHUB_OUTPUT'), `${nombre}=${valor}\n`);
}

export const leerSiExiste = (ruta: string): string | null => (existsSync(ruta) ? readFileSync(ruta, 'utf8') : null);

/** Con el intento: un reintento del run tiene su propio registro. */
export function urlEjecucion(): string {
  const intento = process.env.GITHUB_RUN_ATTEMPT ?? '1';
  return `https://github.com/${requerida('GITHUB_REPOSITORY')}/actions/runs/${requerida('GITHUB_RUN_ID')}/attempts/${intento}`;
}

/** Solo imprime el mensaje: un error de Octokit lleva la petición entera. */
export function ejecutar(principal: () => Promise<void> | void): void {
  Promise.resolve().then(principal).catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : 'Error desconocido');
    process.exit(1);
  });
}
