'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const {
  blockTimeNs,
  ed25519Pair,
  publicHexFromKey,
  readKeyFile,
  redact,
  signHex,
  submit,
  usdcFor,
  viewFunction,
} = require('../../lib/near-tx.cjs');
const { mailboxNewArgs } = require('../../lib/near-mailbox.cjs');

const PRICE = 1000000n;
const WINDOW = 180000000000n;
const MIN_WINDOW = 30000000000n;
const NEAR = process.env.NEAR_BIN || path.join(os.homedir(), '.cargo/bin/near');
const RPC = {
  testnet: 'https://rpc.testnet.fastnear.com',
  mainnet: 'https://rpc.mainnet.fastnear.com',
};

function rpcFor(network) {
  return RPC[network] || RPC.testnet;
}
const BLOCKED = new Set(['xrayclient1119.testnet']);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function say(line) {
  process.stdout.write(`${redact(line)}\n`);
}

function nonce() {
  return crypto.randomBytes(12).toString('hex');
}

function keyPath(network, account) {
  return path.join(os.homedir(), '.near-credentials', network, `${account}.json`);
}

function seal(file) {
  if (!fs.existsSync(file)) return;
  fs.chmodSync(file, 0o600);
  const dir = path.dirname(file);
  if (dir.endsWith('.near-credentials') || dir.endsWith(path.sep + 'testnet') || dir.endsWith(path.sep + 'mainnet')) return;
  try { fs.chmodSync(dir, 0o700); } catch { /* the credentials root stays as it is */ }
}

function near(args) {
  let last = '';
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const result = spawnSync(NEAR, args, { encoding: 'utf8' });
    const text = redact(`${result.stdout || ''}\n${result.stderr || ''}`).trim();
    if (result.status === 0) return text;
    last = text;
    if (!nonceLimited({ message: text })) break;
    spawnSync('sleep', [String(4 * (attempt + 1))]);
  }
  const err = new Error(last || 'near failed');
  err.near = true;
  throw err;
}

function message(network, escrow, dealId, action, word, payload) {
  return `escrow-v1|${network}|${escrow}|${dealId}|${action}|${word}|${payload}`;
}

function parseArgs(argv) {
  const out = {
    network: 'mainnet',
    consumers: [],
    dust: null,
    directoryWasm: null,
    mailboxWasm: null,
    escrowWasm: null,
    vaultWasm: null,
    state: '/tmp/near-shop-matrix/state.json',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) throw new Error(`${arg} needs a value`);
      i += 1;
      return value;
    };
    if (arg === '--network') out.network = next();
    else if (arg === '--consumer') out.consumers.push(next());
    else if (arg === '--dust') out.dust = next();
    else if (arg === '--directory-wasm') out.directoryWasm = next();
    else if (arg === '--mailbox-wasm') out.mailboxWasm = next();
    else if (arg === '--escrow-wasm') out.escrowWasm = next();
    else if (arg === '--vault-wasm') out.vaultWasm = next();
    else if (arg === '--state') out.state = next();
    else throw new Error(`unknown argument ${arg}`);
  }
  return out;
}

function loadState(file) {
  if (!fs.existsSync(file)) {
    return { prefix: crypto.randomBytes(3).toString('hex'), accounts: {}, done: {}, txs: [] };
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function saveState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

function cliName(network) {
  return network === 'testnet' ? 'shop-matrix' : network;
}

function nonceLimited(error) {
  const text = String(error && error.message);
  return /most recent nonce/i.test(text) && /rate limit|429/i.test(text);
}

function optsFor(network, keyFile) {
  return { network, keyFile, bin: NEAR, timeoutMs: 120000, rpcUrl: rpcFor(network), cliNetwork: cliName(network) };
}

async function submitCall(action, opts) {
  let last;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      return await submit(action, opts);
    } catch (error) {
      last = error;
      if (!nonceLimited(error)) throw error;
      await sleep(4000 * (attempt + 1));
    }
  }
  throw last;
}

async function call(network, signer, receiver, method, args, gas, deposit) {
  const keyFile = keyPath(network, signer);
  seal(keyFile);
  return submitCall({
    signerId: signer,
    receiverId: receiver,
    method,
    args,
    gas,
    deposit,
  }, optsFor(network, keyFile));
}

async function callKey(network, signer, keyFile, receiver, method, args, gas, deposit) {
  seal(keyFile);
  return submitCall({
    signerId: signer,
    receiverId: receiver,
    method,
    args,
    gas,
    deposit,
  }, optsFor(network, keyFile));
}

function transient(error) {
  return /429|Too Many|DEPRECATED|timeout|timed out|ECONN|fetch failed|rpc failed|ETIMEDOUT/i.test(String(error && error.message));
}

async function view(network, contract, method, args) {
  let last;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await viewFunction(contract, method, args, { network, bin: NEAR, timeoutMs: 60000, rpcUrl: rpcFor(network) });
    } catch (error) {
      last = error;
      if (!transient(error)) throw error;
      await sleep(1500 * (attempt + 1));
    }
  }
  throw last;
}

async function usdc(network, account) {
  const token = usdcFor(network);
  const raw = await view(network, token, 'ft_balance_of', { account_id: account });
  if (raw == null) return 0n;
  return BigInt(String(raw).replace(/"/g, ''));
}

async function keyCount(network, account) {
  let last = `key list failed for ${account}`;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const response = await fetch(rpcFor(network), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'keys',
        method: 'query',
        params: { request_type: 'view_access_key_list', finality: 'final', account_id: account },
      }),
    });
    if (response.status === 429 || response.status >= 500) {
      last = `key list ${response.status} for ${account}`;
      await sleep(2000 * (attempt + 1));
      continue;
    }
    const body = await response.json();
    if (body.result && Array.isArray(body.result.keys)) return body.result.keys.length;
    last = `key list failed for ${account}`;
    await sleep(2000 * (attempt + 1));
  }
  throw new Error(last);
}

