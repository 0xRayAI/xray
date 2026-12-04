'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const KEY_ENV = 'NEAR_AGENT_API_KEY';
const API_ORIGIN = 'https://api.agentsonintents.com';
const NEAR_USDC = 'nep141:17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1';

const USAGE = [
  'grok-bot near-agent status',
  'grok-bot near-agent terms',
  'grok-bot near-agent quote',
  'grok-bot near-agent read',
  'grok-bot near-agent create --owner <near-account> [--name <name>] [--public-key ed25519:...] [--yes]',
  'grok-bot near-agent submit --intent <file> --signature <hex> [--yes]',
  'grok-bot near-agent grant',
  'grok-bot near-agent deposit --agent <id>',
].join('\n');

function redact(text) {
  const key = process.env[KEY_ENV];
  let out = String(text || '');
  if (key) out = out.split(key).join('[partner-key]');
  return out;
}

function partnerKey() {
  const key = process.env[KEY_ENV];
  return typeof key === 'string' && key.length > 0 ? key : '';
}

function grantPath(env = process.env) {
  return env.NEAR_AGENT_GRANT_FILE || path.join(os.homedir(), '.near-agent', 'grant');
}

function spendGo(env = process.env) {
  return env.NEAR_SPEND_GO === '1';
}

function defaultPolicy() {
  return {
    frozen: false,
    actions: [],
    confidential: true,
    owner_approval: true,
    assets: [NEAR_USDC],
    limits: { per_transaction: { [NEAR_USDC]: '1000000' } },
    max_actions_per_hour: 1,
    destinations: { mode: 'only', list: [] },
    budget: { daily_usd: '1', weekly_usd: '1', monthly_usd: '1' },
    timelock_ms: 0,
  };
}

function termsText() {
  return [
    'Network: mainnet. The Agent API has no testnet.',
    'The owner wallet signs agent_create. A NEAR account can be that owner, including a foundry account.',
    'The signature does not turn the foundry key into the Intents wallet. The custody wallet is new, on outlayer.near.',
    'This kit does not read the owner private key. It prints the payload. The owner signs it in their own wallet.',
    'Partner key: each owner creates their own at https://partners.near-intents.org. It expires after 365 days.',
    'Set NEAR_AGENT_API_KEY in the environment for one command. The kit never writes that key and never prints it.',
    'Policy: the agent can receive. It cannot swap, transfer, or withdraw.',
    'Per transaction cap: 1000000 base units of NEAR USDC. Daily, weekly, and monthly budget: 1 USD.',
    'Assets: NEAR USDC only. Destinations: none.',
    'A shared home directory, root, or a backup can still read a mode 0600 file. The grant stays outside the repo.',
  ].join('\n');
}

function ownerWallet(accountId, publicKey) {
  const owner = { type: 'near', account_id: accountId };
  if (publicKey) owner.public_key = publicKey;
  return owner;
}

function createBody(accountId, name, publicKey) {
  return {
    type: 'agent_create',
    name: name || 'NEAR agent',
    owner: ownerWallet(accountId, publicKey),
    policy: defaultPolicy(),
  };
}

function readBack(accountId, name, publicKey) {
  const policy = defaultPolicy();
  return [
    'Network: mainnet',
    'Signer: the owner NEAR wallet. This kit does not read its private key.',
    `Owner wallet: near ${accountId}`,
    publicKey ? 'Owner public key: set' : 'Owner public key: omitted',
    `Partner: ${partnerKey() ? 'key is set' : 'key is unset'}`,
    `Name: ${name || 'NEAR agent'}`,
    'Policy: receive only. No swap, transfer, or withdraw.',
    `Amounts: per_transaction ${policy.limits.per_transaction[NEAR_USDC]} base units. daily_usd ${policy.budget.daily_usd}.`,
    'Assets: NEAR USDC. Destinations: none.',
    `Grant path: ${grantPath()}`,
  ].join('\n');
}

function statusText() {
  return [
    'Network: mainnet',
    `Partner key: ${partnerKey() ? 'set' : 'unset'}`,
    'SDK: @near-intents-agent-api/sdk@0.9.8',
    'Create: refused until NEAR_SPEND_GO=1 and --yes.',
  ].join('\n');
}

async function publicGet(pathname, fetchImpl) {
  const fetchFn = fetchImpl || fetch;
  const response = await fetchFn(`${API_ORIGIN}${pathname}`, { method: 'GET' });
  const text = await response.text();
  if (!response.ok) {
    const error = new Error(redact(text).slice(0, 200));
    error.code = 1;
    throw error;
  }
  return JSON.parse(text);
}

function intentPath(env = process.env) {
  return path.join(path.dirname(grantPath(env)), 'intent.json');
}

function saveIntent(result, file = intentPath()) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, `${redact(JSON.stringify(result, null, 2))}\n`, { mode: 0o600 });
  fs.chmodSync(file, 0o600);
  return file;
}

function quoteLines(tokens) {
  const rows = Array.isArray(tokens)
    ? tokens
    : (tokens && Array.isArray(tokens.data) ? tokens.data : []);
  const usdc = rows.filter((row) => {
    const id = String(row.asset_id || row.id || row.asset || '');
    return id.includes('17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1') || /usdc/i.test(id);
  });
  const lines = ['Dry quote. No swap is sent.', 'Cap: 1000000 base units. Daily budget: 1 USD.'];
  if (usdc.length === 0) lines.push('No USDC price was returned.');
  for (const row of usdc.slice(0, 3)) {
    const id = row.asset_id || row.id || row.asset;
    const price = row.price || row.usd_price || row.price_usd || row.usd || 'unknown';
    lines.push(`Asset ${id}: ${price} USD.`);
  }
  return lines.join('\n');
}

