'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const KEY_ENV = 'NEAR_AGENT_API_KEY';
const API_ORIGIN = 'https://api.agentsonintents.com';
const NEAR_USDC = 'nep141:17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1';

const USAGE = [
  'grok-bot near-agent guide --owner <near-account> [--out <file>]',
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

function guidePath(env = process.env) {
  return path.join(path.dirname(grantPath(env)), 'GUIDE.md');
}

function nearAccount(accountId) {
  const id = String(accountId || '');
  if (!/^[a-z0-9][a-z0-9._-]{1,63}$/.test(id)) return false;
  if (id.endsWith('.testnet')) return false;
  return true;
}

function savedIntentNote(accountId) {
  if (accountId !== '0xrayai.near') return '';
  return [
    '## Saved intent',
    '',
    'The file ~/.near-agent/intent.json for 0xrayai.near is still PENDING_SIGNATURE and expired at 2026-12-04T20:08:24Z. Do not sign it. The account it would have created, bba09a999900d42cd0879b82709bb2401b59bf744d2d5cee7136abe6a275b438, is not on mainnet. A fresh create writes a new intent and a different account. Run that create in the terminal where the partner key is set. A seat does not run it.',
    '',
  ].join('\n');
}

function guideText(accountId) {
  const kit = 'npx --yes @0xray/grok-bot@<version>';
  return [
    '# NEAR Intents wallet',
    '',
    `Owner account: ${accountId}`,
    '',
    'The owner account has to be a mainnet account. A .testnet account is refused.',
    '',
    'This wallet is a separate pocket on outlayer.near. The shop is still paid in Circle USDC through your escrow. The default policy can receive. It cannot swap, transfer, or withdraw. This file has no partner key and no private key.',
    '',
    '`<version>` is the published kit that contains `near-agent guide`. That command is not in @0xray/grok-bot@0.1.26. `create` in 0.1.26 saves the payload. 0.1.25 drops it.',
    '',
    '## 1. Partner key',
    '',
    'Open https://partners.near-intents.org and create a key. It is shown once. The kit terms say it expires after 365 days.',
    '',
    'In that same terminal, read the key so it does not land in shell history:',
    '',
    '```bash',
    'read -rs NEAR_AGENT_API_KEY',
    'export NEAR_AGENT_API_KEY',
    `${kit} near-agent status`,
    '```',
    '',
    '`Partner key: set` means the variable is present. Do not echo it. Do not paste it into chat. A seat does not see an export from your terminal.',
    '',
    '## 2. Terms',
    '',
    '```bash',
    `${kit} near-agent terms`,
    '```',
    '',
    'Read the lines. The default policy is receive only. The cap is 1000000 base units of NEAR USDC per transaction. The daily budget is 1 USD. Destinations are none.',
    '',
    '## 3. Public price',
    '',
    '```bash',
    `${kit} near-agent quote`,
    `${kit} near-agent read`,
    '```',
    '',
    'These call GET /v1/tokens and send no key. From 0.1.26 the price is read from the data array. No swap is sent.',
    '',
    '## 4. Read-back',
    '',
    '```bash',
    `${kit} near-agent create --owner ${accountId}`,
    '```',
    '',
    'This exits 2. It prints the network, the signer, the owner wallet, whether the partner key is set, the policy, the amounts, and the grant path. It does not call the API. Read it before you continue.',
    '',
    '## 5. Create the intent',
    '',
    'Only after you accept the read-back, in the terminal where the key is set:',
    '',
    '```bash',
    `NEAR_SPEND_GO=1 ${kit} near-agent create --owner ${accountId} --yes`,
    '```',
    '',
    'A successful line has correlation_id, standard nep366, status PENDING_SIGNATURE, and path ~/.near-agent/intent.json. The file mode is 0600. The payload is one function call. The receiver is outlayer.near. The method is store_wallet_policy. The intent file names the deposit. Your account must cover that deposit. The partner key is not in the file. A seat does not run this command. create does not create the account.',
    '',
    'Check expires_at in that file before you sign. If that time has passed, do not sign the file. Run create again in the same terminal. The new file names a different account.',
    '',
    savedIntentNote(accountId),
    '## 6. Sign',
    '',
    'Sign store_wallet_policy on outlayer.near from your mainnet account. The kit does not read the private key. The API asks for a NEP-366 signed_delegate. No kit command submits that delegate. near-agent submit --signature only accepts a hex signature and cannot finish this intent. There is no kit path yet. Status stays PENDING_SIGNATURE until that signed call is accepted on mainnet. The new account exists only after that.',
    '',
    '## 7. Grant and deposit',
    '',
    'The grant file is ~/.near-agent/grant, mode 0600, outside the repo. A shared home, root, or a backup can still read it.',
    '',
    '```bash',
    `${kit} near-agent grant`,
    `${kit} near-agent deposit --agent <id>`,
    '```',
    '',
    'grant prints present or absent and the mode. It does not print the token. deposit prints a deposit address. It needs the partner key. It does not send funds. No address exists until the wallet is created.',
    '',
    '## What stays put',
    '',
    'The escrow, the mailbox, and the job stay on the foundry account. This wallet does not fund them.',
    '',
  ].join('\n');
}

function writeGuide(accountId, file = guidePath()) {
  if (!nearAccount(accountId)) {
    const error = new Error('Pass --owner <mainnet-account>. A .testnet account is refused.');
    error.code = 2;
    throw error;
  }
  const text = redact(guideText(accountId));
  if (text.includes('[partner-key]')) {
    const error = new Error('Owner account must not be the partner key.');
    error.code = 2;
    throw error;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  try {
    fs.lstatSync(file);
    fs.unlinkSync(file);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  fs.writeFileSync(file, text, { flag: 'wx', mode: 0o644 });
  return file;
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
    else if (arg === '--out') out.out = argv[++i];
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
    if (command === 'guide') {
      if (!nearAccount(flags.owner)) {
        stderr.write('Pass --owner <mainnet-account>. A .testnet account is refused.\n');
        return 2;
      }
      const file = writeGuide(flags.owner, flags.out || guidePath());
      stdout.write(`Guide: ${file}\n`);
      return 0;
    }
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
  guidePath,
  guideText,
  writeGuide,
  nearAccount,
  runNearAgentCli,
};
