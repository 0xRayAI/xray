'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const { escrowCall, escrowMessage } = require('./near-escrow.cjs');
const { USDC, USDC_MAINNET, networkOf, usdcFor, readKeyFile, rememberRow, signHex, submit, viewAccount, viewFunction, installLegacyKey, removeLegacyKey } = require('./near-tx.cjs');

// The shop is this mailbox. The vault is the same contract. The payee is set in new.
// The hire form is ft_transfer_call of 1000000 with the text. A short, empty, or
// over-280 message is returned. A plain transfer is not a job. withdraw_surplus
// sends that leftover to the payee. Open jobs stay put. The list charges 0.
// bind_job still posts a job funded on the escrow. refund_expired records that refund.

const MAILBOX_USAGE = 'grok-bot near-mailbox <init|deploy|storage|post|claim|submit|withdraw|accept|refund|refund-hire|release|retry|jobs|prove> --mailbox <account> --escrow <account> --signer <account> --key <cold.json> [--network testnet|mainnet] [--proposal <text> --verdict <VERDICT>] [--yes]';
const SHARED_RECEIPT = 'registry.0xrayai.near';
const SHARED_WRITER = '0xrayai.near';
const TESTNET_JUDGE = 'sc1203judge.testnet';
const TESTNET_RECEIPT = 'sc1204final.testnet';
const STEPS = ['escrow', 'withdraw', 'transfer'];

function take(argv, index, flag) {
  const value = argv[index + 1];
  if (!value || value.startsWith('-')) {
    const err = new Error(`${flag} needs a value\n${MAILBOX_USAGE}`);
    err.code = 'USAGE';
    throw err;
  }
  return value;
}

function parseNearMailboxArgs(argv) {
  const out = {
    help: false,
    action: null,
    mailbox: null,
    escrow: null,
    signer: null,
    keyFile: null,
    payoutKey: null,
    creator: null,
    buyer: null,
    brief: null,
    price: null,
    deal: null,
    job: null,
    result: null,
    payee: null,
    payload: null,
    nonce: null,
    signature: null,
    network: null,
    cwd: null,
    foundry: null,
    foundryPk: null,
    judge: null,
    receipt: null,
    directory: null,
    displayName: null,
    serviceUrl: null,
    githubUrl: null,
    xUrl: null,
    category: null,
    dynamoCitation: null,
    proposal: null,
    verdict: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      out.help = true;
      continue;
    }
    if (arg === '--yes') {
      out.yes = true;
      continue;
    }
    if (!arg.startsWith('-') && !out.action) {
      out.action = arg;
      continue;
    }
    const flags = ['--mailbox', '--escrow', '--signer', '--key', '--payout-key', '--creator', '--buyer', '--brief', '--price', '--deal', '--job', '--result', '--payee', '--payload', '--nonce', '--signature', '--network', '--cwd', '--foundry', '--foundry-pk', '--judge', '--receipt', '--directory', '--name', '--service', '--github', '--x', '--category', '--citation', '--wasm', '--proposal', '--verdict'];
    if (flags.includes(arg)) {
      const value = take(argv, i, arg);
      if (arg === '--mailbox') out.mailbox = value;
      else if (arg === '--escrow') out.escrow = value;
      else if (arg === '--signer') out.signer = value;
      else if (arg === '--key') out.keyFile = value;
      else if (arg === '--payout-key') out.payoutKey = value;
      else if (arg === '--creator') out.creator = value;
      else if (arg === '--buyer') out.buyer = value;
      else if (arg === '--brief') out.brief = value;
      else if (arg === '--price') out.price = value;
      else if (arg === '--deal') out.deal = value;
      else if (arg === '--job') out.job = value;
      else if (arg === '--result') out.result = value;
      else if (arg === '--payee') out.payee = value;
      else if (arg === '--payload') out.payload = value;
      else if (arg === '--nonce') out.nonce = value;
      else if (arg === '--signature') out.signature = value;
      else if (arg === '--network') out.network = value;
      else if (arg === '--foundry') out.foundry = value;
      else if (arg === '--foundry-pk') out.foundryPk = value;
      else if (arg === '--judge') out.judge = value;
      else if (arg === '--receipt') out.receipt = value;
      else if (arg === '--directory') out.directory = value;
      else if (arg === '--name') out.displayName = value;
      else if (arg === '--service') out.serviceUrl = value;
      else if (arg === '--github') out.githubUrl = value;
      else if (arg === '--x') out.xUrl = value;
      else if (arg === '--category') out.category = value;
      else if (arg === '--citation') out.dynamoCitation = value;
      else if (arg === '--wasm') out.wasm = value;
      else if (arg === '--proposal') out.proposal = value;
      else if (arg === '--verdict') out.verdict = value;
      else out.cwd = value;
      i += 1;
      continue;
    }
    const err = new Error(`unknown argument ${arg}\n${MAILBOX_USAGE}`);
    err.code = 'USAGE';
    throw err;
  }
  return out;
}

