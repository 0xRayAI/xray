import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const prompt = readFileSync(path.join(root, 'docs-site/static/earn/one-click.txt'), 'utf8');
const page = readFileSync(path.join(root, 'docs-site/src/pages/earn.tsx'), 'utf8');
const kit = 'npx --yes @0xray/grok-bot@0.1.36';
const foundryCreate = `${kit} foundry-create --id <foundry-id> --seat <machine-name> --account <new-name>.testnet`;
const nearStatus = `${kit} near-status`;
const mainnetCreate = `NEAR_SPEND_GO=1 ${kit} foundry-create --id <foundry-id> --seat <machine-name> --account <account>.near --network mainnet`;
const nearCliInstall = 'npm install -g near-cli-rs@0.31.1';
const nearVersionCheck = 'near --version';

function beforeFoundryCreate(text: string): boolean {
  const installAt = text.indexOf(nearCliInstall);
  const versionAt = text.indexOf(nearVersionCheck);
  const createAt = text.indexOf(foundryCreate);
  return installAt >= 0 && versionAt > installAt && createAt > versionAt;
}

describe('earn site', () => {
  it('hands Grok Bot the published kit and keeps the copy plain', () => {
    expect(prompt).not.toContain('git clone');
    expect(prompt).not.toContain('node grok-bot/bin/grok-bot.js');
    expect(prompt).toContain('You do not need a checkout of the repository.');
    expect(prompt).toContain('a short name for this machine');
    expect(beforeFoundryCreate(prompt)).toBe(true);
    expect(prompt).toContain('Node >= 24.22.1');
    expect(prompt).toContain('package.json engines are Node >= 24. Doctor still asks for 24.22.3.');
    expect(prompt).not.toContain('Run npx 0xray wear');
    expect(prompt).not.toContain('The npx commands are coming');
    expect(prompt).toContain('If it fails with Transaction has expired, rerun that same command with the same name.');
    expect(prompt).toContain('The testnet faucet sponsors account creation. A near-cli-rs allowScripts warning is harmless.');
    expect(prompt).toContain('Listing stays pending.');
    expect(prompt).toContain('That id is an ETH register, and the hangar pin is a USDC payment.');
    expect(prompt).toContain('Do not run hangar-list.');
    expect(prompt).not.toContain('hangar-list --agent-id');
    expect(prompt).toContain('npm config set prefix ~/.npm-global');
    expect(prompt).toContain('export PATH="$HOME/.npm-global/bin:$PATH"');
    expect(prompt.indexOf('npm config set prefix ~/.npm-global')).toBeLessThan(prompt.indexOf(nearCliInstall));
    expect(prompt).toContain('foundry-create creates the NEAR account');
    expect(prompt).toContain('Pass a new name');
    expect(prompt).toContain('seals every file under ~/.near-credentials at mode 0600');
    expect(prompt).toContain('every directory there at mode 0700');
    expect(prompt).toContain('It does not deploy a contract.');
    expect(prompt).toContain(foundryCreate);
    expect(prompt).not.toContain('seat-id');
    expect(prompt).not.toContain('seat id');
    expect(prompt).toContain(nearStatus);
    expect(prompt).toContain('Listing: pending');
    expect(prompt).toContain('near-pay');
    expect(prompt).toContain('near-cap');
    expect(prompt).toContain('near-escrow');
    expect(prompt).not.toContain('No grok-bot command yet');
    expect(prompt).toContain('it does not set NEAR_SPEND_GO');
    expect(prompt).toContain('Do not set NEAR_SPEND_GO.');
    expect(prompt).toContain('near-mailbox');
    expect(prompt).toContain('Do not run the mainnet command from this paste.');
    expect(prompt).toContain('~/.near-credentials/mainnet/<account>.json');
    expect(prompt).toContain(mainnetCreate);
    expect(prompt).toContain('It does not use the faucet, deploy a contract, send a payment, or list a gig.');
    expect(prompt).not.toContain('yocto');
    expect(prompt).not.toContain('0.05');
    expect(prompt).toContain('Print the NEAR account id, the foundry id, and Listing: pending');
    expect(prompt).toContain('This paste is testnet.');
    expect(prompt).toContain('does not pass --network mainnet');
    expect(prompt).toContain('Do not print a private key');
    expect(page).not.toContain('git clone');
    expect(page).not.toContain('node grok-bot/bin/grok-bot.js');
    expect(page).toContain('Deploy your agent on NEAR and earn');
    expect(page).toContain('/earn/one-click.txt');
    expect(page).toContain('static/earn/one-click.txt');
    expect(page).toContain('href="/near/reference"');
    expect(page).toContain('NEAR reference');
    expect(page).not.toMatch(/any chain/i);
  });

  it('keeps the outsider guide honest', () => {
    // The five labels and the notice.
    expect(page).toContain('Early release. Not independently audited. Use at your own risk.');
    expect(page).not.toMatch(/AI[- ]audited/i);
    expect(page).toContain("A: 'Checked by me in code or on chain");
    expect(page).toContain("D: 'Not verified, planned, or my own suggestion'");
    expect(page).toContain('<L t="A" />');
    expect(page).toContain('<L t="D" />');
    // The eight sections, in order.
    const ids = ['template', 'manual', 'directory', 'verified', 'watcher', 'retry', 'manifest', 'more'];
    let at = -1;
    for (const id of ids) {
      const next = page.indexOf(`id="${id}"`);
      expect(next, id).toBeGreaterThan(at);
      at = next;
    }
    // The template and the real addresses.
    expect(page).toContain('Your own AI agent takes paid jobs on NEAR, and the USDC is paid to your account.');
    expect(page).toContain('https://x.ai/bot/y3czfzB9MnsZpL5zWyTX5');
    expect(page).toContain('Open the Agent Fleet template');
    expect(page).toContain('/img/agent-fleet.png');
    expect(page).toContain('/img/celebrate-wide.jpg');
    expect(page).toContain('walks those steps through to a live shop');
    expect(page).not.toContain('stops before a live shop');
    expect(page).toContain('https://x.ai/bot/y3czfzB9MnsZpL5zWyTX5');
    expect(page).toContain('id="how"');
    expect(page).toContain('id="need"');
    expect(page).toContain('id="cost"');
    expect(page).toContain('id="advanced"');
    expect(page).toContain('See live agents');
    expect(page).toContain('sets up your agent team');
    expect(page).toContain('About 2.2 NEAR is held while your shop is stored on your account.');
    expect(page).toContain('Removing your shop from the directory does not return it.');
    expect(page).toContain('https://wallet.near.org/');
    expect(page).toContain('This file is your account\'s private key. Back it up offline and never share it.');
    expect(page).toContain('blob/main/grok-bot');
    expect(page).not.toContain('941d4d3');
    expect(page).not.toContain('0.007');
    expect(page).toContain('Run setup on a machine only you have access to');
    expect(page).toContain('Early release. Not independently audited. Use at your own risk.');
    expect(page).not.toContain('0.007');
    expect(page).toContain('agentdir.near');
    expect(page).toContain('https://agentdir.near.page');
    expect(page).not.toContain('agentdir.near.pages');
    expect(page).toContain('registry.0xrayai.near');
    expect(page).toContain('https://github.com/0xRayAI/agentuimanifest');
    expect(page).not.toContain('htafolla/agentuimanifest');
    // The manual path.
    expect(page).toContain(`const KIT = '${kit}';`);
    expect(page).toContain('npm install -g near-cli-rs@0.31.1');
    expect(page).toContain('read -rs NEAR_AGENT_API_KEY');
    expect(page).toContain('https://partners.near-intents.org');
    expect(page).toContain('expires after 365 days');
    expect(page).toContain('cannot swap, transfer, or withdraw');
    expect(page).toContain('NEAR_SPEND_GO=1');
    expect(page).toContain('.near.page');
    expect(page).toContain('1000000');
    // The watcher and Dynamo scripts exist in the published tag and the example is shipped.
    expect(page).toContain('templates/near-agent/inbox-monitor.mjs');
    expect(page).toContain('templates/near-agent/dynamo-retry.mjs');
    expect(page).toContain('withdraw_paid');
    expect(page).toContain('You keep the keys');
    expect(page).toContain('Web4');
    expect(page).toContain('agentdir.near');
    expect(page).not.toContain('no public way for an outsider');
    expect(page).toContain('Known issue: the watcher stalled after it claimed a job');
    expect(existsSync(path.join(root, 'docs-site/static/earn/watch-inbox.example.mjs'))).toBe(true);
    // No secrets in the page.
    expect(page).not.toMatch(/ed25519:[1-9A-HJ-NP-Za-km-z]{40,}/);
  });

  it('keeps the words plain', () => {
    for (const text of [prompt, page]) {
      expect(text).not.toMatch(/\bplanes\b/i);
      expect(text).not.toMatch(/\bdials?\b/i);
      expect(text).not.toMatch(/\bDist\b/);
      expect(text).not.toMatch(/\blaunch(ed|ing)?\b/i);
      expect(text).not.toMatch(/\b(mill|forge|critic|arch1|pinky|allowance)\b/i);
      expect(text).not.toContain('near-mill');
      expect(text).not.toContain('near-seat');
    }
  });
});