async function storageBounds(network) {
  const token = usdcFor(network);
  const bounds = await view(network, token, 'storage_balance_bounds', {});
  const min = bounds && (bounds.min || bounds.Min);
  if (!min) return '0.00125 NEAR';
  const yocto = BigInt(min);
  const whole = yocto / 1000000000000000000000000n;
  const frac = yocto % 1000000000000000000000000n;
  const digits = frac.toString().padStart(24, '0').replace(/0+$/, '');
  return digits ? `${whole}.${digits} NEAR` : `${whole} NEAR`;
}

async function ensureStorage(network, payer, account, deposit) {
  const token = usdcFor(network);
  const stored = await view(network, token, 'storage_balance_of', { account_id: account });
  if (stored && stored.total) return;
  await call(network, payer, token, 'storage_deposit', { account_id: account }, '30 Tgas', deposit);
}

async function ensureListed(network, directory, mailbox, payer) {
  const shops = await view(network, directory, 'get_shops', { from: 0, limit: 50 });
  if (Array.isArray(shops) && shops.some((shop) => shop.account === mailbox)) return;
  try {
    await call(network, payer, directory, 'register', { mailbox }, '200 Tgas', '0 NEAR');
  } catch (error) {
    if (!/already listed/.test(String(error.message))) throw error;
  }
  say(`register ${mailbox}`);
}

async function accountOnChain(network, account) {
  let last = `account view failed for ${account}`;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const response = await fetch(rpcFor(network), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'acct',
        method: 'query',
        params: { request_type: 'view_account', finality: 'final', account_id: account },
      }),
    });
    if (response.status === 429 || response.status >= 500) {
      last = `account view ${response.status} for ${account}`;
      await sleep(2000 * (attempt + 1));
      continue;
    }
    const body = await response.json();
    if (body.result && body.result.amount != null) return true;
    const text = JSON.stringify(body.error || body);
    if (/UNKNOWN_ACCOUNT|does not exist/i.test(text)) return false;
    last = `account view failed for ${account}`;
    await sleep(2000 * (attempt + 1));
  }
  throw new Error(last);
}

function namedIds(state) {
  const ids = [];
  const push = (value) => {
    if (typeof value === 'string' && value.endsWith('.testnet')) ids.push(value);
  };
  push(state.accounts.dir);
  for (const name of ['a', 'b', 'u']) {
    const row = state.accounts[name];
    if (!row) continue;
    for (const value of Object.values(row)) push(value);
  }
  return ids;
}

function sealAccount(file, account) {
  seal(file);
  const sub = path.join(path.dirname(file), account);
  if (!fs.existsSync(sub)) return;
  try { fs.chmodSync(sub, 0o700); } catch { /* the credentials root stays as it is */ }
}

async function faucet(network, account) {
  const file = keyPath(network, account);
  if (await accountOnChain(network, account)) {
    if (!fs.existsSync(file)) throw new Error(`key file is missing for ${account}`);
    sealAccount(file, account);
    return;
  }
  if (fs.existsSync(file)) {
    const stale = `${file}.stale-${Date.now()}`;
    fs.renameSync(file, stale);
    fs.chmodSync(stale, 0o600);
    say(`chain account missing, new faucet for ${account}`);
  }
  let last = '';
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const result = spawnSync(NEAR, [
      'account', 'create-account', 'sponsor-by-faucet-service', account,
      'autogenerate-new-keypair', 'save-to-legacy-keychain',
      'network-config', network, 'create',
    ], { encoding: 'utf8' });
    last = redact(`${result.stdout || ''}\n${result.stderr || ''}`).trim();
    if (result.status !== 0 && /429|Too Many Requests|could not be created/i.test(last)) {
      if (fs.existsSync(file)) {
        const failed = `${file}.faucet-${Date.now()}`;
        fs.renameSync(file, failed);
        fs.chmodSync(failed, 0o600);
      }
      throw new Error(last);
    }
    if (fs.existsSync(file)) {
      sealAccount(file, account);
      for (let look = 0; look < 12; look += 1) {
        if (await accountOnChain(network, account)) {
          say(`account ${account}`);
          return;
        }
        await sleep(5000);
      }
      const unconfirmed = `${file}.unconfirmed-${Date.now()}`;
      fs.renameSync(file, unconfirmed);
      fs.chmodSync(unconfirmed, 0o600);
    }
    if (/already exists/i.test(last) && !fs.existsSync(file)) {
      const dir = path.dirname(file);
      const base = path.basename(file);
      const leftovers = fs.readdirSync(dir)
        .filter((name) => name.startsWith(`${base}.unconfirmed-`) || name.startsWith(`${base}.stale-`))
        .sort();
      const newest = leftovers[leftovers.length - 1];
      if (newest) {
        fs.renameSync(path.join(dir, newest), file);
        sealAccount(file, account);
      }
    }
    if (/already exists/i.test(last) && fs.existsSync(file) && await accountOnChain(network, account)) return;
    await sleep(15000);
  }
  throw new Error(last || `faucet did not create ${account}`);
}

function fundSub(network, sponsor, account, amount) {
  const file = keyPath(network, sponsor);
  seal(file);
  near([
    'account', 'create-account', 'fund-myself', account, amount,
    'autogenerate-new-keypair', 'save-to-legacy-keychain',
    'sign-as', sponsor,
    'network-config', cliName(network),
    'sign-with-access-key-file', file,
    'send',
  ]);
  const created = keyPath(network, account);
  if (!fs.existsSync(created)) throw new Error(`subaccount key missing for ${account}`);
  sealAccount(created, account);
  say(`account ${account}`);
}

