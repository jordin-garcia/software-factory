// Vuelve a una versión publicada antes y comprueba /salud. Si no está sana, deja la que había. No toca la base: las migraciones funcionan con la versión anterior del código.
// Uso, desde .github/despliegue y con las variables de abajo: node revertir.ts
// VERSION es el identificador de la versión. Vacía o sin definir, se vuelve a la anterior a la activa.
import { revertir } from './lib/despliegue.ts';
import { efectosWorker, ejecutar, requeridas } from './lib/io.ts';

await ejecutar(async () => {
  const v = requeridas('WORKER', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_SUBDOMINIO', 'CLOUDFLARE_API_TOKEN');
  return revertir(efectosWorker(v.WORKER, v.CLOUDFLARE_SUBDOMINIO), process.env.VERSION ?? '');
}, 'No se ha cambiado la versión publicada.');
