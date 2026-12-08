// Apaga la factory en un proyecto. Lo que ya está en curso no se cancela. Ver interruptor-io.ts.
// Uso: tsx scripts/cli/apagar.ts --proyecto <nombre o dueño/repo de proyectos.json>
import { ejecutar } from './entorno-io.js';
import { cambiarInterruptor } from './interruptor-io.js';

ejecutar(() => cambiarInterruptor(false));
