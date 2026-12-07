'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const agent = require('./near-agent.cjs');

function io() {
  const out = [];
  const err = [];
  return {
    stdout: { write: (chunk) => out.push(chunk) },
    stderr: { write: (chunk) => err.push(chunk) },
    out: () => out.join(''),
    err: () => err.join(''),
  };
}

test('status never prints the partner key', async () => {
  const streams = io();
  const previous = process.env.NEAR_AGENT_API_KEY;
  process.env.NEAR_AGENT_API_KEY = 'secret-partner-key';
  try {
    const code = await agent.runNearAgentCli(['status'], streams);
    assert.equal(code, 0);
    assert.equal(streams.out().includes('secret-partner-key'), false);
    assert.match(streams.out(), /Partner key: set/);
  } finally {
    if (previous === undefined) delete process.env.NEAR_AGENT_API_KEY;
    else process.env.NEAR_AGENT_API_KEY = previous;
  }
});

test('terms name the owner wallet and the foundry limit', async () => {
  const streams = io();
  const code = await agent.runNearAgentCli(['terms'], streams);
  assert.equal(code, 0);
  assert.match(streams.out(), /foundry account/);
  assert.match(streams.out(), /outlayer\.near/);
  assert.match(streams.out(), /1000000 base units/);
});

test('quote is dry and does not send a key', async () => {
  const streams = io();
  let seenAuth = false;
  const fetchImpl = async (url, options = {}) => {
    if (options.headers && options.headers['X-API-Key']) seenAuth = true;
    assert.match(String(url), /\/v1\/tokens$/);
    return {
      ok: true,
      async text() {
        return JSON.stringify([{ asset_id: agent.defaultPolicy().assets[0], usd_price: '1' }]);
      },
    };
  };
  const code = await agent.runNearAgentCli(['quote'], { ...streams, fetch: fetchImpl });
  assert.equal(code, 0);
  assert.equal(seenAuth, false);
  assert.match(streams.out(), /No swap is sent/);
  assert.match(streams.out(), /1000000 base units/);
});

test('create refuses without the spend gate and does not call the API', async () => {
  const streams = io();
  let called = false;
  const previous = process.env.NEAR_SPEND_GO;
  delete process.env.NEAR_SPEND_GO;
  const code = await agent.runNearAgentCli(['create', '--owner', 'foundry.near'], {
    ...streams,
    apiFactory: async () => {
      called = true;
      return {};
    },
  });
  if (previous === undefined) delete process.env.NEAR_SPEND_GO;
  else process.env.NEAR_SPEND_GO = previous;
  assert.equal(code, 2);
  assert.equal(called, false);
  assert.match(streams.out(), /Network: mainnet/);
  assert.match(streams.out(), /Owner wallet: near foundry\.near/);
  assert.match(streams.err(), /NEAR_SPEND_GO=1/);
});

test('errors redact the partner key', async () => {
  const streams = io();
  const previous = process.env.NEAR_AGENT_API_KEY;
  process.env.NEAR_AGENT_API_KEY = 'secret-partner-key';
  const fetchImpl = async () => ({
    ok: false,
    async text() { return 'secret-partner-key leaked'; },
  });
  const code = await agent.runNearAgentCli(['quote'], { ...streams, fetch: fetchImpl });
  if (previous === undefined) delete process.env.NEAR_AGENT_API_KEY;
  else process.env.NEAR_AGENT_API_KEY = previous;
  assert.equal(code, 1);
  assert.equal(streams.err().includes('secret-partner-key'), false);
  assert.match(streams.err(), /\[partner-key\]/);
});

