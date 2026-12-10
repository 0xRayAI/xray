import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const requireCjs = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const box = requireCjs(path.join(root, 'grok-bot/lib/near-mailbox.cjs')) as {
  USDC: string;
  USDC_MAINNET: string;
  MAILBOX_USAGE: string;
  TESTNET_JUDGE: string;
  TESTNET_RECEIPT: string;
  mailboxNewArgs: (opts: { network?: string; mailbox?: string; escrow?: string; foundry?: string; foundryPk?: string; judge?: string; receipt?: string; directory?: string; displayName?: string; serviceUrl?: string; githubUrl?: string; xUrl?: string; category?: string; dynamoCitation?: string }) => { judge: string; receipt_contract: string; escrow_account: string; directory_account: string | null; display_name: string | null; service_url: string | null; github_url: string | null; x_url: string | null; category: string | null; dynamo_citation: string | null };
  parseNearMailboxArgs: (argv: string[]) => { directory?: string; displayName?: string; serviceUrl?: string; githubUrl?: string; xUrl?: string; category?: string; dynamoCitation?: string };
  beginSettle: (state: Mailbox, input: { id: number; buyer: string }) => { job: Job; payee: string };
  dealFunded: (deal: { state?: string; price?: string; client?: string; token?: string; payee?: string }, ctx: { bound?: boolean; amount: string; buyer: string; token: string; payee: string }) => string;
  observeSettle: (state: Mailbox, id: number, escrowView: { state: string; balance: string; pending?: unknown }) => Job;
  claimJob: (state: Mailbox, input: { id: number; claimer: string; now: bigint }) => Job;
  createMailbox: (opts?: { payee?: string; escrowAccount?: string; claimWindowNs?: bigint; submitWindowNs?: bigint; network?: string }) => Mailbox;
  failSettle: (state: Mailbox, id: number) => Job;
  noteEscrowSettled: (state: Mailbox, id: number) => Job;
  advanceSettle: (state: Mailbox, id: number) => Job;
  retrySettle: (state: Mailbox, id: number) => { step: string; payee: string };
  getJobs: (state: Mailbox, query?: { status?: string }) => Job[];
  payoutAccount: (state: Mailbox, job: Job) => string | null;
  postPlan: (opts: { brief: string; price: string; mailboxId: string; escrowId: string; escrowDealId: string; buyerId: string; fundNonce: string; fundSignature: string; network?: string }) => Array<{ method: string; receiverId: string; args: { receiver_id?: string; amount?: string; msg?: string; deal_id?: number; brief?: string } }>;
  recordFundedJob: (state: Mailbox, input: Record<string, unknown>) => Job;
  rejectPlainTransfer: (state: Mailbox, amount: string) => { refund: string; jobs: number; deals: number };
  refundExpired: (state: Mailbox, input: { id: number; now: bigint; escrowState?: string }) => { job: Job; buyer: string };
  releaseCall: (opts: { escrowId: string; creatorId: string; signerId: string; escrowDealId: string }) => { method: string; args: { deal_id: number } };
  releaseTimeout: (state: Mailbox, input: { id: number; now: bigint }) => { payee: string; method: string };
  submitResult: (state: Mailbox, input: { id: number; claimer: string; result: string; now: bigint }) => Job;
  web4Response: (jobs: Array<Partial<Job> & { brief?: string; amount?: number }>, path: string, state?: { account?: string; escrowAccount?: string; network?: string; payee?: string | null; claimWindowNs?: bigint; submitWindowNs?: bigint; token?: string; dynamoCitation?: string }) => { status: number; body: string; contentType: string };
  runNearMailboxCli: (argv: string[], io?: { stdout?: { write: (chunk: string) => void }; stderr?: { write: (chunk: string) => void } }) => Promise<number>;
};
const escrow = requireCjs(path.join(root, 'grok-bot/lib/near-escrow.cjs')) as {
  escrowCall: (opts: { action: string; escrowId: string; creatorId: string; signerId: string; dealId: string }) => { method: string; args: { deal_id: number } };
};

type Job = {
  id: number;
  buyer: string;
  status: string;
  brief?: string;
  amount?: number;
  claimer: string | null;
  escrow_id: string;
  expires_at: string;
  claim_deadline: string | null;
  settle_step: string;
  payout: string | null;
  result: string | null;
};

type Mailbox = {
  jobs: Job[];
  deals: Record<string, number>;
  nextId: number;
  payee: string | null;
  escrowAccount: string;
  network: string;
};

const NOW = 1_000n;
const BUYER = 'buyer.testnet';
const WORKER = 'worker.testnet';
const OTHER = 'other.testnet';
const ESCROW = 'escrow.testnet';
const TREASURY = 'clearing-treasury-0xray.testnet';

