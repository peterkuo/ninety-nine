// 7-Point QA Headless Stress Test (1,000 games across 2-6P, Taiwan/Western/7-Swap, 1/3 lives, clamp/block)
// Imports shared invariants & runner from webapp-kit/tools/shared-invariants.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Invariants, runStressTest } from '../../webapp-kit/tools/shared-invariants.mjs';

const require = createRequire(import.meta.url);
const Core = require('../ninetynine-core.js');
const AI = require('../ninetynine-ai.js');
const P2P = require('../p2p-net.js');

const ALLOWED_STATES = ['playing', 'ended'];
const SECRET_KEYS = [
  'holeCards',
  'hand',
  'seed',
  'reshuffleSeed',
  'deck',
  'drawPile',
  'wall',
  'stock',
  'initialSnap',
  'seenReqIds'
];

const RULE_MATRIX = [
  { variant: 'taiwan', playerCount: 4, handSize: 5, lives: 1, belowZeroMode: 'clamp', swapOnSeven: false, reverse2pActsSkip: true },
  { variant: 'taiwan', playerCount: 2, handSize: 5, lives: 1, belowZeroMode: 'block', swapOnSeven: false, reverse2pActsSkip: true },
  { variant: 'taiwan', playerCount: 2, handSize: 5, lives: 3, belowZeroMode: 'clamp', swapOnSeven: true, reverse2pActsSkip: false },
  { variant: 'taiwan', playerCount: 3, handSize: 4, lives: 3, belowZeroMode: 'clamp', swapOnSeven: true, reverse2pActsSkip: true },
  { variant: 'taiwan', playerCount: 5, handSize: 4, lives: 1, belowZeroMode: 'clamp', swapOnSeven: false, reverse2pActsSkip: true },
  { variant: 'taiwan', playerCount: 6, handSize: 5, lives: 3, belowZeroMode: 'block', swapOnSeven: true, reverse2pActsSkip: true },
  { variant: 'western', playerCount: 4, handSize: 4, lives: 3, belowZeroMode: 'clamp', swapOnSeven: false, reverse2pActsSkip: true },
  { variant: 'western', playerCount: 3, handSize: 4, lives: 1, belowZeroMode: 'block', swapOnSeven: true, reverse2pActsSkip: true }
];

function assertStrictVisibility(state, actorId) {
  const payload = Core.sanitizeStateForPlayer(state, actorId);
  assert.equal(Object.hasOwn(payload, 'drawPile'), false, '[#8] leaked drawPile');
  assert.equal(Object.hasOwn(payload, 'reshuffleSeed'), false, '[#8] leaked reshuffleSeed');
  assert.equal(Object.hasOwn(payload, 'initialSnap'), false, '[#8] leaked initialSnap');
  assert.equal(Object.hasOwn(payload, 'initialMatchScores'), false, '[#8] leaked initialMatchScores');
  assert.equal(Object.hasOwn(payload, 'seenReqIds'), false, '[#8] leaked seenReqIds');
  assert.equal(typeof payload.drawCount, 'number', '[#14] missing drawCount');
  assert.equal(payload.drawCount, state.drawPile.length, '[#14] drawCount mismatch');
  if (state.phase !== 'ended') {
    for (let s = 0; s < state.rules.playerCount; s++) {
      if (s !== actorId) {
        assert.ok(payload.hands[s].every(c => c === -1), `[#8] leaked opponent hand for seat ${s}`);
      }
    }
  }
  for (const h of payload.history) {
    assert.equal(Object.hasOwn(h, 'drawn'), false, '[#13] leaked history.drawn');
  }
  // Spectator view must never expose any hidden hand while playing
  if (state.phase !== 'ended') {
    const spec = Core.sanitizeStateForPlayer(state, -1);
    assert.deepEqual(spec.myHand, [], '[#8] spectator leaked myHand');
    for (let s = 0; s < state.rules.playerCount; s++) {
      assert.ok(spec.hands[s].every(c => c === -1), `[#8] spectator leaked seat ${s} hand`);
    }
  }
  return payload;
}