test('create saves the signable intent and does not print the key', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'near-agent-intent-'));
  const previousGrant = process.env.NEAR_AGENT_GRANT_FILE;
  const previousSpend = process.env.NEAR_SPEND_GO;
  const previousKey = process.env.NEAR_AGENT_API_KEY;
  process.env.NEAR_AGENT_GRANT_FILE = path.join(dir, 'grant');
  process.env.NEAR_SPEND_GO = '1';
  process.env.NEAR_AGENT_API_KEY = 'secret-partner-key';
  const streams = io();
  const payload = { message: 'sign this', nonce: 'abc' };
  try {
    const code = await agent.runNearAgentCli(['create', '--owner', '0xrayai.near', '--yes'], {
      ...streams,
      apiFactory: async () => ({
        async generateIntent() {
          return {
            correlation_id: 'intent_test',
            status: 'PENDING_SIGNATURE',
            expires_at: '2099-01-01T00:10:00Z',
            intent: { standard: 'nep366', payload },
            note: 'secret-partner-key',
          };
        },
      }),
    });
    assert.equal(code, 0);
    assert.equal(streams.out().includes('secret-partner-key'), false);
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'intent.json'), 'utf8'));
    assert.equal(saved.intent.standard, 'nep366');
    assert.deepEqual(saved.intent.payload, payload);
    assert.equal(saved.note, '[partner-key]');
    assert.equal(JSON.stringify(saved).includes('secret-partner-key'), false);
    assert.equal(fs.statSync(path.join(dir, 'intent.json')).mode & 0o777, 0o600);
    assert.match(streams.out(), /2099-01-01T00:10:00Z/);
    assert.match(streams.err(), /10 minutes/);
    assert.equal(streams.out().includes('ngt_'), false);
    assert.equal(fs.statSync(path.join(dir, 'grant')).mode & 0o777, 0o600);
  } finally {
    if (previousGrant === undefined) delete process.env.NEAR_AGENT_GRANT_FILE;
    else process.env.NEAR_AGENT_GRANT_FILE = previousGrant;
    if (previousSpend === undefined) delete process.env.NEAR_SPEND_GO;
    else process.env.NEAR_SPEND_GO = previousSpend;
    if (previousKey === undefined) delete process.env.NEAR_AGENT_API_KEY;
    else process.env.NEAR_AGENT_API_KEY = previousKey;
  }
});

test('quote reads the data array and the price field', async () => {
  const streams = io();
  const fetchImpl = async () => ({
    ok: true,
    async text() {
      return JSON.stringify({ data: [{ asset_id: agent.defaultPolicy().assets[0], price: '0.99' }] });
    },
  });
  const code = await agent.runNearAgentCli(['quote'], { ...streams, fetch: fetchImpl });
  assert.equal(code, 0);
  assert.match(streams.out(), /0\.99 USD/);
  assert.equal(streams.out().includes('No USDC price'), false);
});

test('guide writes the owner file and does not call the API', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'near-agent-guide-'));
  const file = path.join(dir, 'GUIDE.md');
  const previous = process.env.NEAR_AGENT_API_KEY;
  process.env.NEAR_AGENT_API_KEY = 'secret-partner-key';
  const streams = io();
  let called = false;
  try {
    const code = await agent.runNearAgentCli(
      ['guide', '--owner', 'foundry.near', '--out', file],
      {
        ...streams,
        apiFactory: async () => {
          called = true;
          return {};
        },
        fetch: async () => {
          called = true;
          return { ok: true, async text() { return '{}'; } };
        },
      },
    );
    assert.equal(code, 0);
    assert.equal(called, false);
    assert.match(streams.out(), /Guide: /);
    assert.equal(streams.out().includes('secret-partner-key'), false);
    const text = fs.readFileSync(file, 'utf8');
    assert.equal(text.includes('secret-partner-key'), false);
    assert.match(text, /Owner account: foundry\.near/);
    assert.match(text, /partners\.near-intents\.org/);
    assert.match(text, /store_wallet_policy/);
    assert.match(text, /outlayer\.near/);
    assert.match(text, /signed_delegate/);
    assert.match(text, /PENDING_SIGNATURE/);
    assert.match(text, /0\.1\.26/);
    assert.match(text, /mainnet account/);
    assert.match(text, /onboarding_expired/);
    assert.match(text, /near-agent submit/);
    assert.match(text, /read -rs NEAR_AGENT_API_KEY/);
    assert.equal(text.includes('bba09a999900d42cd0879b82709bb2401b59bf744d2d5cee7136abe6a275b438'), false);
    const skill = fs.readFileSync(path.join(__dirname, '../skills/near-agent-wallet/SKILL.md'), 'utf8');
    for (const phrase of ['partners.near-intents.org', 'store_wallet_policy', 'signed_delegate', '0.1.26', 'onboarding_expired', '--out', '10 minutes']) {
      assert.equal(skill.includes(phrase), true, phrase);
    }
    assert.equal(skill.includes('0xrayai.near'), false);
    assert.equal(skill.includes('9TGw6gVXfP4S4S63gSBcZ2g9mXAMirFfhpTkKang7Kb7'), false);
  } finally {
    if (previous === undefined) delete process.env.NEAR_AGENT_API_KEY;
    else process.env.NEAR_AGENT_API_KEY = previous;
  }
});