const FOUNDRY = 'foundry.testnet';

function funded(payee?: string) {
  const state = box.createMailbox({
    payee,
    foundry: FOUNDRY,
    escrowAccount: ESCROW,
    claimWindowNs: 100n,
    submitWindowNs: 50n,
  });
  const job = box.recordFundedJob(state, {
    buyer: BUYER,
    brief: 'write a page',
    price: '1000000',
    amount: '1000000',
    client: BUYER,
    token: box.USDC,
    payee: FOUNDRY,
    state: 'Funded',
    escrowId: '7',
    now: NOW,
  });
  return { state, job };
}

describe('foundry job mailbox', () => {
  it('pins the testnet judge and receipt contract on init', () => {
    const args = box.mailboxNewArgs({
      network: 'testnet',
      mailbox: 'mail.owner.testnet',
      escrow: ESCROW,
      foundry: FOUNDRY,
      foundryPk: 'ab'.repeat(32),
    });
    expect(args.judge).toBe(box.TESTNET_JUDGE);
    expect(args.receipt_contract).toBe(box.TESTNET_RECEIPT);
    expect(args.judge).toBe('sc1203judge.testnet');
    expect(args.receipt_contract).toBe('sc1204final.testnet');
    expect(args.escrow_account).toBe(ESCROW);
    const listed = box.mailboxNewArgs({
      network: 'testnet',
      mailbox: 'mail.owner.testnet',
      escrow: ESCROW,
      foundry: FOUNDRY,
      foundryPk: 'ab'.repeat(32),
      directory: 'agentdir.near',
      displayName: 'Scout',
      serviceUrl: 'https://example.com/work',
      githubUrl: 'https://github.com/0xRayAI/xray',
      xUrl: 'https://x.com/example',
      category: 'Tools',
      dynamoCitation: 'ab'.repeat(32),
    });
    expect(listed.directory_account).toBe('agentdir.near');
    expect(listed.display_name).toBe('Scout');
    expect(listed.service_url).toBe('https://example.com/work');
    expect(listed.github_url).toBe('https://github.com/0xRayAI/xray');
    expect(listed.x_url).toBe('https://x.com/example');
    expect(listed.category).toBe('Tools');
    expect(listed.dynamo_citation).toBe('ab'.repeat(32));
    const flags = box.parseNearMailboxArgs(['init', '--directory', 'agentdir.near', '--name', 'Scout', '--service', 'https://example.com/work', '--github', 'https://github.com/0xRayAI/xray', '--x', 'https://x.com/example', '--category', 'Tools', '--citation', 'ab'.repeat(32)]);
    expect(flags.directory).toBe('agentdir.near');
    expect(flags.displayName).toBe('Scout');
    expect(flags.category).toBe('Tools');
    const prev = process.env.NEAR_SPEND_GO;
    process.env.NEAR_SPEND_GO = '1';
    try {
      expect(() => box.mailboxNewArgs({
        network: 'mainnet',
        mailbox: 'mail.owner.near',
        escrow: 'escrow.owner.near',
        foundry: 'foundry.owner.near',
        foundryPk: 'ab'.repeat(32),
      })).toThrow('mainnet mailbox needs a judge and a receipt contract');
    } finally {
      if (prev === undefined) delete process.env.NEAR_SPEND_GO;
      else process.env.NEAR_SPEND_GO = prev;
    }
  });

  it('pays the claimer when no payee is set, and the configured payee when one is', () => {
    const open = funded();
    expect(open.state.payee).toBeNull();
    box.claimJob(open.state, { id: 1, claimer: FOUNDRY, now: NOW + 5n });
    box.submitResult(open.state, { id: 1, claimer: FOUNDRY, result: 'page is up', now: NOW + 10n });
    const settled = box.beginSettle(open.state, { id: 1, buyer: BUYER });
    expect(settled.payee).toBe(FOUNDRY);
    expect(box.payoutAccount(open.state, settled.job)).toBe(FOUNDRY);

    const named = funded(TREASURY);
    box.claimJob(named.state, { id: 1, claimer: FOUNDRY, now: NOW + 5n });
    box.submitResult(named.state, { id: 1, claimer: FOUNDRY, result: 'page is up', now: NOW + 10n });
    expect(box.beginSettle(named.state, { id: 1, buyer: BUYER }).payee).toBe(TREASURY);
  });

  it('refunds a plain transfer and stores no job', () => {
    const state = box.createMailbox({ foundry: FOUNDRY, escrowAccount: ESCROW });
    const refund = box.rejectPlainTransfer(state, '1000');
    expect(refund.refund).toBe('1000');
    expect(refund.jobs).toBe(0);
    expect(refund.deals).toBe(0);
    expect(state.jobs).toEqual([]);
    expect(state.deals).toEqual({});
    expect(state.nextId).toBe(1);
    const rust = readFileSync(path.join(root, 'grok-bot/near/mailbox/src/lib.rs'), 'utf8');
    expect(rust).toContain('PromiseOrValue::Value(amount)');
    expect(rust).not.toContain('on_deal_checked');
    expect(rust).not.toContain('on_escrow_funded');
    expect(rust).not.toContain('ft_transfer_call(');
  });

  it('stores a job only after the escrow funding is verified', () => {
    const state = box.createMailbox({ escrowAccount: ESCROW });
    expect(() => box.recordFundedJob(state, {
      buyer: BUYER,
      brief: 'write a page',
      price: '1000000',
      amount: '1000000',
      token: box.USDC,
      receiver: ESCROW,
      escrowId: '7',
      now: NOW,
    })).toThrow('escrow is not funded');
    expect(() => box.recordFundedJob(state, {
      buyer: BUYER,
      brief: 'write a page',
      price: '1000000',
      amount: '1',
      token: box.USDC,
      receiver: ESCROW,
      funded: true,
      escrowId: '7',
      now: NOW,
    })).toThrow('escrow amount does not match');
    const plan = box.postPlan({
      brief: 'write a page',
      price: '1000000',
      mailboxId: 'box.foundry.testnet',
      escrowId: ESCROW,
      escrowDealId: '7',
      buyerId: BUYER,
      fundNonce: 'nonce1234567890ab',
      fundSignature: 'aa',
    });
    const msg = JSON.parse(String(plan[0].args.msg));
    expect(msg.deal_id).toBe(7);
    expect(msg.nonce).toBe('nonce1234567890ab');
    expect(msg.signature).toBe('aa');
    expect(plan[0].method).toBe('ft_transfer_call');
    expect(plan[0].receiverId).toBe(box.USDC);
    expect(plan[0].args.receiver_id).toBe(ESCROW);
    expect(plan[1].method).toBe('bind_job');
    expect(plan[1].receiverId).toBe('box.foundry.testnet');
    expect(plan.some((row) => row.method === 'post_job')).toBe(false);
  });

  it('rejects the wrong buyer, token, payee, and a reused deal', () => {
    const ctx = { amount: '1000000', buyer: BUYER, token: box.USDC, payee: FOUNDRY, bound: false };
    const good = { state: 'Funded', price: '1000000', client: BUYER, token: box.USDC, payee: FOUNDRY };
    expect(box.dealFunded(good, ctx)).toBe('');
    expect(box.dealFunded({ ...good, client: OTHER }, ctx)).toBe('escrow buyer does not match');
    expect(box.dealFunded({ ...good, token: 'other.token' }, ctx)).toBe('escrow token is not testnet USDC');
    expect(box.dealFunded({ ...good, payee: 'other.testnet' }, ctx)).toBe('escrow payee does not match');
    expect(box.dealFunded(good, { ...ctx, bound: true })).toBe('deal is already bound');
    const { state } = funded();
    expect(() => box.recordFundedJob(state, {
      buyer: BUYER,
      brief: 'again',
      price: '1000000',
      amount: '1000000',
      client: BUYER,
      token: box.USDC,
      payee: FOUNDRY,
      state: 'Funded',
      escrowId: '7',
      now: NOW,
    })).toThrow('deal is already bound');
  });

  it('rejects a second claim and a submit from someone else', () => {
    const { state } = funded();
    expect(() => box.claimJob(state, { id: 1, claimer: OTHER, now: NOW + 10n })).toThrow('only the foundry claims');
    box.claimJob(state, { id: 1, claimer: FOUNDRY, now: NOW + 10n });
    expect(() => box.claimJob(state, { id: 1, claimer: OTHER, now: NOW + 11n })).toThrow('only the foundry claims');
    expect(() => box.submitResult(state, { id: 1, claimer: OTHER, result: 'done', now: NOW + 12n })).toThrow('only the claimer submits');
  });

  it('records a refund only after the escrow has refunded the deal', () => {
    const posted = funded();
    expect(() => box.refundExpired(posted.state, { id: 1, now: NOW + 101n, escrowState: 'Funded' })).toThrow('escrow has not refunded this deal');
    const refunded = box.refundExpired(posted.state, { id: 1, now: NOW + 101n, escrowState: 'Refunded' });
    expect(refunded.job.status).toBe('refunded');
    expect(refunded.buyer).toBe(BUYER);

    const claimed = funded();
    box.claimJob(claimed.state, { id: 1, claimer: FOUNDRY, now: NOW + 5n });
    const late = box.refundExpired(claimed.state, { id: 1, now: NOW + 1n, escrowState: 'Refunded' });
    expect(late.job.status).toBe('refunded');
    expect(late.buyer).toBe(BUYER);
  });

  it('uses the escrow release_after_timeout method', () => {
    const { state } = funded(TREASURY);
    box.claimJob(state, { id: 1, claimer: FOUNDRY, now: NOW + 5n });
    box.submitResult(state, { id: 1, claimer: FOUNDRY, result: 'page is up', now: NOW + 20n });
    const released = box.releaseTimeout(state, { id: 1, now: NOW + 101n });
    expect(released.method).toBe('release_after_timeout');
    expect(released.payee).toBe(TREASURY);
    const call = escrow.escrowCall({
      action: 'release',
      escrowId: ESCROW,
      creatorId: 'foundry.testnet',
      signerId: WORKER,
      dealId: '7',
    });
    expect(call.method).toBe('release_after_timeout');
    expect(call.args.deal_id).toBe(7);
    expect(box.releaseCall({
      escrowId: ESCROW,
      creatorId: 'foundry.testnet',
      signerId: WORKER,
      escrowDealId: '7',
    }).method).toBe('release_after_timeout');
  });

  it('rolls an escrow failure back and resumes withdraw or transfer', () => {
    const { state } = funded();
    box.claimJob(state, { id: 1, claimer: FOUNDRY, now: NOW + 5n });
    box.submitResult(state, { id: 1, claimer: FOUNDRY, result: 'page is up', now: NOW + 10n });
    box.beginSettle(state, { id: 1, buyer: BUYER });
    expect(box.failSettle(state, 1).status).toBe('submitted');
    box.beginSettle(state, { id: 1, buyer: BUYER });
    expect(box.observeSettle(state, 1, { state: 'Funded', balance: '1000000', pending: null }).settle_step).toBe('escrow');
    expect(box.noteEscrowSettled(state, 1).settle_step).toBe('withdraw');
    expect(() => box.noteEscrowSettled(state, 1)).toThrow('escrow step is not ready');
    expect(box.observeSettle(state, 1, { state: 'Funded', balance: '0', pending: null }).settle_step).toBe('withdraw');
    expect(box.observeSettle(state, 1, { state: 'Released', balance: '1000000', pending: null }).settle_step).toBe('transfer');
    expect(box.observeSettle(state, 1, {
      state: 'Released',
      balance: '0',
      pending: { amount: '1000000' },
    }).status).toBe('settling');
    expect(box.observeSettle(state, 1, { state: 'Released', balance: '1000000', pending: null }).status).toBe('settling');
    expect(box.observeSettle(state, 1, { state: 'Released', balance: '0', pending: null }).status).toBe('accepted');
  });

  it('keeps the contract on testnet and off a hardcoded treasury', async () => {
    const source = readFileSync(path.join(root, 'grok-bot/lib/near-mailbox.cjs'), 'utf8');
    const rust = readFileSync(path.join(root, 'grok-bot/near/mailbox/src/lib.rs'), 'utf8');
    const bin = readFileSync(path.join(root, 'grok-bot/bin/grok-bot.js'), 'utf8');
    expect(source).not.toContain('clearing-treasury-0xray.testnet');
    expect(rust).toContain('network must be testnet');
    expect(rust).toContain('mailbox is testnet only');
    expect(rust).toContain('17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1');
    expect(rust).toContain('token must be mainnet USDC');
    expect(rust).toContain('text/html; charset=utf-8');
    expect(rust).not.toContain('web4_setStaticUrl');
    expect(rust).not.toContain('fn pause');
    expect(rust).toContain('fn ft_on_transfer');
    expect(rust).toContain('fn bind_job');
    expect(rust).toContain('fn retry_settle');
    expect(rust).toContain('deal is already bound');
    expect(rust).toContain('get_creator_pk');
    expect(rust).toContain('on_retry_checked');
    expect(rust).toContain('release_after_timeout');
    expect(rust).toContain('only the foundry claims');
    expect(rust).toContain('escrow has not refunded this deal');
    expect(rust).toContain('only the token');
    expect(rust).not.toContain('.refund_late(');
    expect(rust).not.toContain('fn post_job');
    expect(bin).toContain("args[0] === 'near-mailbox'");
    const prevSpend = process.env.NEAR_SPEND_GO;
    delete process.env.NEAR_SPEND_GO;
    try {
      const mainnet = box.createMailbox({ escrowAccount: 'escrow.near', network: 'mainnet' });
      expect(() => box.recordFundedJob(mainnet, {
        buyer: BUYER,
        brief: 'write a page',
        price: '1000000',
        amount: '1000000',
        token: box.USDC,
        receiver: 'escrow.near',
        funded: true,
        escrowId: '7',
        now: NOW,
      })).toThrow('mainnet needs NEAR_SPEND_GO=1');
    } finally {
      if (prevSpend === undefined) delete process.env.NEAR_SPEND_GO;
      else process.env.NEAR_SPEND_GO = prevSpend;
    }
    const stdout: string[] = [];
    const code = await box.runNearMailboxCli(['--help'], { stdout: { write: (chunk) => stdout.push(chunk) } });
    expect(code).toBe(0);
    expect(stdout.join('')).toContain(box.MAILBOX_USAGE);
    expect(box.getJobs(funded().state, { status: 'posted' })).toHaveLength(1);
  });

  it('renders this escrow on the shop page and keeps job JSON', () => {
    const page = box.web4Response([{
      id: 1,
      buyer: BUYER,
      brief: '<script>',
      status: 'posted',
      amount: 1000000,
    }], '/', {
      account: 'mail.owner.testnet',
      escrowAccount: ESCROW,
      network: 'testnet',
      claimWindowNs: 100n,
      submitWindowNs: 50n,
    });
    expect(page.contentType).toBe('text/html; charset=utf-8');
    expect(page.status).toBe(200);
    const html = Buffer.from(page.body, 'base64').toString('utf8');
    expect(html).toContain(ESCROW);
    expect(html).toContain('The fee is 0');
    expect(html).toContain('This deploy does not delete the full-access key');
    expect(html).toContain('ft_transfer_call');
    expect(html).toContain('name="receiver_id" value="mail.owner.testnet"');
    expect(html).toContain('value="1000000"');
    expect(html).toContain('name="web4_deposit" value="1"');
    expect(html).toContain('What should the agent do');
    expect(html).toContain('Pay 1 USDC and send');
    expect(html).toContain('A transfer that is not this form is not a job.');
    expect(html).not.toContain('Bind job');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('Dynamo verified');
    expect(html).not.toContain('https:');
    expect(html).not.toContain('http:');
    expect(html).not.toContain('web4_setStaticUrl');
    const list = box.web4Response([{ id: 1, buyer: BUYER, status: 'posted' }], '/jobs');
    expect(list.contentType).toBe('application/json');
    expect(JSON.parse(Buffer.from(list.body, 'base64').toString('utf8'))).toHaveLength(1);
    const one = box.web4Response([{ id: 4, buyer: BUYER, status: 'posted' }], '/jobs/4');
    expect(one.status).toBe(200);
    expect(JSON.parse(Buffer.from(one.body, 'base64').toString('utf8')).id).toBe(4);
    expect(box.web4Response([], '/jobs/9').status).toBe(404);
    expect(box.web4Response([], '/other').status).toBe(404);
    const hex = 'ab'.repeat(32);
    const marked = box.web4Response([], '/', {
      account: 'mail.owner.testnet',
      escrowAccount: ESCROW,
      dynamoCitation: `0x${'AB'.repeat(32)}`,
    });
    const markedHtml = Buffer.from(marked.body, 'base64').toString('utf8');
    expect(markedHtml).toContain('This shop checks jobs on');
    expect(markedHtml).toContain('The writer is');
    expect(markedHtml).not.toContain(`Dynamo verified. Citation ${hex}.`);
    expect(markedHtml).toContain('The fee is 0');
    expect(markedHtml).not.toContain('https:');
    expect(markedHtml).not.toContain('http:');
    const directory = box.web4Response([], '/directory', { account: 'mail.owner.testnet' });
    expect(directory.status).toBe(200);
    expect(directory.contentType).toBe('text/html; charset=utf-8');
    const directoryHtml = Buffer.from(directory.body, 'base64').toString('utf8');
    expect(directoryHtml).toContain('<h1>Directory</h1>');
    expect(directoryHtml).toContain('Shop mail.owner.testnet.');
    expect(directoryHtml).toContain('This shop checks jobs on');
    expect(directoryHtml).toContain('The writer is');
    expect(directoryHtml).not.toContain('This deploy did not ask Dynamo.');
    expect(directoryHtml).not.toContain('Dynamo verified');
    expect(directoryHtml).not.toContain('https:');
    expect(directoryHtml).not.toContain('http:');
    const markedDirectory = Buffer.from(box.web4Response([], '/directory', {
      account: 'mail.owner.testnet',
      dynamoCitation: hex,
    }).body, 'base64').toString('utf8');
    expect(markedDirectory).toContain(`Deploy citation ${hex}.`);
    expect(markedDirectory).not.toContain('Dynamo verified');
    expect(markedDirectory).not.toContain('did not ask');
    expect(markedDirectory).not.toContain('https:');
    expect(() => box.web4Response([], '/', { dynamoCitation: 'abcd' })).toThrow('dynamo citation must be 64 hex');
    expect(() => box.web4Response([], '/directory', { dynamoCitation: '0'.repeat(64) })).toThrow('dynamo citation must not be zero');
  });

  it('allows a mainnet mailbox only behind the spend gate and Circle USDC', async () => {
    const prevSpend = process.env.NEAR_SPEND_GO;
    delete process.env.NEAR_SPEND_GO;
    try {
      const stderr: string[] = [];
      const refused = await box.runNearMailboxCli([
        'jobs',
        '--mailbox', 'mail.owner.near',
        '--key', 'cold.json',
        '--network', 'mainnet',
      ], { stderr: { write: (chunk) => stderr.push(chunk) } });
      expect(refused).toBe(1);
      expect(stderr.join('')).toContain('mainnet needs NEAR_SPEND_GO=1');
      expect(() => box.postPlan({
        brief: 'write a page',
        price: '1000000',
        mailboxId: 'mail.owner.near',
        escrowId: 'escrow.owner.near',
        escrowDealId: '7',
        buyerId: 'buyer.owner.near',
        fundNonce: 'nonce1234567890ab',
        fundSignature: 'aa',
        network: 'mainnet',
      })).toThrow('mainnet needs NEAR_SPEND_GO=1');
      process.env.NEAR_SPEND_GO = '1';
      const state = box.createMailbox({
        foundry: 'foundry.owner.near',
        escrowAccount: 'escrow.owner.near',
        network: 'mainnet',
      });
      const job = box.recordFundedJob(state, {
        buyer: 'buyer.owner.near',
        brief: 'write a page',
        price: '1000000',
        amount: '1000000',
        client: 'buyer.owner.near',
        token: box.USDC_MAINNET,
        payee: 'foundry.owner.near',
        state: 'Funded',
        escrowId: '7',
        now: NOW,
      });
      expect(job.status).toBe('posted');
      expect(() => box.recordFundedJob(box.createMailbox({
        foundry: 'foundry.owner.near',
        escrowAccount: 'escrow.owner.near',
        network: 'mainnet',
      }), {
        buyer: 'buyer.owner.near',
        brief: 'write a page',
        price: '1000000',
        amount: '1000000',
        client: 'buyer.owner.near',
        token: box.USDC,
        payee: 'foundry.owner.near',
        state: 'Funded',
        escrowId: '8',
        now: NOW,
      })).toThrow('escrow token is not mainnet USDC');
      expect(() => box.recordFundedJob(box.createMailbox({
        foundry: 'foundry.owner.near',
        escrowAccount: 'escrow.owner.testnet',
        network: 'mainnet',
      }), {
        buyer: 'buyer.owner.near',
        brief: 'write a page',
        price: '1000000',
        amount: '1000000',
        token: box.USDC_MAINNET,
        state: 'Funded',
        escrowId: '9',
        now: NOW,
      })).toThrow('mailbox mainnet account must end in .near');
      const plan = box.postPlan({
        brief: 'write a page',
        price: '1000000',
        mailboxId: 'mail.owner.near',
        escrowId: 'escrow.owner.near',
        escrowDealId: '7',
        buyerId: 'buyer.owner.near',
        fundNonce: 'nonce1234567890ab',
        fundSignature: 'aa',
        network: 'mainnet',
      });
      expect(plan[0].receiverId).toBe(box.USDC_MAINNET);
      expect(plan[0].args.receiver_id).toBe('escrow.owner.near');
      expect(plan[1].receiverId).toBe('mail.owner.near');
      expect(() => box.postPlan({
        brief: 'write a page',
        price: '1000000',
        mailboxId: 'mail.owner.testnet',
        escrowId: 'escrow.owner.near',
        escrowDealId: '7',
        buyerId: 'buyer.owner.near',
        fundNonce: 'nonce1234567890ab',
        fundSignature: 'aa',
        network: 'mainnet',
      })).toThrow('mailbox mainnet account must end in .near');
    } finally {
      if (prevSpend === undefined) delete process.env.NEAR_SPEND_GO;
      else process.env.NEAR_SPEND_GO = prevSpend;
    }
  });
});