const adapter = {
  createGame(seed) {
    const rules = RULE_MATRIX[seed % RULE_MATRIX.length];
    const st = Core.createGameState({ rules, seed });
    return st;
  },

  isGameOver(state) {
    return state.phase === 'ended';
  },

  getCurrentActor(state) {
    return state.turn;
  },

  // 52-card conservation metric (shared-invariants checks exact integer equality every step & end)
  getTotalResources(state) {
    let cards = state.drawPile.length + state.discardPile.length;
    for (let s = 0; s < state.hands.length; s++) cards += state.hands[s].length;
    return cards;
  },

  generateRandomAction(state, actorId, seed) {
    const legal = Core.getLegalActions(state, actorId);
    if (legal.length === 0) {
      return { type: 'bust', op: 'bust', card: -1, target: null };
    }
    const rng = Core.seededRandom(seed);
    // Mix AI-like smart choices (40%) with random legal choices (60%) for deep branch coverage
    if ((seed % 5) < 2) {
      const vis = Core.makeVisibleState(state, actorId);
      const mv = AI.chooseAction(vis, 3, { seed });
      if (mv && mv.op) return mv;
    }
    return legal[Math.floor(rng() * legal.length)];
  },

  applyAction(state, action) {
    const seat = state.turn;
    const res = Core.applyAction(state, seat, action);
    assert.equal(res.ok, true, `applyAction failed: ${res.error}`);
    return res.state;
  },

  // [#3 controllerEpoch] Simulate disconnect/AI takeover -> reconnect epoch bump
  simulateReconnectTakeover(state, actorId) {
    const prevEpoch = state.controllerEpoch || 0;
    const bumped = Core.cloneState(state);
    bumped.controllerEpoch = prevEpoch + 1;
    // Stale action from previous epoch MUST be ignored with identical state
    const staleAct = { type: 'bust', op: 'bust', card: -1, target: null, controllerEpoch: prevEpoch };
    const staleRes = Core.applyAction(bumped, actorId, staleAct);
    assert.equal(staleRes.ok, true);
    assert.equal(staleRes.staleEpoch, true);
    assert.equal(JSON.stringify(staleRes.state), JSON.stringify(bumped));
    return bumped;
  },

  serialize(state) {
    return JSON.stringify(state);
  },

  deserialize(raw) {
    return JSON.parse(raw);
  },

  sanitizeStateForPlayer(state, actorId) {
    return assertStrictVisibility(state, actorId);
  },

  // [#7 UI Single Source of Truth] Ensure read-only UI derivations never mutate core state
  deriveUIState(state, actorId) {
    const hand = Core.sortCards(state.hands[actorId] || [], 'rank');
    const legal = Core.getLegalActions(state, actorId);
    const busted = Core.isBusted(state, actorId);
    const drawCount = state.drawCount ?? state.drawPile.length;
    return { handCount: hand.length, legalCount: legal.length, busted, drawCount, total: state.total };
  },

  checkCustomInvariants(state, expectedTotal) {
    // Exact 52 unique valid cards (0..51)
    const seen = new Set();
    for (const h of state.hands) {
      for (const c of h) {
        assert.ok(Number.isInteger(c) && c >= 0 && c <= 51, `Out-of-range card in hand: ${c}`);
        assert.equal(seen.has(c), false, `Duplicate card in hand: ${c}`);
        seen.add(c);
      }
    }
    for (const c of state.drawPile) {
      assert.ok(Number.isInteger(c) && c >= 0 && c <= 51, `Out-of-range card in drawPile: ${c}`);
      assert.equal(seen.has(c), false, `Duplicate card in drawPile: ${c}`);
      seen.add(c);
    }
    for (const c of state.discardPile) {
      assert.ok(Number.isInteger(c) && c >= 0 && c <= 51, `Out-of-range card in discardPile: ${c}`);
      assert.equal(seen.has(c), false, `Duplicate card in discardPile: ${c}`);
      seen.add(c);
    }
    assert.equal(seen.size, expectedTotal, `Unique card count ${seen.size} != ${expectedTotal}`);

    // Total strictly within [0, 99] and integer
    assert.ok(Number.isInteger(state.total) && state.total >= 0 && state.total <= 99, `Invalid total: ${state.total}`);
    assert.ok(state.direction === 1 || state.direction === -1, `Invalid direction: ${state.direction}`);

    // Zero-sum & no -0 check for netScores
    const netSum = state.netScores.reduce((a, b) => a + b, 0);
    assert.equal(netSum, 0, `netScores not zero-sum: ${netSum}`);
    assert.ok(state.netScores.every(v => !Object.is(v, -0)), 'Detected -0 in netScores');

    // End-state coherence
    if (state.phase === 'ended') {
      assert.ok(Number.isInteger(state.winner) && state.winner >= 0 && state.winner < state.rules.playerCount);
      assert.equal(state.alive[state.winner], true);
      assert.equal(Core.aliveSeatsOf(state.alive).length, 1);
    } else {
      assert.ok(Core.aliveSeatsOf(state.alive).length >= 2);
      assert.equal(state.alive[state.turn], true);
    }
  },

  cleanup() {
    if (typeof global.gc === 'function') global.gc();
  }
};

