'use strict';
// xray#1509: help is available without board configuration; real commands still fail closed.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
let dir;
let packedBin;

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-inbox-help-1509-'));
  const kit = path.join(dir, 'installed', 'grok-bot');
  fs.mkdirSync(path.join(kit, 'bin'), { recursive: true });
  fs.mkdirSync(path.join(kit, 'lib'), { recursive: true });
  fs.copyFileSync(path.join(root, 'grok-bot/bin/grok-bot.js'), path.join(kit, 'bin/grok-bot.js'));
  fs.copyFileSync(path.join(root, 'grok-bot/lib/kit-tools.cjs'), path.join(kit, 'lib/kit-tools.cjs'));
  fs.copyFileSync(path.join(root, 'house/live/tools/live-inbox'), path.join(kit, 'lib/live-inbox.py'));
  packedBin = path.join(kit, 'bin/grok-bot.js');
});

after(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

function run(entry, args, extra = {}) {
  const home = fs.mkdtempSync(path.join(dir, 'home-'));
  const env = { PATH: process.env.PATH, HOME: home, TMPDIR: home, LIVE_CURSOR_ROOT: home, ...extra };
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete env[key];
  }
  let command = process.execPath;
  let argv;
  if (entry === 'direct') {
    command = 'python3';
    argv = [path.join(root, 'house/live/tools/live-inbox'), ...args];
  } else {
    const bin = entry === 'packed' ? packedBin : path.join(root, 'grok-bot/bin/grok-bot.js');
    argv = [bin, ...args];
  }
  const result = spawnSync(command, argv, { encoding: 'utf8', env, cwd: home, timeout: 10000 });
  assert.ifError(result.error);
  return { ...result, files: fs.readdirSync(home) };
}

const helpForms = [
  ['--help'],
  ['-h'],
  ['forge', '--help'],
  ['forge', '-h'],
];

for (const entry of ['checkout', 'packed', 'direct']) {
  const prefix = entry === 'direct' ? [] : ['live-inbox'];

  for (const form of helpForms) {
    test(`${entry}: live-inbox ${form.join(' ')} prints usage without board env`, () => {
      const r = run(entry, [...prefix, ...form]);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /^usage: live-inbox <seat>/);
      assert.equal(r.stderr, '');
      assert.deepEqual(r.files, []);
    });
  }

  test(`${entry}: help also works when board env is configured`, () => {
    for (const form of helpForms) {
      const r = run(entry, [...prefix, ...form], {
        LIVE_URL: 'http://127.0.0.1:9',
        SEAT_KEYS_DIR: path.join(dir, 'no-keys'),
      });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /^usage: live-inbox <seat>/);
      assert.equal(r.stderr, '');
    }
  });

  test(`${entry}: real commands fail closed when board env is missing`, () => {
    const commands = [
      ['forge'],
      ['forge', '--peek'],
      ['forge', '--ack', 'all', '--handled'],
      ['forge', '--turn', 'start'],
      ['--migrate-cursors'],
      [],
    ];
    for (const command of commands) {
      const r = run(entry, [...prefix, ...command]);
      assert.equal(r.status, 2, command.join(' '));
      assert.equal(r.stdout, '');
      assert.match(r.stderr, /missing env LIVE_URL, SEAT_KEYS_DIR/);
      assert.deepEqual(r.files, []);
    }
    const partial = [
      [{ LIVE_URL: 'http://127.0.0.1:9' }, 'SEAT_KEYS_DIR'],
      [{ SEAT_KEYS_DIR: path.join(dir, 'no-keys') }, 'LIVE_URL'],
      [{ LIVE_URL: '', SEAT_KEYS_DIR: '' }, 'LIVE_URL, SEAT_KEYS_DIR'],
    ];
    for (const [env, missing] of partial) {
      const r = run(entry, [...prefix, 'forge'], env);
      assert.equal(r.status, 2);
      assert.equal(r.stdout, '');
      assert.ok(r.stderr.includes(`missing env ${missing} `), r.stderr);
    }
  });

  test(`${entry}: -h supplied as an option value is not a help request`, () => {
    const r = run(entry, [...prefix, 'forge', '--prompt', '--note', '-h']);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /missing env LIVE_URL, SEAT_KEYS_DIR/);
  });

  test(`${entry}: invalid arguments still print usage to stderr`, () => {
    const r = run(entry, [...prefix, 'forge', '--unknown'], {
      LIVE_URL: 'http://127.0.0.1:9',
      SEAT_KEYS_DIR: path.join(dir, 'no-keys'),
    });
    assert.equal(r.status, 1);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /^usage: live-inbox <seat>/);
  });
}
