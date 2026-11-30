// Publica el trabajo del planificador: valida el plan, lo comenta en la especificación y la pasa a factory:plan-propuesto.
// Si no vale, la bloquea o la pausa. En todos los casos escribe el resumen que registra la rama de datos.
// Lo lanza un trabajo de publicación con el token de la aplicación en GH_TOKEN.
// Uso: tsx scripts/cli/publicar-plan.ts --issue <n> --etiqueta factory:lista --entrada <dir> --resumen <archivo.json> [--cancelado]
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { crearCliente } from '../lib/github.js';
import { leerEjecucion } from '../lib/publicacion.js';
import { ejecutar, leerSiExiste, numeroIssue, requerida, urlEjecucion } from './entorno-io.js';
import { publicarPlan } from './plan-io.js';
import { bloquearSiSigue } from './publicar-io.js';
import { conResumen } from './resumen-io.js';

ejecutar(async () => {
  const { values } = parseArgs({
    options: {
      issue: { type: 'string' }, etiqueta: { type: 'string' }, entrada: { type: 'string' },
      resumen: { type: 'string' }, cancelado: { type: 'boolean', default: false },
    },
    strict: true,
  });
  const issue = numeroIssue(values.issue);
  const etiqueta = values.etiqueta ?? '';
  if (etiqueta !== 'factory:lista' || !values.entrada || !values.resumen) throw new Error('Faltan argumentos o no son válidos');
  const proyecto = requerida('GITHUB_REPOSITORY');
  const gh = crearCliente(requerida('GH_TOKEN'), proyecto);
  const url = urlEjecucion();
  // La salida se lee tal cual: la valida publicarPlan contra el esquema del plan.
  const ejecucion = leerEjecucion(leerSiExiste(join(resolve(values.entrada), 'ejecucion.json')), v => v);

  await conResumen({
    ruta: values.resumen,
    base: { proyecto, issue, tipo: 'especificacion', rol: 'planificador', urlEjecucion: url },
    ejecucion,
    alFallar: () => bloquearSiSigue(gh, issue, etiqueta, `falló la publicación: ${url}`),
  }, () => publicarPlan(gh, { issue, etiqueta, ejecucion, cancelado: values.cancelado }));
});
