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
