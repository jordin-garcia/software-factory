// Propone una versión nueva de Claude Code. Si la prueba pasó, abre un PR que solo cambia VERSION_CLAUDE_CODE; lo fusiona
// una persona. Si falló, abre un issue con el paso que falló, nunca con la salida.
// Lo lanza actualizar-claude-code.yml con el token de la aplicación en GH_TOKEN.
// Si abre o actualiza el PR, cierra los de versiones anteriores que abrió la aplicación (FACTORY_APP_LOGIN).
// Uso: tsx scripts/cli/proponer-version.ts   (VERSION y los resultados de los pasos en INSTALAR, TESTS y PRUEBA)
import { Octokit } from '@octokit/rest';
import { VERSION_CLAUDE_CODE } from '../lib/roles.js';
import { cambiarVersion, pasoFallido, prsSustituidos, validarVersion } from '../lib/version.js';
import { ejecutar, requerida, urlEjecucion } from './entorno-io.js';

const RUTA = 'scripts/lib/roles.ts';

ejecutar(async () => {
  const version = requerida('VERSION');
  validarVersion(version);
  const [owner, repo] = requerida('GITHUB_REPOSITORY').split('/');
  const base = { owner, repo };
  const gh = new Octokit({ auth: requerida('GH_TOKEN') });

  const fallido = pasoFallido([
    ['instalar', process.env.INSTALAR ?? ''], ['tests', process.env.TESTS ?? ''], ['prueba', process.env.PRUEBA ?? ''],
  ]);
  if (fallido) {
    const title = `Claude Code ${version} no pasa la prueba`;
    const { data } = await gh.rest.issues.listForRepo({ ...base, state: 'open', per_page: 100 });
    if (data.some(i => i.title === title)) {
      console.log('- Ya hay un issue abierto para esta versión');
      return;
    }
    const body = `Falló el paso \`${fallido}\`. Se sigue usando la ${VERSION_CLAUDE_CODE}.\n\nEjecución: ${urlEjecucion()}`;
    const { data: issue } = await gh.rest.issues.create({ ...base, title, body });
    console.log(`- Issue #${issue.number}: falló ${fallido}`);
    return;
  }

  const rama = `factory/claude-code-${version}`;
  const { data: archivo } = await gh.rest.repos.getContent({ ...base, path: RUTA, ref: 'main' });
  if (Array.isArray(archivo) || archivo.type !== 'file') throw new Error(`${RUTA} no es un archivo`);
  const nuevo = cambiarVersion(Buffer.from(archivo.content, 'base64').toString('utf8'), version);

  const { data: main } = await gh.rest.repos.getBranch({ ...base, branch: 'main' });
  try {
    await gh.rest.git.createRef({ ...base, ref: `refs/heads/${rama}`, sha: main.commit.sha });
  } catch (e) {
    if ((e as { status?: number }).status !== 422) throw e;
    await gh.rest.git.updateRef({ ...base, ref: `heads/${rama}`, sha: main.commit.sha, force: true });
  }
  await gh.rest.repos.createOrUpdateFileContents({
    ...base, path: RUTA, branch: rama, sha: archivo.sha, message: `chore: Claude Code ${version}`,
    content: Buffer.from(nuevo).toString('base64'),
  });
  const { data: abiertos } = await gh.rest.pulls.list({ ...base, head: `${owner}:${rama}`, state: 'open' });
  let numero: number;
  if (abiertos.length > 0) {
    numero = abiertos[0].number;
    console.log(`- PR #${numero} actualizado`);
  } else {
    const { data: pr } = await gh.rest.pulls.create({
      ...base, head: rama, base: 'main', title: `Claude Code ${version}`,
      body: `Sube Claude Code de la ${VERSION_CLAUDE_CODE} a la ${version}. La prueba pasó: ${urlEjecucion()}\n\n`
        + 'Los productos la reciben cuando se actualiza el SHA de su despachador.',
    });
    numero = pr.number;
    console.log(`- PR #${numero} abierto`);
  }
  await cerrarSustituidos(gh, base, version, numero);
});

/** Cierra sin fusionar los PR de versiones anteriores que abrió la aplicación y borra sus ramas. */
async function cerrarSustituidos(gh: Octokit, base: { owner: string; repo: string }, version: string, numero: number) {
  const prs = await gh.paginate(gh.rest.pulls.list, { ...base, state: 'open', base: 'main', per_page: 100 });
  const sustituidos = prsSustituidos(
    prs.map(p => ({ numero: p.number, rama: p.head.ref, autor: p.user?.login ?? '' })),
    version, process.env.FACTORY_APP_LOGIN ?? '',
  );
  for (const n of sustituidos) {
    const rama = prs.find(p => p.number === n)!.head.ref;
    await gh.rest.issues.createComment({ ...base, issue_number: n, body: `Se cierra sin fusionar: lo sustituye el #${numero}, con la ${version}.` });
    await gh.rest.pulls.update({ ...base, pull_number: n, state: 'closed' });
    try {
      await gh.rest.git.deleteRef({ ...base, ref: `heads/${rama}` });
    } catch (e) {
      // Si la rama ya no está, no hay nada que borrar.
      if (![404, 422].includes((e as { status?: number }).status ?? 0)) throw e;
    }
    console.log(`- PR #${n} cerrado: lo sustituye el #${numero}`);
  }
}
