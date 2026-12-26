// Publica factory/clasificador y factory/aprobacion en la cabeza de un PR de la factory y, si una persona pidió cambios, devuelve la tarea
// al implementador. Lo lanza el despachador con el token de la aplicación en GH_TOKEN. No clona ni ejecuta nada del PR.
// Escribe la salida registrar en GITHUB_OUTPUT y, si es true, el resumen que guarda la rama de datos.
// Lee el factory.yml de la plantilla del proyecto en la propia factory: en un PR del despachador, la rama puede tenerlo con el commit nuevo.
// Uso: tsx scripts/cli/puerta.ts --sha <commit> [--anterior <commit>] --resumen <archivo.json>
//      (configuración en FACTORY_APP_LOGIN, FACTORY_APP_ID y FACTORY_APROBACION_DELEGADA)
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { crearCliente } from '../lib/github.js';
import { type Plantilla, rutaFactoryYmlPlantilla } from '../lib/proyecto.js';
import { construirResumen } from '../lib/resumen.js';
import { ejecutar, escribirSalida, requerida, urlEjecucion } from './entorno-io.js';
import { atenderPuerta } from './puerta-io.js';

function leerPlantilla(plantilla: Plantilla): string | null {
  try {
    return readFileSync(rutaFactoryYmlPlantilla(plantilla), 'utf8');
  } catch {
    console.log('- no se pudo leer la plantilla de factory.yml: un PR del despachador solo puede cambiar el commit');
    return null;
  }
}

ejecutar(async () => {
  const inicio = new Date().toISOString();
  const { values } = parseArgs({ options: { sha: { type: 'string' }, anterior: { type: 'string', default: '' }, resumen: { type: 'string' } }, strict: true });
  if (!values.sha || !values.resumen) throw new Error('Faltan argumentos');
  const proyecto = requerida('GITHUB_REPOSITORY');
  const r = await atenderPuerta(crearCliente(requerida('GH_TOKEN'), proyecto), {
    sha: values.sha, anterior: values.anterior, repo: proyecto,
    // Si faltan o no valen, atenderPuerta retira lo que hubiera antes de fallar.
    appLogin: process.env.FACTORY_APP_LOGIN ?? '', appId: Number(process.env.FACTORY_APP_ID ?? ''),
    // Con cualquier otro valor está desactivada.
    delegada: process.env.FACTORY_APROBACION_DELEGADA === 'true',
    // Las de esta misma versión de la factory, que se ejecuta desde su raíz. Si la del proyecto no se puede leer, la puerta no falla antes
    // de retirar lo que hubiera: solo deja de admitirla.
    leerPlantilla,
  });
  console.log(`- ${r.pr === null ? 'sin PR' : `PR #${r.pr}`}: ${r.conclusion ?? 'nada que publicar'} (${r.motivo})`);
  if (r.registro) {
    const { issue, estado, datos } = r.registro;
    const resumen = construirResumen({
      base: { proyecto, issue, tipo: 'tarea', rol: 'puerta', modelo: null, inicio, fin: new Date().toISOString(), urlEjecucion: urlEjecucion() },
      eventos: [], resultado: 'termino', estadoResultante: estado, datos: { ...datos },
    });
    writeFileSync(values.resumen, JSON.stringify(resumen));
  }
  escribirSalida('registrar', String(r.registro !== null));
});