test('submit posts the nep366 delegate and does not send a hex signature', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'near-agent-submit-'));
  const intentFile = path.join(dir, 'intent.json');
  const payload = { receiverId: 'outlayer.near', actions: [{ type: 'FunctionCall', params: { methodName: 'store_wallet_policy', args: { version: 1 }, gas: '100', deposit: '1' } }] };
  fs.writeFileSync(intentFile, JSON.stringify({
    correlation_id: 'intent_test',
    type: 'agent_create',
    status: 'PENDING_SIGNATURE',
    expires_at: '2099-01-01T00:00:00Z',
    intent: { standard: 'nep366', payload },
  }));
  const previousSpend = process.env.NEAR_SPEND_GO;
  process.env.NEAR_SPEND_GO = '1';
  const streams = io();
  let body = null;
  try {
    const code = await agent.runNearAgentCli(['submit', '--intent', intentFile, '--yes'], {
      ...streams,
      signer() { return 'AAAA' + 'b'.repeat(40); },
      apiFactory: async () => ({
        async submitIntent(sent) { body = sent; return { status: 'PROCESSING' }; },
      }),
    });
    assert.equal(code, 0);
    assert.equal(body.correlation_id, 'intent_test');
    assert.equal(body.signed_data.standard, 'nep366');
    assert.deepEqual(body.signed_data.payload, payload);
    assert.equal(body.signed_data.signed_delegate, 'AAAA' + 'b'.repeat(40));
    assert.equal(body.signature, undefined);
    assert.match(streams.out(), /PROCESSING/);
  } finally {
    if (previousSpend === undefined) delete process.env.NEAR_SPEND_GO;
    else process.env.NEAR_SPEND_GO = previousSpend;
  }
});

test('submit refuses a failed intent before it calls the API', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'near-agent-submit-dead-'));
  const intentFile = path.join(dir, 'intent.json');
  fs.writeFileSync(intentFile, JSON.stringify({ status: 'FAILED', intent: { standard: 'nep366', payload: {} } }));
  const previousSpend = process.env.NEAR_SPEND_GO;
  process.env.NEAR_SPEND_GO = '1';
  const streams = io();
  let called = false;
  try {
    const code = await agent.runNearAgentCli(['submit', '--intent', intentFile, '--yes'], {
      ...streams,
      nearRunner() { called = true; return ''; },
      apiFactory: async () => { called = true; return {}; },
    });
    assert.equal(code, 2);
    assert.equal(called, false);
    assert.match(streams.err(), /FAILED/);
  } finally {
    if (previousSpend === undefined) delete process.env.NEAR_SPEND_GO;
    else process.env.NEAR_SPEND_GO = previousSpend;
  }
});

