// Enciende la factory en un proyecto y lanza ya su reconciliación, sin esperar a la hora programada. Ver interruptor-io.ts.
// Uso: tsx scripts/cli/encender.ts --proyecto <nombre o dueño/repo de proyectos.json>
import { ejecutar } from './entorno-io.js';
import { cambiarInterruptor } from './interruptor-io.js';

ejecutar(() => cambiarInterruptor(true));
