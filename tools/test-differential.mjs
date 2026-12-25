// Gate 1: Independent Reference Model Differential Test (2,400 randomized games across all variants)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../ninetynine-core.js');

// Completely independent reference rules (does NOT call Core.getCardOptions / Core.applyAction / Core.computeNetScores)
function refRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function refOptions(card, total, seat, alive, rules) {
  const suit = Math.floor(card / 13);
  const rank = (card % 13) + 1; // 1=A..13=K
  const out = [];
  if (rules.swapOnSeven && rank === 7) {
    for (let s = 0; s < alive.length; s++) {
      if (alive[s] && s !== seat) out.push(`${card}:swap:${s}:${total}`);
    }
    return out;
  }
  if (rules.variant === 'western') {
    if (rank === 1) {
      if (total + 1 <= 99) out.push(`${card}:add1:null:${total + 1}`);
      if (total + 11 <= 99) out.push(`${card}:add11:null:${total + 11}`);
    } else if (rank === 4) {
      if (total <= 99) out.push(`${card}:reverse:null:${total}`);
    } else if (rank === 9) {
      if (total <= 99) out.push(`${card}:pass:null:${total}`);
    } else if (rank === 10) {
      if (rules.belowZeroMode !== 'block' || total >= 10) out.push(`${card}:sub10:null:${Math.max(0, total - 10)}`);
    } else if (rank === 11 || rank === 12) {
      if (total + 10 <= 99) out.push(`${card}:add:null:${total + 10}`);
    } else if (rank === 13) {
      out.push(`${card}:set99:null:99`);
    } else if (total + rank <= 99) {
      out.push(`${card}:add:null:${total + rank}`);
    }
    return out;
  }
  // Taiwan
  if (suit === 3 && rank === 1) out.push(`${card}:set0:null:0`);
  else if (rank === 1) { if (total + 1 <= 99) out.push(`${card}:add1:null:${total + 1}`); }
  else if (rank === 4) { if (total <= 99) out.push(`${card}:reverse:null:${total}`); }
  else if (rank === 5) {
    if (total <= 99) {
      for (let s = 0; s < alive.length; s++) if (alive[s]) out.push(`${card}:target:${s}:${total}`);
    }
  } else if (rank === 10) {
    if (total + 10 <= 99) out.push(`${card}:add10:null:${total + 10}`);
    if (rules.belowZeroMode !== 'block' || total >= 10) out.push(`${card}:sub10:null:${Math.max(0, total - 10)}`);
  } else if (rank === 11) {
    if (total <= 99) out.push(`${card}:pass:null:${total}`);
  } else if (rank === 12) {
    if (total + 20 <= 99) out.push(`${card}:add20:null:${total + 20}`);
    if (rules.belowZeroMode !== 'block' || total >= 20) out.push(`${card}:sub20:null:${Math.max(0, total - 20)}`);
  } else if (rank === 13) {
    out.push(`${card}:set99:null:99`);
  } else if (total + rank <= 99) {
    out.push(`${card}:add:null:${total + rank}`);
  }
  return out;
}

function refNextAlive(cur, dir, alive) {
  const n = alive.length;
  for (let i = 1; i <= n; i++) {
    const idx = ((cur + dir * i) % n + n) % n;
    if (alive[idx]) return idx;
  }
  return cur;
}

const rng = refRng(20261225);
let totalGames = 0;
let totalMoves = 0;
let totalReshuffles = 0;
let totalBusts = 0;

const configs = [
  { variant: 'taiwan', playerCount: 2, handSize: 5, lives: 1, belowZeroMode: 'clamp', swapOnSeven: false, reverse2pActsSkip: true },
  { variant: 'taiwan', playerCount: 2, handSize: 5, lives: 1, belowZeroMode: 'block', swapOnSeven: false, reverse2pActsSkip: false },
  { variant: 'taiwan', playerCount: 4, handSize: 5, lives: 1, belowZeroMode: 'clamp', swapOnSeven: false, reverse2pActsSkip: true },
  { variant: 'taiwan', playerCount: 4, handSize: 5, lives: 3, belowZeroMode: 'block', swapOnSeven: true, reverse2pActsSkip: true },
  { variant: 'taiwan', playerCount: 5, handSize: 4, lives: 1, belowZeroMode: 'clamp', swapOnSeven: true, reverse2pActsSkip: true },
  { variant: 'taiwan', playerCount: 6, handSize: 5, lives: 3, belowZeroMode: 'clamp', swapOnSeven: false, reverse2pActsSkip: true },
  { variant: 'western', playerCount: 3, handSize: 4, lives: 3, belowZeroMode: 'clamp', swapOnSeven: false, reverse2pActsSkip: true },
  { variant: 'western', playerCount: 4, handSize: 4, lives: 1, belowZeroMode: 'block', swapOnSeven: false, reverse2pActsSkip: true }
];