test('fund refuses a testnet sender and a missing gate', async () => {
  const streams = io();
  const missing = await agent.runNearAgentCli(['fund', '--from', '0xrayai.near', '--to', 'foundry.near', '--amount', '0.05'], streams);
  assert.equal(missing, 2);
  const previous = process.env.NEAR_SPEND_GO;
  process.env.NEAR_SPEND_GO = '1';
  const bad = io();
  let called = false;
  try {
    const code = await agent.runNearAgentCli(
      ['fund', '--from', 'foo.testnet', '--to', 'foundry.near', '--amount', '0.05', '--yes'],
      { ...bad, nearRunner() { called = true; return ''; } },
    );
    assert.equal(code, 2);
    assert.equal(called, false);
  } finally {
    if (previous === undefined) delete process.env.NEAR_SPEND_GO;
    else process.env.NEAR_SPEND_GO = previous;
  }
});

test('fund reports the transaction id from the runner', async () => {
  const previous = process.env.NEAR_SPEND_GO;
  process.env.NEAR_SPEND_GO = '1';
  const streams = io();
  let sent = null;
  try {
    const code = await agent.runNearAgentCli(
      ['fund', '--from', '0xrayai.near', '--to', 'foundry.near', '--amount', '0.05', '--yes'],
      {
        ...streams,
        nearRunner(args) {
          sent = args;
          return 'Transaction ID: abc123\n';
        },
      },
    );
    assert.equal(code, 0);
    assert.deepEqual(sent, { from: '0xrayai.near', to: 'foundry.near', amount: '0.05' });
    assert.match(streams.out(), /abc123/);
  } finally {
    if (previous === undefined) delete process.env.NEAR_SPEND_GO;
    else process.env.NEAR_SPEND_GO = previous;
  }
});

test('fund refuses an amount above the 0.05 NEAR cap', async () => {
  const previous = process.env.NEAR_SPEND_GO;
  process.env.NEAR_SPEND_GO = '1';
  const streams = io();
  let sent = null;
  try {
    const code = await agent.runNearAgentCli(
      ['fund', '--from', '0xrayai.near', '--to', 'foundry.near', '--amount', '5', '--yes'],
      { ...streams, nearRunner(args) { sent = args; return ''; } },
    );
    assert.equal(code, 2);
    assert.equal(sent, null);
    assert.match(streams.err(), /capped at 0.05 NEAR/);
  } finally {
    if (previous === undefined) delete process.env.NEAR_SPEND_GO;
    else process.env.NEAR_SPEND_GO = previous;
  }
});

test('fund refuses near-cli 0.31', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'near-agent-bin-'));
  const bin = path.join(dir, 'near');
  fs.writeFileSync(bin, '#!/bin/sh\necho near-cli-rs 0.31.1\n');
  fs.chmodSync(bin, 0o755);
  assert.throws(() => agent.requireNear(bin), /0\.31/);
});

test('submit --signature is an error and does not call the API', async () => {
  const streams = io();
  let called = false;
  const code = await agent.runNearAgentCli(['submit', '--signature', 'abcd', '--intent', 'missing', '--yes'], {
    ...streams,
    signer() { called = true; return ''; },
    apiFactory: async () => { called = true; return {}; },
  });
  assert.equal(code, 2);
  assert.equal(called, false);
  assert.match(streams.err(), /--signature cannot finish/);
});

test('submit names the missing credentials file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'near-agent-cred-'));
  const intentFile = path.join(dir, 'intent.json');
  fs.writeFileSync(intentFile, JSON.stringify({
    correlation_id: 'intent_test',
    type: 'agent_create',
    status: 'PENDING_SIGNATURE',
    expires_at: '2099-01-01T00:00:00Z',
    signer: { account_id: 'owner.near' },
    intent: { standard: 'nep366', payload: { receiverId: 'outlayer.near', actions: [{ params: { methodName: 'store_wallet_policy', args: {}, gas: '1', deposit: '1' } }] } },
  }));
  const previousSpend = process.env.NEAR_SPEND_GO;
  const previousDir = process.env.NEAR_CREDENTIALS_DIR;
  process.env.NEAR_SPEND_GO = '1';
  process.env.NEAR_CREDENTIALS_DIR = dir;
  const streams = io();
  try {
    const code = await agent.runNearAgentCli(['submit', '--intent', intentFile, '--yes'], streams);
    assert.equal(code, 2);
    assert.match(streams.err(), /Missing/);
    assert.match(streams.err(), /private_key/);
    assert.match(streams.err(), /chmod 600/);
  } finally {
    if (previousSpend === undefined) delete process.env.NEAR_SPEND_GO;
    else process.env.NEAR_SPEND_GO = previousSpend;
    if (previousDir === undefined) delete process.env.NEAR_CREDENTIALS_DIR;
    else process.env.NEAR_CREDENTIALS_DIR = previousDir;
  }
});

