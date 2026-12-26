#!/usr/bin/env node
// Local reminder. Writes station.md. Says so when the board is unreachable.
// No model call. Never ack. Never print keys. Does not start a LaunchAgent.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function stationText({ seat = 'arch1', due = [], boardReachable = true } = {}) {
  const lines = ['# station', '', `Seat: ${seat}`, ''];
  if (!boardReachable) lines.push('The board server is unreachable.', '');
  for (const item of due) lines.push(`- ${item}`);
  if (due.length) lines.push('');
  return `${lines.join('\n')}`;
}

export function writeStation(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function printHelp(helpArgs) {
  const valueFlags = new Set(['--out', '--seat', '--due']);
  for (let i = 0; i < helpArgs.length; i += 1) {
    const value = helpArgs[i];
    if (value === '--help' || value === '-h') {
      process.stdout.write(
        'usage: node house/live/tools/remind-local.mjs --out <file> [--seat <seat>] [--due <text>]... [--board down]\n' +
        'Write a local reminder. Does nothing without --out.\n' +
        '  --out <file>   file to write\n' +
        '  --seat <seat>  seat name (default: arch1)\n' +
        '  --due <text>   add a due item; may be repeated\n' +
        '  --board down   note that the board server is unreachable\n' +
        '  -h, --help     show this help\n'
      );
      return true;
    }
    if (valueFlags.has(value) && i + 1 < helpArgs.length && !helpArgs[i + 1].startsWith('--')) i += 1;
  }
  return false;
}

function main() {
  if (printHelp(process.argv.slice(2))) return;
  const args = process.argv.slice(2);
  let out = '';
  let seat = 'arch1';
  let boardReachable = true;
  const due = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--out') out = args[++i] || '';
    else if (arg === '--seat') seat = args[++i] || seat;
    else if (arg === '--due') due.push(args[++i] || '');
    else if (arg === '--board' && args[i + 1] === 'down') {
      boardReachable = false;
      i += 1;
    }
  }
  if (!out) return;
  writeStation(out, stationText({ seat, due: due.filter(Boolean), boardReachable }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
