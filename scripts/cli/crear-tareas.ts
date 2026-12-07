// Crea los issues de tarea de un plan aprobado y libera el primero. Determinista: no lleva agente ni gasta cupo.
// Si no se puede, bloquea la especificación. En todos los casos escribe el resumen que registra la rama de datos.
// Lo lanza el despachador con el token de la aplicación en GH_TOKEN y su login en FACTORY_APP_LOGIN.
// Uso: tsx scripts/cli/crear-tareas.ts --issue <n> --etiqueta factory:plan-aprobado --resumen <archivo.json>
import { parseArgs } from 'node:util';
import { crearCliente } from '../lib/github.js';
import { ejecutar, numeroIssue, requerida, urlEjecucion } from './entorno-io.js';
import { bloquearSiSigue } from './publicar-io.js';
import { conResumen } from './resumen-io.js';
import { crearTareas } from './tareas-io.js';

ejecutar(async () => {
  const { values } = parseArgs({
    options: { issue: { type: 'string' }, etiqueta: { type: 'string' }, resumen: { type: 'string' } }, strict: true,
  });
  const issue = numeroIssue(values.issue);
  const etiqueta = values.etiqueta ?? '';
  if (etiqueta !== 'factory:plan-aprobado' || !values.resumen) throw new Error('Faltan argumentos o no son válidos');
  const proyecto = requerida('GITHUB_REPOSITORY');
  const gh = crearCliente(requerida('GH_TOKEN'), proyecto);
  const url = urlEjecucion();

  await conResumen({
    ruta: values.resumen,
    base: { proyecto, issue, tipo: 'especificacion', rol: 'crear-tareas', urlEjecucion: url },
    ejecucion: null,
    alFallar: () => bloquearSiSigue(gh, issue, etiqueta,
      `falló la creación de las tareas: ${url}. Para reintentarlo, deja \`factory:plan-aprobado\` como su única etiqueta de estado`),
  }, async () => crearTareas(gh, { especificacion: issue, etiqueta, appLogin: requerida('FACTORY_APP_LOGIN') }));
});
