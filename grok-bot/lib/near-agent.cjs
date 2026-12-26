'use strict';

const { spawnSync } = require('child_process');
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
  'grok-bot near-agent submit --intent <file> [--delegate <file>] [--yes]',
  'grok-bot near-agent grant',
  'grok-bot near-agent deposit --agent <id>',
  'grok-bot near-agent fund --from <account> --to <account> --amount <near> [--yes]',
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

const POLICY_ACTIONS = ['transfer', 'swap', 'withdraw'];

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

function wholeNumber(value, label) {
  const text = String(value || '');
  if (!/^\d+$/.test(text)) throw new Error(`${label} must be a whole number`);
  return text;
}

function policyFromFlags(flags = {}) {
  const policy = defaultPolicy();
  if (flags.actions) {
    const list = String(flags.actions).split(',').map((item) => item.trim()).filter(Boolean);
    for (const name of list) {
      if (!POLICY_ACTIONS.includes(name)) throw new Error(`Unknown policy action ${name}`);
    }
    policy.actions = list;
  }
  if (flags.destinations) {
    const list = String(flags.destinations).split(',').map((item) => item.trim()).filter(Boolean);
    for (const id of list) {
      if (!nearAccount(id)) throw new Error(`Destination is not a mainnet account: ${id}`);
    }
    policy.destinations = { mode: 'only', list };
  }
  if (flags.perTx) policy.limits.per_transaction[NEAR_USDC] = wholeNumber(flags.perTx, 'per-tx');
  if (flags.daily) policy.budget.daily_usd = wholeNumber(flags.daily, 'daily');
  if (flags.weekly) policy.budget.weekly_usd = wholeNumber(flags.weekly, 'weekly');
  if (flags.monthly) policy.budget.monthly_usd = wholeNumber(flags.monthly, 'monthly');
  if (flags.hourly) policy.max_actions_per_hour = Number(wholeNumber(flags.hourly, 'hourly'));
  if (flags.ownerApproval === 'no') policy.owner_approval = false;
  if (flags.ownerApproval === 'yes') policy.owner_approval = true;
  return policy;
}

function policyLines(policy) {
  const actions = policy.actions.length ? policy.actions.join(', ') : 'none. Receive only. No swap, transfer, or withdraw.';
  const dests = policy.destinations.list.length ? policy.destinations.list.join(', ') : 'none';
  return [
    `Policy actions: ${actions}`,
    `Destinations: ${policy.destinations.mode} ${dests}`,
    `Per transaction: ${policy.limits.per_transaction[NEAR_USDC]} base units of NEAR USDC.`,
    `Budget USD daily ${policy.budget.daily_usd}, weekly ${policy.budget.weekly_usd}, monthly ${policy.budget.monthly_usd}.`,
    `Owner approval: ${policy.owner_approval}. Max actions per hour: ${policy.max_actions_per_hour}.`,
  ];
}

