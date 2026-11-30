import type { ClienteGitHub } from '../github.js';

export interface ComentarioExterno { archivo: string | null; linea: number | null; texto: string }

/** Un revisor de otro proveedor. Es consultivo: deja observaciones, no un veredicto. */
export interface RevisorExterno {
  nombre: string;
  solicitar(gh: ClienteGitHub, pr: number): Promise<void>;
  /** Sus comentarios sobre ese commit, o null si todavía no ha respondido. */
  recoger(gh: ClienteGitHub, pr: number, shaCabeza: string): Promise<ComentarioExterno[] | null>;
}

/** Lo que el trabajo del revisor externo deja para los demás. `comentarios` es null si no respondió. */
export interface RevisionExterna { nombre: string; comentarios: ComentarioExterno[] | null }
