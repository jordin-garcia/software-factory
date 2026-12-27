// Publica un PR con su propia base: recrea su rama de Neon, aplica las migraciones, publica la vista previa y comprueba /salud.
// Uso, desde .github/despliegue y con las variables de abajo: node vista-previa.ts
// ARTEFACTO es la carpeta con la compilación. Ella y las migraciones se tratan como datos: aquí no se ejecuta nada del PR.
// Todo va en un solo proceso, para que ninguna credencial pase de un paso a otro.
import { randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { configuracion, urlVistaPrevia } from './lib/cloudflare.ts';
import { comprobarSalud, conPg, ejecutar, nombreDePr, requeridas, revisarArtefacto, wrangler } from './lib/io.ts';
import { aplicarMigraciones, leerMigraciones } from './lib/migraciones.ts';
import { conUsuario, crearClienteNeon, recrearRama } from './lib/neon.ts';
import { sentenciasRol } from './lib/rol.ts';

await ejecutar(async () => {
  const v = requeridas('WORKER', 'PR', 'COMMIT', 'ARTEFACTO', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'NEON_PROYECTO_PRUEBAS', 'NEON_API_KEY');
  const nombre = nombreDePr(v.PR);
  revisarArtefacto(v.ARTEFACTO);
  const migraciones = leerMigraciones(join(import.meta.dirname, '../../migraciones'));

  const clave = randomBytes(32).toString('hex');
  console.log(`::add-mask::${clave}`);

  const neon = crearClienteNeon({ clave: v.NEON_API_KEY, proyecto: v.NEON_PROYECTO_PRUEBAS });
  const base = await neon.conexion(await recrearRama(neon, nombre));
  const aplicadas = await conPg(base, async c => {
    await c.ejecutar(sentenciasRol(clave));
    return aplicarMigraciones(c, migraciones);
  });
  console.log(`Migraciones aplicadas: ${aplicadas.join(', ') || 'ninguna'}.`);

  const url = urlVistaPrevia(wrangler(['preview', '--name', nombre, '--message', v.COMMIT, '--json'], {
    configuracion: configuracion({ worker: v.WORKER, artefacto: v.ARTEFACTO, commit: v.COMMIT }),
    secretos: { BASE_URL: conUsuario(base, 'aplicacion', clave) },
  }));
  // Antes de comprobarla: así el PR la enlaza aunque no esté sana.
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `url=${url}\n`);
  const { bien, motivo } = await comprobarSalud(url, v.COMMIT);
  return { bien, motivo: `La vista previa ${url} ${bien ? 'está lista' : 'no está sana'}: ${motivo}` };
}, 'Se puede volver a ejecutar: la base y la vista previa se crean de nuevo.');
