// Prepara un runner de Ubuntu para lanzar un agente: instala Claude Code y lo que necesita su sandbox.
// El perfil de AppArmor deja a bwrap, y solo a bwrap, crear espacios de nombres de usuario. Es el de
// https://code.claude.com/docs/en/sandboxing. No se usa el sysctl global (docs/supuestos.md).
// Uso: tsx scripts/cli/preparar-agente.ts [--version x.y.z]   (por defecto, VERSION_CLAUDE_CODE)
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { VERSION_CLAUDE_CODE } from '../lib/roles.js';
import { validarVersion } from '../lib/version.js';

const PERFIL = `abi <abi/4.0>,
include <tunables/global>

profile bwrap /usr/bin/bwrap flags=(unconfined) {
  userns,
  include if exists <local/bwrap>
}
`;

function lanzar(comando: string, args: string[], entrada?: string) {
  const r = spawnSync(comando, args, { input: entrada, encoding: 'utf8', stdio: ['pipe', 'ignore', 'pipe'] });
  if (r.status !== 0) throw new Error(`${comando} ${args[0]} falló (código ${r.status})`);
}

const { values } = parseArgs({ options: { version: { type: 'string' } }, strict: true });
const version = values.version ?? VERSION_CLAUDE_CODE;
validarVersion(version);

lanzar('sudo', ['apt-get', 'update', '-q']);
lanzar('sudo', ['apt-get', 'install', '-y', '-q', 'bubblewrap', 'socat']);
lanzar('sudo', ['tee', '/etc/apparmor.d/bwrap'], PERFIL);
lanzar('sudo', ['apparmor_parser', '-r', '/etc/apparmor.d/bwrap']);
lanzar('npm', ['install', '-g', `@anthropic-ai/claude-code@${version}`]);
console.log(`- Claude Code ${version} y su sandbox, listos`);
