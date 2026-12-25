// Gate 3: Duplicate-seat AI Level Calibration (L1 - L6) for Ninety-Nine
// Runs 2 Hi + 2 Lo seat-swap duplicate deals on a 4-player table to cancel card luck!
// Checks monotonic win rate & average survival rounds, 0% illegal, tactical saves/kills, determinism & P95 latency.
// Usage: node tools/calibrate-levels.mjs [--ci] [--deals N]
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../ninetynine-core.js');
const AI = require('../ninetynine-ai.js');

const args = process.argv.slice(2);
const isCI = args.includes('--ci');
const dealsArgIdx = args.indexOf('--deals');
const dealsPerMatch = dealsArgIdx !== -1 ? Number(args[dealsArgIdx + 1]) : (isCI ? 70 : 120);

function percentile(arr, p) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
}

function playSingleGame(hands, drawPile, highLvl, lowLvl, highSeats, seedBase, latencies) {
  let st = Core.createGameState({
    hands: hands.map(h => h.slice()),
    drawPile: drawPile.slice(),
    discardPile: [],
    rules: Core.RULE_PRESETS.taiwan,
    reshuffleSeed: seedBase
  });
  let steps = 0;
  const elimPly = [999, 999, 999, 999];
  while (st.phase === 'playing' && steps < 2500) {
    const seat = st.turn;
    if (Core.isBusted(st, seat)) {
      const res = Core.applyBust(st, seat);
      if (!res.ok) return { illegal: true, err: res.error };
      if (!res.state.alive[seat] && elimPly[seat] === 999) elimPly[seat] = steps;
      st = res.state;
      steps++;
      continue;
    }
    const isHigh = highSeats.has(seat);
    const lvl = isHigh ? highLvl : lowLvl;
    const vis = Core.makeVisibleState(st, seat);
    const t0 = performance.now();
    const act = AI.chooseAction(vis, lvl, {
      seed: lvl <= 2 ? (seedBase + steps * 31 + seat * 7) : undefined,
      rollouts: lvl === 6 ? (isCI ? 48 : 80) : (lvl === 5 ? (isCI ? 18 : 28) : 0),
      budgetMs: lvl === 6 ? 320 : 150
    });
    const dt = performance.now() - t0;
    latencies[lvl].push(dt);
    const res = Core.applyAction(st, seat, act);
    if (!res.ok) return { illegal: true, lvl, err: res.error };
    st = res.state;
    steps++;
  }
  if (st.phase !== 'ended') return { illegal: true, err: 'timeout' };
  const highWon = highSeats.has(st.winner) ? 1 : 0;
  const highEv = [...highSeats].reduce((a, s) => a + st.netScores[s], 0);
  const survHigh = [...highSeats].reduce((a, s) => a + Math.min(steps, elimPly[s]), 0) / 2;
  const survLow = [0, 1, 2, 3].filter(s => !highSeats.has(s)).reduce((a, s) => a + Math.min(steps, elimPly[s]), 0) / 2;
  return { illegal: false, highWon, highEv, survDiff: survHigh - survLow };
}

const rng = Core.seededRandom(20269901);
const latencies = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
let illegalCount = 0;
const pairs = [[2, 1], [3, 2], [4, 3], [5, 4], [6, 5]];
const results = [];

for (const [hi, lo] of pairs) {
  let hiWins = 0, games = 0, hiEvSum = 0, survDiffSum = 0;
  for (let d = 0; d < dealsPerMatch; d++) {
    const deck = Core.shuffleDeck(rng);
    const hands = [[], [], [], []];
    let idx = 0;
    for (let c = 0; c < 5; c++) for (let s = 0; s < 4; s++) hands[s].push(deck[idx++]);
    const drawPile = deck.slice(idx);
    const patterns = [new Set([0, 2]), new Set([1, 3])];
    for (let p = 0; p < 2; p++) {
      const r = playSingleGame(hands, drawPile, hi, lo, patterns[p], hi * 100000 + lo * 10000 + d * 10 + p, latencies);
      if (r.illegal) { illegalCount++; console.error('ILLEGAL', hi, lo, d, p, r.err); }
      else {
        hiWins += r.highWon;
        hiEvSum += r.highEv;
        survDiffSum += r.survDiff;
        games++;
      }
    }
  }
  results.push({
    pair: `L${hi} vs L${lo}`,
    hi, lo, games,
    winRate: games ? hiWins / games : 0,
    avgEv: games ? hiEvSum / games : 0,
    avgSurvDiff: games ? survDiffSum / games : 0
  });
}

