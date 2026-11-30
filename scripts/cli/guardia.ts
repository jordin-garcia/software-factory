// Decide si el evento que lanzó el flujo puede ejecutar un rol, y bloquea el issue si no debe hacerlo.
// Lo lanza el despachador con el token de la aplicación en GH_TOKEN: al bloquear cambia etiquetas y comenta.
// Escribe las salidas accion, issue y tipo en GITHUB_OUTPUT. No imprime el evento.
// Uso: tsx scripts/cli/guardia.ts   (configuración en FACTORY_ACTIVA, FACTORY_HORARIO, FACTORY_ZONA_HORARIA y FACTORY_APP_LOGIN)
import { appendFileSync, readFileSync } from 'node:fs';
import { crearCliente } from '../lib/github.js';
import { formatearSalidas, leerActiva, leerEvento } from '../lib/guardia.js';
import { atenderEvento } from './guardia-io.js';

function requerida(nombre: string): string {
  const valor = process.env[nombre];
  if (!valor) throw new Error(`Falta la variable de entorno ${nombre}`);
  return valor;
}

// El mensaje de JSON.parse cita el texto que falla, y ese texto es del issue.
function leerJson(ruta: string): unknown {
  try {
    return JSON.parse(readFileSync(ruta, 'utf8'));
  } catch {
    throw new Error('No se pudo leer el evento');
  }
}

async function principal() {
  const salida = requerida('GITHUB_OUTPUT');
  const config = {
    activa: leerActiva(requerida('FACTORY_ACTIVA')),
    horario: requerida('FACTORY_HORARIO'),
    zona: requerida('FACTORY_ZONA_HORARIA'),
    appLogin: requerida('FACTORY_APP_LOGIN'),
    ahora: new Date(),
  };
  const evento = leerEvento(requerida('GITHUB_EVENT_NAME'), leerJson(requerida('GITHUB_EVENT_PATH')));
  const gh = crearCliente(requerida('GH_TOKEN'), requerida('GITHUB_REPOSITORY'));

  const { salidas, motivo } = await atenderEvento(gh, evento, config);
  appendFileSync(salida, formatearSalidas(salidas));
  console.log(`- ${salidas.issue === null ? 'sin issue' : `#${salidas.issue}`}: ${salidas.accion} (${motivo})`);
}

// Solo el mensaje: el objeto de error de Octokit lleva la petición entera.
principal().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : 'Error desconocido');
  process.exit(1);
});
