// Muestro inside VS Code. The viewer is the browser version, packed into the extension and served to VS Code's own frame from this computer only:
// on 127.0.0.1, under a secret name made at every start, and it hands out nothing but its own parts, the file that was opened and what lies beside it.
const vscode = require('vscode'), http = require('node:http'), fs = require('node:fs'), path = require('node:path'), { randomBytes, timingSafeEqual } = require('node:crypto');
const TYPE = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm', json: 'application/json', png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2' };
let ready;
/** Starts when the first file is opened, once. */
function serve(ctx) {
  const root = path.join(ctx.extensionPath, 'web'), key = randomBytes(24).toString('hex'), open = new Map(), ours = k => k.length === key.length && timingSafeEqual(Buffer.from(k), Buffer.from(key));
  const server = http.createServer(async (q, r) => {
    const no = () => { r.statusCode = 404; r.end(); }; r.setHeader('x-content-type-options', 'nosniff'); r.setHeader('referrer-policy', 'no-referrer'); r.setHeader('cache-control', 'no-store');
    try {
      if (q.method !== 'GET' || q.headers.host !== `127.0.0.1:${server.address().port}`) return no();   // another name for this address is a page playing tricks
      const [k, ...p] = q.url.split('?')[0].slice(1).split('/').map(decodeURIComponent); if (!ours(k)) return no();
      if (p[0] === 'file') {
        const u = open.get(p[1]), name = p[2]; if (!u || p.length !== 3 || !name || /[\\/\0]|^\.\.?$/.test(name)) return no();
        r.setHeader('content-type', 'application/octet-stream'); return r.end(await vscode.workspace.fs.readFile(name === path.posix.basename(u.path) ? u : vscode.Uri.joinPath(u, '..', name)));
      }
      const f = path.join(root, ...(p[0] ? p : ['index.html'])); if (!f.startsWith(root + path.sep) || p[0] === 'sw.js') return no();
      r.setHeader('content-type', TYPE[path.extname(f).slice(1)] ?? 'application/octet-stream'); fs.createReadStream(f).on('error', no).pipe(r);
    } catch { no(); }
  });
  ctx.subscriptions.push({ dispose: () => server.close() });
  return new Promise((ok, fail) => { server.on('error', fail); server.listen(0, '127.0.0.1', () => ok({ at: `http://127.0.0.1:${server.address().port}`, key, open })); });
}
exports.activate = ctx => {
  for (const kind of ['muestro.view', 'muestro.also']) ctx.subscriptions.push(vscode.window.registerCustomEditorProvider(kind, {
    openCustomDocument: uri => ({ uri, dispose() {} }),
    async resolveCustomEditor({ uri }, panel) {
      const { at, key, open } = await (ready ??= serve(ctx)), id = randomBytes(12).toString('hex'), name = encodeURIComponent(path.posix.basename(uri.path));
      open.set(id, uri); panel.webview.options = { enableScripts: true };
      const show = () => { panel.webview.html = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${at}; style-src 'unsafe-inline'"><style>html,body,iframe{margin:0;padding:0;border:0;width:100%;height:100vh;display:block;background:transparent}</style><iframe src="${at}/${key}/?look&t=${Date.now()}&open=${encodeURIComponent(`/${key}/file/${id}/${name}`)}" allow="fullscreen; clipboard-write"></iframe>`; }; show();
      // a file that a build writes again is shown again
      const watch = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.joinPath(uri, '..'), path.posix.basename(uri.path).replace(/[[\]{}*?]/g, '[$&]'))); let soon; const again = () => { clearTimeout(soon); soon = setTimeout(show, 400); }; watch.onDidChange(again); watch.onDidCreate(again);
      panel.onDidDispose(() => { clearTimeout(soon); watch.dispose(); open.delete(id); });
    },
  }, { supportsMultipleEditorsPerDocument: true, webviewOptions: { retainContextWhenHidden: true } }));
  ctx.subscriptions.push(vscode.commands.registerCommand('muestro.open', async u => { const uri = u ?? vscode.window.tabGroups.activeTabGroup.activeTab?.input?.uri ?? (await vscode.window.showOpenDialog({ canSelectMany: false }))?.[0]; if (uri) await vscode.commands.executeCommand('vscode.openWith', uri, 'muestro.view'); }));
};