async function repairMissing(network, state, file) {
  const rows = [
    [state.accounts.b, 'mail', state.accounts.b && state.accounts.b.foundry, '4 NEAR'],
    [state.accounts.u, 'foundry', state.accounts.a && state.accounts.a.foundry, '1 NEAR'],
    [state.accounts.u, 'escrow', state.accounts.a && state.accounts.a.foundry, '0.3 NEAR'],
    [state.accounts.u, 'mail', state.accounts.a && state.accounts.a.foundry, '4 NEAR'],
  ];
  let changed = false;
  for (const [row, field, sponsor, amount] of rows) {
    if (!row || !row[field] || !sponsor) continue;
    if (await accountOnChain(network, row[field])) continue;
    const sub = `${row[field].split('.')[0]}.${sponsor}`;
    if (!(await accountOnChain(network, sub))) fundSub(network, sponsor, sub, amount);
    else sealAccount(keyPath(network, sub), sub);
    row[field] = sub;
    changed = true;
    saveState(file, state);
  }
  if (changed) say('missing accounts funded by a foundry from this run');
}

function deployAndDelete(network, account, wasm, args, gas) {
  const file = keyPath(network, account);
  seal(file);
  const key = readKeyFile(file);
  near([
    'transaction', 'construct-transaction', account, account,
    'add-action', 'deploy-contract', 'use-file', wasm,
    'with-init-call', 'new', 'json-args', JSON.stringify(args),
    'prepaid-gas', gas, 'attached-deposit', '0 NEAR',
    'add-action', 'delete-key', key.public_key,
    'skip', 'network-config', cliName(network),
    'sign-with-access-key-file', file, 'send',
  ]);
  say(`deployed ${account}`);
}

function deleteFullKey(network, account) {
  const file = keyPath(network, account);
  seal(file);
  const key = readKeyFile(file);
  near([
    'transaction', 'construct-transaction', account, account,
    'add-action', 'delete-key', key.public_key,
    'skip', 'network-config', cliName(network),
    'sign-with-access-key-file', file, 'send',
  ]);
}

function deployOnly(network, account, wasm, args, gas) {
  const file = keyPath(network, account);
  seal(file);
  near([
    'transaction', 'construct-transaction', account, account,
    'add-action', 'deploy-contract', 'use-file', wasm,
    'with-init-call', 'new', 'json-args', JSON.stringify(args),
    'prepaid-gas', gas, 'attached-deposit', '0 NEAR',
    'skip', 'network-config', cliName(network),
    'sign-with-access-key-file', file, 'send',
  ]);
}

async function poll(label, fn, ms = 90000) {
  const start = Date.now();
  let last = null;
  while (Date.now() - start < ms) {
    last = await fn();
    if (last) return last;
    await sleep(4000);
  }
  throw new Error(`${label} timed out: ${redact(JSON.stringify(last))}`);
}

async function chainTime(network) {
  let last;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await blockTimeNs({ network, bin: NEAR, rpcUrl: rpcFor(network) });
    } catch (error) {
      last = error;
      if (!transient(error)) throw error;
      await sleep(1500 * (attempt + 1));
    }
  }
  throw last;
}

async function waitPast(network, deadline) {
  for (;;) {
    const now = await chainTime(network);
    if (now > deadline) return;
    await sleep(5000);
  }
}

async function openDeal(network, seller, payerAccount, clientHex) {
  const word = nonce();
  const payload = JSON.stringify({
    client_pk: clientHex,
    price: PRICE.toString(),
    deliver_ns: Number(WINDOW),
    review_ns: Number(WINDOW),
    dispute_ns: Number(WINDOW),
    fund_ns: Number(WINDOW),
  });
  const key = readKeyFile(keyPath(network, seller.foundry));
  const signature = signHex(key.private_key, message(network, seller.escrow, 0, 'open', word, payload));
  const sent = await call(network, seller.foundry, seller.escrow, 'open', {
    payload, nonce: word, signature,
  }, '80 Tgas', '0.05 NEAR');
  const id = Number(sent.value);
  if (!Number.isInteger(id) || id <= 0) throw new Error(`open did not return a deal id (${sent.hash})`);
  return id;
}

async function fundDeal(network, seller, payer, dealId) {
  const word = nonce();
  const key = readKeyFile(keyPath(network, payer));
  const signature = signHex(key.private_key, message(network, seller.escrow, dealId, 'fund', word, payer));
  await call(network, payer, usdcFor(network), 'ft_transfer_call', {
    receiver_id: seller.escrow,
    amount: PRICE.toString(),
    memo: 'shop-matrix',
    msg: JSON.stringify({ deal_id: dealId, nonce: word, signature }),
  }, '180 Tgas', '1 yoctoNEAR');
  await poll(`fund ${dealId}`, async () => {
    const deal = await view(network, seller.escrow, 'get_deal', { deal_id: dealId });
    return deal && deal.state === 'Funded' ? deal : null;
  });
}

function balanceOf(raw) {
  if (raw == null || typeof raw === 'object') return 0n;
  return BigInt(raw);
}

async function withdrawIfAny(network, escrow, account, waitMs = 0) {
  let amount = balanceOf(await view(network, escrow, 'get_balance', { account_id: account }));
  const start = Date.now();
  while (amount === 0n && Date.now() - start < waitMs) {
    await sleep(4000);
    amount = balanceOf(await view(network, escrow, 'get_balance', { account_id: account }));
  }
  if (amount === 0n) return;
  await call(network, account, escrow, 'withdraw', {}, '180 Tgas', '1 yoctoNEAR');
  await poll(`withdraw ${account}`, async () => {
    const pending = await view(network, escrow, 'get_pending', { account_id: account });
    const left = await view(network, escrow, 'get_balance', { account_id: account });
    const balance = left == null ? 0n : BigInt(left);
    if (pending == null && balance === 0n) return true;
    return null;
  }, 120000);
}

async function pushSettle(network, seller, jobId) {
  const read = async () => {
    const jobs = await view(network, seller.mail, 'get_jobs', { status: null, from: 0, limit: 50 });
    if (!Array.isArray(jobs)) return null;
    return jobs.find((item) => item.id === jobId) || null;
  };
  const current = await read();
  if (current && (current.status === 'accepted' || current.status !== 'settling')) return current;
  try {
    await call(network, seller.foundry, seller.mail, 'retry_settle', { id: jobId }, '120 Tgas', '0 NEAR');
  } catch (error) {
    if (!/job is not settling/.test(String(error.message))) throw error;
  }
  return read();
}

