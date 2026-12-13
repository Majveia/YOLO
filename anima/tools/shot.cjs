// Deterministic screenshots of one realm's presets in headless Chromium (SwiftShader).
// node tools/shot.cjs <realm> [presets=all|a,b] [--w 1280] [--h 720] [--tag r1] [--out qa/shots] [--scale 1] [--msaa 4]
const { chromium } = require('/opt/node-tools/node_modules/playwright');
const path = require('path');
const fs = require('fs');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const realm = args[0];
const which = args[1] && !args[1].startsWith('--') ? args[1] : 'all';
const w = +opt('w', 1280), h = +opt('h', 720), tag = opt('tag', 'shot');
const outDir = path.resolve(__dirname, '..', opt('out', 'qa/shots'), realm);
fs.mkdirSync(outDir, { recursive: true });
(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  let errors = 0;
  page.on('console', (m) => { const t = m.text(); if (!/GPU stall|GL Driver|Automatic fallback/.test(t)) console.log('console:', t.slice(0, 2000)); if (m.type() === 'error') errors++; });
  page.on('pageerror', (e) => { errors++; console.log('pageerror:', e.message.slice(0, 3000)); });
  const distDir = opt('dist', fs.existsSync(path.resolve(__dirname, '..', 'dist-' + realm)) ? 'dist-' + realm : 'dist');
  const url = 'file://' + path.resolve(__dirname, '..', distDir, 'index.html') + `?shot=${realm}&w=${w}&h=${h}&scale=${opt('scale', 1)}&msaa=${opt('msaa', 4)}`;
  await page.goto(url);
  await page.waitForFunction(() => window.__ready || window.__failed, null, { timeout: 180000 });
  const failed = await page.evaluate(() => window.__failed);
  if (failed) { console.log('FAILED:', failed); await browser.close(); process.exit(1); }
  const names = which === 'all' ? await page.evaluate(() => window.__presets()) : which.split(',');
  for (const n of names) {
    try {
      const r = await page.evaluate((n) => window.__shot(n), n);
      const file = path.join(outDir, `${tag}_${n}.png`);
      await page.screenshot({ path: file });
      console.log(`${n}: ${r.ms} ms → ${path.relative(process.cwd(), file)}`);
    } catch (e) { errors++; console.log('ERR', n, e.message.slice(0, 2000)); }
  }
  await browser.close();
  if (errors) { console.log(`${errors} error(s)`); process.exitCode = 2; }
})();
