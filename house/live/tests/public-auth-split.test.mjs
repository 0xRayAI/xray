// #1483: PUBLIC=1 opens read-only views only. Every write needs its own credential (seat key, ingest secret,
// signature) or a real signed mesh_session; PUBLIC never stands in for a session on a write.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const APP = process.env.MESH_APP_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app');
const H = (k) => crypto.createHash('sha256').update(k).digest('hex');
const FKEY = 'forge-' + crypto.randomBytes(8).toString('hex');
const INGEST = crypto.randomBytes(32).toString('hex');
const PASSWORD = 'pw-' + crypto.randomBytes(6).toString('hex');
const kids = [], dirs = [];
after(async () => {
  await Promise.all(kids.map(k => new Promise(r => {
    if (k.exitCode != null || k.signalCode != null) return r();
    k.once('exit', r);
    k.kill('SIGTERM');
  })));
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

async function boot(extra) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mesh-1483-')); dirs.push(data);
  const env = {
    PORT: '0', PATH: process.env.PATH, COLLECTOR: 'off', SERVER_ROUTING: 'off',
    SESSION_SECRET: crypto.randomBytes(32).toString('hex'), INGEST_SECRET: INGEST, MESH_DATA_DIR: data,
    SEAT_KEYS: JSON.stringify({ forge: H(FKEY) }), ...extra,
  };
  const p = spawn(process.execPath, [path.join(APP, 'server.mjs')], { env, stdio: ['ignore', 'pipe', 'pipe'] }); kids.push(p);
  let logs = ''; p.stdout.on('data', d => logs += d); p.stderr.on('data', d => logs += d);
  for (let i = 0; i < 100 && !/listening on :\d+/.test(logs); i++) await new Promise(r => setTimeout(r, 100));
  const m = /listening on :(\d+)/.exec(logs);
  assert.ok(m, logs);
  return { base: 'http://127.0.0.1:' + m[1], logs: () => logs };
}

const post = (base, p, headers = {}, body = '{}') =>
  fetch(base + p, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', ...headers }, body });
const send = (base, method, p, headers = {}) =>
  fetch(base + p, { method, redirect: 'manual', headers: { 'content-type': 'application/json', ...headers }, body: '{}' });

// Every credentialed write route, called with no seat key, no ingest secret, no signature, no session cookie.
const MUTATIONS = [
  ['POST', '/cursor/webhook'],
  ['POST', '/fleet-mode'],
  ['POST', '/ingest'],
  ['POST', '/ingest/delta'],
  ['POST', '/activity'],
  ['POST', '/activity/ingest'],
  ['POST', '/emit'],
  ['POST', '/inbox'],
  ['POST', '/ingest/source'],
  ['POST', '/defect'],
  ['POST', '/clock'],
  ['POST', '/inbox/forge/ack'],
  ['POST', '/cards/start-after'],
  ['POST', '/cards/seed'],
  ['POST', '/inbox/builder'],
];
// Write methods that land on a read-only view path (history, page, feed) or an unknown path: the drag/write surface.
const VIEW_WRITES = [
  ['POST', '/history'], ['PUT', '/history'], ['PATCH', '/history'], ['DELETE', '/history'],
  ['POST', '/history/cards'], ['POST', '/'], ['PUT', '/'], ['DELETE', '/live-events.json'],
  ['POST', '/cards/move'], ['POST', '/kanban/drag'], ['PATCH', '/cards/drag'],
];
const PUBLIC_READS = ['/history', '/history/cards', '/history/transitions', '/history/export?date=2026-12-25', '/', '/live-events.json', '/routing', '/cards', '/wake-stats', '/favicon.ico', '/fleet-mode', '/healthz'];

test('#1483 PUBLIC=1, no session and no key: every mutation is refused with 401/403', async () => {
  const s = await boot({ LIVE_PUBLIC: '1' });
  const bad = [];
  for (const [m, p] of [...MUTATIONS, ...VIEW_WRITES]) {
    const r = await send(s.base, m, p);
    if (r.status !== 401 && r.status !== 403) bad.push(m + ' ' + p + ' -> ' + r.status);
  }
  assert.deepEqual(bad, [], 'mutations accepted or not refused with 401/403 under PUBLIC=1');
});

test('#1483 PUBLIC=1: read-only public views still answer 200 without a session', async () => {
  const s = await boot({ LIVE_PUBLIC: '1' });
  for (const p of PUBLIC_READS) {
    const r = await fetch(s.base + p);
    assert.ok(r.status === 200 || (p === '/favicon.ico' && r.status === 204), p + ' -> ' + r.status);
  }
});

test('#1483 PUBLIC=1: a forged or garbage mesh_session cookie does not authorize a view write', async () => {
  const s = await boot({ LIVE_PUBLIC: '1' });
  for (const c of ['mesh_session=1.forged', 'mesh_session=' + (Date.now() + 60000) + '.forged', 'mesh_session=abc']) {
    const r = await send(s.base, 'POST', '/kanban/drag', { cookie: c });
    assert.equal(r.status, 401, c);
  }
});

test('#1483 PUBLIC=1: seat key and ingest secret writes still succeed as before', async () => {
  const s = await boot({ LIVE_PUBLIC: '1' });
  const act = await post(s.base, '/activity', { authorization: 'Bearer ' + FKEY },
    JSON.stringify({ t_ct: new Date().toISOString(), kind: 'turn', action: 'start', seat: 'forge' }));
  assert.equal(act.status, 202, await act.text());
  const ing = await post(s.base, '/ingest', { authorization: 'Bearer ' + INGEST },
    JSON.stringify({ title: 't', event_count: 0, generated_at: new Date().toISOString(), events: [], board: { updated_ct: 'x', cards: [] } }));
  assert.equal(ing.status, 200, await ing.text());
  const fm = await post(s.base, '/fleet-mode', { 'x-live-ingest': INGEST }, JSON.stringify({ mode: 'full' }));
  assert.equal(fm.status, 200, await fm.text());
});

test('#1483 gated mode: history and views need a session; a logged-in session reads history and passes the write guard', async () => {
  const s = await boot({ LIVE_PUBLIC: '0', MESH_PASSWORD: PASSWORD });
  for (const p of ['/history', '/history/cards', '/history/transitions', '/', '/live-events.json', '/routing']) {
    assert.equal((await fetch(s.base + p)).status, 401, p);
  }
  const login = await fetch(s.base + '/login', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'password=' + encodeURIComponent(PASSWORD) });
  assert.equal(login.status, 303);
  const cookie = String(login.headers.get('set-cookie')).split(';')[0];
  assert.match(cookie, /^mesh_session=/);
  for (const p of ['/history', '/history/cards', '/history/transitions', '/', '/live-events.json', '/routing']) {
    assert.equal((await fetch(s.base + p, { headers: { cookie } })).status, 200, p);
  }
  // A real session is not refused by the write guard; the path simply has no write handler (405).
  assert.equal((await send(s.base, 'POST', '/history', { cookie })).status, 405);
  assert.equal((await send(s.base, 'POST', '/history')).status, 401);
});

test('#1483 source: requireAuthenticatedSession never short-circuits on PUBLIC; reads use canReadPublic', () => {
  const src = fs.readFileSync(path.join(APP, 'server.mjs'), 'utf8');
  assert.doesNotMatch(src, /function validSession\b/);
  const body = (name) => {
    const i = src.indexOf('function ' + name + '(req)');
    assert.ok(i >= 0, name + ' missing');
    return src.slice(i, src.indexOf('\n}', i));
  };
  assert.doesNotMatch(body('requireAuthenticatedSession'), /PUBLIC/);
  assert.doesNotMatch(body('sessionCookieValid'), /PUBLIC/);
  assert.match(body('canReadPublic'), /if \(PUBLIC\) return true;/);
  const hist = src.indexOf("p === '/history/export') && m === 'GET'");
  assert.match(src.slice(hist, hist + 200), /if \(!canReadPublic\(req\)\)/);
});