test('guide does not name one owner account and refuses a testnet owner', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'near-agent-guide-owner-'));
  const file = path.join(dir, 'GUIDE.md');
  const streams = io();
  const code = await agent.runNearAgentCli(['guide', '--owner', 'owner.near', '--out', file], streams);
  assert.equal(code, 0);
  const text = fs.readFileSync(file, 'utf8');
  assert.equal(text.includes('0xrayai.near'), false);
  assert.equal(text.includes('9TGw6gVXfP4S4S63gSBcZ2g9mXAMirFfhpTkKang7Kb7'), false);
  assert.match(text, /10 minutes/);
  assert.match(text, /--signature is an error/);
  const refused = io();
  const testnet = await agent.runNearAgentCli(
    ['guide', '--owner', 'foo.testnet', '--out', path.join(dir, 'nope.md')],
    refused,
  );
  assert.equal(testnet, 2);
  assert.equal(fs.existsSync(path.join(dir, 'nope.md')), false);
  assert.match(refused.err(), /testnet/);
});

test('guide replaces a symlink instead of writing through it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'near-agent-guide-link-'));
  const target = path.join(dir, 'other.md');
  const link = path.join(dir, 'GUIDE.md');
  fs.writeFileSync(target, 'keep\n');
  fs.symlinkSync(target, link);
  const streams = io();
  const code = await agent.runNearAgentCli(['guide', '--owner', 'foundry.near', '--out', link], streams);
  assert.equal(code, 0);
  assert.equal(fs.readFileSync(target, 'utf8'), 'keep\n');
  assert.equal(fs.lstatSync(link).isSymbolicLink(), false);
  assert.match(fs.readFileSync(link, 'utf8'), /Owner account: foundry\.near/);
});

test('guide refuses a missing owner and a partner key used as the account', async () => {
  const streams = io();
  const missing = await agent.runNearAgentCli(['guide'], streams);
  assert.equal(missing, 2);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'near-agent-guide-bad-'));
  const previous = process.env.NEAR_AGENT_API_KEY;
  process.env.NEAR_AGENT_API_KEY = 'not-a-near-account';
  const bad = io();
  try {
    const code = await agent.runNearAgentCli(
      ['guide', '--owner', 'not-a-near-account', '--out', path.join(dir, 'GUIDE.md')],
      bad,
    );
    assert.equal(fs.existsSync(path.join(dir, 'GUIDE.md')), false);
    assert.equal(code, 2);
    assert.match(bad.err(), /near-account|partner key/);
  } finally {
    if (previous === undefined) delete process.env.NEAR_AGENT_API_KEY;
    else process.env.NEAR_AGENT_API_KEY = previous;
  }
});

test('grant file is mode 0600 outside the repo', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'near-agent-'));
  const file = path.join(dir, 'grant');
  const previous = process.env.NEAR_AGENT_GRANT_FILE;
  process.env.NEAR_AGENT_GRANT_FILE = file;
  try {
    agent.saveGrant('grant-token-value');
    const mode = fs.statSync(file).mode & 0o777;
    assert.equal(mode, 0o600);
    const streams = io();
    return agent.runNearAgentCli(['grant'], streams).then((code) => {
      assert.equal(code, 0);
      assert.equal(streams.out().includes('grant-token-value'), false);
      assert.match(streams.out(), /Mode: 0600/);
    });
  } finally {
    if (previous === undefined) delete process.env.NEAR_AGENT_GRANT_FILE;
    else process.env.NEAR_AGENT_GRANT_FILE = previous;
  }
});