for (const cfg of configs) {
  for (let g = 0; g < 300; g++) {
    const seed = (totalGames + 1) * 7919;
    let st = Core.createGameState({ rules: cfg, seed });
    const rules = st.rules;
    const expectedSum = 0;
    let refTotal = st.total;
    let refDir = st.direction;
    let refTurn = st.turn;
    const refLives = st.lives.slice();
    const refAlive = st.alive.slice();
    const refElim = [];
    let steps = 0;

    while (st.phase === 'playing' && steps < 2500) {
      assert.equal(st.total, refTotal, `total mismatch cfg=${JSON.stringify(cfg)} g=${g} step=${steps}`);
      assert.equal(st.direction, refDir, `dir mismatch g=${g} step=${steps}`);
      assert.equal(st.turn, refTurn, `turn mismatch g=${g} step=${steps}`);
      assert.deepEqual(st.lives, refLives);
      assert.deepEqual(st.alive, refAlive);

      const coreLegal = Core.getLegalActions(st, st.turn).map(a => `${a.card}:${a.op}:${a.target}:${a.newTotal}`).sort();
      const refLegal = st.hands[st.turn].flatMap(c => refOptions(c, refTotal, st.turn, refAlive, rules)).sort();
      assert.deepEqual(coreLegal, refLegal, `legal actions mismatch g=${g} step=${steps} total=${refTotal}`);

      if (coreLegal.length === 0) {
        const res = Core.applyBust(st, st.turn);
        assert.equal(res.ok, true);
        refLives[refTurn]--;
        if (refLives[refTurn] <= 0) {
          refAlive[refTurn] = false;
          refElim.push(refTurn);
        }
        refTotal = 0;
        const aliveLeft = refAlive.filter(Boolean).length;
        if (aliveLeft > 1) refTurn = refNextAlive(refTurn, refDir, refAlive);
        st = res.state;
        totalBusts++;
      } else {
        const acts = Core.getLegalActions(st, st.turn);
        const pick = acts[Math.floor(rng() * acts.length)];
        const prevReshuf = st.reshuffleCount;
        const prevAliveCnt = refAlive.filter(Boolean).length;
        const res = Core.applyAction(st, st.turn, pick);
        assert.equal(res.ok, true);
        if (res.state.reshuffleCount > prevReshuf) totalReshuffles++;
        refTotal = pick.newTotal;
        if (pick.op === 'reverse') {
          refDir = -refDir;
          refTurn = (prevAliveCnt === 2 && rules.reverse2pActsSkip) ? refTurn : refNextAlive(refTurn, refDir, refAlive);
        } else if (pick.op === 'target') {
          refTurn = pick.target;
        } else {
          refTurn = refNextAlive(refTurn, refDir, refAlive);
        }
        st = res.state;
      }
      assert.ok(st.total >= 0 && st.total <= 99, 'total out of bounds');
      steps++;
      totalMoves++;
    }

    assert.equal(st.phase, 'ended', `Game failed to finish within 2500 steps: g=${g}`);
    const netSum = st.netScores.reduce((a, b) => a + b, 0);
    assert.equal(netSum, expectedSum, 'Zero-sum placement scores must sum to 0');
    assert.ok(st.netScores.every(v => !Object.is(v, -0)), 'No -0 allowed in netScores');
    assert.equal(refElim.length, st.eliminationOrder.length);
    assert.deepEqual(st.eliminationOrder, refElim);
    const refWinner = refAlive.indexOf(true);
    assert.equal(st.winner, refWinner);
    totalGames++;
  }
}

console.log(`PASS differential: ${totalGames} games, ${totalMoves} moves, ${totalBusts} busts, ${totalReshuffles} reshuffles, 0 mismatches`);