async function signDeal(network, signer, escrow, dealId, action, payload) {
  const word = nonce();
  const key = readKeyFile(keyPath(network, signer));
  const signature = signHex(key.private_key, message(network, escrow, dealId, action, word, payload));
  return { nonce: word, signature };
}

async function bindJob(network, seller, payer, dealId, brief) {
  await call(network, payer, seller.mail, 'bind_job', { deal_id: dealId, brief }, '150 Tgas', '0 NEAR');
  return poll(`bind ${dealId}`, async () => {
    const jobs = await view(network, seller.mail, 'get_jobs', { status: null, from: 0, limit: 50 });
    if (!Array.isArray(jobs)) return null;
    return jobs.find((job) => job.escrow_id === dealId && job.buyer === payer) || null;
  });
}

async function seenDeal(network, seller, dealId, ready) {
  return poll(`deal ${dealId}`, async () => {
    const deal = await view(network, seller.escrow, 'get_deal', { deal_id: dealId });
    return deal && ready(deal) ? deal : null;
  });
}

async function releaseLateDelivery(network, seller, payer, result) {
  const jobs = await view(network, seller.mail, 'get_jobs', { status: null, from: 0, limit: 50 });
  if (!Array.isArray(jobs)) return;
  const prior = jobs.find((item) => item.buyer === payer && item.result === result && item.status === 'submitted');
  if (!prior) return;
  const deal = await view(network, seller.escrow, 'get_deal', { deal_id: prior.escrow_id });
  if (!deal || deal.state !== 'Delivered') return;
  const reviewEnds = BigInt(deal.review_ends_ns || 0);
  const jobEnds = BigInt(prior.expires_at || 0);
  const deadline = reviewEnds > jobEnds ? reviewEnds : jobEnds;
  const now = await chainTime(network);
  if (now <= deadline) await waitPast(network, deadline);
  await call(network, seller.foundry, seller.mail, 'release_timeout', { id: prior.id }, '200 Tgas', '0 NEAR');
  await poll(`late credit ${prior.id}`, async () => {
    const current = await pushSettle(network, seller, prior.id);
    return current && (current.status === 'accepted' || current.saw_credit) ? current : null;
  });
  await withdrawIfAny(network, seller.escrow, seller.foundry, 60000);
  await poll(`late accepted ${prior.id}`, async () => {
    const current = await pushSettle(network, seller, prior.id);
    return current && current.status === 'accepted' ? current : null;
  });
  say(`released late delivery ${prior.escrow_id}`);
}

async function happyJob(network, seller, payer, label) {
  const result = `result ${label}`;
  const hash = crypto.createHash('sha256').update(result).digest('hex');
  const priorJobs = await view(network, seller.mail, 'get_jobs', { status: null, from: 0, limit: 50 });
  if (Array.isArray(priorJobs)) {
    const finished = priorJobs.find((item) => item.buyer === payer && item.result === result && item.status === 'accepted');
    if (finished) return finished.escrow_id;
  }
  await releaseLateDelivery(network, seller, payer, result);
  const dealId = await openDeal(network, seller, payer, publicHexFromKey(readKeyFile(keyPath(network, payer)).private_key));
  await fundDeal(network, seller, payer, dealId);
  const job = await bindJob(network, seller, payer, dealId, `brief ${label}`);
  await call(network, seller.foundry, seller.mail, 'claim_job', { id: job.id }, '40 Tgas', '0 NEAR');
  await call(network, seller.foundry, seller.mail, 'submit_result', { id: job.id, result }, '40 Tgas', '0 NEAR');
  const delivered = await signDeal(network, seller.foundry, seller.escrow, dealId, 'deliver', hash);
  await call(network, seller.foundry, seller.escrow, 'deliver', {
    deal_id: dealId, nonce: delivered.nonce, payload: hash, signature: delivered.signature,
  }, '80 Tgas', '0 NEAR');
  const deal = await seenDeal(network, seller, dealId, (row) => row.deliverable_hash === hash);
  if (!deal) throw new Error(`buyer hash does not match the result on ${label}`);
  const row = await poll(`stored result ${label}`, async () => {
    const stored = await view(network, seller.mail, 'get_jobs', { status: null, from: 0, limit: 50 });
    if (!Array.isArray(stored)) return null;
    const found = stored.find((item) => item.id === job.id && item.result);
    if (!found) return null;
    const again = crypto.createHash('sha256').update(found.result).digest('hex');
    return again === hash ? found : null;
  });
  if (!row) throw new Error(`stored result hash does not match on ${label}`);
  const accepted = await signDeal(network, payer, seller.escrow, dealId, 'accept', '');
  await call(network, payer, seller.mail, 'accept', {
    id: job.id, nonce: accepted.nonce, signature: accepted.signature,
  }, '200 Tgas', '0 NEAR');
  await poll(`credit ${label}`, async () => {
    const current = await pushSettle(network, seller, job.id);
    return current && (current.status === 'accepted' || current.saw_credit) ? current : null;
  });
  await withdrawIfAny(network, seller.escrow, seller.foundry, 60000);
  await poll(`accepted ${label}`, async () => {
    const current = await pushSettle(network, seller, job.id);
    return current && current.status === 'accepted' ? current : null;
  });
  return dealId;
}

