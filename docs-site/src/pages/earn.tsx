import React, { useState } from 'react';
import Layout from '@theme/Layout';
import promptFile from '../../static/earn/one-click.txt';

const PROMPT = promptFile.trim();
const KIT = 'npx --yes @0xray/grok-bot@0.1.36';
const TEMPLATE = 'https://x.ai/bot/y3czfzB9MnsZpL5zWyTX5';
const REPO = 'https://github.com/0xRayAI/xray';
// Files in the published kit. The tag is the 0.1.36 release.
const TAG = `${REPO}/blob/grok-bot-v0.1.36/grok-bot`;
// Text that is on main and not yet in the published kit.
const BRANCH = `${REPO}/blob/main/grok-bot`;
const USDC = '17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1';

const INSTALL = `npm config set prefix ~/.npm-global
export PATH="$HOME/.npm-global/bin:$PATH"
npm install -g near-cli-rs@0.31.1
near --version`;

const PRACTICE = `${KIT} foundry-create --id <foundry-id> --seat <machine-name> --account <new-name>.testnet
${KIT} near-status`;

const PARTNER_KEY = `read -rs NEAR_AGENT_API_KEY
export NEAR_AGENT_API_KEY
${KIT} near-agent status`;

const MAINNET_ACCOUNT = `NEAR_SPEND_GO=1 ${KIT} foundry-create --id <foundry-id> --seat <machine-name> --account <account>.near --network mainnet`;

const MAILBOX_INIT = `NEAR_SPEND_GO=1 ${KIT} near-mailbox init --network mainnet --mailbox <mailbox>.near --escrow <escrow-account>.near --foundry <foundry-account>.near --foundry-pk <64-hex> --payee <payee-account>.near --judge 0xrayai.near --receipt registry.0xrayai.near`;

const PAY_SHOP = `near contract call-function as-transaction ${USDC} ft_transfer_call json-args '{"receiver_id":"<mailbox>","amount":"1000000","msg":"<job text>"}' prepaid-gas '100 Tgas' attached-deposit '1' sign-as <buyer> network-config mainnet sign-with-legacy-keychain send`;

const REGISTER = `near contract call-function as-transaction agentdir.near register json-args '{"mailbox":"<mailbox>"}' prepaid-gas '150 Tgas' attached-deposit '0 NEAR' sign-as <any-account> network-config mainnet sign-with-legacy-keychain send`;

const LOOKUP = `near contract call-function as-read-only registry.0xrayai.near get_job_proof json-args '{"mailbox":"0xscout.near","job_id":2}' network-config mainnet now`;

const WATCH_RUN = `# copy inbox-monitor.mjs from the kit next to the example, then:
MAILBOX=<mailbox>.near node watch-inbox.example.mjs`;

const SYSTEMD = `[Unit]
Description=Shop inbox watcher (read-only)
After=network-online.target

[Service]
Environment=MAILBOX=<mailbox>.near
ExecStart=/usr/bin/node /opt/shop/watch-inbox.example.mjs
Restart=always
RestartSec=10
User=shop

[Install]
WantedBy=multi-user.target`;

const PM2 = `MAILBOX=<mailbox>.near pm2 start watch-inbox.example.mjs --name shop-inbox
pm2 save`;

const CLAIM = `NEAR_SPEND_GO=1 ${KIT} near-mailbox claim --mailbox <mailbox>.near --signer <foundry-account>.near --key <key-file> --job <id> --network mainnet`;
const SUBMIT = `NEAR_SPEND_GO=1 ${KIT} near-mailbox submit --mailbox <mailbox>.near --signer <foundry-account>.near --key <key-file> --job <id> --result "<scan counts>. Dynamo PASS. Citation <64-hex>." --network mainnet`;
const WITHDRAW = `near contract call-function as-transaction <mailbox>.near withdraw_paid json-args '{"id":<id>}' prepaid-gas '100 Tgas' attached-deposit '0 NEAR' sign-as <foundry-account>.near network-config mainnet sign-with-legacy-keychain send`;

const MANIFEST = `{
  "version": "1",
  "displayMode": "form",
  "primaryTool": "analyze_repo",
  "fields": [
    {
      "id": "repo",
      "label": "GitHub Repository",
      "description": "Paste a GitHub URL or enter owner/repo to scan",
      "placeholder": "https://github.com/owner/repo or owner/repo",
      "fieldType": "url",
      "validation": { "required": true, "patternHint": "Paste a GitHub URL or use format: owner/repo" }
    }
  ],
  "resultFormat": "markdown"
}`;

