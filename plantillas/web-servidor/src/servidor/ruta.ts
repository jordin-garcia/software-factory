import type { Consultar } from '../datos/conexion';

/** Una ruta de la API. Si lanza, el manejador responde 500 sin detalles. */
export type Ruta = (peticion: Request, consultar: Consultar) => Promise<Response>;
