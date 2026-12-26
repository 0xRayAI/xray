// xray#1519: help for house scripts must exit before configuration, reads, or actions.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = process.env.HOUSE_HELP_TEST_ROOT
  ? path.resolve(process.env.HOUSE_HELP_TEST_ROOT)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const scripts = [
  { name: 'load-wave-seed.mjs', values: ['--seed', '--out'], prefix: (s) => ['--out', path.join(s.cwd, 'cards.json'), '--apply'] },
  { name: 'remind-local.mjs', values: ['--out', '--seat', '--due'], prefix: (s) => ['--out', path.join(s.cwd, 'station.md')] },
  { name: 'push_activity.sh', values: [], prefix: () => [] },
  { name: 'arch1-tui-harness.sh', values: ['--log'], prefix: (s) => ['--log', path.join(s.cwd, 'custom.log')] },
  { name: 'record-board-replay.mjs', values: ['--from', '--to', '--secs', '--theme', '--out', '--url'], prefix: (s) => ['--from', '2026-11-16T03:00', '--out', path.join(s.cwd, 'replay')] },
  { name: 'inbox-watch-station.sh', values: [], prefix: () => [] },
];

let base;
before(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'house-help-1519-')); });
after(() => { if (base) fs.rmSync(base, { recursive: true, force: true }); });

function put(file, text, mode = 0o644) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode });
}

