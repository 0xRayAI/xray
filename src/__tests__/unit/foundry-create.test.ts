import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const requireCjs = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const foundry = requireCjs(path.join(root, 'grok-bot', 'lib', 'foundry-create.cjs')) as {
  CREATE_USAGE: string;
  createFoundry: (opts: {
    dest: string;
    foundryId: string;
    seatId: string;
    accountId: string;
    network?: string;
    force?: boolean;
    credentialsHome?: string;
    log?: (line: string) => void;
    stdout?: { write: (chunk: string) => void };
    viewAccount?: () => Promise<unknown>;
    fetch?: () => Promise<unknown>;
    runners?: {
      createAccount: (args?: string[]) => Promise<{ status: number; stdout: string; stderr: string; key: { account_id: string; public_key: string; private_key: string } }>;
      addFunctionCallKey: () => Promise<{ status: number; stdout: string }>;
    };
  }) => Promise<{
    foundryId: string;
    receiver: string;
    foundryPath: string;
    npmPublish: boolean;
    kept: boolean;
    record: {
      id: string;
      receiver: string;
      network: string;
      shop: {
        hangar: string;
        steps: string[];
        near: { network: string; asset: string; symbol: string };
        base: { network: string; asset: string; symbol: string };
      };
    };
  }>;
  runFoundryCreateCli: (argv: string[], io?: {
    stdout?: { write: (chunk: string) => void };
    stderr?: { write: (chunk: string) => void };
    credentialsHome?: string;
    createFoundry?: (opts: {
      foundryId: string;
      seatId: string;
      accountId: string;
      dest: string;
      force: boolean;
      network: string;
      stdout?: { write: (chunk: string) => void };
    }) => Promise<{ foundryId: string; receiver: string }>;
  }) => Promise<number>;
};
const mill = requireCjs(path.join(root, 'grok-bot', 'lib', 'near-mill.cjs')) as {
  BASE_USDC: string;
  NEAR_TESTNET_USDC: string;
};
const doctor = requireCjs(path.join(root, 'grok-bot', 'lib', 'seat-doctor.cjs')) as {
  diagnoseSeat: (opts: { cwd: string; home: string }) => { foundry: { id: string | null; receiver: string | null } };
  formatDoctor: (report: { foundry?: { id: string | null } }) => string;
};

const SECRET = 'ed25519:foundry-create-secret-do-not-print';

