'use strict';
// xray#1515: help must never mint or publish keys, and must work without configuration.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
let dir;
let packedRoot;
let fakeBin;

function which(name) {
  for (const d of (process.env.PATH || '').split(path.delimiter)) {
    const p = path.join(d, name);
    try {
      fs.accessSync(p, fs.constants.X_OK);
      if (fs.statSync(p).isFile()) return path.resolve(p);
    } catch {
      /* try the next directory */
    }
  }
  throw new Error(name + ' not found');
}

const copies = [
  ['grok-bot/bin/grok-bot.js', 'grok-bot/bin/grok-bot.js'],
  ['grok-bot/lib/kit-tools.cjs', 'grok-bot/lib/kit-tools.cjs'],
  ['grok-bot/lib/bifrost-cli.cjs', 'grok-bot/lib/bifrost-cli.cjs'],
  ['grok-bot/lib/pulsar-game.mjs', 'grok-bot/lib/pulsar-game.mjs'],
  ['grok-bot/lib/next-wave.mjs', 'grok-bot/lib/next-wave.mjs'],
  ['grok-bot/lib/near-agent.cjs', 'grok-bot/lib/near-agent.cjs'],
  ['grok-bot/lib/near-1click.cjs', 'grok-bot/lib/near-1click.cjs'],
  ['house/live/tools/exit-gate.mjs', 'grok-bot/lib/exit-gate.mjs'],
  ['house/live/tools/packet-body.mjs', 'grok-bot/lib/packet-body.mjs'],
  ['house/live/feed/seat_keys.sh', 'grok-bot/lib/seat_keys.sh'],
  ['house/live/tools/bifrost-init', 'grok-bot/lib/bifrost-init.py'],
];

const direct = {
  'exit-gate': ['node', 'house/live/tools/exit-gate.mjs'],
  'seat-keys': ['bash', 'house/live/feed/seat_keys.sh'],
  bifrost: ['python3', 'house/live/tools/bifrost-init'],
};

function copyKit(dest) {
  for (const [from, to] of copies) {
    const target = path.join(dest, to);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(root, from), target);
  }
}

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-tools-help-1515-'));
  packedRoot = path.join(dir, 'installed');
  copyKit(packedRoot);
  fakeBin = path.join(dir, 'fake-bin');
  fs.mkdirSync(fakeBin);
  // Never allow a test to reach a real Railway CLI.
  fs.writeFileSync(path.join(fakeBin, 'railway'),
    '#!/bin/sh\nprintf "railway called\\n" >> "$RAILWAY_TEST_LOG"\nexit 0\n', { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'no-network.cjs'), [
    "const fs = require('node:fs');",
    "function block() {",
    "  if (process.env.NETWORK_TEST_LOG) fs.appendFileSync(process.env.NETWORK_TEST_LOG, 'network called\\n');",
    "  throw new Error('network disabled in help test');",
    "}",
    "globalThis.fetch = async () => block();",
    "for (const name of ['node:http', 'node:https']) {",
    "  const mod = require(name);",
    "  mod.request = block;",
    "  mod.get = block;",
    "}",
    "require('node:net').Socket.prototype.connect = block;",
    "require('node:module').syncBuiltinESMExports();",
  ].join('\n'));
});

