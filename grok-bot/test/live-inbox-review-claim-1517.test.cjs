'use strict';
// xray#1517: atomic live-inbox --claim-review / --release-review so a routine wake and the
// main-chat turn cannot both review the same (pr, sha). Zero network, temp HOME cursor dir.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const tool = process.env.LIVE_INBOX_TOOL || path.join(root, 'house/live/tools/live-inbox');
const PR = '0xRayAI/xray#1517';
const SHA = 'abc1234def';
const KEY = '0xrayai/xray#1517|abc1234def';

function sandbox() {
  const home = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'review-claim-1517-'));
  const cursors = path.join(home, '.burst', 'cursors');
  // No LIVE_URL, no SEAT_KEYS_DIR, no seat key: claim and release are local cursor-folder modes.
  const env = { PATH: process.env.PATH, HOME: home, TMPDIR: home, LIVE_CURSOR_ROOT: home };
  return { home, cursors, env };
}

function run(box, args, extra = {}) {
  const env = { ...box.env, ...extra };
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
  const r = spawnSync('python3', [tool, ...args], { encoding: 'utf8', env, cwd: box.home, timeout: 15000 });
  assert.ifError(r.error);
  return r;
}

function runAsync(box, args) {
  return new Promise((resolve, reject) => {
    const child = spawn('python3', [tool, ...args], { env: box.env, cwd: box.home });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

function json(r) {
  return JSON.parse(r.stdout.trim());
}

function claimsFile(box, seat = 'critic') {
  return path.join(box.cursors, seat + '.review-claims.json');
}

const claim = (sha = SHA, pr = PR) => ['critic', '--claim-review', '--pr', pr, '--sha', sha];
const release = (sha = SHA, pr = PR) => ['critic', '--release-review', '--pr', pr, '--sha', sha];

test('1. first --claim-review exits 0; second on the same (pr, sha) exits 1 already_reviewing', () => {
  const box = sandbox();
  const first = run(box, claim());
  assert.equal(first.status, 0, first.stdout + first.stderr);
  const a = json(first);
  assert.equal(a.ok, true);
  assert.equal(a.claimed, true);
  assert.equal(a.key, KEY);
  assert.ok(a.expires_at > Date.now() / 1000 + 800, 'default TTL is about 900 s');
  assert.ok(a.expires_at <= Date.now() / 1000 + 901);
  const stored = JSON.parse(fs.readFileSync(claimsFile(box), 'utf8'));
  assert.equal(typeof stored[KEY].pid, 'number');
  assert.ok(fs.existsSync(path.join(box.cursors, 'critic.review-claims.lock')));

  // Case-insensitive pr and sha map to the same canonical key.
  const second = run(box, claim(SHA.toUpperCase(), '0xrayai/XRAY#1517'));
  assert.equal(second.status, 1, second.stdout + second.stderr);
  const b = json(second);
  assert.equal(b.ok, false);
  assert.equal(b.claimed, false);
  assert.equal(b.reason, 'already_reviewing');
  assert.equal(b.key, KEY);
  assert.equal(b.expires_at, a.expires_at);
  assert.equal(typeof b.at, 'number');
});

test('2. two processes racing on the same (pr, sha): exactly one exits 0 and one exits 1', async () => {
  for (let round = 0; round < 5; round++) {
    const box = sandbox();
    const results = await Promise.all([runAsync(box, claim()), runAsync(box, claim())]);
    const codes = results.map((r) => r.status).sort();
    assert.deepEqual(codes, [0, 1], JSON.stringify(results));
    const loser = results.find((r) => r.status === 1);
    assert.equal(json(loser).reason, 'already_reviewing');
    const stored = JSON.parse(fs.readFileSync(claimsFile(box), 'utf8'));
    assert.deepEqual(Object.keys(stored), [KEY]);
  }
});

test('3. a new sha on the same PR is claimed on its own', () => {
  const box = sandbox();
  assert.equal(run(box, claim()).status, 0);
  const next = run(box, claim('fff9999aaa'));
  assert.equal(next.status, 0, next.stdout + next.stderr);
  assert.equal(json(next).key, '0xrayai/xray#1517|fff9999aaa');
  assert.equal(run(box, claim()).status, 1);
});

test('4. an expired claim is pruned and the head can be claimed again', async () => {
  const box = sandbox();
  const first = run(box, [...claim(), '--ttl', '0.4']);
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.equal(run(box, claim()).status, 1);
  await new Promise((r) => setTimeout(r, 600));
  const again = run(box, claim());
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.equal(json(again).claimed, true);

  const envBox = sandbox();
  assert.equal(run(envBox, [...claim(), ], { LIVE_INBOX_REVIEW_TTL_S: '0.3' }).status, 0);
  assert.equal(run(envBox, claim()).status, 1);
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(run(envBox, claim()).status, 0);

  // A stale record written straight to the file is pruned too.
  const stale = sandbox();
  fs.mkdirSync(stale.cursors, { recursive: true });
  fs.writeFileSync(claimsFile(stale), JSON.stringify({ [KEY]: { at: 1, expires_at: 2, pid: 1 } }));
  assert.equal(run(stale, claim()).status, 0);
});

test('4b. invalid or non-positive TTL is rejected cleanly', () => {
  for (const bad of ['0', '-5', 'abc', 'inf', 'nan']) {
    const box = sandbox();
    const r = run(box, [...claim(), '--ttl', bad]);
    assert.equal(r.status, 2, bad + ': ' + r.stdout + r.stderr);
    assert.match(r.stderr, /--ttl must be a positive number of seconds/);
    assert.equal(r.stdout, '');
    assert.equal(fs.existsSync(claimsFile(box)), false);
  }
  const box = sandbox();
  const r = run(box, claim(), { LIVE_INBOX_REVIEW_TTL_S: '-1' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /LIVE_INBOX_REVIEW_TTL_S must be a positive number of seconds/);
});

test('5. --remember clears the active claim and later claims exit 1 already_reviewed; --release-review frees an aborted claim', () => {
  const box = sandbox();
  const keys = path.join(box.home, 'keys');
  fs.mkdirSync(keys);
  fs.writeFileSync(path.join(keys, 'critic.key'), 'test-only\n');
  const board = { LIVE_URL: 'http://127.0.0.1:9', SEAT_KEYS_DIR: keys, LIVE_INBOX_TIMEOUT: '2' };

  assert.equal(run(box, claim()).status, 0);
  const remembered = run(box, ['critic', '--remember', '--pr', PR, '--sha', SHA, '--kind', 'ready'], board);
  assert.equal(remembered.status, 0, remembered.stdout + remembered.stderr);
  const cursor = fs.readFileSync(path.join(box.cursors, 'critic.txt'), 'utf8');
  assert.match(cursor, /0xrayai\/xray#1517\|abc1234def\|ready/);
  const stored = JSON.parse(fs.readFileSync(claimsFile(box), 'utf8'));
  assert.equal(stored[KEY], undefined, 'remember drops the reviewing claim');

  const after = run(box, claim());
  assert.equal(after.status, 1, after.stdout + after.stderr);
  assert.equal(json(after).reason, 'already_reviewed');

  // A critic_fail remember on another head also blocks that head only.
  const other = sandbox();
  fs.mkdirSync(path.join(other.home, 'keys'));
  fs.writeFileSync(path.join(other.home, 'keys', 'critic.key'), 'test-only\n');
  const otherBoard = { LIVE_URL: 'http://127.0.0.1:9', SEAT_KEYS_DIR: path.join(other.home, 'keys'), LIVE_INBOX_TIMEOUT: '2' };
  assert.equal(run(other, ['critic', '--remember', '--pr', PR, '--sha', SHA, '--kind', 'critic_fail'], otherBoard).status, 0);
  assert.equal(json(run(other, claim())).reason, 'already_reviewed');
  assert.equal(run(other, claim('fff9999aaa')).status, 0);

  // Release frees an aborted claim, is idempotent, and exits 0.
  const aborted = sandbox();
  assert.equal(run(aborted, claim()).status, 0);
  const rel = run(aborted, release());
  assert.equal(rel.status, 0, rel.stdout + rel.stderr);
  assert.deepEqual(json(rel), { ok: true, released: true, key: KEY });
  const rel2 = run(aborted, release());
  assert.equal(rel2.status, 0);
  assert.deepEqual(json(rel2), { ok: true, released: false, key: KEY });
  const reclaim = run(aborted, claim());
  assert.equal(reclaim.status, 0, reclaim.stdout + reclaim.stderr);
});

test('6. --help exits 0 and lists --claim-review and --release-review without board env', () => {
  const box = sandbox();
  for (const args of [['--help'], ['critic', '--help'], ['-h']]) {
    const r = run(box, args);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /--claim-review --pr <owner\/repo#n> --sha <head> \[--ttl <seconds>\]/);
    assert.match(r.stdout, /--release-review --pr <owner\/repo#n> --sha <head>/);
  }
});

test('claim and release reject a bad pr or sha, and other modes still need board env', () => {
  const box = sandbox();
  for (const args of [claim('xyz'), claim(SHA, 'not-a-pr'), ['critic', '--claim-review', '--pr', PR]]) {
    const r = run(box, args);
    assert.notEqual(r.status, 0, args.join(' '));
    assert.equal(fs.existsSync(claimsFile(box)), false);
  }
  const plain = run(box, ['critic']);
  assert.equal(plain.status, 2);
  assert.match(plain.stderr, /missing env LIVE_URL, SEAT_KEYS_DIR/);
});
