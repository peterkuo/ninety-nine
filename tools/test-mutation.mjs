// Gate 4: Isolated Targeted Mutation Testing (12 P0/P1 mutants, demands 100% KILLED)
import assert from 'node:assert/strict';
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = resolve('.');
const MUTANTS = [
  { id: 'M01', desc: 'SPADE_A set0 corrupted to +1', find: "if (card === SPADE_A) {\n      out.push({ card, op: 'set0', target: null, newTotal: 0 });", repl: "if (card === SPADE_A) {\n      out.push({ card, op: 'add1', target: null, newTotal: total + 1 });" },
  { id: 'M02', desc: 'King set99 corrupted to 98', find: "out.push({ card, op: 'set99', target: null, newTotal: 99 });\n      return out;\n    }\n    const val = f + 1;\n    if (total + val <= MAX_TOTAL)", repl: "out.push({ card, op: 'set99', target: null, newTotal: 98 });\n      return out;\n    }\n    const val = f + 1;\n    if (total + val <= MAX_TOTAL)" },
  { id: 'M03', desc: 'MAX_TOTAL corrupted to 100', find: 'const MAX_TOTAL = 99;', repl: 'const MAX_TOTAL = 100;' },
  { id: 'M04', desc: 'Taiwan 4 reverse forgets to flip direction', find: "next.direction = -next.direction;", repl: "next.direction = next.direction;" },
  { id: 'M05', desc: 'Taiwan 5 target skips target seat', find: "if (chosen.op === 'target') {\n      nextTurn = chosen.target;", repl: "if (chosen.op === 'target') {\n      nextTurn = nextAliveSeat(seat, next.direction, next.alive);" },
  { id: 'M06', desc: 'Taiwan 10 sub10 ignores clamp (goes negative)', find: "out.push({ card, op: 'sub10', target: null, newTotal: Math.max(0, total - 10) });\n      }\n      return out;\n    }\n    if (f === 10)", repl: "out.push({ card, op: 'sub10', target: null, newTotal: total - 10 });\n      }\n      return out;\n    }\n    if (f === 10)" },
  { id: 'M07', desc: 'Taiwan Q sub20 corrupted to -10', find: "out.push({ card, op: 'sub20', target: null, newTotal: Math.max(0, total - 20) });", repl: "out.push({ card, op: 'sub20', target: null, newTotal: Math.max(0, total - 10) });" },
  { id: 'M08', desc: 'Western 9 pass corrupted to +9', find: "if (f === 8) {\n        if (total <= MAX_TOTAL) out.push({ card, op: 'pass', target: null, newTotal: total });", repl: "if (f === 8) {\n        if (total + 9 <= MAX_TOTAL) out.push({ card, op: 'add', target: null, newTotal: total + 9 });" },
  { id: 'M09', desc: 'Eliminated hand NOT returned to discardPile', find: "while (next.hands[seat].length > 0) {\n        next.discardPile.push(next.hands[seat].shift());\n      }", repl: "next.hands[seat].length = 0;" },
  { id: 'M10', desc: 'Bust forgets to reset total to 0', find: "next.total = 0;\n\n    next.history.push({", repl: "next.total = prevTotal;\n\n    next.history.push({" },
  { id: 'M11', desc: 'zero-sum scoring broken (+10 offset)', find: "net[rankOrder[r]] = zeroFix((n - 1 - 2 * r) * 10);", repl: "net[rankOrder[r]] = zeroFix((n - 2 * r) * 10);" },
  { id: 'M12', desc: 'makeVisibleState leaks opponent hand', find: "hands.push(new Array(state.hands[s].length).fill(-1));", repl: "hands.push(state.hands[s].slice());" }
];

const origCore = readFileSync(join(root, 'ninetynine-core.js'), 'utf8').replaceAll('\r\n', '\n');
let killed = 0;
const survived = [];

const dir = mkdtempSync(join(tmpdir(), 'n99-mut-'));
try {
  copyFileSync(join(root, 'poker-cards.js'), join(dir, 'poker-cards.js'));
  copyFileSync(join(root, 'ninetynine-ai.js'), join(dir, 'ninetynine-ai.js'));
  copyFileSync(join(root, 'tools', 'test-differential.mjs'), join(dir, 'test-differential.mjs'));
  copyFileSync(join(root, 'tools', 'test-properties.mjs'), join(dir, 'test-properties.mjs'));
  // Patch require paths inside temp copies
  for (const tf of ['test-differential.mjs', 'test-properties.mjs']) {
    const t = readFileSync(join(dir, tf), 'utf8').replaceAll('../ninetynine-core.js', './ninetynine-core.js').replaceAll('../ninetynine-ai.js', './ninetynine-ai.js');
    writeFileSync(join(dir, tf), t);
  }

  for (const m of MUTANTS) {
    assert.ok(origCore.includes(m.find), `Mutant anchor missing for ${m.id}: ${m.desc}`);
    writeFileSync(join(dir, 'ninetynine-core.js'), origCore.replace(m.find, m.repl));
    let dead = false;
    for (const testScript of ['test-differential.mjs', 'test-properties.mjs']) {
      try {
        execFileSync(process.execPath, [join(dir, testScript)], { stdio: 'pipe', timeout: 20000 });
      } catch {
        dead = true;
        break;
      }
    }
    if (dead) killed++;
    else survived.push(`${m.id}: ${m.desc}`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(`PASS mutation: ${killed}/${MUTANTS.length} KILLED (${survived.length} survived)`);
if (survived.length > 0) {
  console.error('SURVIVED:', survived.join('; '));
  process.exit(1);
}
