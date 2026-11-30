// Publica el trabajo del revisor: comenta la revisión en el PR, publica el estado factory/revisor en el commit revisado y cambia el
// estado de la tarea, en ese orden. Si el veredicto no vale, la bloquea o la pausa. En todos los casos escribe el resumen que
// registra la rama de datos. Lo lanza un trabajo de publicación con el token de la aplicación en GH_TOKEN.
// Uso: tsx scripts/cli/publicar-veredicto.ts --issue <n> --etiqueta factory:en-revision --sha <commit> --momento <ISO>
//      --entrada <dir> --externo <archivo.json> --resumen <archivo.json> [--cancelado]
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { leerConfigRevision } from '../lib/config.js';
import { crearCliente } from '../lib/github.js';
import { leerEjecucion } from '../lib/publicacion.js';
import { leerRevisionExterna } from '../lib/revisor-externo/indice.js';
import { ejecutar, leerSiExiste, numeroIssue, requerida, urlEjecucion } from './entorno-io.js';
import { bloquearSiSigue } from './publicar-io.js';
import { conResumen } from './resumen-io.js';
import { SIN_VEREDICTO, publicarVeredicto } from './veredicto-io.js';

ejecutar(async () => {
  const { values } = parseArgs({
    options: {
      issue: { type: 'string' }, etiqueta: { type: 'string' }, sha: { type: 'string', default: '' }, momento: { type: 'string', default: '' },
      entrada: { type: 'string' }, externo: { type: 'string' }, resumen: { type: 'string' }, cancelado: { type: 'boolean', default: false },
    },
    strict: true,
  });
  const issue = numeroIssue(values.issue);
  const etiqueta = values.etiqueta ?? '';
  if (etiqueta !== 'factory:en-revision' || !values.entrada || !values.externo || !values.resumen) {
    throw new Error('Faltan argumentos o no son válidos');
  }
  const proyecto = requerida('GITHUB_REPOSITORY');
  const gh = crearCliente(requerida('GH_TOKEN'), proyecto);
  const url = urlEjecucion();
  // La salida se lee tal cual: la valida publicarVeredicto contra el esquema del veredicto.
  const ejecucion = leerEjecucion(leerSiExiste(join(resolve(values.entrada), 'ejecucion.json')), v => v);

  await conResumen({
    ruta: values.resumen,
    base: { proyecto, issue, tipo: 'tarea', rol: 'revisor', urlEjecucion: url },
    ejecucion,
    datos: { ...SIN_VEREDICTO },
    alFallar: () => bloquearSiSigue(gh, issue, etiqueta,
      `falló la publicación de la revisión: ${url}. Para repetirla, sustituye esta etiqueta por \`factory:en-revision\``),
  }, async () => {
    const appLogin = requerida('FACTORY_APP_LOGIN');
    const { maxRondas } = leerConfigRevision(await gh.leerArchivo('.factory/config.json', 'main'));
    return publicarVeredicto(gh, {
      issue, etiqueta, ejecucion, cancelado: values.cancelado, sha: values.sha, momento: values.momento,
      externo: leerRevisionExterna(leerSiExiste(values.externo!)), maxRondas, appLogin,
      instruccionesImplementador: readFileSync(new URL('../../roles/implementador.md', import.meta.url), 'utf8'),
    });
  });
});
