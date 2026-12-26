import { conectar } from '../datos/conexion';
import { crearManejador } from './manejador';

/** Lo que Cloudflare pasa al Worker: `BASE_URL` es un secreto y `COMMIT` lo pone cada despliegue. */
interface Entorno { BASE_URL?: string; COMMIT?: string }

export default {
  fetch: (peticion: Request, { BASE_URL = '', COMMIT = '' }: Entorno): Promise<Response> =>
    crearManejador({ consultar: conectar(BASE_URL), commit: COMMIT })(peticion),
};
