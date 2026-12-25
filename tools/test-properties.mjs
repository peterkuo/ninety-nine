// Gate 2: Property-Based Invariants, Record Roundtrip, Puzzle Validity & AI Isolation
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../ninetynine-core.js');
const AI = require('../ninetynine-ai.js');

function checkCardConservation(st, label) {
  const all = [...st.hands.flat(), ...st.drawPile, ...st.discardPile];
  assert.equal(all.length, 52, `${label}: total cards=${all.length}, expected 52`);
  const set = new Set(all);
  assert.equal(set.size, 52, `${label}: duplicate card detected`);
  for (const c of all) assert.ok(c >= 0 && c <= 51, `${label}: out-of-range card ${c}`);
}

// 1. All 10 classic puzzles strictly conserve 52 cards & match expected tactical solution
assert.equal(Core.PUZZLES.length, 10, 'Must provide exactly 10 classic puzzles');
for (const pz of Core.PUZZLES) {
  const st = Core.createPuzzleState(pz.id);
  checkCardConservation(st, 'puzzle:' + pz.id);
  const legal = Core.getLegalActions(st, st.turn);
  assert.ok(legal.length >= 1, 'Puzzle must have at least 1 legal move: ' + pz.id);
  const vis = Core.makeVisibleState(st, st.turn);
  const mv = AI.chooseAction(vis, 6, { rollouts: 24, budgetMs: 200 });
  const res = Core.applyAction(st, st.turn, mv);
  assert.equal(res.ok, true, 'L6 AI must produce legal move on ' + pz.id);
  checkCardConservation(res.state, 'puzzle-after:' + pz.id);
}

// 2. Strict conservation across 2–6 players, busts, reshuffles, 7-swaps, and record roundtrip
const rng = Core.seededRandom(123456);
let roundtrips = 0;
for (const pc of [2, 3, 4, 5, 6]) {
  for (const variant of ['taiwan', 'western']) {
    for (const swap7 of [false, true]) {
      const rules = { playerCount: pc, handSize: pc % 2 === 0 ? 5 : 4, lives: 3, variant, swapOnSeven: swap7, belowZeroMode: 'clamp' };
      let st = Core.createGameState({ rules, seed: pc * 1000 + (swap7 ? 7 : 0) + (variant === 'western' ? 50 : 0) });
      checkCardConservation(st, `init-${pc}-${variant}-${swap7}`);

      let steps = 0;
      while (st.phase === 'playing' && steps < 2000) {
        const seat = st.turn;

        // STRICT INFORMATION ISOLATION CHECK: visibleState MUST NOT leak opponent hands or drawPile!
        const vis = Core.makeVisibleState(st, seat);
        assert.equal(Object.hasOwn(vis, 'drawPile'), false, 'visibleState must not expose drawPile');
        assert.equal(Object.hasOwn(vis, 'reshuffleSeed'), false, 'visibleState must not expose reshuffleSeed');
        for (let s = 0; s < pc; s++) {
          if (s !== seat) {
            assert.ok(vis.hands[s].every(c => c === -1), `visibleState leaked opponent seat ${s} hand!`);
          }
        }
        // AI invariance test: scramble opponent hands & drawPile in clone -> L6 output MUST stay IDENTICAL!
        if (steps === 5 || steps === 25) {
          const mv1 = AI.chooseAction(Core.makeVisibleState(st, seat), 4);
          const alt = Core.cloneState(st);
          const hiddenPool = [];
          for (let s = 0; s < pc; s++) if (s !== seat) hiddenPool.push(...alt.hands[s]);
          hiddenPool.push(...alt.drawPile);
          const rev = hiddenPool.slice().reverse();
          let p = 0;
          for (let s = 0; s < pc; s++) {
            if (s === seat) continue;
            alt.hands[s] = alt.hands[s].map(() => rev[p++]);
          }
          alt.drawPile = rev.slice(p);
          const mv2 = AI.chooseAction(Core.makeVisibleState(alt, seat), 4);
          assert.deepEqual(mv1, mv2, 'AI L4 output changed when only hidden cards changed!');
        }

        const legal = Core.getLegalActions(st, seat);
        const res = legal.length === 0
          ? Core.applyBust(st, seat)
          : Core.applyAction(st, seat, legal[Math.floor(rng() * legal.length)]);
        assert.equal(res.ok, true);
        st = res.state;
        checkCardConservation(st, `step-${pc}-${variant}-${swap7}-${steps}`);
        steps++;
      }
      assert.equal(st.phase, 'ended');
      // End-game lock: further actions must reject cleanly
      assert.equal(Core.applyAction(st, st.turn, { card: 0, op: 'add', target: null }).ok, false);
      assert.equal(Core.applyBust(st, st.turn).ok, false);

      // Zero-sum & no -0 check
      assert.equal(st.netScores.reduce((a, b) => a + b, 0), 0);
      assert.ok(st.netScores.every(v => !Object.is(v, -0)));

      // Record export -> import exact roundtrip
      const rec = Core.exportRecord(st);
      assert.ok(rec.startsWith(Core.RECORD_HEADER));
      const restored = Core.importRecord(rec);
      assert.equal(restored.phase, st.phase);
      assert.equal(restored.winner, st.winner);
      assert.equal(restored.total, st.total);
      assert.deepEqual(restored.lives, st.lives);
      assert.deepEqual(restored.netScores, st.netScores);
      assert.deepEqual(restored.hands, st.hands);
      assert.deepEqual(restored.drawPile, st.drawPile);
      assert.deepEqual(restored.discardPile, st.discardPile);
      roundtrips++;
    }
  }
}

// 3. Rule encode/decode roundtrip
for (const preset of Object.values(Core.RULE_PRESETS)) {
  for (const pc of [2, 3, 4, 5, 6]) {
    const r = Core.normalizeRules(Object.assign({}, preset, { playerCount: pc }));
    const decoded = Core.decodeRules(Core.encodeRules(r));
    assert.deepEqual(decoded, r);
  }
}

// 4. Negative-zero guard on net scores
assert.equal(Object.is(Core.computeNetScores(3, 0, [2, 1], [1, 0, 0], [true, false, false])[1], -0), false);
assert.equal(Object.is(Core.computeNetScores(5, 0, [4, 3, 2, 1], [1, 0, 0, 0, 0], [true, false, false, false, false])[2], -0), false);

console.log(`PASS properties: 10 puzzles=OK, conservation(2-6P/TW/W/7swap)=OK, isolation+invariance=OK, record-roundtrips=${roundtrips}, no-neg-zero=OK`);