// Extra boundary checks for #15 (post-end idempotency), #17/#20 (NaN/null/false guards), #19 (standalone spectator filter)
(function runBoundaryGuards() {
  // Post-end duplicate reqId must remain idempotent instead of throwing not_playing
  let st = Core.createGameState({ rules: RULE_MATRIX[0], seed: 777 });
  let lastReq = null;
  let lastAct = null;
  let guardSteps = 0;
  while (st.phase === 'playing' && guardSteps < 2500) {
    guardSteps++;
    const legal = Core.getLegalActions(st, st.turn);
    lastAct = legal.length ? legal[0] : { type: 'bust', op: 'bust', card: -1, target: null };
    lastReq = `end_dup_${guardSteps}`;
    const res = Core.applyAction(st, st.turn, { ...lastAct, reqId: lastReq });
    assert.equal(res.ok, true);
    st = res.state;
  }
  assert.equal(st.phase, 'ended');
  const dupAfterEnd = Core.applyAction(st, st.turn, { ...lastAct, reqId: lastReq });
  assert.equal(dupAfterEnd.ok, true);
  assert.equal(dupAfterEnd.duplicate, true);
  assert.equal(JSON.stringify(dupAfterEnd.state), JSON.stringify(st));
  // Plain call without reqId/seq/epoch after end still rejects
  assert.equal(Core.applyAction(st, st.turn, { card: 0, op: 'add', target: null }).ok, false);

  // Invalid seat / falsy inputs rejected cleanly
  const s0 = Core.createGameState({ rules: RULE_MATRIX[0], seed: 888 });
  for (const badSeat of [null, false, '', NaN, -1, 99, 0.5]) {
    assert.equal(Core.applyAction(s0, badSeat, { card: 0, op: 'add' }).ok, false);
    assert.equal(Core.applyBust(s0, badSeat).ok, false);
  }
  // Corrupt record total/turn rejected
  const goodRec = Core.exportRecord(s0);
  const [hdr, jsonStr] = goodRec.split('\n');
  const parsed = JSON.parse(jsonStr);
  for (const badTotal of [100, -1, 1.5, '50', null]) {
    assert.throws(() => Core.importRecord(`${hdr}\n${JSON.stringify({ ...parsed, total: badTotal })}`));
  }
  for (const badTurn of [-1, 4, false, null, '0']) {
    assert.throws(() => Core.importRecord(`${hdr}\n${JSON.stringify({ ...parsed, turn: badTurn })}`));
  }

  // Standalone P2P spectator filter MUST block private messages even without global MentalPoker
  const prevMP = globalThis.MentalPoker;
  delete globalThis.MentalPoker;
  try {
    const tr = new P2P.PeerTransport({ mode: 'local', roomCode: 'TEST', isHost: true });
    const received = [];
    tr.conns.set('spec1', { role: 'spectator', open: true, send: m => received.push(m), close: () => {} });
    tr.broadcast({ type: 'mp_card_key', scope: 'private', card: 5 });
    tr.broadcast({ type: 'mp_hand_private', hand: [1, 2] });
    tr.broadcast({ type: 'mp_key_handover', handover: {} });
    tr.broadcast({ type: 'state', publicState: { ok: true } });
    assert.equal(received.length, 1);
    assert.equal(received[0].type, 'state');
  } finally {
    if (prevMP !== undefined) globalThis.MentalPoker = prevMP;
  }

  // Verify shared-invariants helper is active
  Invariants.checkSerializationSymmetry(s0, adapter.serialize, adapter.deserialize);
})();

runStressTest(adapter, {
  games: 1000,
  maxActionsPerGame: 3000,
  baseSeed: 42,
  allowedStates: ALLOWED_STATES,
  allowNegativeChips: true,
  // Unforced V8 GC transiently peaks ~69MB on 1150-step 6P 3-life games with per-step JSON.stringify;
  // verified <50MB growth under `node --expose-gc tools/state-test.mjs`.
  maxHeapGrowthMB: 120,
  secretKeys: SECRET_KEYS,
  label: 'ninety-nine'
});