function sandbox() {
  const dir = fs.mkdtempSync(path.join(base, 'case-'));
  const box = path.join(dir, 'box');
  const repo = path.join(box, 'repo');
  const home = path.join(box, 'home');
  const cwd = path.join(box, 'cwd');
  const bin = path.join(dir, 'bin');
  const log = path.join(dir, 'events.log');
  for (const d of [repo, home, cwd, bin]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(log, '');

  const files = [
    ...scripts.map((s) => 'house/live/tools/' + s.name),
    'house/live/tools/replay-plan.mjs',
    'house/live/app/wave-schedule.mjs',
    'house/live/app/bifrost-waves.json',
  ];
  for (const f of files) {
    const dest = path.join(repo, f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(root, f), dest);
  }
  // Keep even the unfixed baseline inside the sandbox when no environment is set.
  const harness = path.join(repo, 'house/live/tools/arch1-tui-harness.sh');
  let harnessText = fs.readFileSync(harness, 'utf8');
  harnessText = harnessText
    .replace('WORK="${ARCH1_HARNESS_WORK:-/tmp/arch1-tui-harness}"', () => 'WORK="${ARCH1_HARNESS_WORK:-' + path.join(box, 'harness') + '}"')
    .replace('XRAY_REPO="${XRAY_REPO:-https://github.com/0xRayAI/xray.git}"', 'XRAY_REPO="${XRAY_REPO:-disabled://test}"');
  fs.writeFileSync(harness, harnessText);

  const state = 'pid=42\nstarted=2026-10-23T11:39:57-0500\nlast_ok=2026-10-23T12:01:00-0500\nlive_url=https://bifrost.0xray.dev\n';
  put(path.join(home, '.burst/inbox-watch.state'), state);
  put(path.join(cwd, '.xray/state/STATION.md'), 'Intent: hold\nNotes: present\n');
  put(path.join(cwd, 'activity.jsonl'), '{"event":"test"}\n');

  put(path.join(repo, 'node_modules/playwright/package.json'), JSON.stringify({ name: 'playwright', type: 'module', exports: './index.mjs' }));
  put(path.join(repo, 'node_modules/playwright/index.mjs'),
    "import fs from 'node:fs';\n" +
    "fs.appendFileSync(" + JSON.stringify(log) + ", 'playwright loaded\\n');\n" +
    "export const chromium = { async launch() { fs.appendFileSync(" + JSON.stringify(log) + ", 'browser launched\\n'); throw new Error('browser disabled in help test'); } };\n");

  // Every external shell command is recorded. Only local utilities needed
  // for normal sandboxed behavior are delegated to the real command.
  const allowed = new Set(['mkdir', 'dirname', 'python3', 'flock', 'ls', 'awk', 'wc', 'tail', 'head', 'mktemp', 'cat', 'grep', 'od', 'rm', 'date', 'tee', 'sed', 'tr']);
  const blocked = ['curl', 'git', 'node', 'npm', 'npx', 'sleep', 'env', 'timeout', 'uname', 'ffmpeg'];
  for (const name of [...allowed, ...blocked]) {
    let real = '';
    if (allowed.has(name)) {
      for (const d of ['/usr/bin', '/bin', '/usr/local/bin']) {
        if (fs.existsSync(path.join(d, name))) { real = path.join(d, name); break; }
      }
    }
    const quote = (v) => "'" + v.replaceAll("'", "'\\''") + "'";
    put(path.join(bin, name),
      '#!/bin/bash\n' +
      'printf "%s\\n" ' + quote('command ' + name) + ' >> ' + quote(log) + '\n' +
      (real ? 'exec ' + quote(real) + ' "$@"\n' : 'exit 97\n'), 0o755);
  }

  const guard = path.join(dir, 'guard.cjs');
  put(guard, [
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    "const { fileURLToPath } = require('node:url');",
    "const log = " + JSON.stringify(log) + ";",
    "const box = " + JSON.stringify(box) + ";",
    "const append = fs.appendFileSync;",
    "const record = (s) => append(log, s + '\\n');",
    "function norm(p) {",
    "  if (typeof p === 'number') return null;",
    "  if (p instanceof URL) return fileURLToPath(p);",
    "  return path.resolve(String(p));",
    "}",
    "function inside(p) { return p === box || p.startsWith(box + path.sep); }",
    "function check(op, p) {",
    "  const n = norm(p);",
    "  if (n === log) return;",
    "  record(op + ' ' + n);",
    "  if (n !== null && !inside(n)) throw new Error('write outside help-test sandbox blocked: ' + n);",
    "}",
    "for (const op of ['writeFileSync','appendFileSync','mkdirSync','rmSync','unlinkSync','rmdirSync','truncateSync','chmodSync','utimesSync','createWriteStream','renameSync','copyFileSync','symlinkSync']) {",
    "  const orig = fs[op];",
    "  fs[op] = function (...args) {",
    "    if (op === 'renameSync' || op === 'copyFileSync' || op === 'symlinkSync') {",
    "      if (op === 'renameSync') check(op, args[0]);",
    "      check(op, args[1]);",
    "    } else check(op, args[0]);",
    "    return orig.apply(this, args);",
    "  };",
    "}",
    "const open = fs.openSync;",
    "fs.openSync = function (p, flags, ...rest) {",
    "  if ((typeof flags === 'string' && /[wa+]/.test(flags)) || (typeof flags === 'number' && flags !== fs.constants.O_RDONLY)) check('openSync', p);",
    "  return open.call(this, p, flags, ...rest);",
    "};",
    "for (const op of ['readFileSync','existsSync','statSync']) {",
    "  const orig = fs[op];",
    "  fs[op] = function (p, ...rest) {",
    "    const n = norm(p);",
    "    if (n && !/\\.(?:mjs|cjs|js|ts)$/.test(n)) record('read ' + n);",
    "    return orig.call(this, p, ...rest);",
    "  };",
    "}",
    "function block(kind) { return function () { record(kind); throw new Error(kind + ' disabled in help test'); }; }",
    "globalThis.fetch = async () => block('network')();",
    "for (const name of ['node:http','node:https']) { const m = require(name); m.request = block('network'); m.get = block('network'); }",
    "require('node:net').Socket.prototype.connect = block('network');",
    "const cp = require('node:child_process');",
    "for (const op of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork']) cp[op] = block('child process');",
    "const keys = new Set(['LIVE_URL','BIFROST_SEED_APPLY','INGEST_SECRET','CHROME_PATH','HOME','PATH','TMPDIR']);",
    "process.env = new Proxy(process.env, {",
    "  get(t, k) { if (keys.has(k)) record('env ' + k); return Reflect.get(t, k); }",
    "});",
    "require('node:module').syncBuiltinESMExports();",
  ].join('\n'));

  return { dir, box, repo, home, cwd, bin, log, guard };
}

function snapshot(dir) {
  const out = {};
  function walk(current) {
    for (const name of fs.readdirSync(current).sort()) {
      const p = path.join(current, name);
      const st = fs.lstatSync(p);
      const rel = path.relative(dir, p);
      if (st.isSymbolicLink()) out[rel] = { link: fs.readlinkSync(p) };
      else if (st.isDirectory()) {
        out[rel] = { type: 'dir', mode: st.mode & 0o777 };
        walk(p);
      } else out[rel] = { mode: st.mode & 0o777, content: fs.readFileSync(p).toString('base64') };
    }
  }
  walk(dir);
  return out;
}

function configured(s) {
  return {
    PATH: s.bin,
    HOME: s.home,
    TMPDIR: s.cwd,
    LIVE_URL: 'http://127.0.0.1:9',
    INGEST_SECRET: 'test-only',
    LIVE_INGEST_SECRET: 'test-only',
    ACTIVITY_FILE: path.join(s.cwd, 'activity.jsonl'),
    PUSH_LOG: path.join(s.cwd, 'push.log'),
    ONCE: '1',
    DRY_RUN: '1',
    ARCH1_HARNESS_WORK: path.join(s.box, 'harness'),
    XRAY_REPO: 'disabled://test',
  };
}

function run(s, script, args, { empty = false, direct = false, trace = false, env = {} } = {}) {
  const file = path.join(s.repo, 'house/live/tools', script.name);
  const shell = script.name.endsWith('.sh');
  let cmd;
  let argv;
  if (shell) {
    if (direct) { cmd = file; argv = args; }
    else { cmd = '/bin/bash'; argv = [...(trace ? ['-x'] : []), file, ...args]; }
  } else {
    cmd = process.execPath;
    argv = ['--require', s.guard, file, ...args];
  }
  const environment = empty ? {} : { ...configured(s), ...env };
  if (direct) environment.PATH = s.bin + ':/usr/bin:/bin';
  return spawnSync(cmd, argv, {
    cwd: s.cwd,
    env: environment,
    encoding: 'utf8',
    timeout: 10000,
    killSignal: 'SIGKILL',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function events(s) {
  return fs.readFileSync(s.log, 'utf8').split('\n').filter(Boolean);
}

function assertHelp(s, script, r, beforeState) {
  const detail = script.name + '\n' + JSON.stringify({ status: r.status, signal: r.signal, stdout: r.stdout, stderr: r.stderr, error: r.error && r.error.message, events: events(s) });
  assert.equal(r.status, 0, detail);
  assert.match(r.stdout, /^usage: /im, detail);
  assert.ok(r.stdout.includes(script.name), detail);
  assert.equal(r.stderr, '', detail);
  assert.deepEqual(events(s), [], detail);
  assert.deepEqual(snapshot(s.box), beforeState, detail);
}

for (const script of scripts) {
  for (const flag of ['--help', '-h']) {
    test(script.name + ' ' + flag + ' prints usage with an empty environment and no mutations', () => {
      const s = sandbox();
      const beforeState = snapshot(s.box);
      assertHelp(s, script, run(s, script, [flag], { empty: true }), beforeState);
    });

    test(script.name + ' ' + flag + ' does nothing when configured to perform its action', () => {
      const s = sandbox();
      const beforeState = snapshot(s.box);
      assertHelp(s, script, run(s, script, [...script.prefix(s), flag]), beforeState);
    });
  }

  if (script.name.endsWith('.sh')) {
    test(script.name + ' direct executable help and trace read no configuration', () => {
      for (const flag of ['--help', '-h']) {
        const s = sandbox();
        const beforeState = snapshot(s.box);
        assertHelp(s, script, run(s, script, [flag], { direct: true }), beforeState);

        const t = sandbox();
        const initial = snapshot(t.box);
        const r = run(t, script, [flag], { empty: true, trace: true });
        assert.equal(r.status, 0, r.stdout + r.stderr);
        assert.match(r.stdout, /^usage: /im);
        const trace = r.stderr.split('\n').filter((line) => !line.startsWith('+ printf ')).join('\n');
        assert.doesNotMatch(trace, /(?:ACTIVITY_FILE|ACTIVITY_CURSOR|LIVE_URL|LIVE_INGEST_SECRET|XRAY_REPO|ARCH1_HARNESS_|INBOX_WATCH_|XRAY_MAIN|HOME=|umask|mkdir|python3|curl)/);
        assert.deepEqual(events(t), []);
        assert.deepEqual(snapshot(t.box), initial);
      }
    });
  }
}

test('load-wave-seed.mjs preserves -h as an option value', () => {
  const s = sandbox();
  const script = scripts[0];
  const r = run(s, script, ['--out', '-h']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /^usage: /im);
  assert.ok(fs.existsSync(path.join(s.cwd, '-h')));
  assert.ok(Array.isArray(JSON.parse(fs.readFileSync(path.join(s.cwd, '-h'), 'utf8')).cards));

  const t = sandbox();
  fs.copyFileSync(path.join(t.repo, 'house/live/app/bifrost-waves.json'), path.join(t.cwd, '-h'));
  const seed = run(t, script, ['--seed', '-h']);
  assert.equal(seed.status, 0, seed.stdout + seed.stderr);
  assert.doesNotMatch(seed.stdout, /^usage: /im);
  assert.ok(Array.isArray(JSON.parse(seed.stdout).cards));

  const u = sandbox();
  const initial = snapshot(u.box);
  assertHelp(u, script, run(u, script, ['--out', '-h', '--help']), initial);
});

test('remind-local.mjs preserves -h as an option value', () => {
  const script = scripts[1];
  const s = sandbox();
  const r = run(s, script, ['--out', '-h', '--seat', '-h', '--due', '-h', '--board', 'down']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, '');
  const text = fs.readFileSync(path.join(s.cwd, '-h'), 'utf8');
  assert.match(text, /^Seat: -h$/m);
  assert.match(text, /^- -h$/m);
  assert.match(text, /The board server is unreachable/);

  const t = sandbox();
  const initial = snapshot(t.box);
  assertHelp(t, script, run(t, script, ['--out', path.join(t.cwd, 'station.md'), '--due', '-h', '-h']), initial);
  // --board consumes only the literal value "down".
  assertHelp(t, script, run(t, script, ['--out', path.join(t.cwd, 'station.md'), '--board', '-h']), initial);
});

test('arch1-tui-harness.sh preserves -h as a log path and keeps --list', () => {
  const script = scripts[3];
  const s = sandbox();
  const r = run(s, script, ['--log', '-h']);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /^usage: /im);
  assert.match(fs.readFileSync(path.join(s.cwd, '-h'), 'utf8'), /refusing checkout/);

  const t = sandbox();
  const list = run(t, script, ['--list']);
  assert.equal(list.status, 0, list.stderr);
  assert.match(list.stdout, /^runtime\|harness\|args$/m);

  const u = sandbox();
  const initial = snapshot(u.box);
  assertHelp(u, script, run(u, script, ['--log', '-h', '--help']), initial);
});

test('record-board-replay.mjs preserves -h as an option value', () => {
  const script = scripts[4];
  for (const option of script.values) {
    const s = sandbox();
    const args = option === '--from' ? ['--from', '-h'] : ['--from', '2026-11-16T03:00', option, '-h'];
    if (option !== '--out') args.push('--out', path.join(s.cwd, 'replay'));
    const r = run(s, script, args);
    const detail = option + ': ' + r.stdout + r.stderr;
    assert.notEqual(r.status, 0, detail);
    assert.doesNotMatch(r.stdout, /^usage: /im, detail);
    if (option === '--out') assert.ok(fs.existsSync(path.join(s.cwd, '-h')), detail);
    if (option === '--url') assert.match(r.stderr, /ERR_INVALID_URL/, detail);

    const t = sandbox();
    const initial = snapshot(t.box);
    assertHelp(t, script, run(t, script, [...args, '--help']), initial);
  }
});

test('record-board-replay.mjs help works without Playwright installed', () => {
  const s = sandbox();
  fs.rmSync(path.join(s.repo, 'node_modules'), { recursive: true, force: true });
  const initial = snapshot(s.box);
  assertHelp(s, scripts[4], run(s, scripts[4], ['--help'], { empty: true }), initial);
});

test('environment-only shell scripts preserve normal execution without help flags', () => {
  const s = sandbox();
  const push = run(s, scripts[2], []);
  assert.equal(push.status, 0, push.stdout + push.stderr);
  assert.equal(push.stdout, '{"event":"test"}\n');

  const inbox = run(s, scripts[5], []);
  assert.equal(inbox.status, 0, inbox.stdout + inbox.stderr);
  assert.match(fs.readFileSync(path.join(s.cwd, '.xray/state/STATION.md'), 'utf8'), /^Watcher: pid 42 /m);
});
