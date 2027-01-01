import { createReadStream, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path/posix';
import { defineConfig, type Plugin } from 'vite';
import { checkApart } from './scripts/apart.mjs';

/** While developing: a new view or family is seen without a restart, and samples are served as plain bytes whatever they are called. */
const dev: Plugin = {
  name: 'muestro-dev', apply: 'serve',
  configureServer(s) {
    const fresh = (f: string) => { if (!/\/src\/(views\/[^/]+|formats\/[^/]+\/(meta|open))\.ts$/.test(f)) return; const g = s.environments.client.moduleGraph; for (const m of ['src/app.ts', 'src/core/registry.ts', 'src/core/worker.ts']) g.getModulesByFile(`${s.config.root}/${m}`)?.forEach(x => g.invalidateModule(x)); };
    s.watcher.on('add', fresh).on('unlink', fresh);
    s.middlewares.use((q, r, next) => { const p = decodeURIComponent((q.url ?? '').split('?')[0]); if (!/^\/samples(-big)?\//.test(p) || p.includes('..')) return next(); const f = s.config.root + p; if (!existsSync(f) || !statSync(f).isFile()) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'application/octet-stream'); createReadStream(f).pipe(r); });
  },
};
/** The workers are built in one piece with the page, not each on its own: what they share is in the build once. */
const together: Plugin = {
  name: 'muestro-together', apply: 'build', enforce: 'pre',
  transform(code, id) {
    if (id === '\0vite/preload-helper.js') return { code: code.replaceAll('window.', 'self.'), map: null };   // a worker has no window
    if (!/\/src\/[^?]+\.ts$/.test(id) || !code.includes('new Worker(')) return;
    return { code: code.replace(/(?<=new Worker\()new URL\('([^']+)', import\.meta\.url\)/g, (_, to: string) => `import.meta.ROLLUP_FILE_URL_${this.emitFile({ type: 'chunk', id: join(dirname(id), to) })}`), map: null };
  },
  // One script starts the page and the rest of it is only fetched early, so that the name of that script is the name of the build.
  transformIndexHtml: { order: 'post', handler: html => { const all = html.match(/^.*<script type="module"[^>]* src="[^"]*"><\/script>\n/gm) ?? []; for (const x of all.slice(0, -1)) html = html.replace(x, x.replace('script type="module"', 'link rel="modulepreload"').replace('src=', 'href=').replace('</script>', '')); return html; } },
  // A worker has no document, so nothing it can reach may be part of the page itself.
  generateBundle(_, out) {
    checkApart(Object.values(out).filter(c => c.type === 'asset'), (reason: string) => this.error(reason));
    const chunks = Object.values(out).filter(c => c.type === 'chunk'), seen = new Set(chunks.filter(c => /\/src\/[^?]*worker\.ts$/.test(c.facadeModuleId ?? '')).map(c => c.fileName)); if (seen.size < 2) this.error('A worker is missing from the build');
    for (const f of seen) { const c = out[f]; if (c?.type !== 'chunk') continue; for (const i of [...c.imports, ...c.dynamicImports]) seen.add(i); const page = c.moduleIds.find(m => /\/src\/(app|shell)\.ts$/.test(m)); if (page) this.error(`A worker reaches ${page} through ${f}`); }
  },
};
export default defineConfig({ base: './', clearScreen: false, plugins: [dev, together], server: { hmr: false, watch: { ignored: ['**/samples/**', '**/samples-big/**', '**/.shots/**', '**/src-tauri/**', '**/dist/**'] }, fs: { strict: false } }, worker: { format: 'es' }, build: { target: 'es2022', modulePreload: { polyfill: false, resolveDependencies: (_, deps, { hostId, hostType }) => hostType === 'html' || /(^|\/)(index|app)-/.test(hostId) ? deps : [] }, chunkSizeWarningLimit: 4000, rolldownOptions: { output: { codeSplitting: { includeDependenciesRecursively: false, groups: [{ name: 'registry', test: /\/src\/formats\/[^/]+\/meta\.ts$|\/src\/core\/registry\.ts$/ }] } } } }, optimizeDeps: { entries: ['index.html'] } });