async function refundDeal(network, seller, payer, withMailbox) {
  const dealId = await openDeal(network, seller, payer, publicHexFromKey(readKeyFile(keyPath(network, payer)).private_key));
  await fundDeal(network, seller, payer, dealId);
  let job = null;
  if (withMailbox) job = await bindJob(network, seller, payer, dealId, 'refund this');
  const funded = await view(network, seller.escrow, 'get_deal', { deal_id: dealId });
  await waitPast(network, BigInt(funded.deliver_by_ns));
  await call(network, payer, seller.escrow, 'refund_late', { deal_id: dealId }, '40 Tgas', '0 NEAR');
  await withdrawIfAny(network, seller.escrow, payer, 60000);
  if (job) {
    await call(network, payer, seller.mail, 'refund_expired', { id: job.id }, '80 Tgas', '0 NEAR');
    await poll(`refunded job ${job.id}`, async () => {
      const jobs = await view(network, seller.mail, 'get_jobs', { status: null, from: 0, limit: 50 });
      const current = jobs.find((item) => item.id === job.id);
      return current && current.status === 'refunded' ? current : null;
    });
  }
  return dealId;
}

async function timeoutDeal(network, seller, payer, withMailbox) {
  const result = 'timeout result';
  const hash = crypto.createHash('sha256').update(result).digest('hex');
  const dealId = await openDeal(network, seller, payer, publicHexFromKey(readKeyFile(keyPath(network, payer)).private_key));
  await fundDeal(network, seller, payer, dealId);
  let job = null;
  if (withMailbox) {
    job = await bindJob(network, seller, payer, dealId, 'wait out the review');
    await call(network, seller.foundry, seller.mail, 'claim_job', { id: job.id }, '40 Tgas', '0 NEAR');
    await call(network, seller.foundry, seller.mail, 'submit_result', { id: job.id, result }, '40 Tgas', '0 NEAR');
  }
  const delivered = await signDeal(network, seller.foundry, seller.escrow, dealId, 'deliver', hash);
  await call(network, seller.foundry, seller.escrow, 'deliver', {
    deal_id: dealId, nonce: delivered.nonce, payload: hash, signature: delivered.signature,
  }, '80 Tgas', '0 NEAR');
  const deal = await seenDeal(network, seller, dealId, (row) => row.state === 'Delivered' && row.review_ends_ns);
  let deadline = BigInt(deal.review_ends_ns);
  if (job) deadline = deadline > BigInt(job.expires_at) ? deadline : BigInt(job.expires_at);
  await waitPast(network, deadline);
  if (job) {
    await call(network, seller.foundry, seller.mail, 'release_timeout', { id: job.id }, '200 Tgas', '0 NEAR');
    await poll(`timeout credit ${job.id}`, async () => {
      const current = await pushSettle(network, seller, job.id);
      return current && (current.status === 'accepted' || current.saw_credit) ? current : null;
    });
  } else {
    await call(network, payer, seller.escrow, 'release_after_timeout', { deal_id: dealId }, '40 Tgas', '0 NEAR');
  }
  await withdrawIfAny(network, seller.escrow, seller.foundry, 60000);
  if (job) {
    await poll(`timeout accepted ${job.id}`, async () => {
      const current = await pushSettle(network, seller, job.id);
      return current && current.status === 'accepted' ? current : null;
    });
  }
  return dealId;
}

async function cosign(network, seller, payer, bps) {
  const dealId = await openDeal(network, seller, payer, publicHexFromKey(readKeyFile(keyPath(network, payer)).private_key));
  await fundDeal(network, seller, payer, dealId);
  const word = nonce();
  const payload = String(bps);
  const creatorKey = readKeyFile(keyPath(network, seller.foundry));
  const clientKey = readKeyFile(keyPath(network, payer));
  const text = message(network, seller.escrow, dealId, 'settle', word, payload);
  await call(network, payer, seller.escrow, 'settle', {
    deal_id: dealId,
    nonce: word,
    split_bps: bps,
    creator_signature: signHex(creatorKey.private_key, text),
    client_signature: signHex(clientKey.private_key, text),
  }, '80 Tgas', '0 NEAR');
  if (bps > 0) await withdrawIfAny(network, seller.escrow, seller.foundry, 60000);
  if (bps < 10000) await withdrawIfAny(network, seller.escrow, payer, 60000);
  return dealId;
}

async function arbiterSplit(network, seller, payer) {
  const hash = crypto.createHash('sha256').update('arbiter result').digest('hex');
  const dealId = await openDeal(network, seller, payer, publicHexFromKey(readKeyFile(keyPath(network, payer)).private_key));
  await fundDeal(network, seller, payer, dealId);
  const delivered = await signDeal(network, seller.foundry, seller.escrow, dealId, 'deliver', hash);
  await call(network, seller.foundry, seller.escrow, 'deliver', {
    deal_id: dealId, nonce: delivered.nonce, payload: hash, signature: delivered.signature,
  }, '80 Tgas', '0 NEAR');
  const disputed = await signDeal(network, payer, seller.escrow, dealId, 'dispute', '');
  await call(network, payer, seller.escrow, 'dispute', {
    deal_id: dealId, nonce: disputed.nonce, signature: disputed.signature,
  }, '40 Tgas', '0 NEAR');
  await call(network, seller.arbiter, seller.escrow, 'resolve_dispute', {
    deal_id: dealId, creator_bps: 7000,
  }, '40 Tgas', '1 yoctoNEAR');
  await withdrawIfAny(network, seller.escrow, seller.foundry, 60000);
  await withdrawIfAny(network, seller.escrow, payer, 60000);
  return dealId;
}

async function splitTimeout(network, seller, payer) {
  const hash = crypto.createHash('sha256').update('timeout split').digest('hex');
  const dealId = await openDeal(network, seller, payer, publicHexFromKey(readKeyFile(keyPath(network, payer)).private_key));
  await fundDeal(network, seller, payer, dealId);
  const delivered = await signDeal(network, seller.foundry, seller.escrow, dealId, 'deliver', hash);
  await call(network, seller.foundry, seller.escrow, 'deliver', {
    deal_id: dealId, nonce: delivered.nonce, payload: hash, signature: delivered.signature,
  }, '80 Tgas', '0 NEAR');
  const disputed = await signDeal(network, payer, seller.escrow, dealId, 'dispute', '');
  await call(network, payer, seller.escrow, 'dispute', {
    deal_id: dealId, nonce: disputed.nonce, signature: disputed.signature,
  }, '40 Tgas', '0 NEAR');
  const deal = await seenDeal(network, seller, dealId, (row) => row.state === 'Disputed' && row.dispute_ends_ns);
  await waitPast(network, BigInt(deal.dispute_ends_ns));
  await call(network, payer, seller.escrow, 'resolve_dispute_timeout', { deal_id: dealId }, '40 Tgas', '0 NEAR');
  await withdrawIfAny(network, seller.escrow, seller.foundry, 60000);
  await withdrawIfAny(network, seller.escrow, payer, 60000);
  return dealId;
}