describe('foundry-create', () => {
  it('foundry_create_fresh_project', async () => {
    const dest = mkdtempSync(path.join(tmpdir(), 'foundry-create-'));
    const home = mkdtempSync(path.join(tmpdir(), 'foundry-create-home-'));
    const creds = mkdtempSync(path.join(tmpdir(), 'foundry-create-creds-'));
    const logs: string[] = [];
    const stdout: string[] = [];
    try {
      const created = await foundry.createFoundry({
        dest,
        foundryId: 'ada-foundry',
        seatId: 'mill-seat',
        accountId: 'millfc1ca97ca3.testnet',
        credentialsHome: creds,
        log: (line) => logs.push(line),
        stdout: { write: (chunk) => stdout.push(chunk) },
        viewAccount: async () => ({ amount: '1' }),
        runners: {
          createAccount: async () => ({
            status: 0,
            stdout: SECRET,
            stderr: '',
            key: {
              account_id: 'millfc1ca97ca3.testnet',
              public_key: 'ed25519:public',
              private_key: SECRET,
            },
          }),
          addFunctionCallKey: async () => ({ status: 0, stdout: '' }),
        },
      });
      expect(created.foundryId).toBe('ada-foundry');
      expect(created.receiver).toBe('millfc1ca97ca3.testnet');
      expect(created.npmPublish).toBe(false);
      expect(created.record.shop.hangar).toBe('npx groover-hangar');
      expect(created.record.shop.steps).toEqual(['register', 'mint_suit', 'pin']);
      expect(created.record.shop.near).toEqual({ network: 'near:testnet', asset: mill.NEAR_TESTNET_USDC, symbol: 'USDC' });
      expect(created.record.shop.base).toEqual({ network: 'eip155:8453', asset: mill.BASE_USDC, symbol: 'USDC' });
      expect(created.record.shop).not.toHaveProperty('accepts');
      const onDisk = readFileSync(created.foundryPath, 'utf8');
      expect(onDisk).not.toContain(SECRET);
      expect(JSON.parse(onDisk).receiver).toBe('millfc1ca97ca3.testnet');
      const skill = readFileSync(path.join(dest, 'skills', 'foundry-create', 'SKILL.md'), 'utf8');
      expect(skill).toContain(foundry.CREATE_USAGE);
      expect(skill).toContain('does not deploy a contract');
      expect(skill).not.toMatch(/\bplanes\b/i);
      expect(skill).not.toMatch(/dial/i);
      expect(readdirSync(path.dirname(created.foundryPath)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
      const shown = `${logs.join('\n')}${stdout.join('')}`;
      expect(shown).not.toContain(SECRET);
      expect(shown).toContain('Foundry: ada-foundry — receiver millfc1ca97ca3.testnet');
      writeFileSync(
        path.join(dest, 'package.json'),
        `${JSON.stringify({ name: 'foundry-create-fresh', version: '0.0.0', private: true }, null, 2)}\n`,
      );
      const report = doctor.diagnoseSeat({ cwd: dest, home });
      const text = doctor.formatDoctor(report);
      expect(text).toContain('Foundry: ada-foundry — receiver millfc1ca97ca3.testnet');
      expect(text).toContain('NEAR: millfc1ca97ca3.testnet (testnet)');
      expect(report.foundry.id).toBe('ada-foundry');
      expect(report.foundry.receiver).toBe('millfc1ca97ca3.testnet');
      expect(text).not.toContain(SECRET);
    } finally {
      rmSync(dest, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
      rmSync(creds, { recursive: true, force: true });
    }
  });

  it('a second foundry-create keeps the matching record', async () => {
    const dest = mkdtempSync(path.join(tmpdir(), 'foundry-create-'));
    const creds = mkdtempSync(path.join(tmpdir(), 'foundry-create-creds-'));
    let creates = 0;
    const runners = {
      createAccount: async () => {
        creates += 1;
        return {
          status: 0,
          stdout: '',
          stderr: '',
          key: {
            account_id: 'millfc1ca97ca3.testnet',
            public_key: 'ed25519:public',
            private_key: SECRET,
          },
        };
      },
      addFunctionCallKey: async () => ({ status: 0, stdout: '' }),
    };
    const opts = {
      dest,
      foundryId: 'ada-foundry',
      seatId: 'mill-seat',
      accountId: 'millfc1ca97ca3.testnet',
      credentialsHome: creds,
      viewAccount: async () => ({ amount: '1' }),
      runners,
    };
    try {
      const first = await foundry.createFoundry(opts);
      const bytes = readFileSync(first.foundryPath, 'utf8');
      expect(bytes).not.toContain(SECRET);
      const second = await foundry.createFoundry(opts);
      expect(creates).toBe(1);
      expect(second.kept).toBe(true);
      expect(readFileSync(second.foundryPath, 'utf8')).toBe(bytes);
      expect(second.foundryId).toBe('ada-foundry');
      expect(second.receiver).toBe('millfc1ca97ca3.testnet');
      await expect(foundry.createFoundry({ ...opts, foundryId: 'other-foundry' })).rejects.toThrow('--force');
      expect(readFileSync(first.foundryPath, 'utf8')).toBe(bytes);
      expect(creates).toBe(1);
      const replaced = await foundry.createFoundry({ ...opts, foundryId: 'other-foundry', force: true });
      expect(replaced.kept).toBe(false);
      expect(replaced.record.id).toBe('other-foundry');
      expect(readFileSync(replaced.foundryPath, 'utf8')).not.toContain(SECRET);
      expect(readFileSync(replaced.foundryPath, 'utf8')).toContain('"id": "other-foundry"');
    } finally {
      rmSync(dest, { recursive: true, force: true });
      rmSync(creds, { recursive: true, force: true });
    }
  });

  it('a rerun continues when the account already exists and the key is on disk', async () => {
    const dest = mkdtempSync(path.join(tmpdir(), 'foundry-create-'));
    const creds = mkdtempSync(path.join(tmpdir(), 'foundry-create-creds-'));
    const accountId = 'millfc1ca97ca3.testnet';
    const implicit = 'c'.repeat(64);
    let creates = 0;
    const runners = {
      createAccount: async () => {
        creates += 1;
        const file = path.join(creds, 'testnet', `${accountId}.json`);
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, `${JSON.stringify({
          account_id: implicit,
          implicit_account_id: implicit,
          public_key: 'ed25519:public',
          private_key: SECRET,
        })}\n`);
        return {
          status: 1,
          stdout: '',
          stderr: `Error: The account ${accountId} already exists`,
          key: {
            account_id: implicit,
            public_key: 'ed25519:public',
            private_key: SECRET,
          },
        };
      },
      addFunctionCallKey: async () => ({ status: 0, stdout: '' }),
    };
    const opts = {
      dest,
      foundryId: 'ada-foundry',
      seatId: 'mill-seat',
      accountId,
      credentialsHome: creds,
      viewAccount: async () => ({ amount: '1' }),
      runners,
    };
    try {
      const created = await foundry.createFoundry(opts);
      expect(creates).toBe(1);
      expect(created.receiver).toBe(accountId);
      expect(created.kept).toBe(false);
      const coldPath = path.join(dest, '.xray', 'state', 'seats', 'mill-seat', 'near-cold', `${accountId}.json`);
      const cold = JSON.parse(readFileSync(coldPath, 'utf8')) as { account_id: string };
      expect(cold.account_id).toBe(accountId);
      expect(readFileSync(coldPath, 'utf8')).not.toContain(implicit);
      rmSync(created.foundryPath);
      const again = await foundry.createFoundry(opts);
      expect(creates).toBe(1);
      expect(again.receiver).toBe(accountId);
      expect(JSON.parse(readFileSync(again.foundryPath, 'utf8')).receiver).toBe(accountId);
    } finally {
      rmSync(dest, { recursive: true, force: true });
      rmSync(creds, { recursive: true, force: true });
    }
  });

  it('grok-bot foundry-create runs createFoundry', async () => {
    const bin = readFileSync(path.join(root, 'grok-bot', 'bin', 'grok-bot.js'), 'utf8');
    const skill = readFileSync(path.join(root, 'grok-bot', 'skills', 'foundry-create', 'SKILL.md'), 'utf8');
    expect(bin).toContain("args[0] === 'foundry-create'");
    expect(bin).toContain('runFoundryCreateCli');
    expect(skill).toContain(foundry.CREATE_USAGE);
    const dest = mkdtempSync(path.join(tmpdir(), 'foundry-create-cli-'));
    const stdout: string[] = [];
    const stderr: string[] = [];
    const seen: Array<{ foundryId: string; seatId: string; accountId: string; dest: string; force: boolean; network: string }> = [];
    try {
      const code = await foundry.runFoundryCreateCli(
        ['--id', 'ada-foundry', '--seat', 'mill-seat', '--account', 'millfc1ca97ca3.testnet', '--cwd', dest],
        {
          stdout: { write: (chunk) => stdout.push(chunk) },
          stderr: { write: (chunk) => stderr.push(chunk) },
          createFoundry: async (opts) => {
            seen.push({
              foundryId: opts.foundryId,
              seatId: opts.seatId,
              accountId: opts.accountId,
              dest: opts.dest,
              force: opts.force,
              network: opts.network,
            });
            opts.stdout?.write(`Foundry: ${opts.foundryId} — receiver ${opts.accountId}\n`);
            return { foundryId: opts.foundryId, receiver: opts.accountId };
          },
        },
      );
      expect(code).toBe(0);
      expect(seen).toEqual([{
        foundryId: 'ada-foundry',
        seatId: 'mill-seat',
        accountId: 'millfc1ca97ca3.testnet',
        dest,
        force: false,
        network: 'testnet',
      }]);
      expect(stdout.join('')).toContain('Foundry: ada-foundry — receiver millfc1ca97ca3.testnet');
      expect(`${stdout.join('')}${stderr.join('')}`).not.toContain(SECRET);
      const missing = await foundry.runFoundryCreateCli([], {
        stdout: { write: (chunk) => stdout.push(chunk) },
        stderr: { write: (chunk) => stderr.push(chunk) },
      });
      expect(missing).toBe(2);
      expect(stderr.join('')).toContain(foundry.CREATE_USAGE);
      const badNetwork = await foundry.runFoundryCreateCli(
        ['--id', 'ada-foundry', '--seat', 'mill-seat', '--account', 'mill.near', '--network', 'betanet'],
        {
          stdout: { write: (chunk) => stdout.push(chunk) },
          stderr: { write: (chunk) => stderr.push(chunk) },
        },
      );
      expect(badNetwork).toBe(2);
      expect(stderr.join('')).toContain('--network must be testnet or mainnet');
    } finally {
      rmSync(dest, { recursive: true, force: true });
    }
  });

  it('testnet stays on the faucet when --network is omitted or testnet', async () => {
    const dest = mkdtempSync(path.join(tmpdir(), 'foundry-create-'));
    const creds = mkdtempSync(path.join(tmpdir(), 'foundry-create-creds-'));
    const argv: string[][] = [];
    const prev = process.env.NEAR_SPEND_GO;
    delete process.env.NEAR_SPEND_GO;
    try {
      const created = await foundry.createFoundry({
        dest,
        foundryId: 'ada-foundry',
        seatId: 'mill-seat',
        accountId: 'millfc1ca97ca3.testnet',
        credentialsHome: creds,
        viewAccount: async () => ({ amount: '1' }),
        runners: {
          createAccount: async (args: string[]) => {
            argv.push(args);
            return {
              status: 0,
              stdout: '',
              stderr: '',
              key: {
                account_id: 'millfc1ca97ca3.testnet',
                public_key: 'ed25519:public',
                private_key: SECRET,
              },
            };
          },
          addFunctionCallKey: async () => ({ status: 0, stdout: '' }),
        },
      });
      expect(argv).toHaveLength(1);
      expect(argv[0]).toContain('sponsor-by-faucet-service');
      expect(argv[0]).toContain('testnet');
      expect(argv[0]).not.toContain('mainnet');
      expect(created.record.network).toBe('near:testnet');
      expect(created.record.shop.near).toEqual({ network: 'near:testnet', asset: mill.NEAR_TESTNET_USDC, symbol: 'USDC' });
      const summaryPath = path.join(dest, '.xray', 'state', 'seats', 'mill-seat', 'near', 'summary.json');
      const summary = JSON.parse(readFileSync(summaryPath, 'utf8')) as { network: string };
      expect(summary.network).toBe('testnet');
      const text = readFileSync(summaryPath, 'utf8');
      expect(text).toContain('"network": "testnet"');
      expect(text).not.toContain('NEAR_SPEND_GO');
    } finally {
      if (prev === undefined) delete process.env.NEAR_SPEND_GO;
      else process.env.NEAR_SPEND_GO = prev;
      rmSync(dest, { recursive: true, force: true });
      rmSync(creds, { recursive: true, force: true });
    }
  });

  it('refuses mainnet unless NEAR_SPEND_GO=1 is set on the command', async () => {
    const dest = mkdtempSync(path.join(tmpdir(), 'foundry-create-'));
    const creds = mkdtempSync(path.join(tmpdir(), 'foundry-create-creds-'));
    const accountId = 'mill.near';
    const keyFile = path.join(creds, 'mainnet', `${accountId}.json`);
    mkdirSync(path.dirname(keyFile), { recursive: true });
    writeFileSync(keyFile, `${JSON.stringify({
      account_id: accountId,
      public_key: 'ed25519:public',
      private_key: SECRET,
    })}\n`);
    writeFileSync(path.join(dest, 'spend.json'), `${JSON.stringify({ NEAR_SPEND_GO: '1' })}\n`);
    let calls = 0;
    const prev = process.env.NEAR_SPEND_GO;
    delete process.env.NEAR_SPEND_GO;
    try {
      await expect(foundry.createFoundry({
        dest,
        foundryId: 'ada-foundry',
        seatId: 'mill-seat',
        accountId,
        network: 'mainnet',
        credentialsHome: creds,
        runners: {
          createAccount: async () => {
            calls += 1;
            throw new Error('faucet was called');
          },
          addFunctionCallKey: async () => {
            calls += 1;
            throw new Error('function-call key was called');
          },
        },
      })).rejects.toThrow('mainnet needs NEAR_SPEND_GO=1');
      expect(calls).toBe(0);
      expect(process.env.NEAR_SPEND_GO).toBeUndefined();
      const foundryPath = path.join(dest, '.xray', 'state', 'foundry.json');
      expect(() => readFileSync(foundryPath, 'utf8')).toThrow();
      const stderr: string[] = [];
      let created = 0;
      const code = await foundry.runFoundryCreateCli(
        ['--id', 'ada-foundry', '--seat', 'mill-seat', '--account', accountId, '--network', 'mainnet', '--cwd', dest],
        {
          stderr: { write: (chunk) => stderr.push(chunk) },
          credentialsHome: creds,
          createFoundry: async () => {
            created += 1;
            return { foundryId: 'ada-foundry', receiver: accountId };
          },
        },
      );
      expect(code).toBe(1);
      expect(created).toBe(0);
      expect(stderr.join('')).toContain('mainnet needs NEAR_SPEND_GO=1');
      expect(stderr.join('')).not.toContain(SECRET);
    } finally {
      if (prev === undefined) delete process.env.NEAR_SPEND_GO;
      else process.env.NEAR_SPEND_GO = prev;
      rmSync(dest, { recursive: true, force: true });
      rmSync(creds, { recursive: true, force: true });
    }
  });

  it('records a mainnet foundry from an existing key file and does not use the faucet', async () => {
    const dest = mkdtempSync(path.join(tmpdir(), 'foundry-create-'));
    const creds = mkdtempSync(path.join(tmpdir(), 'foundry-create-creds-'));
    const home = mkdtempSync(path.join(tmpdir(), 'foundry-create-home-'));
    const accountId = 'mill.near';
    const keyFile = path.join(creds, 'mainnet', `${accountId}.json`);
    mkdirSync(path.dirname(keyFile), { recursive: true });
    writeFileSync(keyFile, `${JSON.stringify({
      account_id: accountId,
      public_key: 'ed25519:public',
      private_key: SECRET,
    })}\n`);
    const logs: string[] = [];
    const stdout: string[] = [];
    let calls = 0;
    const prev = process.env.NEAR_SPEND_GO;
    process.env.NEAR_SPEND_GO = '1';
    try {
      const created = await foundry.createFoundry({
        dest,
        foundryId: 'ada-foundry',
        seatId: 'mill-seat',
        accountId,
        network: 'mainnet',
        credentialsHome: creds,
        log: (line) => logs.push(line),
        stdout: { write: (chunk) => stdout.push(chunk) },
        fetch: async () => {
          throw new Error('network was called');
        },
        runners: {
          createAccount: async () => {
            calls += 1;
            throw new Error('faucet was called');
          },
          addFunctionCallKey: async () => {
            calls += 1;
            throw new Error('function-call key was called');
          },
        },
      });
      expect(calls).toBe(0);
      expect(process.env.NEAR_SPEND_GO).toBe('1');
      expect(created.receiver).toBe(accountId);
      expect(created.npmPublish).toBe(false);
      expect(created.record.network).toBe('near:mainnet');
      expect(created.record.shop.near).toEqual({
        network: 'near:mainnet',
        asset: '17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1',
        symbol: 'USDC',
      });
      const onDisk = readFileSync(created.foundryPath, 'utf8');
      expect(onDisk).not.toContain(SECRET);
      expect(onDisk).not.toContain('NEAR_SPEND_GO');
      expect(JSON.parse(onDisk).network).toBe('near:mainnet');
      const coldPath = path.join(dest, '.xray', 'state', 'seats', 'mill-seat', 'near-cold', `${accountId}.json`);
      expect(readFileSync(coldPath, 'utf8')).toContain(SECRET);
      const summaryPath = path.join(dest, '.xray', 'state', 'seats', 'mill-seat', 'near', 'summary.json');
      const summaryText = readFileSync(summaryPath, 'utf8');
      expect(summaryText).not.toContain(SECRET);
      expect(summaryText).not.toContain('NEAR_SPEND_GO');
      const summary = JSON.parse(summaryText) as { network: string; pending: { listing: string }; keyFile: string };
      expect(summary.network).toBe('mainnet');
      expect(summary.pending.listing).toBe('pending');
      expect(summary.keyFile).toBe(coldPath);
      const shown = `${logs.join('\n')}${stdout.join('')}`;
      expect(shown).toContain(`Account: ${accountId}`);
      expect(shown).toContain('Network: mainnet');
      expect(shown).toContain(`Key file: ${coldPath}`);
      expect(shown).toContain(`Record: ${created.foundryPath}`);
      expect(shown).toContain('Listing: pending');
      expect(shown).toContain('Faucet: not used');
      expect(shown).toContain('No gig was listed');
      expect(shown).not.toContain(SECRET);
      expect(shown).not.toContain('NEAR_SPEND_GO');
      expect(shown).not.toContain('sponsor-by-faucet');
      writeFileSync(
        path.join(dest, 'package.json'),
        `${JSON.stringify({ name: 'foundry-create-mainnet', version: '0.0.0', private: true }, null, 2)}\n`,
      );
      const report = doctor.diagnoseSeat({ cwd: dest, home });
      const text = doctor.formatDoctor(report);
      expect(text).toContain(`NEAR: ${accountId} (mainnet)`);
      expect(text).toContain('Foundry: ada-foundry — receiver mill.near');
      expect(text).toContain('Listing: pending');
      expect(text).not.toContain(SECRET);
    } finally {
      if (prev === undefined) delete process.env.NEAR_SPEND_GO;
      else process.env.NEAR_SPEND_GO = prev;
      rmSync(dest, { recursive: true, force: true });
      rmSync(creds, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('stops on mainnet when the owner has not put a key file in place', async () => {
    const dest = mkdtempSync(path.join(tmpdir(), 'foundry-create-'));
    const creds = mkdtempSync(path.join(tmpdir(), 'foundry-create-creds-'));
    const accountId = 'mill.near';
    let calls = 0;
    const prev = process.env.NEAR_SPEND_GO;
    process.env.NEAR_SPEND_GO = '1';
    try {
      await expect(foundry.createFoundry({
        dest,
        foundryId: 'ada-foundry',
        seatId: 'mill-seat',
        accountId,
        network: 'mainnet',
        credentialsHome: creds,
        fetch: async () => {
          throw new Error('network was called');
        },
        runners: {
          createAccount: async () => {
            calls += 1;
            throw new Error('faucet was called');
          },
          addFunctionCallKey: async () => {
            calls += 1;
            return { status: 0, stdout: '' };
          },
        },
      })).rejects.toThrow(`mainnet has no faucet. Create and fund ${accountId} yourself, put the JSON key file at ${path.join(creds, 'mainnet', `${accountId}.json`)}`);
      expect(calls).toBe(0);
      expect(() => readFileSync(path.join(dest, '.xray', 'state', 'foundry.json'), 'utf8')).toThrow();
      expect(process.env.NEAR_SPEND_GO).toBe('1');
    } finally {
      if (prev === undefined) delete process.env.NEAR_SPEND_GO;
      else process.env.NEAR_SPEND_GO = prev;
      rmSync(dest, { recursive: true, force: true });
      rmSync(creds, { recursive: true, force: true });
    }
  });
});
