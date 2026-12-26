/** Lo que contestó `/salud`, o null si no contestó. */
export interface Respuesta { estado: number; commit: string | null }

const CADA_MS = 5_000;
/** Tras desplegar, la versión anterior sigue contestando a ratos: se han medido hasta 17,7 segundos. Una sola respuesta buena no demuestra nada. */
const SEGUIDOS_MS = 30_000;
const LIMITE_MS = 120_000;

function explicar(r: Respuesta | null): string {
  if (!r) return 'no contesta';
  return `contesta ${r.estado} ${r.commit ? `con el commit ${r.commit}` : 'sin decir su commit'}`;
}

/**
 * Pide `/salud` hasta que lleva 30 segundos seguidos contestando 200 con el commit pedido. Cualquier otra respuesta reinicia la cuenta.
 * `pedir` debe tener su propio límite de tiempo y devolver null si falla.
 */
export async function esperarSalud({ url, commit, pedir, dormir, ahora, limiteMs = LIMITE_MS }: {
  url: string; commit: string; pedir: (url: string) => Promise<Respuesta | null>;
  dormir: (ms: number) => Promise<void>; ahora: () => number; limiteMs?: number;
}): Promise<{ bien: boolean; motivo: string }> {
  const inicio = ahora();
  let bienDesde: number | null = null;
  let ultimaMala: string | null = null;
  for (;;) {
    const respuesta = await pedir(url);
    const momento = ahora();
    const aTiempo = momento - inicio <= limiteMs;
    if (respuesta?.estado === 200 && respuesta.commit === commit) {
      bienDesde ??= momento;
      if (aTiempo && momento - bienDesde >= SEGUIDOS_MS) {
        return { bien: true, motivo: `/salud lleva ${SEGUIDOS_MS / 1000} segundos seguidos contestando bien con el commit ${commit}` };
      }
    } else {
      bienDesde = null;
      ultimaMala = explicar(respuesta);
    }
    if (!aTiempo || momento - inicio + CADA_MS > limiteMs) {
      return {
        bien: false,
        motivo: `en ${limiteMs / 1000} segundos, /salud no ha estado ${SEGUIDOS_MS / 1000} segundos seguidos contestando 200 con el commit ${commit}`
          + (ultimaMala ? `. La última respuesta mala: ${ultimaMala}` : ''),
      };
    }
    await dormir(CADA_MS);
  }
}
