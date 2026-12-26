// La aplicación entera en local, sin red: la interfaz compilada en dist/interfaz y el servidor con una base en memoria.
import { buffer } from 'node:stream/consumers';
import type { IncomingMessage } from 'node:http';
import { preview } from 'vite';
import { crearManejador } from '../src/servidor/manejador';
import { crearBaseDePruebas } from './base';

const PUERTO = 4173;

const { consultar } = await crearBaseDePruebas();
const manejar = crearManejador({ consultar, commit: 'local' });

async function aPeticion(entrada: IncomingMessage): Promise<Request> {
  const cabeceras = new Headers();
  for (const [nombre, valores] of Object.entries(entrada.headersDistinct)) for (const v of valores ?? []) cabeceras.append(nombre, v);
  const conCuerpo = entrada.method !== 'GET' && entrada.method !== 'HEAD';
  return new Request(new URL(entrada.url ?? '/', `http://localhost:${PUERTO}`), {
    method: entrada.method, headers: cabeceras, body: conCuerpo ? await buffer(entrada) : undefined,
  });
}

const servidor = await preview({
  preview: { port: PUERTO, strictPort: true },
  plugins: [{
    name: 'servidor-de-pruebas',
    configurePreviewServer: ({ middlewares }) => {
      // Como en Cloudflare: estas direcciones van al servidor y el resto son archivos de la interfaz.
      middlewares.use(async (entrada, salida, seguir) => {
        if (!/^\/(api\/|salud(\?|$))/.test(entrada.url ?? '')) return seguir();
        try {
          const respuesta = await manejar(await aPeticion(entrada));
          salida.statusCode = respuesta.status;
          salida.setHeaders(respuesta.headers);
          salida.end(Buffer.from(await respuesta.arrayBuffer()));
        } catch (error) {
          seguir(error);
        }
      });
    },
  }],
});
servidor.printUrls();