function mailboxNewArgs(opts = {}) {
  const network = opts.print ? networkName(opts.network || 'testnet') : networkOf({ network: opts.network || 'testnet' });
  let judge = opts.judge || null;
  let receipt = opts.receiptContract || opts.receipt || null;
  if (!judge || !receipt) {
    if (network !== 'testnet') throw new Error('mainnet mailbox needs a judge and a receipt contract');
    judge = judge || TESTNET_JUDGE;
    receipt = receipt || TESTNET_RECEIPT;
  }
  const mailbox = String(opts.mailbox || opts.mailboxId || '');
  if (mailbox && (judge === mailbox || receipt === mailbox)) {
    throw new Error('judge and receipt must differ from the mailbox');
  }
  if (!opts.escrow) throw new Error('escrow is required');
  if (!opts.foundry) throw new Error('foundry is required');
  if (!/^[0-9a-f]{64}$/.test(opts.foundryPk || '')) throw new Error('foundry_pk must be 64 hex chars');
  return {
    escrow_account: opts.escrow,
    token_id: usdcFor(network),
    payee: opts.payee || null,
    foundry_id: opts.foundry,
    foundry_pk: opts.foundryPk,
    claim_window_ns: Number(opts.claimWindowNs || 86400000000000),
    submit_window_ns: Number(opts.submitWindowNs || 86400000000000),
    network,
    dynamo_citation: opts.dynamoCitation || null,
    directory_account: opts.directory || null,
    display_name: opts.displayName || null,
    service_url: opts.serviceUrl || null,
    github_url: opts.githubUrl || null,
    x_url: opts.xUrl || null,
    category: opts.category || null,
    judge,
    receipt_contract: receipt,
  };
}

function networkName(value) {
  if (!value || value === 'testnet') return 'testnet';
  if (value === 'mainnet') return 'mainnet';
  throw new Error('network is testnet or mainnet');
}

function mailboxWasm(explicit) {
  if (explicit) return explicit;
  const packed = path.join(__dirname, 'foundry_mailbox.wasm');
  const source = path.join(__dirname, '../near/mailbox/foundry_mailbox.wasm');
  if (fs.existsSync(packed)) return packed;
  return source;
}

function deployPlan(opts = {}) {
  const network = networkName(opts.network);
  const mailbox = String(opts.mailbox || '');
  if (!mailbox) throw new Error('mailbox is required');
  const wasm = mailboxWasm(opts.wasm);
  const init = mailboxNewArgs({ ...opts, network, mailbox, print: true });
  const argv = [
    'contract', 'deploy', mailbox,
    'use-file', wasm,
    'with-init-call', 'new',
    'json-args', JSON.stringify(init),
    'prepaid-gas', '250 Tgas',
    'attached-deposit', '0 NEAR',
    'network-config', network,
    'sign-with-legacy-keychain',
    'send',
  ];
  return { network, wasm, present: fs.existsSync(wasm), command: ['near', ...argv].join(' '), argv };
}

function withdrawCall(opts = {}) {
  if (!opts.job && opts.job !== 0) throw new Error('job is required');
  return {
    signerId: opts.signer,
    receiverId: opts.mailbox,
    method: 'withdraw_paid',
    args: { id: Number(opts.job) },
    gas: '100 Tgas',
    deposit: '0 NEAR',
  };
}

function storageCall(opts = {}) {
  const network = networkName(opts.network);
  return {
    signerId: opts.signer || opts.mailbox,
    receiverId: usdcFor(network),
    method: 'storage_deposit',
    // --payee registers the wallet withdraw_paid sends to. Without it the shop itself is registered.
    args: { account_id: opts.payee || opts.mailbox },
    gas: '30 Tgas',
    deposit: '0.00125 NEAR',
  };
}

// One NEAR byte of state costs 10^19 yocto. 100 Tgas of gas is about 0.01 NEAR.
const STORAGE_YOCTO_PER_BYTE = 10n ** 19n;
const MIN_FREE_YOCTO = 2n * 10n ** 22n;

function freeYocto(account) {
  if (!account || account.amount == null) return 0n;
  const used = BigInt(account.storage_usage || 0) * STORAGE_YOCTO_PER_BYTE;
  const amount = BigInt(account.amount);
  return amount > used ? amount - used : 0n;
}

function nearText(yocto) {
  const whole = yocto / 10n ** 24n;
  const part = (yocto % 10n ** 24n).toString().padStart(24, '0').slice(0, 4);
  return `${whole}.${part}`;
}

async function readJob(mailbox, id, opts) {
  const rows = await viewFunction(mailbox, 'get_jobs', { status: null, from: Number(id), limit: 1 }, opts);
  const job = Array.isArray(rows) ? rows.find((row) => Number(row.id) === Number(id)) : null;
  if (!job) throw new Error(`job ${id} is not on ${mailbox}`);
  return job;
}

/**
 * Checks what made withdraw_paid fail on storage before it is sent:
 * the payee must hold USDC storage, and the signer and the shop must each keep
 * 0.02 NEAR above the NEAR their stored bytes lock. A redeploy grows that lock.
 */
async function withdrawPreflight(opts) {
  const job = await readJob(opts.mailbox, opts.job, opts);
  if (Number(job.escrow_id) !== 0) throw new Error(`job ${job.id} pays through the escrow`);
  if (job.status !== 'submitted') throw new Error(`job ${job.id} is ${job.status}, not submitted`);
  const payee = (await viewFunction(opts.mailbox, 'get_payee', {}, opts)) || (await viewFunction(opts.mailbox, 'get_foundry', {}, opts));
  const token = usdcFor(opts.network);
  const stored = await viewFunction(token, 'storage_balance_of', { account_id: payee }, opts);
  if (!stored) {
    throw new Error(`payee ${payee} has no USDC storage. Run near-mailbox storage --mailbox ${opts.mailbox} --payee ${payee} --signer <funded account> first`);
  }
  const accounts = [...new Set([opts.signer, opts.mailbox].filter(Boolean))];
  for (const id of accounts) {
    const free = freeYocto(await viewAccount(id, opts));
    if (free < MIN_FREE_YOCTO) {
      throw new Error(`${id} has ${nearText(free)} NEAR above its storage lock. Send it at least 0.1 NEAR before withdraw_paid`);
    }
  }
  return { job, payee };
}

function u256(value) {
  return Buffer.from(BigInt(value).toString(16).padStart(64, '0'), 'hex');
}