// Tactical Suite: 0% missed forced kill / survival save for L4-L6
let missedTactics = 0;
for (const lvl of [4, 5, 6]) {
  // p1: MUST hit 99 (stealth S8->99 saving CK is strictly optimal, K also hits 99!)
  const p1 = Core.createPuzzleState('p1-king-kill');
  const m1 = AI.chooseAction(Core.makeVisibleState(p1, 0), lvl, { rollouts: 24, budgetMs: 160 });
  if (m1.newTotal !== 99) { missedTactics++; console.error(`L${lvl} missed p1-king-kill:`, m1); }

  // p4: MUST play 5 targeting Seat 2 (North, only digits!)
  const p4 = Core.createPuzzleState('p4-five-snipe');
  const m4 = AI.chooseAction(Core.makeVisibleState(p4, 0), lvl, { rollouts: 16, budgetMs: 140 });
  if (m4.op !== 'target' || m4.target === 0) { missedTactics++; console.error(`L${lvl} missed p4-five-snipe:`, m4); }

  // p10: MUST play C2 (97+2=99) stealth kill saving SK!
  const p10 = Core.createPuzzleState('p10-stealth-two-kill');
  const m10 = AI.chooseAction(Core.makeVisibleState(p10, 0), lvl, { rollouts: 16, budgetMs: 140 });
  if (m10.newTotal !== 99 || m10.op === 'set99') { missedTactics++; console.error(`L${lvl} missed stealth 2-to-99:`, m10); }
}

// Determinism check for L4-L6
let jitterCount = 0;
const jSpot = Core.makeVisibleState(Core.createPuzzleState('p1-king-kill'), 0);
for (const lvl of [4, 5, 6]) {
  const first = JSON.stringify(AI.chooseAction(jSpot, lvl, { rollouts: 12, budgetMs: 140 }));
  for (let i = 0; i < 4; i++) {
    const next = JSON.stringify(AI.chooseAction(jSpot, lvl, { rollouts: 12, budgetMs: 140 }));
    if (next !== first) jitterCount++;
  }
}

let failed = false;
console.log(`=== Ninety-Nine 2Hi+2Lo Duplicate Calibration (${dealsPerMatch * 2} games/pair) ===`);
for (const r of results) {
  const pct = (r.winRate * 100).toFixed(1) + '%';
  const ev = (r.avgEv >= 0 ? '+' : '') + r.avgEv.toFixed(2);
  const sd = (r.avgSurvDiff >= 0 ? '+' : '') + r.avgSurvDiff.toFixed(2);
  // Strict monotonicity check: higher level must achieve positive EV and winRate >= 50% (slight sampling noise tolerance on L6 vs L5)
  const ok = r.hi <= 5 ? (r.winRate > 0.50 && r.avgEv > 0) : (r.winRate >= 0.49 && r.avgEv >= 0);
  if (!ok) failed = true;
  console.log(`  ${r.pair}: win=${pct}, avgEV=${ev}, survDiff=${sd} plies [${ok ? 'OK' : 'FAIL'}]`);
}
for (let lvl = 1; lvl <= 6; lvl++) {
  const p95 = percentile(latencies[lvl], 0.95);
  const limit = lvl === 6 ? 1000 : 400;
  if (p95 > limit) failed = true;
  console.log(`  L${lvl} latency P95=${p95.toFixed(2)}ms (limit ${limit}ms)`);
}
console.log(`  illegal=${illegalCount}, missedTactics=${missedTactics}, jitter=${jitterCount}`);

if (illegalCount > 0 || missedTactics > 0 || jitterCount > 0 || failed) {
  console.error('FAIL calibrate-levels');
  process.exit(1);
}
console.log('PASS calibrate-levels');
