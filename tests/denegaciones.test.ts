import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { TIPOS_DENEGACION, contarDenegaciones, tipoDeDenegacion } from '../scripts/lib/denegaciones.js';
import { leerStream } from '../scripts/lib/resumen.js';

const bash = (command: unknown) => ({ tool_name: 'Bash', tool_input: { command } });

describe('tipoDeDenegacion', () => {
  test.each([
    ["cat > a.ts <<'EOF'\nconst a = 1;\nEOF", 'heredoc'],
    // El contenido del archivo no decide el tipo.
    ["cat > a.md <<'EOF'\ngit add -A\necho $?\nEOF", 'heredoc'],
    ['npm run verificar; echo $?', 'codigo-salida'],
    ['npm run verificar | tail -5; echo "${PIPESTATUS[0]}"', 'codigo-salida'],
    ['set -o pipefail; npm run verificar | tail -5', 'codigo-salida'],
    ['cd /home/runner/producto && git diff --stat', 'cambio-carpeta'],
    ['git add -N . && git diff --stat', 'git-escritura'],
    ['git --no-pager -c a.b=c commit -m x', 'git-escritura'],
    ['git diff --output=x.txt', 'git'],
    ['git diff -- add', 'git'],
    ['mkdir -p src/x', 'archivos'],
    ["sed -i 's/a/b/' a.ts", 'archivos'],
    ["sed -n '1,5p' a.ts", 'otro'],
    ['npm test', 'otro'],
    ['npx vitest run -t "git add"', 'otro'],
    ['', 'otro'],
  ])('%j es %s', (orden, tipo) => expect(tipoDeDenegacion(bash(orden))).toBe(tipo));

  test('otra herramienta es otra-herramienta', () =>
    expect(tipoDeDenegacion({ tool_name: 'Read', tool_input: { file_path: '/etc/passwd' } })).toBe('otra-herramienta'));

  test.each([[undefined], [7], [null]])('una orden que no es texto (%j) es otro', orden =>
    expect(tipoDeDenegacion(bash(orden))).toBe('otro'));

  test('sin la orden, vale el tipo ya calculado', () =>
    expect(tipoDeDenegacion({ tool_name: 'Bash', tipo: 'heredoc' })).toBe('heredoc'));

  // El resumen es público: un tipo fuera de la lista podría traer texto del agente.
  test('un tipo que no está en la lista no pasa', () =>
    expect(tipoDeDenegacion({ tool_name: 'Bash', tipo: 'texto del agente' })).toBe('otro'));

  test('una orden enorme se clasifica sin atascarse', () => {
    const inicio = performance.now();
    expect(TIPOS_DENEGACION).toContain(tipoDeDenegacion(bash('git ' + '-c a '.repeat(50_000))));
    expect(TIPOS_DENEGACION).toContain(tipoDeDenegacion(bash('\n'.repeat(200_000))));
    expect(performance.now() - inicio).toBeLessThan(1000);
  });
});

describe('contarDenegaciones', () => {
  test('cuenta por tipo las del evento final', () =>
    expect(contarDenegaciones([{ type: 'result', permission_denials: [bash('mkdir a'), bash('mkdir b'), bash('echo $?')] }]))
      .toEqual({ archivos: 2, 'codigo-salida': 1 }));

  test('la del fixture real es un heredoc', () =>
    expect(contarDenegaciones(leerStream(readFileSync('tests/fixtures/stream-ok.jsonl', 'utf8').split('\n')))).toEqual({ heredoc: 1 }));

  test('sin evento final o sin denegaciones no hay nada', () => {
    expect(contarDenegaciones([])).toEqual({});
    expect(contarDenegaciones([{ type: 'result', permission_denials: 'x' }])).toEqual({});
  });
});