after(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

function sandbox() {
  const base = fs.mkdtempSync(path.join(dir, 'case-'));
  const home = path.join(base, 'home');
  const deploy = path.join(base, 'deploy');
  fs.mkdirSync(home);
  fs.mkdirSync(deploy);
  return { base, home, deploy, keys: path.join(base, 'keys'), railway: path.join(base, 'railway.log') };
}

function snapshot(base) {
  const out = {};
  function walk(current) {
    for (const name of fs.readdirSync(current).sort()) {
      const p = path.join(current, name);
      const st = fs.lstatSync(p);
      const rel = path.relative(base, p);
      if (st.isDirectory()) {
        out[rel] = { mode: st.mode & 0o777, type: 'dir' };
        walk(p);
      } else {
        out[rel] = { mode: st.mode & 0o777, content: fs.readFileSync(p).toString('base64') };
      }
    }
  }
  walk(base);
  return out;
}

function configured(s) {
  return {
    PATH: fakeBin + path.delimiter + process.env.PATH,
    HOME: s.home,
    TMPDIR: s.home,
    SEAT_KEYS_DIR: s.keys,
    SEAT_KEYS_SEATS: 'alpha',
    LIVE_RAILWAY_SERVICE: 'test-service',
    MESH_APP_DEPLOY_DIR: s.deploy,
    RAILWAY_TEST_LOG: s.railway,
    NETWORK_TEST_LOG: path.join(s.base, 'network.log'),
    BIFROST_FEED: path.join(s.home, 'collector'),
    PYTHONDONTWRITEBYTECODE: '1',
  };
}

function run(entry, tool, args, s, env) {
  let command = process.execPath;
  let argv;
  if (entry === 'direct') {
    const [runtime, file] = direct[tool];
    command = runtime === 'node' ? process.execPath : which(runtime);
    argv = [path.join(root, file), ...args];
  } else {
    const base = entry === 'packed' ? packedRoot : root;
    argv = [path.join(base, 'grok-bot/bin/grok-bot.js'), tool, ...args];
  }
  if (command === process.execPath) argv.unshift('--require', path.join(dir, 'no-network.cjs'));
  const r = spawnSync(command, argv, {
    encoding: 'utf8', env, cwd: s.home, timeout: 10000, input: '',
  });
  assert.ifError(r.error);
  return r;
}


// An empty environment would send an unfixed seat-keys to its default key
// directory. Redirect only that default in an isolated copy for this case.
function runEmptySeatKeys(entry, args, s) {
  const isolated = fs.mkdtempSync(path.join(dir, 'empty-kit-'));
  copyKit(isolated);
  const source = fs.readFileSync(path.join(root, 'house/live/feed/seat_keys.sh'), 'utf8');
  const original = 'DIR=${SEAT_KEYS_DIR:-/srv/live/run/secrets/seat-keys}';
  assert.ok(source.includes(original), 'seat-keys default directory must be redirected before an empty-env test');
  const safe = source.replace(original, () => 'DIR=${SEAT_KEYS_DIR:-' + s.keys + '}');
  fs.writeFileSync(path.join(isolated, 'grok-bot/lib/seat_keys.sh'), safe);
  let command;
  let argv;
  if (entry === 'direct') {
    command = which('bash');
    argv = [path.join(isolated, 'grok-bot/lib/seat_keys.sh'), ...args];
  } else {
    if (entry === 'checkout') {
      fs.mkdirSync(path.join(isolated, 'house/live/feed'), { recursive: true });
      fs.writeFileSync(path.join(isolated, 'house/live/feed/seat_keys.sh'), safe);
    }
    command = process.execPath;
    argv = [path.join(isolated, 'grok-bot/bin/grok-bot.js'), 'seat-keys', ...args];
  }
  const r = spawnSync(command, argv, { encoding: 'utf8', env: {}, cwd: s.home, timeout: 10000, input: '' });
  assert.ifError(r.error);
  return r;
}

function assertHelp(r, tool, label) {
  assert.equal(r.status, 0, label + '\nstdout: ' + r.stdout + '\nstderr: ' + r.stderr);
  assert.match(r.stdout, /usage:/i, label);
  assert.ok(r.stdout.includes(tool), label + '\n' + r.stdout);
  assert.equal(r.stderr, '', label);
}

const cases = {
  'exit-gate': [['notes.md'], ['--git'], ['--exo']],
  'seat-keys': [['mint'], ['publish']],
  bifrost: [['init']],
  'near-agent': [['guide'], ['status'], ['terms'], ['quote'], ['read'], ['create'], ['submit'], ['grant'], ['deposit'], ['fund']],
  range: [['left-01-right'], ['--seat', 'forge']],
  'near-1click': [['init']],
};

function entries(tool) {
  return direct[tool] ? ['checkout', 'packed', 'direct'] : ['checkout', 'packed'];
}

for (const entry of ['checkout', 'packed', 'direct']) {
  for (const action of ['mint', 'publish']) {
    test(entry + ': seat-keys ' + action + ' help creates no keys and publishes nothing', () => {
      for (const flag of ['--help', '-h']) {
        for (const args of [[action, flag], [flag, action]]) {
          const s = sandbox();
          const beforeState = snapshot(s.base);
          const r = run(entry, 'seat-keys', args, s, configured(s));
          assert.equal(fs.existsSync(s.keys), false, 'help created a key directory');
          assert.deepEqual(snapshot(s.base), beforeState);
          assertHelp(r, 'seat-keys', args.join(' '));
          assert.match(r.stdout, new RegExp('seat-keys ' + action));
        }
      }
    });

    test(entry + ': seat-keys ' + action + ' help preserves existing keys and permissions', () => {
      const s = sandbox();
      fs.mkdirSync(s.keys, { mode: 0o755 });
      fs.chmodSync(s.keys, 0o755);
      fs.writeFileSync(path.join(s.keys, 'alpha.key'), 'test-only-key\n', { mode: 0o600 });
      const env = { ...configured(s), SEAT_KEYS_SEATS: 'alpha beta' };
      const beforeState = snapshot(s.base);
      for (const args of [[action, '--help'], [action, '-h'], ['--help'], ['-h'], [action, 'unknown', '--help']]) {
        const r = run(entry, 'seat-keys', args, s, env);
        assert.deepEqual(snapshot(s.base), beforeState);
        assertHelp(r, 'seat-keys', args.join(' '));
        assert.equal(r.stdout.includes('test-only-key'), false);
      }
      const r = run(entry, 'seat-keys', [action, '--help'], s, {
        ...env, SEAT_KEYS_SEATS: '', SEATS_JSON: path.join(s.base, 'missing.json'),
      });
      assertHelp(r, 'seat-keys', 'invalid seat configuration');
      assert.deepEqual(snapshot(s.base), beforeState);
    });
  }

  test(entry + ': seat-keys rejects unexpected arguments without changing anything', () => {
    const s = sandbox();
    const beforeState = snapshot(s.base);
    for (const args of [['mint', '--dry-run'], ['publish', '--dry-run'], ['mint', 'extra']]) {
      const r = run(entry, 'seat-keys', args, s, configured(s));
      assert.deepEqual(snapshot(s.base), beforeState);
      assert.equal(r.status, 2, args.join(' '));
      assert.equal(r.stdout, '');
      assert.match(r.stderr, /usage:/);
    }
  });

  test(entry + ': seat-keys still mints and publishes without help', () => {
    const s = sandbox();
    const env = configured(s);
    const mint = run(entry, 'seat-keys', ['mint'], s, env);
    assert.equal(mint.status, 0, mint.stderr);
    assert.deepEqual(fs.readdirSync(s.keys), ['alpha.key']);
    assert.equal(fs.existsSync(s.railway), false);
    const publish = run(entry, 'seat-keys', ['publish'], s, env);
    assert.equal(publish.status, 0, publish.stderr);
    assert.equal(fs.readFileSync(s.railway, 'utf8'), 'railway called\n');
  });
}

for (const [tool, subcommands] of Object.entries(cases)) {
  for (const entry of entries(tool)) {
    test(entry + ': ' + tool + ' leading and trailing help works with an empty environment', () => {
      const forms = [];
      for (const flag of ['--help', '-h']) {
        forms.push([flag]);
        if (!(entry === 'direct' && tool === 'bifrost')) {
          for (const sub of subcommands) forms.push([...sub, flag], [flag, ...sub]);
        }
      }
      for (const args of forms) {
        const s = sandbox();
        const beforeState = snapshot(s.base);
        const r = tool === 'seat-keys'
          ? runEmptySeatKeys(entry, args, s)
          : run(entry, tool, args, s, {});
        assertHelp(r, tool, tool + ' ' + args.join(' '));
        assert.deepEqual(snapshot(s.base), beforeState, tool + ' ' + args.join(' '));
      }
    });

    test(entry + ': ' + tool + ' help has no side effects when configured', () => {
      const s = sandbox();
      const env = configured(s);
      const beforeState = snapshot(s.base);
      for (const sub of subcommands) {
        const prefix = entry === 'direct' && tool === 'bifrost' ? [] : sub;
        for (const flag of ['--help', '-h']) {
          const args = [...prefix, flag];
          const r = run(entry, tool, args, s, env);
          assertHelp(r, tool, tool + ' ' + args.join(' '));
          assert.deepEqual(snapshot(s.base), beforeState);
        }
      }
    });
  }
}

test('bifrost, near-agent, and near-1click print help for the requested subcommand', () => {
  const s = sandbox();
  for (const [tool, sub, expected] of [
    ['bifrost', 'init', 'bifrost init'],
    ['near-agent', 'fund', 'near-agent fund'],
    ['near-1click', 'init', 'near-1click init'],
  ]) {
    const r = run('checkout', tool, [sub, '--help'], s, {});
    assertHelp(r, tool, sub);
    assert.ok(r.stdout.includes(expected), r.stdout);
  }
  const fund = run('checkout', 'near-agent', ['fund', '-h'], s, {});
  assert.equal(fund.stdout.includes('near-agent create'), false);
});

test('-h supplied as an option value is not a help request', () => {
  {
    const s = sandbox();
    const r = run('checkout', 'near-1click', ['init', '--ledger', '-h'], s, {});
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, 'ledger created\n');
    assert.equal(fs.existsSync(path.join(s.home, '-h')), true);
  }
  {
    const s = sandbox();
    const out = path.join(s.home, 'guide.md');
    const r = run('checkout', 'near-agent', ['guide', '--owner', 'example.near', '--name', '-h', '--out', out], s, configured(s));
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^Guide:/);
    assert.equal(fs.existsSync(out), true);
    const help = run('checkout', 'near-agent', ['guide', '--owner', 'example.near', '--out', '-h', '--help'], s, {});
    assertHelp(help, 'near-agent', 'help after an option value');
    assert.equal(fs.existsSync(path.join(s.home, '-h')), false);
  }
  {
    const s = sandbox();
    const r = run('checkout', 'range', ['--seat', '-h'], s, {});
    assert.equal(r.status, 2);
    assert.equal(r.stdout, 'The house override is missing.\n');
    const help = run('checkout', 'range', ['--seat', '-h', '--help'], s, {});
    assertHelp(help, 'range', 'range help after seat value');
  }
  for (const entry of ['checkout', 'packed', 'direct']) {
    const s = sandbox();
    const prefix = entry === 'direct' ? [] : ['init'];
    const r = run(entry, 'bifrost', [...prefix, '--seats', '-h', '--yes', '--no-resolve'], s, configured(s));
    assert.notEqual(r.status, 0);
    assert.doesNotMatch(r.stdout, /usage:/i);
    assert.equal(fs.existsSync(path.join(s.home, 'collector')), false);
    const help = run(entry, 'bifrost', [...prefix, '--seats', '-h', '--help'], s, {});
    assertHelp(help, 'bifrost', 'bifrost help after seats value');
  }
});