describe('near-mailbox withdraw checks storage first', () => {
  type Call = { method: string; params: Record<string, unknown> };
  function chain(opts: { payeeStorage?: boolean; free?: bigint; after?: string; status?: string }) {
    const calls: Call[] = [];
    let paid = false;
    const rpc = async (method: string, params: Record<string, unknown>) => {
      calls.push({ method, params });
      if (method === 'broadcast_tx_commit') {
        paid = true;
        return { transaction: { hash: 'HASHwithdraw' }, status: {} };
      }
      if (params.request_type === 'view_account') {
        const used = 1000n;
        return { amount: String(used * 10n ** 19n + (opts.free ?? 10n ** 23n)), storage_usage: Number(used) };
      }
      const name = params.method_name as string;
      if (name === 'get_jobs') {
        const status = paid ? opts.after ?? 'accepted' : opts.status ?? 'submitted';
        return { parsed: [{ id: 3, escrow_id: 0, status, payout: paid ? 'payee.testnet' : null }] };
      }
      if (name === 'get_payee') return { parsed: 'payee.testnet' };
      if (name === 'storage_balance_of') return { parsed: opts.payeeStorage === false ? null : { total: '1250000000000000000000', available: '0' } };
      return { parsed: null };
    };
    return { rpc, calls };
  }
  const argv = ['withdraw', '--mailbox', 'shop.testnet', '--signer', 'shop.testnet', '--key', '/k/shop.json', '--job', '3', '--yes'];
  function io(rpc: unknown) {
    const out: string[] = [];
    const err: string[] = [];
    return { out, err, io: { rpc, stdout: { write: (c: string) => out.push(c) }, stderr: { write: (c: string) => err.push(c) } } };
  }

  it('refuses when the payee has no USDC storage and sends nothing', async () => {
    const { rpc, calls } = chain({ payeeStorage: false });
    const t = io(rpc);
    expect(await box.runNearMailboxCli(argv, t.io as never)).toBe(1);
    expect(t.err.join('')).toContain('payee payee.testnet has no USDC storage');
    expect(calls.some((c) => c.method === 'broadcast_tx_commit')).toBe(false);
  });

  it('refuses when the shop has no NEAR above its storage lock', async () => {
    const { rpc, calls } = chain({ free: 10n ** 21n });
    const t = io(rpc);
    expect(await box.runNearMailboxCli(argv, t.io as never)).toBe(1);
    expect(t.err.join('')).toContain('shop.testnet has 0.0010 NEAR above its storage lock');
    expect(calls.some((c) => c.method === 'broadcast_tx_commit')).toBe(false);
  });

  it('reports a landed tx whose transfer did not finish', async () => {
    const { rpc } = chain({ after: 'submitted' });
    const t = io(rpc);
    expect(await box.runNearMailboxCli(argv, t.io as never)).toBe(1);
    expect(t.err.join('')).toContain('job 3 is submitted. The USDC transfer did not finish');
  });

  it('pays and prints the payout', async () => {
    const { rpc } = chain({});
    const t = io(rpc);
    expect(await box.runNearMailboxCli(argv, t.io as never)).toBe(0);
    expect(t.out.join('')).toContain('Paid: job 3 to payee.testnet');
  });

  it('storage --payee registers the payee', () => {
    const call = (box as unknown as { storageCall: (o: Record<string, string>) => { args: { account_id: string } } }).storageCall({ mailbox: 'shop.testnet', payee: 'payee.testnet' });
    expect(call.args.account_id).toBe('payee.testnet');
  });
});

