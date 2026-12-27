# software_factory

Factory de software: convierte un issue con una especificación en PR revisados, aprobados, fusionados y verificados en otros repositorios. Agentes de Claude Code ejecutados desde GitHub Actions planifican, implementan y revisan; una persona aprueba el plan y cada PR.

Cómo funciona, en corto:

- Las etiquetas `factory:*` de cada issue son su estado. Cada cambio de etiqueta lanza el despachador, un flujo reutilizable de este repositorio que cada proyecto fija a un commit.
- Cada rol se parte en un trabajo de agente, sin permisos de escritura en GitHub, y uno de publicación determinista con el token de una aplicación de GitHub.
- Una puerta propia (`factory/aprobacion`) decide cuándo se puede fusionar un PR. Tras el merge, un verificador comprueba el CI, el despliegue y la página publicada.
- La lógica vive en funciones puras de TypeScript con tests (`scripts/lib/`); los flujos YAML solo las conectan.

Este repositorio contiene las herramientas, los flujos y las plantillas de proyecto, no los proyectos que se construyen. Hay dos plantillas: `plantillas/web-estatica/`, para sitios sin servidor en GitHub Pages, y `plantillas/web-servidor/`, para aplicaciones con servidor y base de datos en Cloudflare Workers y Neon. Los proyectos están en [proyectos.json](proyectos.json).

## Documentos

- [Operación](docs/operacion.md): escribir especificaciones, qué significa cada etiqueta, qué hacer cuando algo se bloquea, encender y apagar, métricas, secretos, crear un proyecto y operar los que tienen servidor.
- [Diseño](docs/superpowers/specs/2026-11-24-software-factory-design.md)
- [Plan de implementación](docs/superpowers/plans/2026-11-24-software-factory.md)
- [Identidades y secretos](docs/identidades.md)
- [Supuestos, decisiones y verificaciones](docs/supuestos.md)
- [Pruebas de la fase 2](docs/pruebas-fase-2.md)
- [Pruebas de la fase 3: el panel](docs/pruebas-fase-3.md)
- [Pruebas de la fase 4](docs/pruebas-fase-4.md)
- Fase 4, en curso (tareas 1 a 9 de 10), la plantilla con servidor y base de datos: [especificación](docs/superpowers/specs/2026-12-25-web-con-servidor-design.md) y [plan](docs/superpowers/plans/2026-12-25-web-con-servidor.md)
- [Guía para agentes y personas que trabajan en este repositorio](AGENTS.md)

## Comandos

- `npm test`: tests (vitest).
- `npm run tipos`: comprobación de tipos.
- `npm run flujos`: valida los flujos de GitHub Actions con `actionlint`.