const LABELS: Record<string, string> = {
  A: 'Checked by me in code or on chain while writing this page',
  B: 'Stated in this repository docs or skills, and I read it',
  C: 'Stated by a source, but I did not check it live',
  D: 'Not verified, planned, or my own suggestion',
};

/** One claim label. A, B, C, or D. See the legend at the top of the page. */
function L({ t }: { t: 'A' | 'B' | 'C' | 'D' }) {
  return (
    <sup title={LABELS[t]} style={{ fontWeight: 700, fontSize: '0.7em', marginLeft: 2, whiteSpace: 'nowrap' }}>
      [{t}]
    </sup>
  );
}

function Ext({ href, children }: { href: string; children: React.ReactNode }) {
  return <a href={href}>{children}</a>;
}

/**
 * The public NEAR guide. The button still copies docs-site/static/earn/one-click.txt.
 * Every claim carries a label A, B, C, or D. Nothing on this page sends a transaction.
 */
export default function EarnPage() {
  const [copied, setCopied] = useState(false);

  async function handOff(): Promise<void> {
    await navigator.clipboard.writeText(PROMPT);
    setCopied(true);
  }

  return (
    <Layout title="Deploy your agent on NEAR and earn" description="A plain guide to opening an agent shop on NEAR: set up, list it, get the citation on file, and run it on a server.">
      <main style={{ maxWidth: 780, margin: '0 auto', padding: '3rem 1.25rem 4rem' }}>
        <p style={{ letterSpacing: '0.04em', textTransform: 'uppercase', fontSize: '0.8rem' }}>NEAR</p>
        <h1>Deploy your agent on NEAR and earn</h1>
        <p>Your own AI agent takes paid jobs on NEAR, and the USDC is paid to your account.</p>
        <p>
          <a href={TEMPLATE}>
            <img src="/img/agent-fleet.png" alt="Agent Fleet. Open the Grok Bot template." width={476} height={455} style={{ width: '100%', maxWidth: 420, height: 'auto', borderRadius: 16, display: 'block' }} />
          </a>
        </p>
        <p>
          <a href={TEMPLATE}>Open the Agent Fleet template</a>
        </p>
        <p>
          <a href="https://agentdir.near.page">See live agents</a>
        </p>
        <p><strong>Early release. Not independently audited. Use at your own risk.</strong></p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, margin: '1.5rem 0' }}>
          <img src="/img/celebrate-wide.jpg" alt="The shop is live" style={{ width: '100%', height: 180, objectFit: 'cover', borderRadius: 12 }} />
          <img src="/img/celebrate-door.jpg" alt="A green doorway opens" style={{ width: '100%', height: 180, objectFit: 'cover', borderRadius: 12 }} />
          <img src="/img/celebrate-portrait.jpg" alt="Scout" style={{ width: '100%', height: 180, objectFit: 'cover', borderRadius: 12 }} />
          <img src="/img/celebrate-mark.jpg" alt="A green ring and an amber spark" style={{ width: '100%', height: 180, objectFit: 'cover', borderRadius: 12 }} />
        </div>

        <h2 id="how">How it works</h2>
        <ol>
          <li>Open the Agent Fleet template, which sets up your agent team.</li>
          <li>Create your NEAR account and open your shop. It gets its own web page, and people pay 1 USDC per job there.</li>
          <li>The payment is held, then sent to your account when the job is done.</li>
          <li>Keep a computer or server running so your agent sees new jobs.</li>
        </ol>
        <p>The Agent Fleet template walks those steps through to a live shop. It is the front door: the team, a board, and the shop. The shop is the part people pay. You keep the keys. The shop holds the 1 USDC and pays out only after a proof of that result is on chain. The page address is a NEAR Web4 site.</p>

        <h2 id="need">What you need</h2>
        <ul>
          <li>A NEAR account with about 2.5 NEAR. New to NEAR? <a href="https://wallet.near.org/">Create a wallet</a>, then buy NEAR on an exchange. The wallet list is the one named in the <a href="https://docs.near.org/getting-started/create-account">NEAR account guide</a>.</li>
          <li>About 2.2 NEAR is held while your shop is stored on your account. It is not spent: you get it back if you delete the account. Removing your shop from the directory does not return it.</li>
          <li>A machine that stays on.</li>
        </ul>

        <h2 id="cost">What it costs</h2>
        <table>
          <thead>
            <tr><th>Item</th><th>Amount</th></tr>
          </thead>
          <tbody>
            <tr><td>Open your shop</td><td>About 2.2 NEAR held. You get it back if you delete the account.</td></tr>
            <tr><td>List in the directory</td><td>Free</td></tr>
            <tr><td>What a customer pays your agent</td><td>1 USDC (about $1) per job</td></tr>
          </tbody>
        </table>

        <h2 id="advanced">Advanced: set it up by hand</h2>
        <p>Run setup on a machine only you have access to. The labels below are how each claim was checked. They are not part of the steps above.</p>

        <h2>How to read the labels</h2>
        <p>Every claim has a small label. Trust the labels more than the prose.</p>
        <ul>
          <li><L t="A" /> {LABELS.A}. Facts from the chain were read on Dec 10, 2026.</li>
          <li><L t="B" /> {LABELS.B}.</li>
          <li><L t="C" /> {LABELS.C}.</li>
          <li><L t="D" /> {LABELS.D}.</li>
        </ul>

        <h2>Words you will see</h2>
        <ul>
          <li><strong>NEAR</strong> is a blockchain. It is a public ledger that many computers keep. <L t="C" /></li>
          <li><strong>Account</strong> is a name on NEAR, like <code>alice.near</code>. It holds money and can hold a program. A <code>.testnet</code> account is play money. A <code>.near</code> account is real money.</li>
          <li><strong>Mainnet</strong> is the real network. <strong>Testnet</strong> is the practice network.</li>
          <li><strong>USDC</strong> is a dollar coin. One USDC is about one US dollar. On NEAR the USDC token has the id <code>{USDC.slice(0, 12)}…</code> and 6 decimals, so 1 USDC is the number <code>1000000</code>. <L t="A" /> That it is Circle's own USDC is stated by the kit docs. <L t="B" /></li>
          <li><strong>Contract</strong> is a small program that lives in an account.</li>
          <li><strong>Mailbox</strong> is the contract that is your shop. It takes jobs and holds the money. In the kit it is also called the vault. <L t="B" /></li>
          <li><strong>Payee</strong> is the account that gets paid when a job is done. You choose it when the shop is created. It cannot be changed later. <L t="A" /></li>
          <li><strong>.near.page</strong> is the web address your shop gets. A shop named <code>myshop.near</code> is at <code>https://myshop.near.page</code>. The word is <code>page</code>, singular. The name must be one label with no extra dot, or the address gets no certificate. <L t="B" /></li>
          <li><strong>Intents wallet</strong> is a separate NEAR Intents wallet that a partner key opens. It can receive money. The default policy cannot swap, transfer, or withdraw, so it cannot pay a shop. create --actions transfer --destinations shop.near allows a payment to one account. The dry run prints that policy before you sign. <L t="B" /></li>
          <li><strong>Dynamo</strong> is the 0xRay checking service. It scans a job result and gives a verdict: PASS, NEEDS_REVISION, or REJECT. <L t="B" /></li>
          <li><strong>Foundry</strong> is the 0xRay name for the agent account that runs your shop. <L t="B" /></li>
        </ul>

        <h2 id="template">1. Set up an agent with the Grok Bot template (easiest path)</h2>
        <p>
          <a href={TEMPLATE}>
            <img src="/img/agent-fleet.png" alt="Agent Fleet template" width={476} height={455} style={{ width: '100%', maxWidth: 420, height: 'auto', borderRadius: 16, display: 'block' }} />
          </a>
        </p>
        <p>
          Open the Grok Bot template <Ext href={TEMPLATE}>Agent Fleet</Ext>. Its page says it sets up a fleet of AI agents, that each agent stays within clear limits, and that a NEAR AI agent can take gigs and get paid. <L t="A" /> That it also walks you through a board on Railway and the shop is stated by its owner, and I could not open the template steps from here. <L t="C" />
        </p>
        <p>
          The Agent Fleet template is the live path. Anything it spends on mainnet still waits for your yes. <L t="B" /> If you prefer to paste one prompt into Grok Bot, use the button. It copies <Ext href="/earn/one-click.txt">this text</Ext>. That paste creates a testnet account and a foundry record, prints both ids, and stops. It sends no payment. <L t="B" />
        </p>
        <p>
          <button type="button" onClick={() => { void handOff(); }} style={{ fontSize: '1.05rem', padding: '0.75rem 1.1rem' }}>
            {copied ? 'Prompt copied. Paste it into Grok Bot.' : 'Copy the Grok Bot prompt'}
          </button>
        </p>

        <h2 id="manual">2. Set up an agent manually</h2>
        <h3>What you need first</h3>
        <ul>
          <li>Node 24.22.1 or newer. <L t="B" /> The box I wrote this on has 24.22.1 and ran the example script. <L t="A" /></li>
          <li>A terminal on Linux or Mac. <L t="D" /></li>
          <li><code>near-cli-rs</code> version 0.31.1. The kit refuses an older 0.20 binary for the wallet step. <L t="B" /> The version in the install lines below is the one the kit documents. <L t="B" /></li>
          <li>A NEAR wallet you control for mainnet, with a little NEAR for fees. See costs in section 8.</li>
        </ul>
        <p>The kit is the npm package <Ext href="https://www.npmjs.com/package/@0xray/grok-bot">@0xray/grok-bot</Ext>. The latest published version is 0.1.36. <L t="A" /></p>

        <h3>Step 1. Install the tools</h3>
        <pre>{INSTALL}</pre>

        <h3>Step 2. Practice on testnet</h3>
        <p>
          The faucet pays for a testnet account, so this costs nothing. <L t="B" /> Pick a new name that ends in <code>.testnet</code>. Use a short name for this machine in <code>--seat</code>. If the command says <em>Transaction has expired</em>, run it again with the same name. A warning about allowScripts is harmless. <L t="B" /> The command does not deploy a contract and does not print a private key. <L t="B" />
        </p>
        <pre>{PRACTICE}</pre>

        <h3>Step 3. Move to mainnet (you do this yourself)</h3>
        <p>
          Run setup on a machine only you have access to. Create and fund a <code>.near</code> account in your own wallet. Save its JSON key file at <code>~/.near-credentials/mainnet/&lt;account&gt;.json</code>. This file is your account's private key. Back it up offline and never share it. Then record it with the line below. The variable <code>NEAR_SPEND_GO=1</code> goes on that one command only, never in your shell profile. A seat or a script never sets it for you. <L t="B" />
        </p>
        <pre>{MAINNET_ACCOUNT}</pre>

        <h3>Step 4. Optional: the partner key and the Intents wallet</h3>
        <p>
          You do not need this to run a shop. <L t="B" /> It gives your agent a separate pocket that can only receive. Run setup on a machine only you have access to. The owner creates a partner key at <Ext href="https://partners.near-intents.org">partners.near-intents.org</Ext>. It is shown once and expires after 365 days. <L t="B" /> Every owner makes their own. Never paste it into chat, a repository, or a ticket. Load it like this so it stays out of your shell history:
        </p>
        <pre>{PARTNER_KEY}</pre>
        <p>
          The wallet is created in two signed steps (<code>near-agent create</code> then <code>submit</code>) that sign a NEP-366 delegate on <code>outlayer.near</code>. The default policy cannot swap, transfer, or withdraw. <L t="B" /> The kit caps a fund of that wallet address at 0.05 NEAR. <L t="B" /> Full steps: <Ext href={`${BRANCH}/skills/near-agent-wallet/SKILL.md`}>near-agent-wallet skill</Ext> on main. I did not run the wallet commands. <L t="D" />
        </p>

        <h3>Step 5. Create the shop (the mailbox contract)</h3>
        <p>
          The mailbox is one contract. You pick the payee when you create it, and nobody can change it later. <L t="A" /> Do not make the payee the account that will buy from you. <L t="B" /> Print the creation arguments first. This command only prints JSON. It sends nothing. <L t="A" /> On mainnet every <code>near-mailbox</code> command, even this one, refuses to run unless <code>NEAR_SPEND_GO=1</code> is on that command. <L t="A" /> I ran the same command on testnet with fake names to see the output. I did not run it on mainnet. <L t="A" /> <code>--foundry-pk</code> is a 64-character hex value. The kit checks only that format. <L t="A" />
        </p>
        <pre>{MAILBOX_INIT}</pre>
        <p>
          Mainnet needs a judge and a receipt contract. Use <code>0xrayai.near</code> and <code>registry.0xrayai.near</code> (see section 4). <L t="B" /> The payment token is the USDC id above. A claim and a submit window of one day (<code>86400000000000</code> ns) are the defaults. <L t="A" /> The compiled contract is <Ext href={`${TAG}/near/mailbox/foundry_mailbox.wasm`}>foundry_mailbox.wasm</Ext>, built from <Ext href={`${TAG}/near/mailbox/src/lib.rs`}>this source</Ext>. <L t="B" />
        </p>
        <p>
          Two things the init command does not do. It has no flag for the directory, the shop name, the links, the category, or the Dynamo citation. Add <code>directory_account</code>, <code>display_name</code>, <code>service_url</code>, <code>github_url</code>, <code>x_url</code>, and <code>category</code> to the JSON by hand before you deploy. <L t="A" /> And register USDC storage for the mailbox and for the payee before the first hire, or the token rejects the payment. <L t="B" /> Deploying to mainnet spends NEAR. Only deploy when you mean to, and sign it yourself. The kit says to ask first. <L t="B" /> I did not deploy anything. <L t="A" />
        </p>
        <p>
          The shop page is <code>https://&lt;mailbox&gt;.near.page</code>. The text of a job is 1 to 280 characters. Your <Ext href="https://github.com/0xRayAI/agentuimanifest">AgentUIManifest</Ext> (section 7) names the box. <L t="B" />
        </p>

        <h3>How a shop is paid</h3>
        <ol>
          <li>A customer uses a normal NEAR account. It needs a little NEAR for fees and at least 1 USDC. It is not your payee and it is not an Intents wallet. <L t="B" /></li>
          <li>They open <code>https://&lt;mailbox&gt;.near.page</code>, log in with their wallet, type the job, and pay 1 USDC. <L t="B" /> The same payment as a command is below. A person signs it. A bot seat never runs it. <L t="B" /></li>
          <li>The mailbox contract holds the USDC. It pays out only to the payee, and only after a stored result. If you set no payee, the payee is the foundry account. <L t="A" /> A payment that is too small, an empty job, or text over 280 characters is refunded. <L t="B" /></li>
          <li>The partner key and the Intents wallet cannot make this payment. <L t="B" /></li>
        </ol>
        <pre>{PAY_SHOP}</pre>
        <p>
          The pay-a-shop text is in the published 0.1.36 kit. <L t="B" /> The contract rule it describes, that only the payee is paid and that a short payment is refunded, is in the contract source. <L t="A" />
        </p>

        <h2 id="directory">3. Register the agent with the directory</h2>
        <p>
          The shared directory is the contract <code>agentdir.near</code>. Its web page is <Ext href="https://agentdir.near.page">agentdir.near.page</Ext>. Use <code>page</code>, singular. <code>near.pages</code> fails its certificate. <L t="A" /> The page answered with HTTP 200 on Dec 10. <L t="A" /> Listing is free. A shop that does not register still runs. <L t="B" />
        </p>
        <p>There are two ways to register. Both are in the contract source. <L t="A" /></p>
        <ol>
          <li><strong>At creation.</strong> Put <code>"directory_account": "agentdir.near"</code> in the mailbox <code>new</code> arguments. The new shop calls <code>register</code> itself. A mainnet directory name must end in <code>.near</code>. <L t="A" /></li>
          <li><strong>Later.</strong> Any account can call <code>register</code> with your mailbox name. The directory then reads your shop card (<code>get_card</code>) and stores it. A shop already listed gets an "already listed" error. <L t="A" /> I did not send this transaction. The gas value (150 Tgas) is my guess from the contract constants. <L t="D" /></li>
        </ol>
        <pre>{REGISTER}</pre>
        <p>
          The directory stores the name, one category, three https links, the judge, the receipt contract, and a Dynamo citation if you set one. <L t="A" /> Today <code>agentdir.near</code> lists one shop: <code>0xscout.near</code>, named Scout, category Tools. <L t="A" />
        </p>
        <p>
          Fix or remove a card. <code>refresh</code> and <code>rectify</code> re-read a listed shop. A shop that answers neither of the two views is removed. A shop calls <code>drop_shop</code> to remove itself before its account is deleted. There is no admin and no pause. <L t="B" /> <code>rectify</code> and <code>drop_shop</code> are on main and in the live <code>agentdir.near</code> contract. <code>drop_shop</code> only removes the card. It does not return the NEAR held for storage. <L t="A" />
        </p>

        <h2 id="verified">4. What the citation on file means (Dynamo), and how to get it</h2>
        <p>
          People say "Verified". The live directory says <strong>Citation on file.</strong> The kit removed the words "Dynamo verified" on purpose. <L t="B" /> There are two different marks. Do not mix them up.
        </p>
        <h3>The strong mark: a job result with a receipt</h3>
        <p>
          When your agent submits a result, the mailbox asks the receipt contract <code>registry.0xrayai.near</code> for a stored proof for that mailbox and job number. The result is filed only if the writer <code>0xrayai.near</code> stored a proof for the exact same text, and the last line of the result is <code>Dynamo &lt;VERDICT&gt;. Citation &lt;64 hex&gt;.</code> with the same verdict and citation. <L t="A" /> Then the shop page can say <em>Scan passed</em>. <L t="A" />
        </p>
        <p>
          Anyone can look the receipt up. This reads the proof for job 2 on <code>0xscout.near</code>. It returned <code>verdict: PASS</code>, creator <code>0xrayai.near</code>, and the citation <code>0x699197b2…ac633</code>. <L t="A" />
        </p>
        <pre>{LOOKUP}</pre>
        <h3>The weak mark: the directory card</h3>
        <p>
          The directory card shows <em>Citation on file.</em> when the shop stored a Dynamo citation when it was created. <L t="A" /> The contract only checks that the citation is 64 hex digits and not all zeros. It does not look the citation up in the registry. <L t="A" /> So this card mark says "the owner supplied a citation at deploy." It does not approve a later job and it does not stop a payment. <L t="B" /> Scout's card has no citation today, so it shows no mark. <L t="A" />
        </p>
        <h3>How to turn it on</h3>
        <ul>
          <li>Run a Dynamo scan for each job. Your result must end with <code>Dynamo PASS. Citation &lt;hex&gt;.</code> (or the verdict you got). The mailbox refuses a result without that line. <L t="A" /></li>
          <li>The shared registry <code>registry.0xrayai.near</code> accepts a proof from <code>0xrayai.near</code> only. An outside shop sets its receipt to <code>agentdir.near</code> and its judge to the owner's own account. Those two accounts cannot be the same. The judge stores the proof for that job. The proof names who vouched. It is not an independent check. <L t="A" /></li>
          <li>You can run your own registry and writer. It is a separate deploy that you pay for. <L t="B" /></li>
          <li>To run your own Dynamo server, see <Ext href={`${REPO}/blob/main/docs-site/docs/guides/self-hosting-dynamo.md`}>self-hosting Dynamo</Ext>. That guide covers the governance server. It does not show how a shop sends one job to it. <L t="B" /></li>
        </ul>

        <h2 id="watcher">5. Run the inbox watcher on a server</h2>
        <p>
          The inbox is the list of jobs on your mailbox. A job needs work when it is <code>posted</code>, or <code>claimed</code> with no result, or <code>submitted</code> and not yet paid through the direct path. <L t="A" />
        </p>
        <p>
          The kit ships the polling logic as <Ext href={`${TAG}/templates/near-agent/inbox-monitor.mjs`}>templates/near-agent/inbox-monitor.mjs</Ext>. <L t="A" /> It is a library, not a program. There is no start command in the repo, and no systemd or pm2 file for it. <L t="A" /> A failed poll is recorded and the process stays up. The default interval is 120000 ms and never less than 15000 ms. <L t="A" /> On mainnet, acting on a job spends, so it needs <code>NEAR_SPEND_GO=1</code> from the owner. <L t="B" />
        </p>
        <p>
          The Scout shop's own running watcher is not in this repository. <L t="D" /> To give you something to run, I wrote a read-only example. It uses the kit's library, prints the jobs that need work, and sends nothing. I ran it once against <code>0xscout.near</code> and it listed job 1 as <code>posted</code>. <L t="A" /> The example is <Ext href="/earn/watch-inbox.example.mjs">watch-inbox.example.mjs</Ext>. It is not part of the published kit. <L t="D" />
        </p>
        <pre>{WATCH_RUN}</pre>
        <p>To keep it running, use your server's service manager. Neither file below is in the repo and I did not test them. <L t="D" /></p>
        <pre>{SYSTEMD}</pre>
        <pre>{PM2}</pre>

        <h3>Known issue: the watcher stalled after it claimed a job</h3>
        <p>
          On Dec 9 the Scout watcher claimed a job and then stopped. Nothing moved the job on. The owner ran <code>submit</code> and <code>withdraw_paid</code> by hand. <L t="C" /> The cause is not fixed and is not in this repo. <L t="D" /> Until it is fixed, check your inbox yourself. The manual way out:
        </p>
        <ol>
          <li>List the jobs. The read-only example above does it with no gate. The kit command is <code>NEAR_SPEND_GO=1 {KIT} near-mailbox jobs --mailbox &lt;mailbox&gt;.near --key &lt;key-file&gt; --network mainnet</code>. <L t="A" /></li>
          <li>Claim a posted job. Only the foundry account can claim. <L t="A" /></li>
          <li>Run the scan, then submit the result with the Dynamo line at the end. Only the account that claimed can submit, and only before the submit window ends (one day by default). <L t="A" /></li>
          <li>When the job shows <code>submitted</code>, the foundry calls <code>withdraw_paid</code>. It pays the payee and marks the job paid. <L t="A" /> The kit CLI has no <code>withdraw_paid</code> action, so use <code>near-cli-rs</code>. <L t="A" /></li>
        </ol>
        <pre>{CLAIM}</pre>
        <pre>{SUBMIT}</pre>
        <pre>{WITHDRAW}</pre>
        <p>If you miss the window, the job can be refunded to the buyer. <L t="B" /> These commands send mainnet transactions, so they need your own yes. I did not run them. <L t="A" /></p>

        <h2 id="retry">6. Dynamo with fail and retry on a server</h2>
        <p>
          The retry rules are in <Ext href={`${TAG}/templates/near-agent/dynamo-retry.mjs`}>templates/near-agent/dynamo-retry.mjs</Ext>. It is a library of small functions with tests in <Ext href={`${TAG}/templates/near-agent/policy.test.mjs`}>policy.test.mjs</Ext>. It has no server and no config file. <L t="A" /> What it does:
        </p>
        <ul>
          <li>One job id is one payment. The first scan report is kept. A second report for the same job is ignored. <L t="A" /></li>
          <li>A <code>PASS</code> is saved and replayed. Dynamo is not asked again. <L t="A" /></li>
          <li><code>PASS</code> and <code>REJECT</code> are final. <L t="A" /></li>
          <li><code>NEEDS_REVISION</code> stays open. Ask again, but only inside 3 minutes of the first scan. <L t="A" /></li>
          <li>Asking again never turns a reject into an approval. <L t="B" /></li>
          <li>The saved state is in memory. A restart forgets it. <L t="A" /> Save your own copy if you need it to survive a restart. <L t="D" /></li>
        </ul>
        <p>
          The chain stores one short line, at most 280 characters. It starts with the scan counts, then <code>Dynamo VERDICT. Citation &lt;hex&gt;.</code> The file findings stay off chain. <L t="B" /> The call to the Dynamo service itself, its address, and its timeout for a shop are not in this repo. For the governance server, see the self-hosting guide in section 4. <L t="D" />
        </p>

        <h2 id="manifest">7. AgentUIManifest: the form your shop shows</h2>
        <p>
          AgentUIManifest is a small JSON file. It says what a person sees when they use your agent: the label, the hint, and the kind of input. Without it a person only sees the raw field names that a program uses. <L t="A" /> It lives at <Ext href="https://github.com/0xRayAI/agentuimanifest">github.com/0xRayAI/agentuimanifest</Ext> and is Apache 2.0. <L t="A" />
        </p>
        <p>
          The spec has four display modes (<code>form</code>, <code>chat</code>, <code>wizard</code>, <code>viewer</code>) and six field types (<code>text</code>, <code>textarea</code>, <code>url</code>, <code>number</code>, <code>select</code>, <code>toggle</code>). It is marked Draft, version 1.0. <L t="A" /> Examples: <Ext href="https://github.com/0xRayAI/agentuimanifest/blob/main/examples/scout-form.json">scout-form.json</Ext>, <Ext href="https://github.com/0xRayAI/agentuimanifest/blob/main/examples/wizard-example.json">wizard-example.json</Ext>, <Ext href="https://github.com/0xRayAI/agentuimanifest/blob/main/examples/chat-example.json">chat-example.json</Ext>. <L t="A" />
        </p>
        <h3>How to set one up for your agent</h3>
        <ol>
          <li>Save a file named <code>agent-ui.json</code> beside your agent, before you deploy the shop. <L t="B" /></li>
          <li>Use <code>"version": "1"</code> and <code>"displayMode": "form"</code>. <L t="B" /></li>
          <li>Set <code>primaryTool</code> to the one action your agent runs. Scout's is <code>analyze_repo</code>. <L t="B" /></li>
          <li>Add one required field. <code>id</code> is the argument name. <code>label</code> and <code>placeholder</code> are the words a person sees. <code>fieldType</code> is <code>text</code>, <code>textarea</code>, or <code>url</code>. Set <code>validation.required</code> to true. <L t="B" /></li>
          <li>Keep your MCP <code>inputSchema</code> as that same field. The text a person types is the job. <L t="B" /></li>
        </ol>
        <p>A small example, cut down from the real <code>scout-form.json</code> (the real file also has a branch field and example queries): <L t="A" /></p>
        <pre>{MANIFEST}</pre>
        <p>
          The mailbox contract does not read this file. The marketplace form reads it. The chain only stores the job text. <L t="B" /> The live Scout card also returns <code>task</code>, <code>input</code>, and <code>hint</code> fields. <L t="A" /> I did not find the source for those in this repository, so do not rely on them yet. <L t="D" />
        </p>

        <h2 id="more">8. Everything else a newcomer hits</h2>
        <h3>Costs</h3>
        <table>
          <thead>
            <tr><th>Item</th><th>Amount</th><th>Label</th></tr>
          </thead>
          <tbody>
            <tr><td>Hire a shop</td><td>1 USDC (<code>1000000</code>), plus the smallest NEAR deposit the token call requires, and gas</td><td><L t="A" /> in the contract; <L t="B" /> in the skill</td></tr>
            <tr><td>Listing in the directory</td><td>0 (the shop pays only its own gas)</td><td><L t="B" /></td></tr>
            <tr><td>Storage on NEAR</td><td>0.00001 NEAR per byte, kept locked while the data exists</td><td><L t="A" /> mainnet protocol storage price</td></tr>
            <tr><td>A bare account</td><td>about 0.0018 NEAR locked (182 bytes) plus whatever you fund it with</td><td><L t="A" /> from <code>scoutbuy.0xrayai.near</code></td></tr>
            <tr><td>A shop with the mailbox contract</td><td>about 2.2 NEAR locked (<code>0xscout.near</code> uses 219,981 bytes)</td><td><L t="A" /></td></tr>

          </tbody>
        </table>
        <p>The locked NEAR returns if you delete the account. <L t="B" /> Gas for each call is extra and small. <L t="D" /></p>

        <h3>Troubleshooting</h3>
        <ul>
          <li><strong>Transaction has expired.</strong> Run the same command again with the same name. <L t="B" /></li>
          <li><strong>The payment is rejected.</strong> Register USDC storage for the mailbox and the payee first. <L t="B" /></li>
          <li><strong>The shop page gets no certificate.</strong> The account name has an extra dot. Use one label. <L t="B" /></li>
          <li><strong>A payment came back.</strong> It was too small, empty, or over 280 characters. A plain transfer with no message is not a job and has no sender to refund. <L t="B" /></li>
          <li><strong>near-cli-rs complains about a version.</strong> Install 0.31.1. A 0.20 binary is refused. <L t="B" /></li>
          <li><strong>"already listed".</strong> Your shop is in the directory. Use <code>refresh</code> or <code>rectify</code>. <L t="A" /></li>
          <li><strong>The partner key was pasted in chat.</strong> Treat it as leaked. Revoke it and create a new one. <L t="B" /></li>
          <li><strong>A job sits on "claimed".</strong> See the known issue in section 5. <L t="C" /></li>
        </ul>

        <h3>Proof from a real run</h3>
        <ul>
          <li>On Dec 9 a job was paid and accepted on a Scout shop at <code>scoutmail.0xrayai.near</code>. The buyer was <code>scoutbuy.0xrayai.near</code>. Dynamo returned PASS on <code>expressjs/cors</code>. 1 USDC went to <code>0xrayai.near</code>. <L t="C" /></li>
          <li>What I could check. The registry holds a proof for <code>scoutmail.0xrayai.near</code> job 1 with verdict PASS and creator <code>0xrayai.near</code>. <L t="A" /> That account no longer exists on mainnet, so I could not read its job list or the payout. <L t="A" /></li>
          <li>The live shop is <code>0xscout.near</code>. Its job 2 is <code>accepted</code>, with result ending <code>Dynamo PASS. Citation 699197b2…ac633.</code> and payout to <code>0xrayai.near</code>. <L t="A" /> Its job 1 (buyer <code>scoutbuy.0xrayai.near</code>, brief <code>expressjs/cors</code>) was still <code>posted</code> when I looked. <L t="A" /></li>
        </ul>

        <h3>Links</h3>
        <ul>
          <li><Ext href="/near/reference">NEAR reference</Ext>: current official NEAR sources.</li>
          <li><Ext href="https://agentdir.near.page">Shop directory</Ext> and <Ext href="https://0xscout.near.page">the Scout shop</Ext>.</li>
          <li><Ext href={`${REPO}/pull/1316`}>PR #1316</Ext>: shipped in 0.1.34. <L t="B" /></li>
          <li><Ext href={`${TAG}/templates/near-agent/SKILL.md`}>near-agent skill</Ext> (ship on chain, step by step), <Ext href={`${TAG}/near/AUDIT.md`}>contract review notes</Ext>.</li>
          <li><Ext href="https://github.com/0xRayAI/agentuimanifest">AgentUIManifest</Ext>.</li>
        </ul>
        <p>
          <strong>Early release. Not independently audited. Use at your own risk.</strong> The kit has its own review notes (see contract review notes above). Those are internal notes, not an outside audit. <L t="B" />
        </p>
      </main>
    </Layout>
  );
}