function pageText(page) {
  if (!page || page.body == null) throw new Error('directory page is empty');
  if (typeof page.body === 'string') return Buffer.from(page.body, 'base64').toString('utf8');
  if (Array.isArray(page.body)) return Buffer.from(page.body).toString('utf8');
  throw new Error('directory page body is unreadable');
}

function sellerOf(state, name) {
  return state.accounts[name];
}

async function runCell(network, state, outcome, payer, sellerName, mailbox) {
  const seller = sellerOf(state, sellerName);
  if (payer === seller.foundry) {
    const word = nonce();
    const own = publicHexFromKey(readKeyFile(keyPath(network, payer)).private_key);
    const payload = JSON.stringify({
      client_pk: own,
      price: PRICE.toString(),
      deliver_ns: Number(WINDOW),
      review_ns: Number(WINDOW),
      dispute_ns: Number(WINDOW),
      fund_ns: Number(WINDOW),
    });
    const key = readKeyFile(keyPath(network, payer));
    const signature = signHex(key.private_key, message(network, seller.escrow, 0, 'open', word, payload));
    let failed = false;
    try {
      await call(network, payer, seller.escrow, 'open', { payload, nonce: word, signature }, '80 Tgas', '0.05 NEAR');
    } catch (error) {
      failed = /client key and creator key must differ/.test(String(error.message));
      if (!failed) throw error;
    }
    if (!failed) throw new Error('same key was accepted');
    return 'same-key rejected';
  }
  let balance = await usdc(network, payer);
  if (balance < PRICE) {
    const started = Date.now();
    while (balance < PRICE && Date.now() - started < 12000) {
      await sleep(4000);
      balance = await usdc(network, payer);
    }
  }
  if (balance < PRICE) return 'skip balance';
  if (outcome === 'refund') await refundDeal(network, seller, payer, mailbox);
  else if (outcome === 'cosign0') await cosign(network, seller, payer, 0);
  else if (outcome === 'happy') await happyJob(network, seller, payer, `${payer}-${sellerName}`);
  else if (outcome === 'timeout') await timeoutDeal(network, seller, payer, mailbox);
  else if (outcome === 'arbiter') await arbiterSplit(network, seller, payer);
  else if (outcome === 'splitTimeout') await splitTimeout(network, seller, payer);
  else if (outcome === 'cosignAll') await cosign(network, seller, payer, 10000);
  else throw new Error(`unknown outcome ${outcome}`);
  return 'ok';
}

async function dustRefund(network, dust, mailbox) {
  const before = await usdc(network, dust);
  await call(network, dust, usdcFor(network), 'ft_transfer_call', {
    receiver_id: mailbox,
    amount: '1',
    memo: 'shop-matrix',
    msg: 'not a job',
  }, '80 Tgas', '1 yoctoNEAR');
  await poll('mailbox refund', async () => {
    const now = await usdc(network, dust);
    return now === before ? true : null;
  });
}

async function sweepCredits(network, escrows, accounts) {
  for (const escrow of escrows) {
    for (const account of accounts) {
      const amount = balanceOf(await view(network, escrow, 'get_balance', { account_id: account }));
      if (amount === 0n) continue;
      await withdrawIfAny(network, escrow, account);
      say(`withdrew ${account} from ${escrow}`);
    }
  }
}

async function directoryCheck(network, state) {
  const dir = state.accounts.dir;
  const listed = await poll('directory list', async () => {
    const shops = await view(network, dir, 'get_shops', { from: 0, limit: 50 });
    if (!Array.isArray(shops)) return null;
    const ids = shops.map((shop) => shop.account);
    if (!ids.includes(state.accounts.a.mail) || !ids.includes(state.accounts.b.mail)) return null;
    return shops;
  }, 180000);
  const ids = listed.map((shop) => shop.account);
  if (ids.includes(state.accounts.u.mail)) throw new Error('unregistered shop is on the list');
  const page = await view(network, dir, 'web4_get', { request: { path: '/' } });
  const body = pageText(page);
  const need = [
    'id="net-mainnet" checked',
    '>Mainnet</label>',
    '>Testnet</label>',
    'Live on NEAR mainnet',
    'No mainnet shops.',
    'data-network="testnet"',
  ];
  for (const piece of need) {
    if (!body.includes(piece)) throw new Error(`directory page is missing ${piece}`);
  }
  if (!body.includes(`data-network="testnet"`) || !body.includes(state.accounts.a.mail) || !body.includes(state.accounts.b.mail)) {
    throw new Error('directory page is missing a registered shop');
  }
  if (body.includes(state.accounts.u.mail)) throw new Error('directory page lists the shop that did not register');
  if (body.includes('id="net-testnet" checked')) throw new Error('testnet is the default list');
  say(`directory ${dir} lists ${ids.join(' ')}`);
}

function account(prefix, role) {
  return `n${prefix}${role}.testnet`;
}