describe('near-mailbox refund-hire sends a direct hire back after its window', () => {
  function chain(job: Record<string, unknown>) {
    const sent: string[] = [];
    const rpc = async (method: string, params: Record<string, unknown>) => {
      if (method === 'broadcast_tx_commit') {
        sent.push(method);
        return { transaction: { hash: 'HASHrefund' }, status: {} };
      }
      if (params.method_name === 'get_jobs') return { parsed: [{ id: 6, escrow_id: 0, status: 'posted', claim_deadline: '0', ...job }] };
      return { parsed: null };
    };
    return { rpc, sent };
  }
  const argv = ['refund-hire', '--mailbox', 'shop.testnet', '--signer', 'buyer.testnet', '--key', '/k/buyer.json', '--job', '6', '--yes'];
  function io(rpc: unknown) {
    const out: string[] = [];
    const err: string[] = [];
    return { out, err, io: { rpc, stdout: { write: (c: string) => out.push(c) }, stderr: { write: (c: string) => err.push(c) } } };
  }
  const ns = (ms: number) => String(BigInt(ms) * 1000000n);

  it('waits for the claim window and sends nothing before it ends', async () => {
    const { rpc, sent } = chain({ expires_at: ns(Date.now() + 3600000) });
    const t = io(rpc);
    expect(await box.runNearMailboxCli(argv, t.io as never)).toBe(1);
    expect(t.err.join('')).toContain('job 6 can be refunded after');
    expect(sent.length).toBe(0);
  });

  it('sends refund_hire once the window has ended', async () => {
    const { rpc, sent } = chain({ expires_at: ns(Date.now() - 1000) });
    const t = io(rpc);
    expect(await box.runNearMailboxCli(argv, t.io as never)).toBe(0);
    expect(t.out.join('')).toContain('tx HASHrefund');
    expect(sent.length).toBe(1);
  });

  it('points an escrow job to refund', async () => {
    const { rpc, sent } = chain({ escrow_id: 4, expires_at: ns(Date.now() - 1000) });
    const t = io(rpc);
    expect(await box.runNearMailboxCli(argv, t.io as never)).toBe(1);
    expect(t.err.join('')).toContain('pays through the escrow. Use refund');
    expect(sent.length).toBe(0);
  });
});

