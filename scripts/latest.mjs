// Signs the finished files of a release and writes latest.json, the list that Check for Updates reads. Runs on the one computer that has the key.
// node scripts/latest.mjs <folder with the release files>; the key is in TAURI_SIGNING_PRIVATE_KEY_PATH, its password in TAURI_SIGNING_PRIVATE_KEY_PASSWORD
import { execFileSync } from 'node:child_process'; import { existsSync, readFileSync, writeFileSync } from 'node:fs'; import { join } from 'node:path';
const dir = process.argv[2]; if (!dir) throw new Error('which folder?'); const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
// the Mac file is the signed and notarised Muestro.app in a tar.gz
const FILES = { 'darwin-aarch64': 'Muestro-mac.app.tar.gz', 'darwin-x86_64': 'Muestro-mac.app.tar.gz', 'windows-x86_64': 'Muestro-windows.exe', 'windows-aarch64': 'Muestro-windows-arm64.exe', 'linux-x86_64': 'Muestro-linux.AppImage', 'linux-aarch64': 'Muestro-linux-arm64.AppImage' };
const lost = [...new Set(Object.values(FILES))].filter(f => !existsSync(join(dir, f))); if (lost.length) throw new Error(`missing: ${lost.join(', ')}`);   // one gap and nobody can update
// tar on a Mac adds hidden ._ files unless it is told not to, and the updater stops at them
if (execFileSync('tar', ['-tzf', join(dir, FILES['darwin-aarch64'])], { encoding: 'utf8', maxBuffer: 1e8 }).split('\n').some(n => /(^|\/)\._/.test(n))) throw new Error('the Mac file holds ._ entries: pack it with COPYFILE_DISABLE=1 tar --no-xattrs --no-mac-metadata');
const sign = f => { execFileSync('npx', ['tauri', 'signer', 'sign', join(dir, f)], { stdio: ['ignore', 'ignore', 'inherit'] }); return readFileSync(join(dir, `${f}.sig`), 'utf8').trim(); };
const signed = Object.fromEntries([...new Set(Object.values(FILES))].map(f => [f, sign(f)]));
writeFileSync(join(dir, 'latest.json'), JSON.stringify({ version, pub_date: new Date().toISOString(), platforms: Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, { url: `https://github.com/nuance-dev/muestro/releases/download/v${version}/${f}`, signature: signed[f] }])) }, null, 1) + '\n');
console.log(`latest.json: ${version}, ${Object.keys(FILES).length} systems`);
