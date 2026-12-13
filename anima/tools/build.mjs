// node tools/build.mjs                 → dist/       (the whole experience)
// node tools/build.mjs --realm <id>    → dist-<id>/  (screenshot build of one realm, isolated from the others)
// add --dev for an unminified build with inline source maps
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const dev = argv.includes('--dev');
const ri = argv.indexOf('--realm');
const realm = ri >= 0 ? argv[ri + 1] : null;
const dist = path.join(root, realm ? `dist-${realm}` : 'dist');
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
let entry = path.join(root, 'src/main.js');
if (realm) {
  if (!fs.existsSync(path.join(root, 'src/realms', realm, 'index.js'))) { console.error('no realm ' + realm); process.exit(1); }
  fs.mkdirSync(path.join(root, '.build'), { recursive: true });
  entry = path.join(root, '.build', `entry-${realm}.js`);
  fs.writeFileSync(entry, `import { runShot, failShot } from '../src/shot.js';\nimport R from '../src/realms/${realm}/index.js';\nrunShot({ ${JSON.stringify(realm)}: R }, new URLSearchParams(location.search)).catch(failShot);\n`);
}
const t0 = Date.now();
// the craft: the vessel builder's module once it exists, a stand-in until then
const vesselPlugin = { name: 'vessel', setup(b) {
  b.onResolve({ filter: /^anima:vessel$/ }, () => ({ path: fs.existsSync(path.join(root, 'src/vessel/index.js')) ? path.join(root, 'src/vessel/index.js') : path.join(root, 'src/flight/standin.js') }));
} };
await esbuild.build({ plugins: [vesselPlugin],
  entryPoints: [entry], bundle: true, format: 'iife', target: 'es2020',
  minify: !dev, sourcemap: dev ? 'inline' : false, legalComments: 'none',
  outfile: path.join(dist, 'app.js'), loader: { '.glsl': 'text' }, logLevel: 'warning',
});
const fonts = path.join(root, '..', 'empyrean', 'src', 'fonts');
const b64 = (f) => fs.readFileSync(path.join(fonts, f)).toString('base64');
const fontCss = `@font-face{font-family:'Cinzel';src:url(data:font/woff2;base64,${b64('cinzel.woff2')}) format('woff2');font-weight:400 700;font-display:block}
@font-face{font-family:'Cormorant';font-style:italic;src:url(data:font/woff2;base64,${b64('cormorant-italic.woff2')}) format('woff2');font-weight:400 600;font-display:block}`;
let html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src/style.css'), 'utf8');
const ui = !realm && fs.existsSync(path.join(root, 'src/ui.html')) ? fs.readFileSync(path.join(root, 'src/ui.html'), 'utf8') : '';
html = html.replace('/*FONTS*/', () => fontCss).replace('/*CSS*/', () => css).replace('<!--UI-->', () => ui);
fs.writeFileSync(path.join(dist, 'index.html'), html);
if (!realm && fs.existsSync(path.join(root, 'assets'))) fs.cpSync(path.join(root, 'assets'), path.join(dist, 'assets'), { recursive: true, filter: (s) => !/take_b|\.wav$/.test(s) });
const kb = (f) => (fs.statSync(path.join(dist, f)).size / 1024).toFixed(0);
console.log(`built ${path.basename(dist)} in ${Date.now() - t0} ms · app.js ${kb('app.js')} KB`);
