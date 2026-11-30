// Publica el trabajo del implementador: valida el parche y, si cumple las reglas, sube la rama, abre el PR y pasa la
// tarea a revisión. Si no, la bloquea o la pausa. En todos los casos escribe el resumen que registra la rama de datos.
// Lo lanza un trabajo de publicación con el token de la aplicación en GH_TOKEN. No ejecuta nada del parche.
// Uso: tsx scripts/cli/publicar-pr.ts --issue <n> --etiqueta <estado> --base <sha> --entrada <dir> --resumen <archivo.json> [--cancelado]
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { leerConfig } from '../lib/config.js';
import { tipoPorEstado } from '../lib/estados.js';
import { crearCliente } from '../lib/github.js';
import { leerEjecucion, ramaDeTarea } from '../lib/publicacion.js';
import { construirResumen } from '../lib/resumen.js';
import { ejecutar, leerSiExiste, numeroIssue, requerida, urlEjecucion } from './entorno-io.js';
import { entornoGit } from './git-io.js';
import { type RepoTarea, abrirRepoTarea } from './parche-io.js';
import { bloquearSiSigue, publicarTarea } from './publicar-io.js';

ejecutar(async () => {
  const { values } = parseArgs({
    options: {
      issue: { type: 'string' }, etiqueta: { type: 'string' }, base: { type: 'string' },
      entrada: { type: 'string' }, resumen: { type: 'string' }, cancelado: { type: 'boolean', default: false },
    },
    strict: true,
  });
  const issue = numeroIssue(values.issue);
  const etiqueta = values.etiqueta ?? '';
  if (tipoPorEstado(etiqueta) !== 'tarea' || !values.entrada || !values.resumen) throw new Error('Faltan argumentos o no son válidos');
  const entrada = resolve(values.entrada);
  const token = requerida('GH_TOKEN');
  const proyecto = requerida('GITHUB_REPOSITORY');
  const url = urlEjecucion();
  const gh = crearCliente(token, proyecto);
  const ahora = new Date().toISOString();
  const ejecucion = leerEjecucion(leerSiExiste(join(entrada, 'ejecucion.json')));
  const dir = mkdtempSync(join(tmpdir(), 'publicar-'));

  const escribirResumen = (estado: string, resultado: 'termino' | 'fallo' | 'bloqueada' | 'en-pausa') => writeFileSync(
    values.resumen!,
    JSON.stringify(construirResumen({
      base: {
        proyecto, issue, tipo: 'tarea', rol: 'implementador', modelo: ejecucion?.modelo ?? null,
        inicio: ejecucion?.inicio ?? ahora, fin: ejecucion?.fin ?? ahora, urlEjecucion: url,
      },
      eventos: ejecucion?.eventos ?? [], resultado, estadoResultante: estado,
    })),
  );

  try {
    const config = leerConfig(await gh.leerArchivo('.factory/config.json', 'main'));
    // Si el trabajo de agente no llegó a decidir la base, tampoco hay ejecución y el repositorio no se usa.
    const repo: RepoTarea = ejecucion
      ? abrirRepoTarea({
        dir: join(dir, 'repo'), url: `https://github.com/${proyecto}.git`, rama: ramaDeTarea(issue), base: values.base ?? '',
        parche: join(entrada, 'cambios.patch'), entorno: entornoGit(token),
      })
      : { aplicar: () => ({ error: 'el trabajo de agente no terminó' }), subir: () => { throw new Error('No hay nada que subir'); } };
    const r = await publicarTarea(gh, repo, { issue, etiqueta, ejecucion, config, cancelado: values.cancelado });
    escribirResumen(r.estado, r.resultado);
    console.log(`- #${issue}: ${r.estado} (${r.motivo})`);
  } catch (e) {
    escribirResumen('desconocido', 'fallo');
    escribirResumen(await bloquearSiSigue(gh, issue, etiqueta, `falló la publicación: ${url}`), 'fallo');
    throw e;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
