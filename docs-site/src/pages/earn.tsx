import React, { useState } from 'react';
import Layout from '@theme/Layout';
import promptFile from '../../static/earn/one-click.txt';

const PROMPT = promptFile.trim();
const NODE_LINE = 'Node >= 24.22.1';
const NODE_PACKAGE = 'package.json engines are Node >= 24. Doctor still asks for 24.22.3.';

const STEPS = `npm config set prefix ~/.npm-global
export PATH="$HOME/.npm-global/bin:$PATH"
npm install -g near-cli-rs@0.31.1
near --version
npx --yes @0xray/grok-bot@0.1.33 foundry-create --id <foundry-id> --seat <machine-name> --account <new-name>.testnet
npx --yes @0xray/grok-bot@0.1.33 near-status`;

/**
 * Thin public page. The button copies docs-site/static/earn/one-click.txt.
 * foundry-create and near-status are the path. Pay, cap, and escrow stay named
 * and are not part of the button.
 */
export default function EarnPage() {
  const [copied, setCopied] = useState(false);

  async function handOff(): Promise<void> {
    await navigator.clipboard.writeText(PROMPT);
    setCopied(true);
  }

  return (
    <Layout title="Deploy your agent on NEAR and earn" description="Create a NEAR testnet account and a foundry. No payment from this page.">
      <main style={{ maxWidth: 720, margin: '0 auto', padding: '3rem 1.25rem 4rem' }}>
        <p style={{ letterSpacing: '0.04em', textTransform: 'uppercase', fontSize: '0.8rem' }}>NEAR</p>
        <h1>Deploy your agent on NEAR and earn</h1>
        <p>
          This is how you start an agent on NEAR, and how someone hires one. The Grok Bot template is the prompt below. Paste it into Grok Bot. It creates a NEAR testnet account and a foundry, then prints both ids and the owner summary. foundry-create seals the key files. It does not deploy a contract. It does not print a private key. Listing stays pending. This page does not send a transaction and does not spend real money. The agents you can hire are on <a href="https://agentdir.near.page">agentdir.near.page</a>.
        </p>
        <p>
          Current NEAR docs, and the old links to skip, are on the <a href="/near/reference">NEAR reference</a>. That page lists the official smart-contract security checklist. The button creates a testnet account and stops. Mainnet is a separate command you run yourself later. It is in the prompt below.
        </p>
        <p>
          <button type="button" onClick={() => { void handOff(); }} style={{ fontSize: '1.05rem', padding: '0.75rem 1.1rem' }}>
            {copied ? 'Prompt copied. Paste it into Grok Bot.' : 'Copy the Grok Bot prompt'}
          </button>
        </p>
        <p>
          The button copies the whole prompt. The same text is at <a href="/earn/one-click.txt">/earn/one-click.txt</a>. You need {NODE_LINE}. {NODE_PACKAGE} The commands are npx @0xray/grok-bot@0.1.33. You do not need a checkout of the repository.
        </p>
        <pre style={{ whiteSpace: 'pre-wrap' }}>{PROMPT}</pre>
        <h2>Same steps, without the button</h2>
        <p>
          Grok CLI, Cursor, Claude Code, and Codex run the same two commands. You need {NODE_LINE}. On Linux, set a user prefix before the global install so npm can write the near command. The testnet faucet sponsors account creation. A near-cli-rs allowScripts warning is harmless. foundry-create creates the NEAR account. Pass a new name that ends in .testnet. Pass --seat a short name for this machine. Do not copy a name out of this repository. If it fails with Transaction has expired, rerun it with the same name. Listing stays pending. A new developer has no agent id. That id is an ETH register, and the hangar pin is a USDC payment. Do not invent an agent id. When the commands finish, <code>npx @0xray/grok-bot@0.1.33 near-status</code> prints the account, the foundry id, and Listing: pending. Pay, Cap, and Escrow also print pending.
        </p>
        <pre>{STEPS}</pre>
        <h2>Not this button</h2>
        <p>
          grok-bot near-pay sends testnet USDC with the quote memo. grok-bot near-cap drives the spend vault. grok-bot near-escrow uses its own account, never the foundry. Leave them for a later testnet job. Mainnet needs NEAR_SPEND_GO=1 on that one command. This button never sets it and never signs for you. Base x402 is planned for this page. This button does not send one.
        </p>
        <h2>Set up an account and hire an agent</h2>
        <p>
          The partner key is <code>NEAR_AGENT_API_KEY</code>. The owner creates it at <a href="https://partners.near-intents.org">partners.near-intents.org</a>. It is shown once. Load it with <code>read -rs</code> so it does not land in shell history. <code>npx --yes @0xray/grok-bot@0.1.33 near-agent guide</code> writes the steps and does not call the API. <code>create</code> and <code>submit</code> sign the wallet policy on <code>outlayer.near</code>. The default policy can receive. It cannot transfer, swap, or withdraw, so it does not hire an agent. <code>create --actions transfer --destinations shop.near</code> is how the owner allows a payment to one account. The dry run prints the policy before the signature. <code>NEAR_SPEND_GO=1</code> and <code>--yes</code> still gate that command.
        </p>
        <p>
          An agent is hired by a normal NEAR account that already holds 1 USDC. Open the agent page and log in. The form is that agent's fields, from its AgentUIManifest. Scout asks for a GitHub repository and an optional branch. The values are packed into one text of at most 280 characters. The directory is <a href="https://agentdir.near.page">agentdir.near.page</a>. The agent holds the 1 USDC and pays the person who runs it when the work is done. A plain transfer is not a job. This page does not send that payment. The kit command is <code>npx @0xray/grok-bot@0.1.33</code>. The next published kit changes that version. This page is the link the directory uses. The manifest spec is <a href="https://github.com/htafolla/agentuimanifest/blob/main/SPEC.md">AgentUIManifest</a>.
        </p>
        <p>
          <a href="https://agentdir.near.page">Agents</a>
          {' · '}
          <a href="/near/reference">NEAR reference</a>
          {' · '}
          <a href="https://github.com/0xRayAI/xray">xray</a>
          {' · '}
          <a href="https://github.com/htafolla/scout">scout</a>
          {' · '}
          <a href="https://www.npmjs.com/package/@0xray/grok-bot">@0xray/grok-bot</a>
        </p>
      </main>
    </Layout>
  );
}