describe('near-mailbox prove builds the shared registry proof', () => {
  const reg = box as unknown as {
    registryProof: (o: Record<string, unknown>) => { result: string; args: { container_hash: string; container_id: string; proposal_hash: string } };
    storedResult: (proposal: string, row: Record<string, string> | null) => string | null;
  };
  const proposal = 'Found mutable-action-tag at auto-report.yml:38, run-shell-injection at :50, and gitleaks-generic-api-key at SECURITY_ARCHITECTURE.md:276.';
  it('matches the container 0xscout.near job 3 stored on mainnet', () => {
    const built = reg.registryProof({ proposal, verdict: 'PASS', timestamp: 1796922388, previous: '699197b2f5f8737de820942cc94b99d4b37bb878c7d18e0367c81260bacac633', mailbox: '0xscout.near', job: 3 });
    expect(built.args.container_hash).toBe('0xe436ace9da8244396a625094dd31a4b84d2b921044e3dfc07c23a7cc28198e79');
    expect(built.args.container_id).toBe('0xdb789b16f947b83cb8fef4167accafa1e5b045ddbf8493ac8d3823a283e12b38');
    expect(built.result.endsWith('Dynamo PASS. Citation e436ace9da8244396a625094dd31a4b84d2b921044e3dfc07c23a7cc28198e79.')).toBe(true);
  });
  it('replays a stored proof only for the same proposal', () => {
    const built = reg.registryProof({ proposal, verdict: 'PASS', timestamp: 1796922388, previous: '699197b2f5f8737de820942cc94b99d4b37bb878c7d18e0367c81260bacac633', mailbox: '0xscout.near', job: 3 });
    const { createHash } = requireCjs('node:crypto') as typeof import('node:crypto');
    const row = { verdict: 'PASS', container_hash: built.args.container_hash, result_hash: createHash('sha256').update(built.result).digest('hex') };
    expect(reg.storedResult(proposal, row)).toBe(built.result);
    expect(reg.storedResult('other text', row)).toBeNull();
  });
  it('refuses a stranger on the shared registry', async () => {
    const err: string[] = [];
    const code = await box.runNearMailboxCli(['prove', '--mailbox', 'shop.near', '--job', '1', '--signer', 'me.near', '--proposal', 'p', '--verdict', 'PASS', '--network', 'mainnet'], { stdout: { write: () => {} }, stderr: { write: (c: string) => err.push(c) } });
    expect(code).toBe(1);
    expect(err.join('')).toContain('accepts store_for_job from 0xrayai.near only');
  });
});

describe('near-tx reads NEAR_RPC_URL and NEAR_CLI_NETWORK', () => {
  it('uses the env rpc when no option is passed', () => {
    const tx = requireCjs(path.join(root, 'grok-bot/lib/near-tx.cjs')) as { rpcUrlFor: (o: Record<string, string>) => string; nearCallArgv: (a: Record<string, unknown>, n: string, c?: string) => string[] };
    const before = process.env.NEAR_RPC_URL;
    process.env.NEAR_RPC_URL = 'https://rpc.testnet.fastnear.com';
    try {
      expect(tx.rpcUrlFor({ network: 'testnet' })).toBe('https://rpc.testnet.fastnear.com');
    } finally {
      if (before === undefined) delete process.env.NEAR_RPC_URL;
      else process.env.NEAR_RPC_URL = before;
    }
    expect(tx.rpcUrlFor({ network: 'testnet' })).toBe('https://rpc.testnet.near.org');
  });
});
