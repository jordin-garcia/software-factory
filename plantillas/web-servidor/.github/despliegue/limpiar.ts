// Borra la vista previa y la rama de Neon de un PR cerrado.
// Uso, desde .github/despliegue y con las variables de abajo: node limpiar.ts
// PR es el número. Vacío o sin definir, borra las de todos los PR que ya no estén abiertos.
import { esVistaPreviaInexistente } from './lib/cloudflare.ts';
import { ejecutar, estaAbierto, mensajePublicable, nombreDePr, prAbiertos, requeridas, wrangler } from './lib/io.ts';
import { crearClienteNeon, ramasSobrantes, type Rama } from './lib/neon.ts';

await ejecutar(async () => {
  const v = requeridas('WORKER', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'NEON_PROYECTO_PRUEBAS', 'NEON_API_KEY', 'GITHUB_REPOSITORY', 'TOKEN_GITHUB');
  const neon = crearClienteNeon({ clave: v.NEON_API_KEY, proyecto: v.NEON_PROYECTO_PRUEBAS });

  /** La rama va al final: la limpieza diaria busca por ramas, así que mientras quede la rama se vuelve a intentar. */
  async function limpiar(nombre: string, leerRamas: () => Promise<Rama[]>): Promise<void> {
    wrangler(['preview', 'delete', '--worker-name', v.WORKER, '--name', nombre, '--skip-confirmation'], { valeSiFalla: esVistaPreviaInexistente });
    for (const rama of await leerRamas()) if (rama.nombre === nombre) await neon.borrar(rama.id);
  }

  if (process.env.PR) {
    const nombre = nombreDePr(process.env.PR);
    await limpiar(nombre, neon.ramas);
    return { bien: true, motivo: `No queda nada de la vista previa ${nombre}` };
  }

  // Las ramas, antes que los PR: al revés, la de un PR que se abra entre las dos lecturas parecería sobrar.
  const ramas = await neon.ramas();
  const sobran = ramasSobrantes(ramas.map(r => r.nombre), await prAbiertos(v.GITHUB_REPOSITORY, v.TOKEN_GITHUB));
  const limpiadas: string[] = [];
  const fallos: string[] = [];
  for (const numero of sobran) {
    const nombre = `pr-${numero}`;
    try {
      // Puede haberse reabierto, o faltar en la lista.
      if (await estaAbierto(v.GITHUB_REPOSITORY, v.TOKEN_GITHUB, numero)) continue;
      await limpiar(nombre, async () => ramas);
      limpiadas.push(nombre);
    } catch (error) {
      fallos.push(`${nombre}: ${mensajePublicable(error)}`);
    }
  }
  if (fallos.length > 0) return { bien: false, motivo: `No se han podido limpiar ${fallos.length} de ${sobran.length} vistas previas. ${fallos.join('. ')}` };
  return { bien: true, motivo: limpiadas.length > 0 ? `Limpiadas las vistas previas de PR cerrados: ${limpiadas.join(', ')}` : 'No hay vistas previas de PR cerrados' };
}, 'La limpieza diaria lo volverá a intentar mientras quede la rama de Neon. Si ya no queda, hay que volver a ejecutar esta a mano.');
