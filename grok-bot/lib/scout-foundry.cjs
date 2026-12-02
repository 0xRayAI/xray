'use strict';

// Scout is the first testnet foundry. The buyer names one public GitHub repo.
// The work is analyze_repo. The job is public, so it does not call a model.
// Ziggy is not this foundry.

const { nearModelDecision } = require('./near-model.cjs');

const SCOUT = {
  id: 'scout',
  network: 'testnet',
  visibility: 'public',
  tool: 'analyze_repo',
  price: '1000000',
  offer: 'Public GitHub repo in. Security report out.',
};

function scoutBrief(repo) {
  const text = String(repo || '').trim();
  const ok = /^(?:https:\/\/github\.com\/)?[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(text);
  if (!ok) throw new Error('scout needs one public GitHub repo');
  return `${SCOUT.offer} ${text}`;
}

function scoutCall() {
  return nearModelDecision({ visibility: SCOUT.visibility });
}

module.exports = { SCOUT, scoutBrief, scoutCall };
