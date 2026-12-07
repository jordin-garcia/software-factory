// La reconciliación de cada media hora: reintenta lo parado, reanuda lo que estaba en pausa, libera las tareas que tocan y vuelve a
// verificar los PR fusionados que nadie verificó. Determinista: no lleva agente. Lo lanza el despachador con el token de la aplicación
// en GH_TOKEN, su login en FACTORY_APP_LOGIN y la configuración en FACTORY_ACTIVA, FACTORY_HORARIO y FACTORY_ZONA_HORARIA.
// Escribe en GITHUB_OUTPUT la salida cabezas (las de los PR abiertos que la puerta vuelve a evaluar) y registrar: si es true, hay en
// --resumen el resumen de una verificación que guarda la rama de datos. Termina mal si falló algún issue, después de atender los demás.
// Uso: tsx scripts/cli/reconciliar.ts --resumen <archivo.json>
import { parseArgs } from 'node:util';
import { crearCliente } from '../lib/github.js';
import { dentroDeHorario, leerActiva } from '../lib/guardia.js';
import { RUTA_FACTORY } from '../lib/puerta.js';
import { ejecutar, escribirSalida, requerida, urlEjecucion } from './entorno-io.js';
import { reconciliar } from './reconciliar-io.js';
import { comprobarConReintento, verificarConResumen } from './verificacion-io.js';

/** Las horas sin avanzar tras las que algo se da por parado. */
const HORAS_LIMITE = 6;
/** El flujo de cada proyecto que llama al despachador. Sus ejecuciones en cola o en curso aplazan los arranques. */
const FLUJO = RUTA_FACTORY.split('/').at(-1)!;

ejecutar(async () => {
  const { values } = parseArgs({ options: { resumen: { type: 'string' } }, strict: true });
  if (!values.resumen) throw new Error('Falta --resumen');
  const resumen = values.resumen;
  const proyecto = requerida('GITHUB_REPOSITORY');
  const appLogin = requerida('FACTORY_APP_LOGIN');
  const gh = crearCliente(requerida('GH_TOKEN'), proyecto);
  const ahora = new Date();
  // Como la guardia: lo que arranca un rol con agente espera a que la factory esté activa y en su horario.
  const puedeEjecutar = leerActiva(requerida('FACTORY_ACTIVA'))
    && dentroDeHorario(ahora, requerida('FACTORY_HORARIO'), requerida('FACTORY_ZONA_HORARIA'));

  // Hay algo que registrar si una verificación empezó: deja su resumen también si falla. Se escribe antes de verificar, por si el
  // trabajo se corta por tiempo; si no hubo verificación, al final, pase lo que pase.
  let registrar = false;
  let r: Awaited<ReturnType<typeof reconciliar>>;
  try {
    r = await reconciliar(gh, {
      repo: proyecto, appLogin, ahora, horasLimite: HORAS_LIMITE, puedeEjecutar,
      flujo: FLUJO, ejecucionPropia: Number(requerida('GITHUB_RUN_ID')),
      verificar: async ({ issue, pr }) => {
        const fusion = await comprobarConReintento(gh, { pr, repo: proyecto, appLogin });
        if ('ignorar' in fusion) return fusion.ignorar;
        if (fusion.issue !== issue) return 'el PR es de otra tarea';
        registrar = true;
        escribirSalida('registrar', 'true');
        await verificarConResumen(gh, {
          issue, sha: fusion.sha, pr, proyecto, appLogin, url: urlEjecucion(), resumen,
          // Relanzarla no serviría: el reintento ya cuenta y el issue acaba de tener actividad.
          comoSeguir: 'Era su reintento: si sigue parada, la reconciliación la bloqueará y dirá cómo seguir.',
        });
        return null;
      },
    });
  } finally {
    if (!registrar) escribirSalida('registrar', 'false');
  }
  escribirSalida('cabezas', JSON.stringify(r.cabezas));

  for (const h of r.hechos) console.log(`- #${h.issue}: ${h.hecho} (${h.motivo})`);
  if (r.hechos.length === 0) console.log('- nada que hacer');
  const fallos = r.hechos.filter(h => h.hecho === 'fallo').map(h => `#${h.issue}`);
  if (fallos.length > 0) throw new Error(`Falló al atender ${fallos.join(', ')}`);
});
