// Adds an npm package, one at a time, and only if its licence lets us ship under MIT. `node scripts/add.mjs name[@version]`
import { execFileSync } from 'node:child_process';
const p = process.argv[2]; if (!p) process.exit(console.log('which package?') ?? 1);
const lic = execFileSync('npm', ['view', p, 'license', '--json'], { encoding: 'utf8' }).trim(); const l = JSON.stringify(lic);
if (!/MIT|ISC|BSD|Apache|Unlicense|CC0|Zlib|MPL|0BSD|BlueOak|WTFPL|Public|LGPL/i.test(l) || /(^|[^L])A?GPL/i.test(l.replace(/LGPL/g, '')) && !/ OR /i.test(l)) { console.log(`refused: licence is ${lic || 'unknown'}. Write the reader yourself or find another package.`); process.exit(1); }
execFileSync('flock', ['/tmp/muestro-npm.lock', 'npm', 'install', '--no-audit', '--no-fund', '--silent', p], { stdio: 'inherit' }); console.log(`added ${p} (${lic})`);