function saveGrant(token, file = grantPath()) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, `${token}\n`, { mode: 0o600 });
  fs.chmodSync(file, 0o600);
  return file;
}

function grantReport(file = grantPath()) {
  if (!fs.existsSync(file)) return `Grant file: absent\nPath: ${file}`;
  const mode = fs.statSync(file).mode & 0o777;
  return `Grant file: present\nMode: 0${mode.toString(8)}\nPath: ${file}`;
}

function parseFlags(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--yes') out.yes = true;
    else if (arg === '--owner') out.owner = argv[++i];
    else if (arg === '--name') out.name = argv[++i];
    else if (arg === '--public-key') out.publicKey = argv[++i];
    else if (arg === '--intent') out.intent = argv[++i];
    else if (arg === '--signature') out.signature = argv[++i];
    else if (arg === '--agent') out.agent = argv[++i];
    else out._.push(arg);
  }
  return out;
}

async function liveApi() {
  const key = partnerKey();
  if (!key) {
    const error = new Error(`Set ${KEY_ENV}.`);
    error.code = 2;
    throw error;
  }
  const { AgentApi } = await import('@near-intents-agent-api/sdk');
  return new AgentApi({ apiKey: key });
}

async function runNearAgentCli(argv, io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  const fetchImpl = io.fetch;
  const apiFactory = io.apiFactory || liveApi;
  const flags = parseFlags(argv);
  const command = flags._[0];
  try {
    if (command === 'status') {
      stdout.write(`${statusText()}\n`);
      return 0;
    }
    if (command === 'terms') {
      stdout.write(`${termsText()}\n`);
      return 0;
    }
    if (command === 'quote' || command === 'read') {
      const tokens = await publicGet('/v1/tokens', fetchImpl);
      stdout.write(`${quoteLines(tokens)}\n`);
      if (command === 'read') stdout.write('Public read: /v1/tokens. No key is sent.\n');
      return 0;
    }
    if (command === 'create') {
      if (!flags.owner) {
        stderr.write(`${USAGE}\n`);
        return 2;
      }
      stdout.write(`${readBack(flags.owner, flags.name, flags.publicKey)}\n`);
      if (!flags.yes || !spendGo()) {
        stderr.write('Refused. Set NEAR_SPEND_GO=1 and pass --yes after you read the lines above.\n');
        return 2;
      }
      const api = await apiFactory();
      const result = await api.generateIntent(createBody(flags.owner, flags.name, flags.publicKey));
      const file = saveIntent(result);
      const intent = result.intent || {};
      const correlation = result.correlationId || result.correlation_id || null;
      stdout.write(`${JSON.stringify({ correlation_id: correlation, standard: intent.standard || null, status: result.status || null, path: file })}\n`);
      return 0;
    }
    if (command === 'submit') {
      stdout.write(`${readBack(flags.owner || 'owner-not-set', flags.name, flags.publicKey)}\n`);
      if (!flags.yes || !spendGo() || !flags.signature || !flags.intent) {
        stderr.write('Refused. Set NEAR_SPEND_GO=1 and pass --yes --intent --signature.\n');
        return 2;
      }
      const api = await apiFactory();
      const intent = JSON.parse(fs.readFileSync(flags.intent, 'utf8'));
      const result = await api.submitIntent({ ...intent, signature: flags.signature });
      const token = result.grant_token || result.grantToken || (result.grant && result.grant.token);
      if (token) {
        const file = saveGrant(token);
        stdout.write(`Grant saved.\nPath: ${file}\n`);
      } else {
        stdout.write('No grant token was returned. Nothing was written.\n');
      }
      return 0;
    }
    if (command === 'grant') {
      stdout.write(`${grantReport()}\n`);
      return 0;
    }
    if (command === 'deposit') {
      if (!flags.agent) {
        stderr.write(`${USAGE}\n`);
        return 2;
      }
      const key = partnerKey();
      if (!key) {
        stderr.write(`Set ${KEY_ENV}.\n`);
        return 2;
      }
      const fetchFn = fetchImpl || fetch;
      const response = await fetchFn(`${API_ORIGIN}/v1/agents/${flags.agent}/addresses/near`, {
        headers: { 'X-API-Key': key },
      });
      const text = await response.text();
      if (!response.ok) {
        stderr.write(`${redact(text).slice(0, 200)}\n`);
        return 1;
      }
      const body = JSON.parse(text);
      const address = body.address || body.account_id || body.deposit_address || '';
      stdout.write(`Deposit address: ${address || 'none'}\n`);
      return 0;
    }
    stderr.write(`${USAGE}\n`);
    return 2;
  } catch (err) {
    const message = redact(err instanceof Error ? err.message : String(err));
    stderr.write(`${message}\n`);
    return err && err.code === 2 ? 2 : 1;
  }
}

module.exports = {
  KEY_ENV,
  USAGE,
  redact,
  defaultPolicy,
  termsText,
  readBack,
  statusText,
  quoteLines,
  createBody,
  saveGrant,
  grantReport,
  grantPath,
  saveIntent,
  intentPath,
  runNearAgentCli,
};