function termsText() {
  return [
    'Network: mainnet. The Agent API has no testnet.',
    'The owner wallet signs agent_create. A NEAR account can be that owner, including a foundry account.',
    'The signature does not turn the foundry key into the Intents wallet. The custody wallet is new, on outlayer.near.',
    'submit reads ~/.near-credentials/mainnet/<account>.json to sign the delegate. It does not print that key.',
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

function createBody(accountId, name, publicKey, policy = defaultPolicy()) {
  return {
    type: 'agent_create',
    name: name || 'NEAR agent',
    owner: ownerWallet(accountId, publicKey),
    policy,
  };
}

function readBack(accountId, name, publicKey, policy = defaultPolicy()) {
  return [
    'Network: mainnet',
    'Signer: the owner NEAR wallet. submit reads the credentials file and does not print the key.',
    `Owner wallet: near ${accountId}`,
    publicKey ? 'Owner public key: set' : 'Owner public key: omitted',
    `Partner: ${partnerKey() ? 'key is set' : 'key is unset'}`,
    `Name: ${name || 'NEAR agent'}`,
    ...policyLines(policy),
    'Assets: NEAR USDC.',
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

function guideText(accountId) {
  const kit = 'npx --yes @0xray/grok-bot@latest';
  return [
    '# NEAR Intents wallet',
    '',
    `Owner account: ${accountId}`,
    '',
    'The owner account has to be a mainnet account. A .testnet account is refused.',
    '',
    'This wallet is a separate pocket on outlayer.near. The default policy can receive. It cannot swap, transfer, or withdraw. Pass --actions and --destinations on create to allow those, then read the policy lines before you sign. A shop payee has to be a NEAR account. If the deposit command prints a NEAR account, that account can be the shop payee and the 1 USDC lands there. Getting it out needs a policy that allows withdraw or transfer, and the owner signature. The default policy cannot do that. This file has no partner key and no private key.',
    '',
    'These commands are in `@0xray/grok-bot`. `create` saves the payload. `0.1.25` drops it.',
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
    'These call GET /v1/tokens and send no key. The price is read from the data array. No swap is sent.',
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
    'A successful line has correlation_id, standard nep366, status PENDING_SIGNATURE, and path ~/.near-agent/intent.json. The file mode is 0600. The payload is one function call. The receiver is outlayer.near. The method is store_wallet_policy. The intent file names the deposit. Your account must cover that deposit. The partner key is not in the file. A seat does not run this command. create does not create the account. create checks that ~/.near-credentials/mainnet/<account>.json is mode 0600 before it calls the API. status --owner <account> runs that same check. Fix the file before the ten minutes start.',
    '',
    'Check expires_at in that file before you sign. create prints that time. You have about 10 minutes. If that time has passed, do not sign the file. Run create again in the same terminal. The new file names a different account.',
    '',
    '## 6. Sign',
    '',
    'Sign a NEP-366 signed_delegate and submit it before expires_at. A direct near send of store_wallet_policy stores the policy on chain and leaves the API transaction_hash null. The API then marks the intent FAILED onboarding_expired, and deposit returns 409 agent_not_bound. The new account the API will fund exists only after that delegate is accepted and the intent is SUCCESS.',
    '',
    'Run create, then in the same terminal before expires_at:',
    '',
    '```bash',
    `NEAR_SPEND_GO=1 ${kit} near-agent submit --intent ~/.near-agent/intent.json --yes`,
    '```',
    '',
    'That command signs a NEP-366 delegate from ~/.near-credentials/mainnet/<account>.json and posts it. It does not broadcast the inner call. --signature is an error. The kit does not print the private key. It prints the signer, receiver, method, deposit, gas and expires_at first, and refuses anything but one store_wallet_policy call on outlayer.near with a deposit up to 0.05 NEAR and gas up to 100 Tgas.',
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
    'Fund that address from the owner account. 0.05 NEAR creates the implicit account. About 0.00182 NEAR stays locked for storage.',
    '',
    '```bash',
    `NEAR_SPEND_GO=1 ${kit} near-agent fund --from <account> --to <deposit-address> --amount 0.05 --yes`,
    '```',
    '',
    'fund needs near-cli 0.31.1, the same line as the testnet path. The command uses the legacy keychain and does not print the private key.',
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

const HELP_VALUE_FLAGS = new Set([
  '--owner', '--name', '--public-key', '--intent', '--signature', '--delegate',
  '--from', '--to', '--amount', '--agent', '--out', '--actions', '--destinations',
  '--per-tx', '--daily', '--weekly', '--monthly', '--hourly', '--owner-approval',
]);

function helpRequested(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') return true;
    if (HELP_VALUE_FLAGS.has(arg) && i + 1 < argv.length && !argv[i + 1].startsWith('--')) i += 1;
  }
  return false;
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
    else if (arg === '--delegate') out.delegate = argv[++i];
    else if (arg === '--from') out.from = argv[++i];
    else if (arg === '--to') out.to = argv[++i];
    else if (arg === '--amount') out.amount = argv[++i];
    else if (arg === '--agent') out.agent = argv[++i];
    else if (arg === '--out') out.out = argv[++i];
    else if (arg === '--actions') out.actions = argv[++i];
    else if (arg === '--destinations') out.destinations = argv[++i];
    else if (arg === '--per-tx') out.perTx = argv[++i];
    else if (arg === '--daily') out.daily = argv[++i];
    else if (arg === '--weekly') out.weekly = argv[++i];
    else if (arg === '--monthly') out.monthly = argv[++i];
    else if (arg === '--hourly') out.hourly = argv[++i];
    else if (arg === '--owner-approval') out.ownerApproval = argv[++i];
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

function refuse(message) {
  const error = new Error(message);
  error.code = 2;
  return error;
}

function intentReady(saved, now = Date.now()) {
  if (!saved || saved.status === 'FAILED') {
    throw refuse('This intent is FAILED. Run create again.');
  }
  const exp = Date.parse(saved.expires_at || saved.expiresAt || '');
  if (Number.isFinite(exp) && exp <= now) {
    throw refuse('This intent is expired. Run create again.');
  }
  const intent = saved.intent || {};
  if (intent.standard !== 'nep366' || !intent.payload) {
    throw refuse('This intent is not an nep366 payload.');
  }
  const correlation = saved.correlation_id || saved.correlationId;
  if (!correlation) throw refuse('This intent has no correlation_id.');
  return { intent, correlation, type: saved.type || 'agent_create' };
}

// submit signs with the owner's full-access key, so the kit enforces what the
// owner would have read in their wallet: one outlayer.near store_wallet_policy
// call with a small deposit. The live intent named 0.01667 NEAR (storage for the
// encrypted policy); 0.05 NEAR is 3x that and matches the fund cap. Gas is paid
// by the relayer; 100 Tgas is above a policy write and well under the 300 Tgas
// transaction limit.
const SUBMIT_RECEIVER = 'outlayer.near';
const SUBMIT_METHOD = 'store_wallet_policy';
const SUBMIT_MAX_DEPOSIT_YOCTO = 50000000000000000000000n;
const SUBMIT_MAX_GAS = 100000000000000n;

function yocto(value, label) {
  const text = String(value === undefined || value === null ? '' : value);
  if (!/^\d+$/.test(text)) throw refuse(`The intent ${label} is not a whole number.`);
  return BigInt(text);
}

function nearAmount(yoctoValue) {
  const whole = yoctoValue / 10n ** 24n;
  const frac = (yoctoValue % 10n ** 24n).toString().padStart(24, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

function signableCall(saved, now = Date.now()) {
  const ready = intentReady(saved, now);
  const signerId = (saved.signer && (saved.signer.account_id || saved.signer.accountId)) || '';
  if (!nearAccount(signerId)) throw refuse('The intent signer is not a valid mainnet account.');
  const payload = ready.intent.payload;
  const list = Array.isArray(payload.actions) ? payload.actions : [];
  if (list.length !== 1) throw refuse(`Refused. The intent has ${list.length} actions. submit signs exactly one.`);
  const action = list[0];
  if (!action || action.type !== 'FunctionCall' || !action.params) throw refuse('Refused. The only action must be a FunctionCall.');
  if (payload.receiverId !== SUBMIT_RECEIVER) throw refuse(`Refused. The receiver is ${String(payload.receiverId).slice(0, 64)}. submit signs only ${SUBMIT_RECEIVER}.`);
  const params = action.params;
  if (params.methodName !== SUBMIT_METHOD) throw refuse(`Refused. The method is ${String(params.methodName).slice(0, 64)}. submit signs only ${SUBMIT_METHOD}.`);
  const deposit = yocto(params.deposit, 'deposit');
  const gas = yocto(params.gas, 'gas');
  if (deposit > SUBMIT_MAX_DEPOSIT_YOCTO) throw refuse(`Refused. The deposit is ${nearAmount(deposit)} NEAR. submit signs at most ${nearAmount(SUBMIT_MAX_DEPOSIT_YOCTO)} NEAR.`);
  if (gas > SUBMIT_MAX_GAS) throw refuse(`Refused. The gas is ${gas} (${gas / 10n ** 12n} Tgas). submit signs at most ${SUBMIT_MAX_GAS / 10n ** 12n} Tgas.`);
  return { ready, signerId, receiverId: payload.receiverId, methodName: params.methodName, args: params.args, deposit, gas };
}

function policySummary(args) {
  if (!args || typeof args !== 'object') return 'not in this call';
  const actions = Array.isArray(args.actions) ? args.actions : [];
  const dests = args.destinations && Array.isArray(args.destinations.list) ? args.destinations.list : [];
  return `actions ${actions.length ? actions.join(', ') : 'none'}; destinations ${dests.length ? dests.join(', ') : 'none'}`;
}

function signReadBack(call, saved) {
  return [
    'Signing with the owner key:',
    `Signer: ${call.signerId}`,
    `Receiver: ${call.receiverId}`,
    `Method: ${call.methodName}`,
    `Deposit: ${nearAmount(call.deposit)} NEAR (${call.deposit} yoctoNEAR)`,
    `Gas: ${call.gas / 10n ** 12n} Tgas`,
    `Policy: ${policySummary(call.args)}`,
    `Expires at: ${saved.expires_at || saved.expiresAt || 'not set'}`,
  ].join('\n');
}

function submitBody(saved, signedDelegate, now = Date.now()) {
  const ready = intentReady(saved, now);
  const delegate = String(signedDelegate || '').trim().split(/\s+/).filter((line) => /^[A-Za-z0-9+/=]{40,}$/.test(line)).sort((a, b) => b.length - a.length)[0];
  if (!delegate) throw refuse('The delegate file has no NEP-366 signed delegate.');
  return {
    type: ready.type,
    correlation_id: ready.correlation,
    signed_data: {
      standard: 'nep366',
      payload: ready.intent.payload,
      signed_delegate: delegate,
    },
  };
}

function credentialsFile(accountId, env = process.env) {
  const root = env.NEAR_CREDENTIALS_DIR || path.join(os.homedir(), '.near-credentials');
  return path.join(root, 'mainnet', `${accountId}.json`);
}

function credentialMode(accountId, env = process.env) {
  if (!nearAccount(accountId)) throw refuse('Pass --owner <mainnet-account>. A .testnet account is refused.');
  const file = credentialsFile(accountId, env);
  if (!fs.existsSync(file)) {
    throw refuse(`Missing ${file}. Save the owner key as JSON with account_id, public_key, and private_key, then chmod 600 that file.`);
  }
  if ((fs.statSync(file).mode & 0o077) !== 0) {
    throw refuse(`${file} is readable by other users. Run chmod 600 on it.`);
  }
  return file;
}

function readCredential(accountId, env = process.env) {
  const file = credentialMode(accountId, env);
  let body;
  try {
    body = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw refuse(`Could not read ${file}. It must be JSON with account_id, public_key, and private_key, mode 0600.`);
  }
  const privateKey = body.private_key || body.secret_key;
  if (!privateKey || !String(privateKey).startsWith('ed25519:')) {
    throw refuse(`${file} has no ed25519 private_key. Replace it with the near credentials JSON and chmod 600.`);
  }
  return { privateKey: String(privateKey), publicKey: body.public_key ? String(body.public_key) : '', file };
}

function requireNear(nearBin) {
  const result = spawnSync(nearBin, ['--version'], { encoding: 'utf8' });
  if (result.error || result.status !== 0) {
    throw refuse(`near is not installed at ${nearBin}. Install near-cli-rs 0.31.1 for fund. submit does not use near.`);
  }
  const version = (`${result.stdout || ''}\n${result.stderr || ''}`).match(/(\d+\.\d+\.\d+)/);
  const found = version ? version[1] : '';
  if (!found.startsWith('0.31.')) {
    throw refuse(`near ${found || 'unknown'} is installed. fund needs near-cli-rs 0.31.1, the same line as the testnet path.`);
  }
  return found;
}

const FUND_MAX_NEAR = 0.05;

function fundNear(from, to, amount, nearBin = process.env.NEAR_BIN || path.join(os.homedir(), '.cargo/bin/near')) {
  requireNear(nearBin);
  readCredential(from);
  const result = spawnSync(nearBin, [
    'tokens', from, 'send-near', to, `${amount} NEAR`,
    'network-config', 'mainnet', 'sign-with-legacy-keychain', 'send',
  ], { encoding: 'utf8' });
  if (result.error) throw refuse(`near did not start: ${result.error.code || result.error.message}`);
  const output = `${result.stdout || ''}\n${result.stderr || ''}`;
  if (result.status !== 0) throw refuse(`near send failed: ${redact(output).slice(0, 400)}`);
  return output;
}

async function signDelegate(saved, env = process.env) {
  const call = signableCall(saved);
  const { privateKey, publicKey } = readCredential(call.signerId, env);
  const { Account, JsonRpcProvider, KeyPair, actions, encodeSignedDelegate } = await import('near-api-js');
  if (publicKey && KeyPair.fromString(privateKey).getPublicKey().toString() !== publicKey) {
    throw refuse('The credentials file public_key does not match its private_key.');
  }
  const account = new Account(call.signerId, new JsonRpcProvider({ url: 'https://rpc.mainnet.fastnear.com' }), privateKey);
  let signedDelegate;
  try {
    ({ signedDelegate } = await account.createSignedMetaTransaction({
      receiverId: call.receiverId,
      actions: [actions.functionCall(call.methodName, call.args, call.gas, call.deposit)],
      blockHeightTtl: 600,
    }));
  } catch (err) {
    const message = redact(err instanceof Error ? err.message : String(err)).split(privateKey).join('[owner-key]');
    throw refuse(`Could not sign the delegate. ${message.slice(0, 240)}`);
  }
  return Buffer.from(encodeSignedDelegate(signedDelegate)).toString('base64');
}

async function runNearAgentCli(argv, io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  if (Array.isArray(argv) && helpRequested(argv)) {
    const command = parseFlags(argv)._[0];
    const lines = USAGE.split('\n');
    const specific = lines.filter((line) => line.split(' ')[2] === command);
    const selected = specific.length ? specific : lines;
    stdout.write('usage: ' + selected.join('\n       ') + '\n');
    return 0;
  }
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
      if (flags.owner) credentialMode(flags.owner);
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
      stdout.write(`${readBack(flags.owner, flags.name, flags.publicKey, policyFromFlags(flags))}\n`);
      if (!flags.yes || !spendGo()) {
        stderr.write('Refused. Set NEAR_SPEND_GO=1 and pass --yes after you read the lines above.\n');
        return 2;
      }
      credentialMode(flags.owner);
      const api = await apiFactory();
      const sdk = await import('@near-intents-agent-api/sdk');
      const { token, commitment } = sdk.createGrantCredential();
      const grantTerms = {
        label: 'Owner agent',
        credential: commitment,
        expires_at: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
      };
      const result = await api.generateIntent({ ...createBody(flags.owner, flags.name, flags.publicKey, policyFromFlags(flags)), grant: grantTerms });
      if (result.preview) sdk.verifyAgentCreateIntent(result, { grant: grantTerms });
      const file = saveIntent(result);
      const grantFile = saveGrant(token);
      const intent = result.intent || {};
      const correlation = result.correlationId || result.correlation_id || null;
      const expires = result.expires_at || result.expiresAt || null;
      stdout.write(`${JSON.stringify({ correlation_id: correlation, standard: intent.standard || null, status: result.status || null, path: file, expires_at: expires, grant_path: grantFile })}\n`);
      if (expires) stderr.write(`Submit before ${expires}. You have about 10 minutes.\n`);
      return 0;
    }
    if (command === 'submit') {
      if (flags.signature) {
        stderr.write('--signature cannot finish a NEP-366 intent. Run submit --intent <file> --yes. The kit signs the delegate from the credentials file.\n');
        return 2;
      }
      if (!flags.yes || !spendGo() || !flags.intent) {
        stderr.write('Refused. Set NEAR_SPEND_GO=1 and pass --yes --intent.\n');
        return 2;
      }
      const saved = JSON.parse(fs.readFileSync(flags.intent, 'utf8'));
      const owner = (saved.signer && (saved.signer.account_id || saved.signer.accountId)) || flags.owner || 'owner-not-set';
      const call = signableCall(saved);
      stdout.write(`${readBack(owner, flags.name, flags.publicKey, policyFromFlags(flags))}\n`);
      stdout.write(`${signReadBack(call, saved)}\n`);
      const signed = flags.delegate
        ? fs.readFileSync(flags.delegate, 'utf8')
        : (io.signer ? await io.signer(saved) : await signDelegate(saved));
      const body = submitBody(saved, signed);
      const api = await apiFactory();
      const result = await api.submitIntent(body);
      const agentId = result.agent_id || result.agentId || (result.details && result.details.agent_id) || null;
      const grantInstall = (result.details && result.details.grant_install) || null;
      stdout.write(`${JSON.stringify({ correlation_id: body.correlation_id, agent_id: agentId, status: result.status || null, failure_code: result.failure_code || result.failureCode || null, grant_install: grantInstall })}\n`);
      if (fs.existsSync(grantPath())) stdout.write(`Grant saved.\nPath: ${grantPath()}\n`);
      return 0;
    }
    if (command === 'grant') {
      stdout.write(`${grantReport()}\n`);
      return 0;
    }
    if (command === 'fund') {
      stdout.write(`${readBack(flags.from || flags.owner || 'owner-not-set', flags.name, flags.publicKey, policyFromFlags(flags))}\n`);
      if (!flags.yes || !spendGo() || !nearAccount(flags.from) || !nearAccount(flags.to) || !/^\d+(\.\d+)?$/.test(String(flags.amount || ''))) {
        stderr.write('Refused. Set NEAR_SPEND_GO=1 and pass --yes --from <mainnet> --to <mainnet> --amount <near>.\n');
        return 2;
      }
      if (Number(flags.amount) > FUND_MAX_NEAR) {
        stderr.write(`Refused. fund is capped at ${FUND_MAX_NEAR} NEAR per call.\n`);
        return 2;
      }
      const output = io.nearRunner
        ? io.nearRunner({ from: flags.from, to: flags.to, amount: flags.amount })
        : fundNear(flags.from, flags.to, flags.amount);
      const tx = (String(output).match(/Transaction ID:\s*([A-Za-z0-9]+)/) || [])[1] || null;
      stdout.write(`${JSON.stringify({ from: flags.from, to: flags.to, amount: flags.amount, transaction_id: tx })}\n`);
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
      const agentId = body.agent_id || flags.agent;
      stdout.write(`Deposit agent: ${agentId}\n`);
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
  defaultPolicy,
  policyFromFlags,
  saveGrant,
  grantReport,
  grantPath,
  saveIntent,
  intentPath,
  guidePath,
  guideText,
  writeGuide,
  nearAccount,
  submitBody,
  intentReady,
  credentialsFile,
  credentialMode,
  readCredential,
  requireNear,
  signableCall,
  SUBMIT_MAX_DEPOSIT_YOCTO,
  SUBMIT_MAX_GAS,
  signDelegate,
  runNearAgentCli,
};