function hexWord(hash) {
  return Buffer.from(String(hash).replace(/^0x/, ''), 'hex');
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

/**
 * The shared registry hashes 256 bytes: the proposal hash, the time, the fixed
 * scores it stores, and the previous container hash. The mailbox then accepts
 * `<proposal>\n\nDynamo <VERDICT>. Citation <hash>.` Same layout as the scout listener.
 */
function registryProof(input) {
  const verdict = String(input.verdict || '');
  if (!/^[A-Z_]+$/.test(verdict)) throw new Error('verdict is PASS, NEEDS_REVISION or another upper-case word');
  const proposal = String(input.proposal || '').trim();
  if (!proposal) throw new Error('proposal is required');
  const timestamp = Number(input.timestamp);
  if (!Number.isInteger(timestamp) || timestamp <= 0) throw new Error('timestamp is required');
  if (!/^(0x)?[0-9a-f]{64}$/.test(String(input.previous || ''))) throw new Error('registry has no previous hash');
  const proposalHash = `0x${sha256Hex(proposal)}`;
  const containerId = `0x${sha256Hex(`${proposalHash}${timestamp}`)}`;
  const preimage = Buffer.concat([
    hexWord(proposalHash),
    u256(timestamp),
    u256('500000000000000000'),
    u256('250000000000000000'),
    u256('500000000000000000'),
    u256(0),
    u256(444444444),
    hexWord(input.previous),
  ]);
  if (preimage.length !== 256) throw new Error('proof preimage is not 256 bytes');
  const bare = sha256Hex(preimage);
  const result = `${proposal}\n\nDynamo ${verdict}. Citation ${bare}.`;
  if (Buffer.byteLength(result) > 280) throw new Error('proof result is over 280 bytes');
  return {
    result,
    args: {
      mailbox: input.mailbox,
      job_id: Number(input.job),
      result,
      proposal,
      container_id: containerId,
      timestamp,
      proposal_hash: proposalHash,
      solar_snapshot: { timestamp: 1700000000, activity_level: 'quiet', xray_flux: '0', kp_index: '0', proton_flux: '0', magnetometer: '0', solar_tdf: '0' },
      resonance_profile: { full_box_7d_composite: '500000000000000000', full_box_7d_verdict: verdict, wave_proximity: '0', phase_alignment: '0', calibrated_vortex: '0', calibrated_sync: '0', neural_proximity: '0', neural_vortex: '0', gematria_resonance: '250000000000000000', structural_resonance: '0', verdict, confidence: '0' },
      moral_overlay: { trinitarium_moral_score: '500000000000000000', virtue_alignment: '0', moral_safety: '0', intent_alignment: '0', trinitarium_gematria_fusion: '0', moral_numerological_tension: 'Mild' },
      hammer_reason: 'hammer',
      container_hash: `0x${bare}`,
      source: 'agent',
    },
  };
}

/** The line a stored proof already proves, or null when the row does not match this proposal. */
function storedResult(proposal, row) {
  if (!row || !row.verdict || !row.container_hash || !row.result_hash) return null;
  const bare = String(row.container_hash).replace(/^0x/, '');
  const want = String(row.result_hash).replace(/^0x/, '');
  const result = `${String(proposal).trim()}\n\nDynamo ${row.verdict}. Citation ${bare}.`;
  return sha256Hex(result) === want ? result : null;
}

function proofPath(opts = {}) {
  const receipt = opts.receipt || SHARED_RECEIPT;
  const signer = opts.signer || '';
  if (receipt === SHARED_RECEIPT && signer !== SHARED_WRITER) {
    return {
      ok: false,
      text: `${SHARED_RECEIPT} accepts store_for_job from ${SHARED_WRITER} only. An outside shop cannot get paid on that registry. Set --receipt to agentdir.near and --judge to the owner's account. Those two cannot be the same account. near-mailbox prove --result sends store_for_job when you add NEAR_SPEND_GO=1 and --yes.`,
    };
  }
  return {
    ok: true,
    text: `The signer ${signer || 'you name with --signer'} calls store_for_job on ${receipt} before submit_result. Pass --result and --yes to send it. The stored result hash has to match the job text.`,
  };
}

function proofCall(opts = {}) {
  if (!opts.mailbox) throw new Error('mailbox is required');
  if (!opts.job && opts.job !== 0) throw new Error('job is required');
  if (!opts.result) throw new Error('result is required');
  if (!opts.receipt) throw new Error('receipt is required');
  if (!opts.signer) throw new Error('signer is required');
  const path = proofPath(opts);
  if (!path.ok) throw new Error(path.text);
  return {
    signerId: opts.signer,
    receiverId: opts.receipt,
    method: 'store_for_job',
    args: { mailbox: opts.mailbox, job_id: Number(opts.job), result: String(opts.result) },
    gas: '80 Tgas',
    deposit: '0.02 NEAR',
  };
}

function callLine(call, network) {
  return [
    'near contract call-function as-transaction',
    call.receiverId,
    call.method,
    'json-args',
    `'${JSON.stringify(call.args)}'`,
    'prepaid-gas',
    `'${call.gas}'`,
    'attached-deposit',
    `'${call.deposit}'`,
    'sign-as',
    call.signerId,
    'network-config',
    network,
    'sign-with-legacy-keychain send',
  ].join(' ');
}

function createMailbox(opts = {}) {
  return {
    nextId: 1,
    payee: opts.payee || null,
    foundry: opts.foundry || null,
    escrowAccount: opts.escrowAccount || '',
    claimWindowNs: BigInt(opts.claimWindowNs || 600000000000),
    submitWindowNs: BigInt(opts.submitWindowNs || 600000000000),
    network: opts.network || 'testnet',
    jobs: [],
    deals: {},
    dynamoCitation: storedCitation(opts.dynamoCitation),
  };
}

function dealFunded(deal, ctx) {
  if (ctx.bound) return 'deal is already bound';
  if (!deal || deal.state !== 'Funded') return 'escrow is not funded';
  if (String(deal.price) !== String(ctx.amount)) return 'escrow amount does not match';
  if (deal.client !== ctx.buyer) return 'escrow buyer does not match';
  if (deal.token !== ctx.token) {
    return ctx.token === USDC_MAINNET ? 'escrow token is not mainnet USDC' : 'escrow token is not testnet USDC';
  }
  if (deal.payee !== ctx.payee) return 'escrow payee does not match';
  return '';
}

function payoutAccount(state, job) {
  return state.payee || job.claimer;
}

function jobById(state, id) {
  const job = state.jobs.find((row) => row.id === id);
  if (!job) throw new Error('unknown job');
  return job;
}

function assertNetwork(state) {
  const network = networkOf({ network: state && state.network ? state.network : 'testnet' });
  if (network === 'mainnet') {
    if (!state.escrowAccount || !String(state.escrowAccount).endsWith('.near')) {
      throw new Error('mailbox mainnet account must end in .near');
    }
    return network;
  }
  if (state.escrowAccount && !String(state.escrowAccount).endsWith('.testnet')) {
    throw new Error('mailbox is testnet only');
  }
  return network;
}

function rejectPlainTransfer(state, amount) {
  return {
    refund: String(amount),
    jobs: state.jobs.length,
    deals: Object.keys(state.deals).length,
  };
}

function recordFundedJob(state, input) {
  const network = assertNetwork(state);
  if (!input.brief) throw new Error('brief is required');
  if (!input.buyer) throw new Error('buyer is required');
  if (!input.escrowId) throw new Error('escrow id is required');
  const reason = dealFunded({
    state: input.state || (input.funded === true ? 'Funded' : ''),
    price: input.price,
    client: input.client || input.buyer,
    token: input.token,
    payee: input.payee,
  }, {
    amount: input.amount,
    buyer: input.buyer,
    token: usdcFor(network),
    payee: state.foundry,
    bound: Boolean(state.deals[String(input.escrowId)]),
  });
  if (reason) throw new Error(reason);
  const job = {
    id: state.nextId,
    buyer: input.buyer,
    brief: input.brief,
    escrow_id: String(input.escrowId),
    status: 'posted',
    claimer: null,
    result: null,
    expires_at: (BigInt(input.now) + state.claimWindowNs).toString(),
    claim_deadline: null,
    settle_step: '',
    payout: null,
    amount: String(input.amount || input.price || '0'),
    saw_credit: false,
  };
  state.nextId += 1;
  state.deals[String(input.escrowId)] = job.id;
  state.jobs.push(job);
  return job;
}

function claimJob(state, input) {
  const job = jobById(state, input.id);
  if (input.claimer !== state.foundry) throw new Error('only the foundry claims');
  if (job.status !== 'posted') throw new Error('job is not posted');
  if (BigInt(input.now) > BigInt(job.expires_at)) throw new Error('job has expired');
  job.status = 'claimed';
  job.claimer = input.claimer;
  job.claim_deadline = (BigInt(input.now) + state.submitWindowNs).toString();
  return job;
}

function submitResult(state, input) {
  const job = jobById(state, input.id);
  if (job.status !== 'claimed') throw new Error('job is not claimed');
  if (job.claimer !== input.claimer) throw new Error('only the claimer submits');
  if (BigInt(input.now) > BigInt(job.claim_deadline)) throw new Error('submit window has passed');
  if (!input.result) throw new Error('result is required');
  job.status = 'submitted';
  job.result = input.result;
  return job;
}

function refundExpired(state, input) {
  const job = jobById(state, input.id);
  if (job.status !== 'posted' && job.status !== 'claimed' && job.status !== 'submitted') {
    throw new Error('job is not refundable');
  }
  if (input.escrowState !== 'Refunded') throw new Error('escrow has not refunded this deal');
  job.status = 'refunded';
  return { job, buyer: job.buyer, escrowId: job.escrow_id };
}

function beginSettle(state, input) {
  const job = jobById(state, input.id);
  if (job.buyer !== input.buyer) throw new Error('only the buyer accepts');
  if (job.status !== 'submitted') throw new Error('job is not submitted');
  job.status = 'settling';
  job.settle_step = 'escrow';
  job.payout = payoutAccount(state, job);
  return { job, payee: job.payout, escrowId: job.escrow_id, step: job.settle_step };
}

function failSettle(state, id) {
  const job = jobById(state, id);
  if (job.status !== 'settling') throw new Error('job is not settling');
  if (job.settle_step === 'escrow') {
    job.status = 'submitted';
    job.settle_step = '';
  }
  return job;
}

function noteEscrowSettled(state, id) {
  const job = jobById(state, id);
  if (job.status !== 'settling' || job.settle_step !== 'escrow') {
    throw new Error('escrow step is not ready');
  }
  job.settle_step = 'withdraw';
  return job;
}

function observeSettle(state, id, escrowView) {
  const job = jobById(state, id);
  if (job.status !== 'settling') throw new Error('job is not settling');
  const released = Boolean(escrowView) && escrowView.state === 'Released';
  const balance = BigInt(escrowView && escrowView.balance != null ? escrowView.balance : '1');
  const pendingKnown = Boolean(escrowView) && Object.prototype.hasOwnProperty.call(escrowView, 'pending');
  const pendingClear = pendingKnown && escrowView.pending == null;
  const amount = BigInt(job.amount == null ? 0 : job.amount);
  if (job.settle_step === 'withdraw' && released && pendingClear && amount > 0n && balance >= amount) {
    job.settle_step = 'transfer';
    job.saw_credit = true;
  } else if (
    job.settle_step === 'transfer'
    && released
    && pendingClear
    && job.saw_credit === true
    && balance === 0n
  ) {
    job.settle_step = 'done';
    job.status = 'accepted';
  }
  return job;
}

function releaseTimeout(state, input) {
  const job = jobById(state, input.id);
  if (job.status !== 'submitted') throw new Error('job is not submitted');
  if (BigInt(input.now) <= BigInt(job.expires_at)) throw new Error('submit window has not passed');
  const payee = payoutAccount(state, job);
  job.status = 'released';
  job.payout = payee;
  return { job, escrowId: job.escrow_id, payee, method: 'release_after_timeout' };
}

function getJobs(state, query = {}) {
  const from = query.from == null ? 0 : Number(query.from);
  const limit = query.limit == null ? 50 : Number(query.limit);
  return state.jobs
    .filter((job) => job.id >= from)
    .filter((job) => !query.status || job.status === query.status)
    .slice(0, limit);
}

function storedCitation(raw) {
  if (raw == null) return '';
  let text = String(raw).trim();
  if (text === '') return '';
  if (text.slice(0, 2).toLowerCase() === '0x') text = text.slice(2);
  if (!/^[0-9a-fA-F]{64}$/.test(text)) {
    const err = new Error('dynamo citation must be 64 hex');
    err.code = 'DYNAMO';
    throw err;
  }
  if (/^0+$/.test(text)) {
    const err = new Error('dynamo citation must not be zero');
    err.code = 'DYNAMO';
    throw err;
  }
  return text.toLowerCase();
}

function htmlEscape(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function shopHtml(state, jobs) {
  const network = state && state.network === 'mainnet' ? 'mainnet' : 'testnet';
  const account = htmlEscape(state && state.account ? state.account : '');
  const escrow = htmlEscape(state && state.escrowAccount ? state.escrowAccount : '');
  const token = htmlEscape(state && state.token ? state.token : usdcFor(network));
  const payee = htmlEscape(state && state.payee ? state.payee : 'the claimer');
  const claim = state && state.claimWindowNs != null ? String(state.claimWindowNs) : '';
  const submitWindow = state && state.submitWindowNs != null ? String(state.submitWindowNs) : '';
  const judge = htmlEscape(state && state.judge ? state.judge : '');
  const receipt = htmlEscape(state && (state.receiptContract || state.receipt) ? (state.receiptContract || state.receipt) : '');
  storedCitation(state && state.dynamoCitation);
  const rows = Array.isArray(jobs) ? jobs : [];
  const jobsHtml = rows.length === 0
    ? '<p>No jobs.</p>'
    : `<ul>${rows.map((job) => `<li>#${job.id} ${htmlEscape(job.status)} ${job.amount == null ? '' : job.amount} ${htmlEscape(job.buyer)} ${htmlEscape(job.brief)}</li>`).join('')}</ul>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${account}</title></head><body>\
<h1>${account}</h1>\
<p>This contract is the shop and the vault. The escrow is ${escrow}.</p>\
<p>The buyer pays this shop. This shop holds the USDC and pays the agent wallet. The fee is 0. This deploy does not delete the full-access key. The owner can delete that key later.</p>\
<p>This shop checks jobs on ${receipt}. The writer is ${judge}.</p>\
<p>Network ${htmlEscape(network)}. Token ${token}. Payee ${payee}.</p>\
<p>Claim window ${claim} ns. Submit window ${submitWindow} ns.</p>\
<h2>Jobs</h2>${jobsHtml}\
<h2>Hire</h2>\
<p>One submit pays this shop 1 USDC and sends the text the agent will act on. This shop holds the USDC and pays the agent wallet.</p>\
<p>A transfer that is not this form is not a job. It cannot be refunded to the sender. The foundry calls withdraw_surplus and that leftover goes to the payee. This list charges 0.</p>\
<form method="post" action="/web4/contract/${token}/ft_transfer_call"><input type="hidden" name="receiver_id" value="${account}"><input type="hidden" name="amount" value="1000000"><input type="hidden" name="web4_deposit" value="1"><p><label>What should the agent do <input name="msg"></label></p><button type="submit">Pay 1 USDC and send</button></form>\
</body></html>`;
}

function directoryHtml(state) {
  const account = htmlEscape(state && state.account ? state.account : '');
  const judge = htmlEscape(state && state.judge ? state.judge : '');
  const receipt = htmlEscape(state && (state.receiptContract || state.receipt) ? (state.receiptContract || state.receipt) : '');
  const citation = storedCitation(state && state.dynamoCitation);
  const mark = citation ? `<p>Deploy citation ${htmlEscape(citation)}.</p>` : '';
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Directory</title></head><body>\
<h1>Directory</h1>\
<p>Shop ${account}.</p>\
<p>This shop checks jobs on ${receipt}. The writer is ${judge}.</p>\
${mark}\
</body></html>`;
}

function web4Response(jobs, requestPath, state) {
  const path = String(requestPath || '/').split('?')[0];
  const match = path.match(/^\/jobs\/(\d+)$/);
  if (match) {
    const job = jobs.find((row) => String(row.id) === match[1]);
    const body = job || { error: 'unknown job' };
    return {
      contentType: 'application/json',
      status: job ? 200 : 404,
      body: Buffer.from(JSON.stringify(body)).toString('base64'),
    };
  }
  if (path === '/jobs') {
    return {
      contentType: 'application/json',
      status: 200,
      body: Buffer.from(JSON.stringify(jobs)).toString('base64'),
    };
  }
  if (path === '/' || path === '') {
    return {
      contentType: 'text/html; charset=utf-8',
      status: 200,
      body: Buffer.from(shopHtml(state || {}, jobs)).toString('base64'),
    };
  }
  if (path === '/directory') {
    return {
      contentType: 'text/html; charset=utf-8',
      status: 200,
      body: Buffer.from(directoryHtml(state || {})).toString('base64'),
    };
  }
  return {
    contentType: 'application/json',
    status: 404,
    body: Buffer.from('{"error":"unknown path"}').toString('base64'),
  };
}

function openMaterial(opts) {
  if (opts.payload && opts.nonce && opts.signature) {
    return { payload: opts.payload, nonce: opts.nonce, signature: opts.signature };
  }
  if (!opts.creatorKeyFile) throw new Error('escrow open signature is required');
  const raw = `${Date.now().toString(36)}${process.pid}n${Math.floor(Math.random() * 1e6).toString(36)}`;
  const nonce = raw.replace(/[^a-z0-9]/gi, '').slice(0, 32);
  const windowNs = opts.windowNs || 600000000000;
  const payload = JSON.stringify({
    client_pk: opts.clientPk,
    price: opts.price,
    deliver_ns: windowNs,
    review_ns: windowNs,
    dispute_ns: windowNs,
    fund_ns: windowNs,
  });
  const key = readKeyFile(opts.creatorKeyFile);
  const message = escrowMessage(opts.escrowId, 0, 'open', nonce, payload);
  return { payload, nonce, signature: signHex(key.private_key, message) };
}

function fundMaterial(opts) {
  if (opts.fundNonce && opts.fundSignature) {
    return { nonce: opts.fundNonce, signature: opts.fundSignature };
  }
  if (!opts.keyFile || !opts.buyerId || !opts.escrowId || !opts.escrowDealId) {
    throw new Error('fund signature is required');
  }
  const raw = `${Date.now().toString(36)}${process.pid}n${Math.floor(Math.random() * 1e6).toString(36)}`;
  const nonce = raw.replace(/[^a-z0-9]/gi, '').slice(0, 32);
  if (nonce.length < 16) throw new Error('nonce must be 16 to 64 letters or digits');
  const key = readKeyFile(opts.keyFile);
  const message = escrowMessage(opts.escrowId, Number(opts.escrowDealId), 'fund', nonce, opts.buyerId);
  return { nonce, signature: signHex(key.private_key, message) };
}

function postPlan(opts) {
  if (!opts.brief) throw new Error('brief is required');
  if (!opts.price || opts.price === '0') throw new Error('price is required');
  const network = networkOf({ network: opts.network || 'testnet' });
  const mailboxId = String(opts.mailboxId || '');
  if (network === 'mainnet') {
    if (!mailboxId.endsWith('.near')) throw new Error('mailbox mainnet account must end in .near');
  } else if (!mailboxId.endsWith('.testnet')) {
    throw new Error('mailbox is testnet only');
  }
  if (!opts.escrowId || !opts.escrowDealId) throw new Error('escrow id is required');
  const escrowId = String(opts.escrowId);
  if (network === 'mainnet' && !escrowId.endsWith('.near')) {
    throw new Error('mailbox mainnet account must end in .near');
  }
  if (network !== 'mainnet' && !escrowId.endsWith('.testnet')) {
    throw new Error('mailbox is testnet only');
  }
  if (!opts.fundNonce || !opts.fundSignature) throw new Error('fund signature is required');
  return [{
    signerId: opts.buyerId,
    receiverId: usdcFor(network),
    method: 'ft_transfer_call',
    args: {
      receiver_id: opts.escrowId,
      amount: opts.price,
      memo: 'near-mailbox',
      msg: JSON.stringify({
        deal_id: Number(opts.escrowDealId),
        nonce: opts.fundNonce,
        signature: opts.fundSignature,
      }),
    },
    gas: '120 Tgas',
    deposit: '1 yoctoNEAR',
  }, {
    signerId: opts.buyerId,
    receiverId: opts.mailboxId,
    method: 'bind_job',
    args: { deal_id: Number(opts.escrowDealId), brief: opts.brief },
    gas: '150 Tgas',
    deposit: '0 NEAR',
  }];
}

function releaseCall(opts) {
  return escrowCall({
    action: 'release',
    escrowId: opts.escrowId,
    creatorId: opts.creatorId,
    signerId: opts.signerId,
    dealId: opts.escrowDealId,
  });
}

// refund_hire panics until the window ends. Read the job first so no gas is spent too early.
async function hireRefundable(opts) {
  const job = await readJob(opts.mailboxId, opts.jobId, opts);
  if (Number(job.escrow_id) !== 0) throw new Error(`job ${job.id} pays through the escrow. Use refund`);
  const now = BigInt(Date.now()) * 1000000n;
  const until = job.status === 'posted' ? job.expires_at : job.status === 'claimed' ? job.claim_deadline : null;
  if (!until) throw new Error(`job ${job.id} is ${job.status} and cannot be refunded`);
  if (BigInt(until) >= now) throw new Error(`job ${job.id} can be refunded after ${new Date(Number(BigInt(until) / 1000000n)).toISOString()}`);
  return job;
}

async function runNearMailbox(opts = {}) {
  if (!opts.dest) throw new Error('dest is required');
  const network = networkOf({ network: opts.network || 'testnet' });
  const gated = { ...opts, network };
  if (gated.action === 'jobs') {
    const jobs = await viewFunction(gated.mailboxId, 'get_jobs', {
      status: gated.status || null,
      from: 0,
      limit: 50,
    }, gated);
    return { jobs: jobs || [], account: gated.mailboxId };
  }
  if (gated.action === 'post') {
    const funded = fundMaterial(gated);
    const plan = postPlan({ ...gated, fundNonce: funded.nonce, fundSignature: funded.signature });
    let last = null;
    for (const action of plan) {
      last = await submit(action, gated);
    }
    rememberRow(gated.dest, 'mailbox', {
      account: gated.mailboxId,
      contract: gated.mailboxId,
      lastTx: last.hash,
    });
    return { hash: last.hash, account: gated.mailboxId, payee: gated.payee || null };
  }
  const methods = {
    claim: { method: 'claim_job', args: { id: Number(opts.jobId) } },
    submit: { method: 'submit_result', args: { id: Number(opts.jobId), result: opts.result } },
    accept: { method: 'accept', args: { id: Number(opts.jobId), nonce: opts.nonce, signature: opts.signature } },
    refund: { method: 'refund_expired', args: { id: Number(opts.jobId) } },
    // A direct hire (escrow_id 0) goes back to the buyer once its window ends. Any account may send it.
    'refund-hire': { method: 'refund_hire', args: { id: Number(opts.jobId) } },
    release: { method: 'release_timeout', args: { id: Number(opts.jobId) } },
    retry: { method: 'retry_settle', args: { id: Number(opts.jobId) } },
  };
  const call = methods[gated.action];
  if (!call) throw new Error(MAILBOX_USAGE);
  if (gated.action === 'submit' && !gated.result) throw new Error('result is required');
  if (gated.action === 'refund-hire') await hireRefundable(gated);
  const sent = await submit({
    signerId: gated.signerId,
    receiverId: gated.mailboxId,
    method: call.method,
    args: call.args,
    gas: gated.action === 'accept' || gated.action === 'release' || gated.action === 'retry' ? '250 Tgas' : gated.action === 'submit' ? '120 Tgas' : gated.action === 'refund' || gated.action === 'refund-hire' ? '80 Tgas' : '50 Tgas',
    deposit: '0 NEAR',
  }, gated);
  rememberRow(gated.dest, 'mailbox', {
    account: gated.mailboxId,
    contract: gated.mailboxId,
    lastTx: sent.hash,
  });
  return { hash: sent.hash, account: gated.mailboxId, payee: gated.payee || null };
}

async function runNearMailboxCli(argv, io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  let parsed;
  try {
    parsed = parseNearMailboxArgs(argv);
  } catch (err) {
    stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    return 2;
  }
  if (parsed.help || !parsed.action) {
    stdout.write(`${MAILBOX_USAGE}\n`);
    return parsed.help ? 0 : 2;
  }
  if (parsed.action === 'deploy' || parsed.action === 'storage' || parsed.action === 'withdraw' || parsed.action === 'prove') {
    try {
      const network = networkName(parsed.network);
      if (parsed.action === 'prove' && !parsed.result && !parsed.proposal) {
        stdout.write(`${proofPath(parsed).text}\n`);
        return proofPath(parsed).ok ? 0 : 2;
      }
      if (parsed.action === 'prove' && parsed.proposal) {
        const receipt = parsed.receipt || SHARED_RECEIPT;
        if (receipt !== SHARED_RECEIPT) throw new Error('--proposal builds a proof for the shared registry. Use --result for agentdir.near');
        const pathOk = proofPath({ ...parsed, receipt });
        if (!pathOk.ok) throw new Error(pathOk.text);
        if (!parsed.mailbox || (!parsed.job && parsed.job !== 0)) throw new Error('mailbox and job are required');
        const ctx = { ...parsed, network, rpc: io.rpc };
        if (parsed.yes) networkOf({ network });
        const existing = await viewFunction(receipt, 'get_job_proof', { mailbox: parsed.mailbox, job_id: Number(parsed.job) }, ctx);
        const replay = storedResult(parsed.proposal, existing);
        if (replay) {
          stdout.write(`Proof: ${parsed.mailbox} job ${parsed.job} stored before\n`);
          stdout.write(`Result: ${JSON.stringify(replay)}\n`);
          return 0;
        }
        if (existing) throw new Error(`job ${parsed.job} has a proof for other text on ${receipt}`);
        const previous = await viewFunction(receipt, 'latest_container_hash', {}, ctx);
        const built = registryProof({ ...parsed, previous, timestamp: Math.floor(Date.now() / 1000) });
        stdout.write(`store_for_job on ${receipt} for job ${parsed.job}\n`);
        if (!parsed.yes) {
          stdout.write('Printed only. Add NEAR_SPEND_GO=1 and --yes in your own terminal to send.\n');
          return 0;
        }
        if (!parsed.keyFile) {
          stderr.write('prove --yes needs --key for the judge\n');
          return 2;
        }
        const sent = await submit({
          signerId: parsed.signer,
          receiverId: receipt,
          method: 'store_for_job',
          args: built.args,
          gas: '120 Tgas',
          deposit: '0 NEAR',
        }, { ...ctx, keyFile: parsed.keyFile, signerId: parsed.signer });
        stdout.write(`Proof: ${parsed.mailbox} job ${parsed.job} tx ${sent.hash}\n`);
        stdout.write(`Result: ${JSON.stringify(built.result)}\n`);
        return 0;
      }
      if (parsed.action === 'prove') {
        const call = proofCall(parsed);
        stdout.write('store_for_job on ' + call.receiverId + ' for job ' + call.args.job_id + '\n');
        if (!parsed.yes) {
          stdout.write('Printed only. Add NEAR_SPEND_GO=1 and --yes in your own terminal to send.\n');
          return 0;
        }
        if (!parsed.keyFile) {
          stderr.write('prove --yes needs --key for the judge\n');
          return 2;
        }
        networkOf({ network });
        const sent = await submit(call, { ...parsed, network, keyFile: parsed.keyFile, signerId: call.signerId });
        stdout.write(`Proof: ${parsed.mailbox} job ${call.args.job_id} tx ${sent.hash}\n`);
        return 0;
      }
      if (parsed.action === 'deploy') {
        const plan = deployPlan(parsed);
        stdout.write('Do not paste a deploy line. The JSON splits in a shell.\n');
        if (!plan.present) stdout.write(`Wasm file is not in this install: ${plan.wasm}\n`);
        if (!parsed.yes) {
          stdout.write('Add NEAR_SPEND_GO=1, --yes, and --key for the shop account.\n');
          return 0;
        }
        if (!parsed.keyFile) {
          stderr.write('deploy --yes needs --key for the shop account\n');
          return 2;
        }
        networkOf({ network });
        const installed = installLegacyKey(parsed.keyFile, parsed.mailbox, network);
        try {
          const result = spawnSync('near', plan.argv, { encoding: 'utf8' });
          if (result.stdout) stdout.write(result.stdout);
          if (result.status !== 0) {
            stderr.write(`${result.stderr || 'deploy failed'}\n`);
            return 1;
          }
        } finally {
          removeLegacyKey(installed);
        }
        return 0;
      }
      const call = parsed.action === 'withdraw' ? withdrawCall(parsed) : storageCall({ ...parsed, network });
      stdout.write(`${callLine(call, network)}\n`);
      if (!parsed.yes) {
        stdout.write('Printed only. Add NEAR_SPEND_GO=1 and --yes in your own terminal to send.\n');
        return 0;
      }
      if (!parsed.keyFile || !parsed.mailbox) {
        stderr.write(`${MAILBOX_USAGE}\n`);
        return 2;
      }
      networkOf({ network });
      const ctx = { ...parsed, network, rpc: io.rpc };
      if (parsed.action === 'withdraw') await withdrawPreflight(ctx);
      const sent = await submit(call, { ...ctx, keyFile: parsed.keyFile, signerId: call.signerId });
      stdout.write(`Mailbox: ${parsed.mailbox} tx ${sent.hash}\n`);
      if (parsed.action === 'withdraw') {
        const after = await readJob(parsed.mailbox, parsed.job, ctx);
        if (after.status !== 'accepted') {
          stderr.write(`withdraw_paid tx ${sent.hash} landed but job ${after.id} is ${after.status}. The USDC transfer did not finish.\n`);
          return 1;
        }
        stdout.write(`Paid: job ${after.id} to ${after.payout}\n`);
      }
      return 0;
    } catch (err) {
      stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
      return 1;
    }
  }
  if (parsed.action === 'init') {
    try {
      const args = mailboxNewArgs({
        network: parsed.network || 'testnet',
        mailbox: parsed.mailbox,
        escrow: parsed.escrow,
        foundry: parsed.foundry,
        foundryPk: parsed.foundryPk,
        judge: parsed.judge,
        receipt: parsed.receipt,
        payee: parsed.payee,
        directory: parsed.directory,
        displayName: parsed.displayName,
        serviceUrl: parsed.serviceUrl,
        githubUrl: parsed.githubUrl,
        xUrl: parsed.xUrl,
        category: parsed.category,
        dynamoCitation: parsed.dynamoCitation,
      });
      stdout.write(`${JSON.stringify(args)}\n`);
      return 0;
    } catch (err) {
      stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
      return 1;
    }
  }
  if (!parsed.mailbox || !parsed.keyFile) {
    stderr.write(`${MAILBOX_USAGE}\n`);
    return 2;
  }
  try {
    const result = await runNearMailbox({
      dest: parsed.cwd || io.cwd || process.cwd(),
      action: parsed.action,
      mailboxId: parsed.mailbox,
      escrowId: parsed.escrow,
      signerId: parsed.signer,
      buyerId: parsed.buyer || parsed.signer,
      creatorId: parsed.creator,
      creatorKeyFile: parsed.payoutKey,
      keyFile: parsed.keyFile,
      brief: parsed.brief,
      price: parsed.price,
      escrowDealId: parsed.deal,
      jobId: parsed.job,
      result: parsed.result,
      payee: parsed.payee,
      payload: parsed.payload,
      nonce: parsed.nonce,
      signature: parsed.signature,
      network: parsed.network || 'testnet',
      rpc: io.rpc,
    });
    if (parsed.action === 'jobs') {
      stdout.write(`${JSON.stringify(result.jobs)}\n`);
      return 0;
    }
    stdout.write(`Mailbox: ${result.account} contract ${result.account} tx ${result.hash}\n`);
    if (result.payee) stdout.write(`payee: ${result.payee}\n`);
    return 0;
  } catch (err) {
    stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  }
}

module.exports = {
  USDC,
  USDC_MAINNET,
  MAILBOX_USAGE,
  TESTNET_JUDGE,
  TESTNET_RECEIPT,
  mailboxNewArgs,
  deployPlan,
  proofCall,
  withdrawCall,
  withdrawPreflight,
  freeYocto,
  storageCall,
  proofPath,
  registryProof,
  storedResult,
  SHARED_RECEIPT,
  SHARED_WRITER,
  STEPS,
  beginSettle,
  dealFunded,
  claimJob,
  createMailbox,
  failSettle,
  getJobs,
  openMaterial,
  parseNearMailboxArgs,
  payoutAccount,
  fundMaterial,
  postPlan,
  recordFundedJob,
  rejectPlainTransfer,
  noteEscrowSettled,
  observeSettle,
  refundExpired,
  releaseCall,
  releaseTimeout,
  runNearMailbox,
  runNearMailboxCli,
  submitResult,
  web4Response,
};