async function buildWorld(network, state, wasm, deposit, file) {
  const id = (role) => account(state.prefix, role);
  if (!state.accounts.dir) {
    const roles = ['dir', 'af', 'aa', 'ae', 'av', 'am', 'bf', 'ba', 'be', 'bv', 'bm', 'uf', 'ue', 'um'];
    for (const role of roles) {
      await faucet(network, id(role));
    }
    state.accounts.dir = id('dir');
    state.accounts.a = { foundry: id('af'), arbiter: id('aa'), escrow: id('ae'), vault: id('av'), mail: id('am') };
    state.accounts.b = { foundry: id('bf'), arbiter: id('ba'), escrow: id('be'), vault: id('bv'), mail: id('bm') };
    state.accounts.u = { foundry: id('uf'), escrow: id('ue'), mail: id('um') };
    saveState(file, state);
  }
  for (const id of namedIds(state)) {
    if (await accountOnChain(network, id)) await faucet(network, id);
  }
  await repairMissing(network, state, file);
  const token = usdcFor(network);
  const shops = [
    ['a', 'Agent A', 'Research', state.accounts.dir],
    ['b', 'Agent B', 'Tools', state.accounts.dir],
    ['u', 'Off list', 'Hidden', null],
  ];
  if (!state.deployed) state.deployed = {};
  if (!state.deployed.dir) {
    deployAndDelete(network, state.accounts.dir, wasm.directory, {}, '100 Tgas');
    state.deployed.dir = true;
    saveState(file, state);
  }
  for (const [name, title, category, directory] of shops) {
    const shop = state.accounts[name];
    if (!state.deployed[`${name}-escrow`] && name !== 'u') {
      const creatorPk = publicHexFromKey(readKeyFile(keyPath(network, shop.foundry)).private_key);
      deployAndDelete(network, shop.escrow, wasm.escrow, {
        token_id: token,
        arbiter_id: shop.arbiter,
        creator_id: shop.foundry,
        creator_pk: creatorPk,
        chain_id: network,
        min_window_ns: Number(MIN_WINDOW),
      }, '100 Tgas');
      state.deployed[`${name}-escrow`] = true;
      saveState(file, state);
    }
    if (!state.deployed[`${name}-vault`] && name !== 'u') {
      deployOnly(network, shop.vault, wasm.vault, {
        token_id: token,
        owner_id: shop.foundry,
        per_tx_cap: PRICE.toString(),
        budget_limit: null,
        budget_period_ns: null,
        cooldown_ns: 0,
        approval_threshold: null,
        max_open_approvals: 1,
      }, '100 Tgas');
      const agent = ed25519Pair();
      const agentFile = path.join(os.homedir(), '.near-credentials', network, `${shop.vault}.agent.json`);
      fs.writeFileSync(agentFile, `${JSON.stringify({
        account_id: shop.vault,
        public_key: agent.publicKey,
        private_key: agent.privateKey,
      })}\n`, { mode: 0o600 });
      seal(agentFile);
      shop.agentKeyFile = agentFile;
      await call(network, shop.foundry, shop.vault, 'add_agent_key', {
        public_key: agent.publicKey,
      }, '80 Tgas', '1 yoctoNEAR');
      deleteFullKey(network, shop.vault);
      state.deployed[`${name}-vault`] = true;
      saveState(file, state);
      say(`deployed ${shop.vault}`);
    }
    if (!state.deployed[`${name}-mail`]) {
      const foundryPk = publicHexFromKey(readKeyFile(keyPath(network, shop.foundry)).private_key);
      deployAndDelete(network, shop.mail, wasm.mailbox, mailboxNewArgs({
        network,
        mailbox: shop.mail,
        escrow: shop.escrow,
        payee: null,
        foundry: shop.foundry,
        foundryPk,
        claimWindowNs: Number(WINDOW),
        submitWindowNs: Number(WINDOW),
        directory,
        displayName: title,
        serviceUrl: 'https://docs.0xray.dev/near/reference',
        githubUrl: 'https://github.com/0xRayAI/xray',
        xUrl: 'https://x.com/0xRayAI',
        category,
      }), '250 Tgas');
      state.deployed[`${name}-mail`] = true;
      saveState(file, state);
    }
    if (directory) await ensureListed(network, directory, shop.mail, shop.foundry);
    const holders = name === 'u' ? [shop.mail] : [shop.escrow, shop.foundry, shop.vault, shop.mail, shop.arbiter];
    for (const holder of holders) {
      if (state.storage && state.storage[holder]) continue;
      await ensureStorage(network, shop.foundry, holder, deposit);
      state.storage = state.storage || {};
      state.storage[holder] = true;
      saveState(file, state);
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.network !== 'testnet' && args.network !== 'mainnet') throw new Error('network must be testnet or mainnet');
  if (args.network === 'mainnet' && process.env.NEAR_SPEND_GO !== '1') {
    say('mainnet is the default. No transaction was sent. Pass --network testnet to run the rehearsal.');
    process.exit(2);
  }
  for (const accountId of [...args.consumers, args.dust].filter(Boolean)) {
    if (BLOCKED.has(accountId)) throw new Error(`${accountId} is not a payer in this run`);
    if (!fs.existsSync(keyPath(args.network, accountId))) throw new Error(`key file is missing for ${accountId}`);
  }
  if (args.network === 'testnet' && args.consumers.length < 2) throw new Error('name at least two consumers');
  const wasm = {
    directory: args.directoryWasm,
    mailbox: args.mailboxWasm,
    escrow: args.escrowWasm,
    vault: args.vaultWasm,
  };
  for (const file of Object.values(wasm)) {
    if (!file || !fs.existsSync(file)) throw new Error(`wasm file is missing: ${file || 'unset'}`);
  }
  const state = loadState(args.state);
  state.network = args.network;
  const deposit = await storageBounds(args.network);
  await buildWorld(args.network, state, wasm, deposit, args.state);
  saveState(args.state, state);
  for (const [id, value] of Object.entries(state.done || {})) {
    if (value === 'skip balance') delete state.done[id];
  }
  saveState(args.state, state);
  const sellers = ['a', 'b'];
  const payers = [
    ...args.consumers,
    state.accounts.a.foundry,
    state.accounts.b.foundry,
  ];
  const escrows = [state.accounts.a.escrow, state.accounts.b.escrow];
  await sweepCredits(args.network, escrows, payers);
  const outcomes = ['refund', 'cosign0', 'happy', 'timeout', 'arbiter', 'splitTimeout', 'cosignAll'];
  const cover = [
    ['refund', args.consumers[0], 'b', true],
    ['refund', args.consumers[1], 'a', false],
    ['refund', args.consumers[2] || args.consumers[0], 'a', false],
    ['cosign0', args.consumers[0], 'a', false],
    ['happy', args.consumers[1], 'a', true],
    ['happy', state.accounts.a.foundry, 'b', true],
    ['happy', state.accounts.b.foundry, 'a', true],
    ['timeout', args.consumers[0], 'a', true],
    ['arbiter', args.consumers[1], 'b', false],
    ['splitTimeout', (args.consumers[2] || args.consumers[1]), 'b', false],
    ['cosignAll', state.accounts.a.foundry, 'b', false],
  ];
  async function once(outcome, payer, sellerName, mailbox) {
    const id = `${outcome}:${payer}:${sellerName}`;
    if (state.done[id]) return;
    say(`cell ${id}`);
    const result = await runCell(args.network, state, outcome, payer, sellerName, mailbox);
    state.done[id] = result;
    saveState(args.state, state);
    say(`cell ${id} ${result}`);
  }
  if (!state.done['same-key:a']) {
    say('cell same-key:a');
    state.done['same-key:a'] = await runCell(args.network, state, 'happy', state.accounts.a.foundry, 'a', false);
    saveState(args.state, state);
  }
  if (!state.done['same-key:b']) {
    say('cell same-key:b');
    state.done['same-key:b'] = await runCell(args.network, state, 'happy', state.accounts.b.foundry, 'b', false);
    saveState(args.state, state);
  }
  if (args.dust && !state.done.dust) {
    say('cell dust');
    await dustRefund(args.network, args.dust, state.accounts.a.mail);
    state.done.dust = 'ok';
    saveState(args.state, state);
  }
  for (const shop of ['a', 'b']) {
    const id = `ping:${shop}`;
    if (state.done[id]) continue;
    const seller = state.accounts[shop];
    const sent = await callKey(args.network, seller.vault, seller.agentKeyFile, seller.vault, 'ping', {}, '20 Tgas', '0 NEAR');
    if (sent.value !== true) throw new Error(`ping did not return true for ${seller.vault}`);
    state.done[id] = 'ok';
    saveState(args.state, state);
    say(`cell ${id} ok`);
  }
  for (const [outcome, payer, sellerName, mailbox] of cover) {
    if (!payer) continue;
    await once(outcome, payer, sellerName, mailbox);
  }
  for (let pass = 0; pass < 2; pass += 1) {
    await sweepCredits(args.network, escrows, payers);
    for (const outcome of outcomes) {
      for (const payer of payers) {
        for (const sellerName of sellers) {
          const id = `${outcome}:${payer}:${sellerName}`;
          if (state.done[id]) continue;
          const seller = state.accounts[sellerName];
          if (payer !== seller.foundry) {
            const balance = await usdc(args.network, payer);
            if (balance < PRICE) continue;
          }
          await once(outcome, payer, sellerName, false);
        }
      }
    }
  }
  for (const outcome of outcomes) {
    for (const payer of payers) {
      for (const sellerName of sellers) {
        const id = `${outcome}:${payer}:${sellerName}`;
        if (!state.done[id]) state.done[id] = payer === state.accounts[sellerName].foundry ? 'same-key rejected' : 'skip balance';
      }
    }
  }
  if (!state.done.pay) {
    const funder = state.accounts.b.foundry;
    const balance = await usdc(args.network, funder);
    if (balance >= PRICE) {
      const before = await usdc(args.network, args.consumers[0]);
      await call(args.network, funder, usdcFor(args.network), 'ft_transfer', {
        receiver_id: state.accounts.b.vault,
        amount: PRICE.toString(),
        memo: 'shop-matrix',
      }, '40 Tgas', '1 yoctoNEAR');
      await poll('vault funded', async () => {
        const held = await usdc(args.network, state.accounts.b.vault);
        return held >= PRICE ? true : null;
      });
      await callKey(args.network, state.accounts.b.vault, state.accounts.b.agentKeyFile, state.accounts.b.vault, 'pay', {
        receiver_id: args.consumers[0],
        amount: PRICE.toString(),
        memo: 'shop-matrix-pay',
      }, '120 Tgas', '0 NEAR');
      await poll('vault pay', async () => {
        const now = await usdc(args.network, args.consumers[0]);
        return now >= before + PRICE ? true : null;
      });
      state.done.pay = 'ok';
    } else {
      state.done.pay = 'skip balance';
    }
    saveState(args.state, state);
    say(`cell pay ${state.done.pay}`);
  }
  await directoryCheck(args.network, state);
  for (const accountId of [state.accounts.dir, state.accounts.a.escrow, state.accounts.a.mail, state.accounts.b.escrow, state.accounts.b.mail, state.accounts.u.mail]) {
    const count = await keyCount(args.network, accountId);
    if (count !== 0) throw new Error(`${accountId} still has ${count} access keys`);
  }
  for (const shop of ['a', 'b']) {
    const count = await keyCount(args.network, state.accounts[shop].vault);
    if (count !== 1) throw new Error(`${state.accounts[shop].vault} has ${count} access keys`);
  }
  saveState(args.state, state);
  const counts = {};
  for (const value of Object.values(state.done)) counts[value] = (counts[value] || 0) + 1;
  say(`receipt ${JSON.stringify(counts)}`);
  say(`directory https://${state.accounts.dir}.page/`);
  const failed = Object.entries(state.done).filter(([, value]) => value !== 'ok' && value !== 'skip balance' && value !== 'same-key rejected');
  if (failed.length) {
    say(failed.map(([id, value]) => `${id} ${value}`).join('\n'));
    process.exit(1);
  }
}

main().catch((error) => {
  say(error && error.stack ? error.stack : String(error));
  process.exit(1);
});
