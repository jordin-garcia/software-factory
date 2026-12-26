// Reglas de arquitectura de docs/arquitectura.md. Las comprueba `npm run arquitectura`.
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'sin-ciclos',
      comment: 'Ningún módulo depende de sí mismo a través de otros.',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'logica-sin-otras-capas',
      comment: 'src/logica/ es código puro: no importa React ni ninguna otra capa.',
      severity: 'error',
      from: { path: '^src/logica/' },
      to: { path: ['^src/(?!logica/)', '(^|/)node_modules/react(-dom)?/'] },
    },
    {
      name: 'servidor-solo-desde-servidor',
      comment: 'La interfaz, la lógica y los datos no importan el servidor.',
      severity: 'error',
      from: { path: '^src/(?!servidor/)' },
      to: { path: '^src/servidor/' },
    },
    {
      name: 'datos-solo-desde-servidor',
      comment: 'Solo src/servidor/ importa src/datos/.',
      severity: 'error',
      from: { path: '^src/(?!servidor/|datos/)' },
      to: { path: '^src/datos/' },
    },
    {
      name: 'servidor-y-datos-sin-interfaz',
      comment: 'src/servidor/ y src/datos/ solo importan src/logica/ y entre sí, sin nada de la interfaz.',
      severity: 'error',
      from: { path: '^src/(servidor|datos)/' },
      to: { path: '^src/(?!servidor/|datos/|logica/)' },
    },
    {
      name: 'neon-solo-desde-datos',
      comment: 'Solo src/datos/ se conecta a la base.',
      severity: 'error',
      from: { pathNot: '^src/datos/' },
      to: { path: '(^|/)node_modules/@neondatabase/serverless/' },
    },
    {
      name: 'componentes-sin-app',
      comment: 'Los componentes no importan la composición de la página.',
      severity: 'error',
      from: { path: '^src/componentes/' },
      to: { path: '^src/App\\.tsx$' },
    },
    {
      name: 'nadie-importa-la-entrada',
      comment: 'Ningún módulo importa el punto de entrada de la interfaz.',
      severity: 'error',
      from: {},
      to: { path: '^src/main\\.tsx$' },
    },
    {
      name: 'entrada-solo-app',
      comment: 'El punto de entrada solo monta App. Los estilos no cuentan.',
      severity: 'error',
      from: { path: '^src/main\\.tsx$' },
      to: { path: '^src/(?!App\\.tsx$).*\\.tsx?$' },
    },
    {
      name: 'tests-fuera-de-produccion',
      comment: 'El código de producción no importa tests ni pruebas/.',
      severity: 'error',
      from: { path: '^src/', pathNot: '\\.test\\.tsx?$' },
      to: { path: ['\\.test\\.tsx?$', '^pruebas/'] },
    },
    {
      name: 'importaciones-resolubles',
      comment: 'Toda importación apunta a un archivo o paquete que existe.',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
  },
};
