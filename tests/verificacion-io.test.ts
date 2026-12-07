import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { verificarConResumen } from '../scripts/cli/verificacion-io.js';
import type { ClienteGitHub } from '../scripts/lib/github.js';

const APP = 'factory-app[bot]';
const URL_EJECUCION = 'https://github.com/ana/web/actions/runs/5';

describe('verificarConResumen', () => {
  let dir = '';
  afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

  test('si falla, lo dice en la tarea con cómo seguir, deja el resumen con el estado y lanza', async () => {
    dir = mkdtempSync(join(tmpdir(), 'verificacion-'));
    const resumen = join(dir, 'resumen.json');
    const comentarios: [number, string][] = [];
    let lecturas = 0;
    const gh = {
      leerIssue: async () => {
        lecturas += 1;
        if (lecturas === 1) throw new Error('se cortó');
        return { etiquetas: ['factory:fusionada'] };
      },
      comentar: async (n: number, cuerpo: string) => { comentarios.push([n, cuerpo]); },
    } as unknown as ClienteGitHub;
    await expect(verificarConResumen(gh, {
      issue: 9, sha: 'a'.repeat(40), pr: 15, proyecto: 'ana/web', appLogin: APP, url: URL_EJECUCION, resumen, comoSeguir: 'Haz esto.',
    })).rejects.toThrow('se cortó');
    expect(comentarios).toEqual([[9, `El verificador falló: ${URL_EJECUCION}. Haz esto.`]]);
    expect(JSON.parse(readFileSync(resumen, 'utf8'))).toMatchObject({ resultado: 'fallo', estadoResultante: 'factory:fusionada', rol: 'verificador' });
  });
});
