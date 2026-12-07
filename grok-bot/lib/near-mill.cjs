'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { prepareNearSeat } = require('./near-seat.cjs');
const { networkOf, usdcFor } = require('./near-tx.cjs');

// Two payment choices. They are not one accepts list.
// Circle testnet id from the mill plan (ft_metadata symbol USDC, decimals 6).
const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const NEAR_TESTNET_USDC = '3e2210e1184b45b64c8a434c0a7e7b23cc04ea7eb7a6c3c32520d03d4afcb8af';

async function installNearMill(opts = {}) {
  if (!opts.dest) throw new Error('dest is required');
  if (!opts.seatId) throw new Error('seatId is required');
  if (!opts.accountId) throw new Error('accountId is required');
  const network = networkOf({ network: opts.network || 'testnet' });
  const kitRoot = opts.kitRoot || path.resolve(__dirname, '..');
  const dest = opts.dest;
  const runSeat = opts.prepareNearSeat || prepareNearSeat;
  fs.mkdirSync(dest, { recursive: true });
  for (const name of ['near-seat', 'near-mill']) {
    const src = path.join(kitRoot, 'skills', name, 'SKILL.md');
    const target = path.join(dest, 'skills', name, 'SKILL.md');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(src, target);
  }
  const seatHome = path.join(dest, '.xray', 'state', 'seats', opts.seatId);
  fs.mkdirSync(path.join(seatHome, 'near'), { recursive: true });
  const manifest = {
    plant: 'mill',
    identity: 'near-seat',
    npmPublish: false,
    groover: {
      steps: ['register', 'mint_suit', 'pin'],
      hangar: 'npx groover-hangar',
    },
    near: {
      network: `near:${network}`,
      asset: network === 'mainnet' ? usdcFor('mainnet') : NEAR_TESTNET_USDC,
      symbol: 'USDC',
    },
    base: { network: 'eip155:8453', asset: BASE_USDC, symbol: 'USDC' },
  };
  const manifestPath = path.join(dest, 'near-mill.json');
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o644 });
  const seated = await runSeat({
    accountId: opts.accountId,
    seatId: opts.seatId,
    seatHome,
    runners: opts.runners,
    viewAccount: opts.viewAccount,
    log: opts.log,
    stdout: opts.stdout,
    credentialsHome: opts.credentialsHome,
    network,
    fetch: opts.fetch,
    sleep: opts.sleep,
    viewAccessKeys: opts.viewAccessKeys,
    methodNames: opts.methodNames,
    contractId: opts.contractId,
  });
  return { dest, seatHome, seatId: opts.seatId, manifestPath, npmPublish: false, manifest, seated };
}

module.exports = {
  BASE_USDC,
  NEAR_TESTNET_USDC,
  installNearMill,
};
