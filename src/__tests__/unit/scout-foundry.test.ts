import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const requireCjs = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const scout = requireCjs(path.join(root, 'grok-bot/lib/scout-foundry.cjs')) as {
  SCOUT: { id: string; network: string; visibility: string; tool: string; price: string; offer: string };
  scoutBrief: (repo: string) => string;
  scoutCall: () => { allow: boolean; reason?: string };
};
const box = requireCjs(path.join(root, 'grok-bot/lib/near-mailbox.cjs')) as {
  USDC: string;
  createMailbox: (opts: { foundry: string; escrowAccount: string; claimWindowNs: bigint; submitWindowNs: bigint }) => {
    jobs: Array<{ id: number; status: string; settle_step: string; result: string | null }>;
  };
  postPlan: (opts: {
    brief: string;
    price: string;
    mailboxId: string;
    escrowId: string;
    escrowDealId: string;
    buyerId: string;
    fundNonce: string;
    fundSignature: string;
  }) => Array<{ method: string; receiverId: string; args: { brief?: string; amount?: string; receiver_id?: string } }>;
  recordFundedJob: (state: unknown, input: Record<string, unknown>) => { id: number; status: string };
  claimJob: (state: unknown, input: { id: number; claimer: string; now: bigint }) => { status: string };
  submitResult: (state: unknown, input: { id: number; claimer: string; result: string; now: bigint }) => { status: string; result: string };
  beginSettle: (state: unknown, input: { id: number; buyer: string }) => { step: string; payee: string };
  noteEscrowSettled: (state: unknown, id: number) => { settle_step: string };
  observeSettle: (state: unknown, id: number, escrowView: { state: string; balance: string; pending?: unknown }) => { status: string; settle_step: string };
};

const NOW = 1_000n;
const BUYER = 'buyer.testnet';
const FOUNDRY = 'foundry.testnet';
const ESCROW = 'escrow.testnet';
const REPORT = 'no high findings in the public tree';

describe('scout foundry', () => {
  it('takes one public GitHub repo and refuses the model', () => {
    expect(scout.SCOUT).toEqual({
      id: 'scout',
      network: 'testnet',
      visibility: 'public',
      tool: 'analyze_repo',
      price: '1000000',
      offer: 'Public GitHub repo in. Security report out.',
    });
    const brief = scout.scoutBrief('0xRayAI/scout');
    expect(brief).toBe('Public GitHub repo in. Security report out. 0xRayAI/scout');
    expect(scout.scoutBrief('https://github.com/0xRayAI/scout')).toBe(`${scout.SCOUT.offer} https://github.com/0xRayAI/scout`);
    expect(() => scout.scoutBrief('not a repo')).toThrow('scout needs one public GitHub repo');
    expect(() => scout.scoutBrief('')).toThrow('scout needs one public GitHub repo');
    const call = scout.scoutCall();
    expect(call.allow).toBe(false);
    expect(call.reason).toBe('a public job does not call NEAR AI Cloud');
    const source = readFileSync(path.join(root, 'grok-bot/lib/scout-foundry.cjs'), 'utf8');
    expect(source).not.toContain('--send');
    expect(source).not.toContain('ziggy.testnet');
    const skill = readFileSync(path.join(root, 'grok-bot/skills/near-mill/SKILL.md'), 'utf8');
    expect(skill).toContain('The first testnet foundry is Scout');
    expect(skill).toContain('Ziggy is not deployed');
    expect(skill).toContain('does not pass `--send`');
    expect(skill).not.toMatch(/dial/i);
    expect(skill).not.toMatch(/\bplanes\b/i);
  });

  it('funds escrow, does the work, and pays the foundry', () => {
    const brief = scout.scoutBrief('0xRayAI/scout');
    const plan = box.postPlan({
      brief,
      price: scout.SCOUT.price,
      mailboxId: 'mail.scout.testnet',
      escrowId: ESCROW,
      escrowDealId: '7',
      buyerId: BUYER,
      fundNonce: 'nonce1234567890ab',
      fundSignature: 'aa',
    });
    expect(plan.map((row) => row.method)).toEqual(['ft_transfer_call', 'bind_job']);
    expect(plan[0].receiverId).toBe(box.USDC);
    expect(plan[0].args.receiver_id).toBe(ESCROW);
    expect(plan[0].args.amount).toBe('1000000');
    expect(plan[1].args.brief).toBe(brief);
    expect(plan.some((row) => row.method === 'open')).toBe(false);

    const state = box.createMailbox({
      foundry: FOUNDRY,
      escrowAccount: ESCROW,
      claimWindowNs: 100n,
      submitWindowNs: 50n,
    });
    const posted = box.recordFundedJob(state, {
      buyer: BUYER,
      brief,
      price: scout.SCOUT.price,
      amount: scout.SCOUT.price,
      client: BUYER,
      token: box.USDC,
      payee: FOUNDRY,
      state: 'Funded',
      escrowId: '7',
      now: NOW,
    });
    expect(posted.status).toBe('posted');
    expect(box.claimJob(state, { id: posted.id, claimer: FOUNDRY, now: NOW + 5n }).status).toBe('claimed');
    const submitted = box.submitResult(state, {
      id: posted.id,
      claimer: FOUNDRY,
      result: REPORT,
      now: NOW + 10n,
    });
    expect(submitted.status).toBe('submitted');
    expect(submitted.result).toBe(REPORT);

    const started = box.beginSettle(state, { id: posted.id, buyer: BUYER });
    expect(started.step).toBe('escrow');
    expect(started.payee).toBe(FOUNDRY);
    expect(box.noteEscrowSettled(state, posted.id).settle_step).toBe('withdraw');
    const holding = box.observeSettle(state, posted.id, { state: 'Released', balance: '1000000', pending: null });
    expect(holding.settle_step).toBe('transfer');
    expect(holding.status).toBe('settling');
    const inflight = box.observeSettle(state, posted.id, {
      state: 'Released',
      balance: '0',
      pending: { amount: '1000000' },
    });
    expect(inflight.status).toBe('settling');
    const paid = box.observeSettle(state, posted.id, { state: 'Released', balance: '0', pending: null });
    expect(paid.settle_step).toBe('done');
    expect(paid.status).toBe('accepted');
  });
});
