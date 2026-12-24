#!/usr/bin/env node
// dist-boot-check.mjs: Overlay 4 (Build & Bundle) headless boot check for a compiled web bundle (#1466).
// Node 18+. No dependencies of its own; Playwright is imported dynamically only for a real browser boot.
//
//   node dist-boot-check.mjs [--dist dist] [--root-selector '#root'] [--min-root-len 1]
//                            [--settle-ms 1200] [--timeout-ms 15000]
//                            [--playwright <module>] [--executable-path <chrome>]
//
// Serves <dist>/ over a local static server (unknown paths fall back to index.html, /api and /mcp
// answer {}), opens it in headless Chromium, and fails (exit 1) when:
//   - <dist>/index.html is missing (run the production build first),
//   - the page fails to load or Playwright cannot start,
//   - any uncaught pageerror fires during boot,
//   - the root element is missing or its rendered HTML is shorter than --min-root-len.
// --playwright points at an alternate Playwright module (tests inject a stub so no browser is needed).
// Prints DIST_BOOT_CHECK: PASS (exit 0) or DIST_BOOT_CHECK: FAIL (exit 1).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { emitBoardBeat } from './emit-board-beat.mjs';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
const distDir = path.resolve(opt('--dist', 'dist'));
const rootSelector = opt('--root-selector', '#root');
// Critic note on #1472: a malformed --min-root-len must not become NaN (or a negative bound) and
// silently skip the empty-root check. Only a non-negative integer is accepted; otherwise exit 2.
const minRootLenIdx = argv.indexOf('--min-root-len');
const minRootLenRaw = minRootLenIdx >= 0 ? argv[minRootLenIdx + 1] : '1';
if (minRootLenRaw === undefined || !/^\d+$/.test(minRootLenRaw.trim()) || !Number.isSafeInteger(Number(minRootLenRaw))) {
  process.stderr.write('DIST_BOOT_CHECK: usage error: --min-root-len must be a non-negative integer, got ' + JSON.stringify(minRootLenRaw ?? null) + '\n');
  process.exit(2);
}
const minRootLen = Number(minRootLenRaw);
const settleMs = Number(opt('--settle-ms', '1200'));
const timeoutMs = Number(opt('--timeout-ms', '15000'));
const playwrightModule = opt('--playwright', 'playwright');
const executablePath = opt('--executable-path', process.env.DIST_BOOT_CHROMIUM ?? undefined);

const failures = [];
const fail = (msg) => { failures.push(msg); };
const finish = async (summary) => {
  const lines = ['DIST_BOOT_CHECK: ' + (failures.length ? 'FAIL' : 'PASS') + (summary ? ' ' + summary : '')];
  for (const f of failures) lines.push('  FAIL: ' + f);
  process.stdout.write(lines.join('\n') + '\n');
  await emitBoardBeat({ gate: 'dist-boot', status: failures.length ? 'fail' : 'pass' }).catch(() => {});
  process.exit(failures.length ? 1 : 0);
};

if (!fs.existsSync(path.join(distDir, 'index.html')) || !fs.statSync(path.join(distDir, 'index.html')).isFile()) {
  fail(path.join(path.basename(distDir), 'index.html') + ' missing - run the production build first');
  await finish('dist=' + distDir);
}

const MIME = {
  '.html': 'text/html', '.js': 'application/javascript', '.mjs': 'application/javascript',
  '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon', '.json': 'application/json', '.wasm': 'application/wasm',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.map': 'application/json',
};

const server = http.createServer((req, res) => {
  let urlPath;
  try { urlPath = decodeURIComponent((req.url || '/').split('?')[0]); } catch { urlPath = '/'; }
  if (urlPath.startsWith('/api') || urlPath.startsWith('/mcp')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
    return;
  }
  let f = path.resolve(distDir, '.' + (urlPath === '/' ? '/index.html' : urlPath));
  if (!f.startsWith(distDir + path.sep) && f !== distDir) f = path.join(distDir, 'index.html');
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(distDir, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

async function loadChromium() {
  const spec = playwrightModule === 'playwright' || playwrightModule.startsWith('@')
    ? playwrightModule
    : pathToFileURL(path.resolve(playwrightModule)).href;
  try {
    const mod = await import(spec);
    return mod.chromium ?? mod.default?.chromium;
  } catch (err) {
    // Fall back to @playwright/test, which re-exports playwright.
    if (playwrightModule === 'playwright') {
      try { const mod = await import('@playwright/test'); return mod.chromium ?? mod.default?.chromium; } catch { /* reported below */ }
    }
    fail('cannot load Playwright (' + playwrightModule + '): ' + String(err?.message ?? err).split('\n')[0]);
    return null;
  }
}

server.listen(0, '127.0.0.1', async () => {
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const chromium = await loadChromium();
  if (!chromium) { server.close(); await finish(); return; }
  let browser;
  let summary = '';
  try {
    browser = await chromium.launch(executablePath ? { executablePath } : {});
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(String(err?.message ?? err)));
    await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    if (settleMs > 0) await page.waitForTimeout(settleMs);
    const observed = await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      return { found: !!el, len: el ? (el.innerHTML || '').trim().length : 0 };
    }, rootSelector);
    // Accept the drop-in shape (a bare innerHTML length) as well as { found, len }.
    const root = typeof observed === 'number' ? { found: true, len: observed } : (observed ?? { found: false, len: 0 });
    summary = JSON.stringify({ rootSelector, rootFound: root.found, rootLen: root.len, minRootLen, pageErrors });
    if (pageErrors.length > 0) fail(pageErrors.length + ' uncaught pageerror(s) during boot: ' + pageErrors.join(' | '));
    if (!root.found) fail('root element ' + rootSelector + ' not found after boot');
    else if (root.len < minRootLen) fail('root element ' + rootSelector + ' is empty or too small (rootLen=' + root.len + ', min ' + minRootLen + ')');
  } catch (err) {
    fail('boot failed: ' + String(err?.message ?? err).split('\n')[0]);
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.close();
  }
  await finish(summary);
});
