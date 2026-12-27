// Migra la base de producción, publica la compilación y comprueba /salud. Si la versión nueva no está sana, vuelve a la anterior.
// Uso, desde .github/despliegue y con las variables de abajo: node desplegar.ts
// ARTEFACTO es la carpeta con la compilación. Se trata como un dato: aquí no se ejecuta nada de ella.
import { join } from 'node:path';
import { configuracion } from './lib/cloudflare.ts';
import { desplegar } from './lib/despliegue.ts';
import { conPg, efectosWorker, ejecutar, requeridas, revisarArtefacto, wrangler } from './lib/io.ts';
import { aplicarMigraciones, leerMigraciones } from './lib/migraciones.ts';

await ejecutar(async () => {
  const v = requeridas('WORKER', 'COMMIT', 'ARTEFACTO', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_SUBDOMINIO', 'CLOUDFLARE_API_TOKEN', 'BASE_MIGRACION_URL');
  revisarArtefacto(v.ARTEFACTO);
  return desplegar({
    ...efectosWorker(v.WORKER, v.CLOUDFLARE_SUBDOMINIO),
    migrar: async () => {
      const migraciones = leerMigraciones(join(import.meta.dirname, '../../migraciones'));
      const aplicadas = await conPg(v.BASE_MIGRACION_URL, c => aplicarMigraciones(c, migraciones));
      console.log(`Migraciones aplicadas: ${aplicadas.join(', ') || 'ninguna'}.`);
      return aplicadas;
    },
    publicar: async commit => { wrangler(['deploy', '--message', commit], { configuracion: configuracion({ worker: v.WORKER, artefacto: v.ARTEFACTO, commit }) }); },
  }, v.COMMIT);
}, 'No se ha cambiado la versión publicada. Si ha fallado una migración, las anteriores ya están aplicadas en la base.');
