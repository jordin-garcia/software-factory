import { defineConfig } from 'vite';

// El servidor, en un solo módulo que Cloudflare ejecuta tal cual, sin módulos de Node.
export default defineConfig({
  publicDir: false,
  ssr: { target: 'webworker', noExternal: true },
  build: {
    ssr: 'src/servidor/worker.ts',
    outDir: 'dist/servidor',
    rolldownOptions: { output: { entryFileNames: 'index.js', codeSplitting: false } },
  },
  plugins: [{
    name: 'sin-importaciones',
    // Vite solo avisa si queda una importación por resolver, y el Worker fallaría al publicarlo.
    generateBundle(_, archivos) {
      const importa = Object.values(archivos).flatMap(a => (a.type === 'chunk' ? [...a.imports, ...a.dynamicImports] : []));
      if (importa.length > 0) this.error(`El servidor no puede importar ${importa.join(', ')}: Cloudflare no lo tiene.`);
    },
  }],
});