test('help prevents writes to NEAR ledgers and Bifrost routing', () => {
  const s = sandbox();
  const ledger = path.join(s.home, 'ledger.json');
  for (const flag of ['--help', '-h']) {
    assertHelp(run('checkout', 'near-1click', ['init', '--ledger', ledger, flag], s, {}), 'near-1click', flag);
    assertHelp(run('checkout', 'bifrost', ['init', '--seats', 'forge', '--yes', flag], s, configured(s)), 'bifrost', flag);
    assertHelp(run('checkout', 'near-agent', ['guide', '--owner', 'example.near', '--out', ledger, flag], s, {}), 'near-agent', flag);
  }
  assert.deepEqual(fs.readdirSync(s.home), []);
});

test('invalid invocations still fail on stderr', () => {
  const s = sandbox();
  const env = configured(s);
  for (const tool of ['exit-gate', 'seat-keys', 'bifrost', 'near-agent', 'near-1click']) {
    const r = run('checkout', tool, [], s, env);
    assert.equal(r.status, 2, tool + ': ' + r.stdout + r.stderr);
    assert.equal(r.stdout, '', tool);
    assert.ok(r.stderr.length > 0, tool);
  }
  const range = run('checkout', 'range', [], s, env);
  assert.equal(range.status, 1);
  assert.equal(range.stdout, 'The range is cold.\n');
  assert.deepEqual(fs.readdirSync(s.home), []);
});
