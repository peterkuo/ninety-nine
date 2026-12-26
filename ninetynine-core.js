/*
 * Ninety-Nine (九九) — Pure deterministic rules, state machine, puzzles & record codec.
 * Zero DOM dependencies. Works in Browser (window.NinetyNineCore) & Node (module.exports).
 * Supports:
 *   - 2 to 6 players (default 4)
 *   - Taiwan mainstream (default), Western classic, Taiwan crazy (7-swap) presets
 *   - 4 or 5 hand cards, 1-life elimination or 3-life token survival
 *   - Below-zero clamp (clip to 0) vs block (illegal if < 0)
 *   - Full-chain rule encoding, NINETYNINE-RECORD v1 export/restore, 10 classic puzzles
 *   - Strict visibleState isolation (never leaks opponents' hidden cards or draw order)
 * MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const PC = (typeof require !== 'undefined' && typeof window === 'undefined')
    ? require('./poker-cards.js')
    : root.PokerCards;

  const SPADE_A = 39; // suit 3 (Spade), face 0 (A)
  const MAX_TOTAL = 99;
  const RECORD_HEADER = 'NINETYNINE-RECORD v1';

  const RULE_PRESETS = {
    taiwan: {
      preset: 'taiwan',
      playerCount: 4,
      handSize: 5,
      lives: 1,
      belowZeroMode: 'clamp',
      variant: 'taiwan',
      swapOnSeven: false,
      reverse2pActsSkip: true
    },
    western: {
      preset: 'western',
      playerCount: 4,
      handSize: 4,
      lives: 3,
      belowZeroMode: 'clamp',
      variant: 'western',
      swapOnSeven: false,
      reverse2pActsSkip: true
    },
    taiwanCrazy: {
      preset: 'taiwanCrazy',
      playerCount: 4,
      handSize: 5,
      lives: 1,
      belowZeroMode: 'clamp',
      variant: 'taiwan',
      swapOnSeven: true,
      reverse2pActsSkip: true
    }
  };

  const DEFAULT_RULES = Object.assign({}, RULE_PRESETS.taiwan);

  function zeroFix(v) { return v === 0 ? 0 : v; }

  function seededRandom(seed) {
    let s = (Number(seed) >>> 0) || 0x9e3779b9;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffleArray(arr, rng) {
    const out = arr.slice();
    const r = rng || Math.random;
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  function shuffleDeck(rng) {
    const deck = [];
    for (let i = 0; i < 52; i++) deck.push(i);
    return shuffleArray(deck, rng);
  }

  function normalizeRules(input) {
    const srcObj = input || {};
    const playerCount = Math.max(2, Math.min(6, Number(srcObj.playerCount) || 4));
    const handSize = Number(srcObj.handSize) === 4 ? 4 : 5;
    const lives = Number(srcObj.lives) === 3 ? 3 : 1;
    const belowZeroMode = srcObj.belowZeroMode === 'block' ? 'block' : 'clamp';
    const variant = srcObj.variant === 'western' ? 'western' : 'taiwan';
    const swapOnSeven = Boolean(srcObj.swapOnSeven);
    const reverse2pActsSkip = srcObj.reverse2pActsSkip !== false;

    let preset = 'custom';
    for (const [key, p] of Object.entries(RULE_PRESETS)) {
      if (p.variant === variant &&
          p.handSize === handSize &&
          p.lives === lives &&
          p.belowZeroMode === belowZeroMode &&
          p.swapOnSeven === swapOnSeven &&
          p.reverse2pActsSkip === reverse2pActsSkip) {
        preset = key;
        break;
      }
    }
    return { preset, playerCount, handSize, lives, belowZeroMode, variant, swapOnSeven, reverse2pActsSkip };
  }

  function encodeRules(r) {
    const n = normalizeRules(r);
    return [
      n.variant === 'western' ? 'W' : 'T',
      'p' + n.playerCount,
      'h' + n.handSize,
      'l' + n.lives,
      n.belowZeroMode === 'block' ? 'b' : 'c',
      n.swapOnSeven ? 's1' : 's0',
      n.reverse2pActsSkip ? 'r1' : 'r0'
    ].join('-');
  }

  function decodeRules(str) {
    if (typeof str !== 'string') return normalizeRules(DEFAULT_RULES);
    const s = str.trim();
    if (RULE_PRESETS[s]) return normalizeRules(RULE_PRESETS[s]);
    const parts = s.split('-');
    const out = Object.assign({}, DEFAULT_RULES);
    for (const tok of parts) {
      if (tok === 'W') out.variant = 'western';
      else if (tok === 'T') out.variant = 'taiwan';
      else if (/^p([2-6])$/.test(tok)) out.playerCount = Number(tok.slice(1));
      else if (/^h([45])$/.test(tok)) out.handSize = Number(tok.slice(1));
      else if (/^l([13])$/.test(tok)) out.lives = Number(tok.slice(1));
      else if (tok === 'b') out.belowZeroMode = 'block';
      else if (tok === 'c') out.belowZeroMode = 'clamp';
      else if (tok === 's1') out.swapOnSeven = true;
      else if (tok === 's0') out.swapOnSeven = false;
      else if (tok === 'r1') out.reverse2pActsSkip = true;
      else if (tok === 'r0') out.reverse2pActsSkip = false;
    }
    return normalizeRules(out);
  }

  function isKeyCard(card, rules) {
    if (card < 0 || card > 51) return false;
    const f = PC.faceOf(card);
    const r = rules || DEFAULT_RULES;
    if (f === 3 || f === 9 || f === 12) return true; // 4, 10, K always key
    if (r.swapOnSeven && f === 6) return true;       // 7 swap
    if (r.variant === 'western') {
      return f === 8; // 9 = pass
    }
    return card === SPADE_A || f === 4 || f === 10 || f === 11; // ♠A, 5, J, Q
  }

  function isSafeAt99(card, rules) {
    if (card < 0 || card > 51) return false;
    const f = PC.faceOf(card);
    const r = rules || DEFAULT_RULES;
    if (f === 3 || f === 9 || f === 12) return true; // 4, 10(-10), K
    if (r.swapOnSeven && f === 6) return true;       // 7 swap
    if (r.variant === 'western') {
      return f === 8; // 9 = pass
    }
    return card === SPADE_A || f === 4 || f === 10 || f === 11; // ♠A, 5, J, Q(-20)
  }

  function sortCards(cards, mode) {
    const out = cards.slice();
    if (mode === 'suit') {
      out.sort((a, b) => {
        const sa = PC.suitOf(a), sb = PC.suitOf(b);
        if (sa !== sb) return sb - sa; // ♠ ♥ ♦ ♣
        return PC.faceOf(a) - PC.faceOf(b);
      });
    } else {
      out.sort((a, b) => {
        const fa = PC.faceOf(a), fb = PC.faceOf(b);
        if (fa !== fb) return fa - fb;
        return PC.suitOf(b) - PC.suitOf(a);
      });
    }
    return out;
  }

  function aliveSeatsOf(alive) {
    const out = [];
    for (let i = 0; i < alive.length; i++) if (alive[i]) out.push(i);
    return out;
  }

  function nextAliveSeat(current, direction, alive) {
    const n = alive.length;
    for (let step = 1; step <= n; step++) {
      const idx = ((current + direction * step) % n + n) % n;
      if (alive[idx]) return idx;
    }
    return current;
  }

  function cardEffectLabel(card, rules) {
    const r = rules || DEFAULT_RULES;
    const f = PC.faceOf(card);
    if (r.swapOnSeven && f === 6) return 'swap';
    if (r.variant === 'western') {
      if (f === 0) return 'a11';
      if (f === 3) return 'rev';
      if (f === 8) return 'pass';
      if (f === 9) return '-10';
      if (f === 10 || f === 11) return '+10';
      if (f === 12) return '99';
      return '+' + (f + 1);
    }
    if (card === SPADE_A) return '=0';
    if (f === 3) return 'rev';
    if (f === 4) return 'pick';
    if (f === 9) return '±10';
    if (f === 10) return 'pass';
    if (f === 11) return '±20';
    if (f === 12) return '99';
    return '+' + (f + 1);
  }

  // Returns array of legal actions for a single card at given total/seat/alive state
  function getCardOptions(card, total, seat, alive, rules) {
    if (card < 0 || card > 51) return [];
    const r = rules || DEFAULT_RULES;
    const f = PC.faceOf(card);
    const out = [];
    const belowBlock = r.belowZeroMode === 'block';

    // Taiwan crazy 7-swap overrides 7 in either variant
    if (r.swapOnSeven && f === 6) {
      const opponents = [];
      for (let s = 0; s < alive.length; s++) if (alive[s] && s !== seat) opponents.push(s);
      for (const target of opponents) {
        out.push({ card, op: 'swap', target, newTotal: total });
      }
      return out;
    }

    if (r.variant === 'western') {
      if (f === 0) {
        if (total + 1 <= MAX_TOTAL) out.push({ card, op: 'add1', target: null, newTotal: total + 1 });
        if (total + 11 <= MAX_TOTAL) out.push({ card, op: 'add11', target: null, newTotal: total + 11 });
        return out;
      }
      if (f === 3) {
        if (total <= MAX_TOTAL) out.push({ card, op: 'reverse', target: null, newTotal: total });
        return out;
      }
      if (f === 8) {
        if (total <= MAX_TOTAL) out.push({ card, op: 'pass', target: null, newTotal: total });
        return out;
      }
      if (f === 9) {
        if (!belowBlock || total - 10 >= 0) {
          out.push({ card, op: 'sub10', target: null, newTotal: Math.max(0, total - 10) });
        }
        return out;
      }
      if (f === 10 || f === 11) {
        if (total + 10 <= MAX_TOTAL) out.push({ card, op: 'add', target: null, newTotal: total + 10 });
        return out;
      }
      if (f === 12) {
        out.push({ card, op: 'set99', target: null, newTotal: 99 });
        return out;
      }
      const val = f + 1;
      if (total + val <= MAX_TOTAL) out.push({ card, op: 'add', target: null, newTotal: total + val });
      return out;
    }

    // Taiwan mainstream variant
    if (card === SPADE_A) {
      out.push({ card, op: 'set0', target: null, newTotal: 0 });
      return out;
    }
    if (f === 0) {
      if (total + 1 <= MAX_TOTAL) out.push({ card, op: 'add1', target: null, newTotal: total + 1 });
      return out;
    }
    if (f === 3) {
      if (total <= MAX_TOTAL) out.push({ card, op: 'reverse', target: null, newTotal: total });
      return out;
    }
    if (f === 4) {
      if (total <= MAX_TOTAL) {
        for (let s = 0; s < alive.length; s++) {
          if (alive[s]) out.push({ card, op: 'target', target: s, newTotal: total });
        }
      }
      return out;
    }
    if (f === 9) {
      if (total + 10 <= MAX_TOTAL) out.push({ card, op: 'add10', target: null, newTotal: total + 10 });
      if (!belowBlock || total - 10 >= 0) {
        out.push({ card, op: 'sub10', target: null, newTotal: Math.max(0, total - 10) });
      }
      return out;
    }
    if (f === 10) {
      if (total <= MAX_TOTAL) out.push({ card, op: 'pass', target: null, newTotal: total });
      return out;
    }
    if (f === 11) {
      if (total + 20 <= MAX_TOTAL) out.push({ card, op: 'add20', target: null, newTotal: total + 20 });
      if (!belowBlock || total - 20 >= 0) {
        out.push({ card, op: 'sub20', target: null, newTotal: Math.max(0, total - 20) });
      }
      return out;
    }
    if (f === 12) {
      out.push({ card, op: 'set99', target: null, newTotal: 99 });
      return out;
    }
    const val = f + 1;
    if (total + val <= MAX_TOTAL) out.push({ card, op: 'add', target: null, newTotal: total + val });
    return out;
  }

  function getLegalActions(state, seat) {
    if (!state || state.phase !== 'playing') return [];
    const s = seat !== undefined ? seat : state.turn;
    if (!state.alive[s]) return [];
    const hand = state.hands[s] || [];
    const out = [];
    for (let i = 0; i < hand.length; i++) {
      const opts = getCardOptions(hand[i], state.total, s, state.alive, state.rules);
      for (let j = 0; j < opts.length; j++) out.push(opts[j]);
    }
    return out;
  }

  function isBusted(state, seat) {
    if (!state || state.phase !== 'playing') return false;
    const s = seat !== undefined ? seat : state.turn;
    return state.alive[s] && getLegalActions(state, s).length === 0;
  }

  // Exact zero-sum placement scores: rank 0 (winner) .. N-1 (first eliminated)
  // Formula: (N - 1 - 2 * rank) * 10 -> strictly sums to 0, zeroFix avoids -0
  function computeNetScores(n, winner, eliminationOrder, lives, alive) {
    const rankOrder = [];
    if (winner !== null && winner >= 0) rankOrder.push(winner);
    // Remaining alive players (for timeout early end) sorted by lives desc
    const otherAlive = [];
    for (let s = 0; s < n; s++) {
      if (alive[s] && s !== winner) otherAlive.push(s);
    }
    otherAlive.sort((a, b) => (lives[b] - lives[a]) || (a - b));
    for (const s of otherAlive) rankOrder.push(s);
    // Eliminated players reversed (last out = better rank)
    for (let i = eliminationOrder.length - 1; i >= 0; i--) {
      const s = eliminationOrder[i];
      if (!rankOrder.includes(s)) rankOrder.push(s);
    }
    for (let s = 0; s < n; s++) {
      if (!rankOrder.includes(s)) rankOrder.push(s);
    }
    const net = new Array(n).fill(0);
    for (let r = 0; r < n; r++) {
      net[rankOrder[r]] = zeroFix((n - 1 - 2 * r) * 10);
    }
    return net;
  }

  function cloneState(st) {
    return {
      rules: Object.assign({}, st.rules),
      phase: st.phase,
      roundNo: st.roundNo,
      total: st.total,
      direction: st.direction,
      turn: st.turn,
      hands: st.hands.map(h => h.slice()),
      drawPile: st.drawPile.slice(),
      discardPile: st.discardPile.slice(),
      lives: st.lives.slice(),
      alive: st.alive.slice(),
      eliminationOrder: st.eliminationOrder.slice(),
      reshuffleCount: st.reshuffleCount,
      reshuffleSeed: st.reshuffleSeed,
      winner: st.winner,
      netScores: st.netScores.slice(),
      history: st.history.map(h => Object.assign({}, h)),
      seatTypes: st.seatTypes.slice(),
      aiLevels: st.aiLevels.slice(),
      seatNames: st.seatNames.slice(),
      assistPolicy: st.assistPolicy,
      cryptoProofVerified: st.cryptoProofVerified,
      puzzleId: st.puzzleId || null,
      initialSnap: st.initialSnap || null,
      initialMatchScores: st.initialMatchScores ? st.initialMatchScores.slice() : null,
      seq: Number.isInteger(st.seq) ? st.seq : 0,
      controllerEpoch: Number.isInteger(st.controllerEpoch) ? st.controllerEpoch : 0,
      seenReqIds: Array.isArray(st.seenReqIds) ? st.seenReqIds.slice() : []
    };
  }

  function checkActionGuards(state, action) {
    if (!state || !action || typeof action !== 'object') return null;
    if (action.reqId !== undefined && action.reqId !== null && action.reqId !== '') {
      if (Array.isArray(state.seenReqIds) && state.seenReqIds.includes(action.reqId)) {
        return { ok: true, state, duplicate: true };
      }
    }
    if (typeof action.controllerEpoch === 'number' && Number.isFinite(action.controllerEpoch)) {
      if (action.controllerEpoch !== (state.controllerEpoch || 0)) {
        return { ok: true, state, staleEpoch: true };
      }
    }
    if (typeof action.seq === 'number' && Number.isFinite(action.seq)) {
      if (action.seq < (state.seq || 0)) {
        return { ok: true, state, stale: true };
      }
    }
    return null;
  }

  function recordActionMeta(next, prevState, action) {
    next.seq = (Number.isInteger(prevState.seq) ? prevState.seq : 0) + 1;
    next.controllerEpoch = Number.isInteger(prevState.controllerEpoch) ? prevState.controllerEpoch : 0;
    const seen = Array.isArray(prevState.seenReqIds) ? prevState.seenReqIds.slice() : [];
    if (action && action.reqId !== undefined && action.reqId !== null && action.reqId !== '') {
      seen.push(action.reqId);
      if (seen.length > 64) seen.splice(0, seen.length - 64);
    }
    next.seenReqIds = seen;
  }

  function createGameState(opts) {
    const o = opts || {};
    const rules = normalizeRules(o.rules || DEFAULT_RULES);
    const n = rules.playerCount;
    const rng = o.rng || seededRandom(o.seed != null ? o.seed : ((Date.now() ^ (Math.random() * 0x100000000)) >>> 0));

    let hands, drawPile, discardPile;
    if (Array.isArray(o.hands)) {
      hands = o.hands.map(h => h.slice());
      drawPile = Array.isArray(o.drawPile) ? o.drawPile.slice() : [];
      discardPile = Array.isArray(o.discardPile) ? o.discardPile.slice() : [];
    } else {
      const deck = shuffleDeck(rng);
      hands = Array.from({ length: n }, () => []);
      let idx = 0;
      for (let c = 0; c < rules.handSize; c++) {
        for (let s = 0; s < n; s++) hands[s].push(deck[idx++]);
      }
      drawPile = deck.slice(idx);
      discardPile = [];
    }

    const total = Number.isInteger(o.total) ? o.total : 0;
    const direction = o.direction === -1 ? -1 : 1;
    const turn = Number.isInteger(o.turn) ? (o.turn % n + n) % n : 0;
    const lives = Array.isArray(o.lives) ? o.lives.slice() : new Array(n).fill(rules.lives);
    const alive = Array.isArray(o.alive) ? o.alive.slice() : lives.map(l => l > 0);
    const seatTypes = Array.isArray(o.seatTypes) ? o.seatTypes.slice(0, n) : Array.from({ length: n }, (_, i) => i === 0 ? 'human' : 'ai');
    const aiLevels = Array.isArray(o.aiLevels) ? o.aiLevels.slice(0, n) : new Array(n).fill(3);
    const seatNames = Array.isArray(o.seatNames) ? o.seatNames.slice(0, n) : Array.from({ length: n }, (_, i) => 'P' + (i + 1));
    const reshuffleSeed = Number.isInteger(o.reshuffleSeed) ? (o.reshuffleSeed >>> 0) : ((Math.floor(rng() * 0xffffffff)) >>> 0);
    const initialMatchScores = Array.isArray(o.initialMatchScores) ? o.initialMatchScores.slice(0, n) : new Array(n).fill(0);

    const st = {
      rules,
      phase: 'playing',
      roundNo: Number.isInteger(o.roundNo) ? o.roundNo : 1,
      total,
      direction,
      turn,
      hands,
      drawPile,
      discardPile,
      lives,
      alive,
      eliminationOrder: Array.isArray(o.eliminationOrder) ? o.eliminationOrder.slice() : [],
      reshuffleCount: Number.isInteger(o.reshuffleCount) ? o.reshuffleCount : 0,
      reshuffleSeed,
      winner: null,
      netScores: new Array(n).fill(0),
      history: Array.isArray(o.history) ? o.history.map(h => Object.assign({}, h)) : [],
      seatTypes,
      aiLevels,
      seatNames,
      assistPolicy: o.assistPolicy || 'off',
      cryptoProofVerified: o.cryptoProofVerified ?? null,
      puzzleId: o.puzzleId || null,
      initialSnap: null,
      initialMatchScores,
      seq: Number.isInteger(o.seq) && o.seq >= 0 ? o.seq : 0,
      controllerEpoch: Number.isInteger(o.controllerEpoch) && o.controllerEpoch >= 0 ? o.controllerEpoch : 0,
      seenReqIds: Array.isArray(o.seenReqIds) ? o.seenReqIds.slice(-64) : []
    };

    if (!o.skipInitialSnap) {
      st.initialSnap = {
        rules: Object.assign({}, rules),
        total: st.total,
        direction: st.direction,
        turn: st.turn,
        lives: st.lives.slice(),
        alive: st.alive.slice(),
        eliminationOrder: st.eliminationOrder.slice(),
        hands: st.hands.map(h => h.slice()),
        drawPile: st.drawPile.slice(),
        discardPile: st.discardPile.slice(),
        reshuffleCount: st.reshuffleCount,
        reshuffleSeed: st.reshuffleSeed,
        seatTypes: st.seatTypes.slice(),
        aiLevels: st.aiLevels.slice(),
        seatNames: st.seatNames.slice(),
        initialMatchScores: st.initialMatchScores.slice(),
        puzzleId: st.puzzleId
      };
    }
    return st;
  }

  function reshuffleIfNeeded(next, forcedReshuffle) {
    if (next.drawPile.length > 0) return false;
    if (next.discardPile.length <= 1) return false;
    const topCard = next.discardPile.pop();
    if (Array.isArray(forcedReshuffle) && forcedReshuffle.length === next.discardPile.length) {
      next.drawPile = forcedReshuffle.slice();
    } else {
      const seed = (next.reshuffleSeed + Math.imul(next.reshuffleCount + 1, 0x9e3779b1)) >>> 0;
      next.drawPile = shuffleArray(next.discardPile, seededRandom(seed));
    }
    next.discardPile = [topCard];
    next.reshuffleCount++;
    return true;
  }

  function applyBust(state, seat, action) {
    const guard = checkActionGuards(state, action);
    if (guard) return guard;
    if (!state || state.phase !== 'playing') return { ok: false, error: 'not_playing' };
    if (!Number.isInteger(seat) || seat < 0 || seat >= state.rules.playerCount) return { ok: false, error: 'invalid_seat' };
    if (seat !== state.turn) return { ok: false, error: 'not_your_turn' };
    if (!state.alive[seat]) return { ok: false, error: 'not_alive' };
    if (getLegalActions(state, seat).length > 0) return { ok: false, error: 'has_legal_move' };

    const next = cloneState(state);
    const prevTotal = next.total;
    next.lives[seat] = Math.max(0, next.lives[seat] - 1);
    let eliminated = false;
    if (next.lives[seat] <= 0) {
      next.alive[seat] = false;
      eliminated = true;
      // Return eliminated player's hand to discardPile (strict 52-card conservation)
      while (next.hands[seat].length > 0) {
        next.discardPile.push(next.hands[seat].shift());
      }
      next.eliminationOrder.push(seat);
    }
    next.total = 0;

    next.history.push({
      seat,
      card: -1,
      op: 'bust',
      target: null,
      prevTotal,
      newTotal: 0,
      direction: next.direction,
      drawn: -1,
      eliminated,
      livesLeft: next.lives[seat],
      reshuffled: false
    });

    const aliveList = aliveSeatsOf(next.alive);
    if (aliveList.length <= 1) {
      next.phase = 'ended';
      next.winner = aliveList.length === 1 ? aliveList[0] : seat;
      next.netScores = computeNetScores(next.rules.playerCount, next.winner, next.eliminationOrder, next.lives, next.alive);
    } else {
      next.turn = nextAliveSeat(seat, next.direction, next.alive);
    }
    recordActionMeta(next, state, action);
    return { ok: true, state: next };
  }

  function applyAction(state, seat, action, opts) {
    const guard = checkActionGuards(state, action);
    if (guard) return guard;
    if (!state || state.phase !== 'playing') return { ok: false, error: 'not_playing' };
    if (!Number.isInteger(seat) || seat < 0 || seat >= state.rules.playerCount) return { ok: false, error: 'invalid_seat' };
    if (seat !== state.turn) return { ok: false, error: 'not_your_turn' };
    if (!state.alive[seat]) return { ok: false, error: 'not_alive' };
    if (!action) return { ok: false, error: 'missing_action' };
    if (action.type === 'bust' || action.op === 'bust') {
      return applyBust(state, seat, action);
    }

    const hand = state.hands[seat];
    const cardIdx = hand.indexOf(action.card);
    if (cardIdx === -1) return { ok: false, error: 'card_not_in_hand' };

    const reqTarget = action.target === undefined ? null : action.target;
    if (reqTarget !== null && !Number.isInteger(reqTarget)) return { ok: false, error: 'illegal_option' };
    const legalOpts = getCardOptions(action.card, state.total, seat, state.alive, state.rules);
    const chosen = legalOpts.find(o => o.op === action.op && o.target === reqTarget);
    if (!chosen) return { ok: false, error: 'illegal_option' };

    const o = opts || {};
    const next = cloneState(state);
    const prevTotal = next.total;

    // 1. Play card from hand onto discardPile
    next.hands[seat].splice(cardIdx, 1);
    next.discardPile.push(chosen.card);
    next.total = chosen.newTotal;

    // 2. Draw replacement card (forcedDraw for P2P Mental Poker Mode B progressive draw)
    let reshuffled = false;
    let drawn = -1;
    if (o.forcedDraw !== undefined && o.forcedDraw !== null && o.forcedDraw >= 0) {
      drawn = o.forcedDraw;
      if (next.drawPile.length > 0) next.drawPile.shift();
      next.hands[seat].push(drawn);
    } else {
      reshuffled = reshuffleIfNeeded(next, o.forcedReshuffle);
      if (next.drawPile.length > 0) {
        drawn = next.drawPile.shift();
        next.hands[seat].push(drawn);
      }
    }

    // 3. Apply special side-effects (reverse, target, 7-swap)
    const aliveCount = aliveSeatsOf(next.alive).length;
    let nextTurn;
    if (chosen.op === 'swap') {
      const target = chosen.target;
      const myHand = next.hands[seat];
      next.hands[seat] = next.hands[target];
      next.hands[target] = myHand;
      nextTurn = nextAliveSeat(seat, next.direction, next.alive);
    } else if (chosen.op === 'reverse') {
      next.direction = -next.direction;
      if (aliveCount === 2 && next.rules.reverse2pActsSkip) {
        nextTurn = seat; // In 2P duel, reverse bounces right back / skips opponent
      } else {
        nextTurn = nextAliveSeat(seat, next.direction, next.alive);
      }
    } else if (chosen.op === 'target') {
      nextTurn = chosen.target;
    } else {
      nextTurn = nextAliveSeat(seat, next.direction, next.alive);
    }

    next.history.push({
      seat,
      card: chosen.card,
      op: chosen.op,
      target: chosen.target,
      prevTotal,
      newTotal: next.total,
      direction: next.direction,
      drawn,
      eliminated: false,
      livesLeft: next.lives[seat],
      reshuffled
    });
    next.turn = nextTurn;
    recordActionMeta(next, state, action);
    return { ok: true, state: next };
  }

  // Strict Information Isolation: NEVER reveals opponents' hidden hands or draw pile order!
  function makeVisibleState(state, viewerSeat) {
    const n = state.rules.playerCount;
    const isEnded = state.phase === 'ended';
    const hands = [];
    const handCounts = [];
    for (let s = 0; s < n; s++) {
      handCounts.push(state.hands[s].length);
      if (isEnded || s === viewerSeat) {
        hands.push(state.hands[s].slice());
      } else {
        hands.push(new Array(state.hands[s].length).fill(-1));
      }
    }
    return {
      rules: Object.assign({}, state.rules),
      phase: state.phase,
      roundNo: state.roundNo,
      total: state.total,
      direction: state.direction,
      turn: state.turn,
      viewerSeat,
      myHand: viewerSeat >= 0 && viewerSeat < n ? state.hands[viewerSeat].slice() : [],
      hands,
      handCounts,
      discardPile: state.discardPile.slice(),
      drawCount: state.drawPile.length,
      lives: state.lives.slice(),
      alive: state.alive.slice(),
      eliminationOrder: state.eliminationOrder.slice(),
      reshuffleCount: state.reshuffleCount,
      winner: state.winner,
      netScores: state.netScores.slice(),
      history: state.history.map(h => ({
        seat: h.seat,
        card: h.card,
        op: h.op,
        target: h.target,
        prevTotal: h.prevTotal,
        newTotal: h.newTotal,
        direction: h.direction,
        eliminated: h.eliminated,
        livesLeft: h.livesLeft,
        reshuffled: h.reshuffled
      })),
      seatTypes: state.seatTypes.slice(),
      aiLevels: state.aiLevels.slice(),
      seatNames: state.seatNames.slice(),
      assistPolicy: state.assistPolicy,
      cryptoProofVerified: state.cryptoProofVerified,
      puzzleId: state.puzzleId || null,
      seq: Number.isInteger(state.seq) ? state.seq : 0,
      controllerEpoch: Number.isInteger(state.controllerEpoch) ? state.controllerEpoch : 0
    };
  }

  // ---- Record Codec (NINETYNINE-RECORD v1) ----
  function canExportRecord(state) {
    if (!state) return false;
    const snap = state.initialSnap || state;
    const isValidCard = c => Number.isInteger(c) && c >= 0 && c <= 51;
    if (!Array.isArray(snap.hands) || !snap.hands.every(h => Array.isArray(h) && h.every(isValidCard))) return false;
    if (!Array.isArray(snap.drawPile) || !snap.drawPile.every(isValidCard)) return false;
    if (!Array.isArray(snap.discardPile) || !snap.discardPile.every(isValidCard)) return false;
    return true;
  }

  function exportRecord(state) {
    if (!canExportRecord(state)) {
      throw new Error('Cannot export record containing hidden or sealed cards');
    }
    const snap = state.initialSnap || {
      rules: state.rules,
      total: state.total,
      direction: state.direction,
      turn: state.turn,
      lives: state.lives,
      alive: state.alive,
      eliminationOrder: state.eliminationOrder,
      hands: state.hands,
      drawPile: state.drawPile,
      discardPile: state.discardPile,
      reshuffleCount: state.reshuffleCount,
      reshuffleSeed: state.reshuffleSeed,
      seatTypes: state.seatTypes,
      aiLevels: state.aiLevels,
      seatNames: state.seatNames,
      initialMatchScores: state.initialMatchScores || new Array(state.rules.playerCount).fill(0),
      puzzleId: state.puzzleId
    };
    const payload = {
      v: 1,
      rules: encodeRules(snap.rules),
      total: snap.total,
      direction: snap.direction,
      turn: snap.turn,
      lives: snap.lives,
      alive: snap.alive,
      eliminationOrder: snap.eliminationOrder || [],
      hands: snap.hands.map(h => h.map(c => PC.cardCode(c))),
      drawPile: snap.drawPile.map(c => PC.cardCode(c)),
      discardPile: snap.discardPile.map(c => PC.cardCode(c)),
      reshuffleCount: snap.reshuffleCount || 0,
      reshuffleSeed: snap.reshuffleSeed || 0,
      seatTypes: snap.seatTypes,
      aiLevels: snap.aiLevels,
      seatNames: snap.seatNames,
      initialMatchScores: snap.initialMatchScores || new Array(snap.rules.playerCount).fill(0),
      puzzleId: snap.puzzleId || null,
      moves: state.history.map(h => ({
        s: h.seat,
        c: h.card >= 0 ? PC.cardCode(h.card) : null,
        o: h.op,
        t: h.target
      }))
    };
    return RECORD_HEADER + '\n' + JSON.stringify(payload);
  }

  function importRecord(text) {
    if (typeof text !== 'string') throw new Error('Invalid record text');
    const clean = text.trim().replaceAll('\r\n', '\n');
    if (!clean.startsWith(RECORD_HEADER)) throw new Error('Missing header: ' + RECORD_HEADER);
    const jsonText = clean.slice(RECORD_HEADER.length).trim();
    let data;
    try {
      data = JSON.parse(jsonText);
    } catch {
      throw new Error('Corrupt record JSON');
    }
    if (!data || data.v !== 1 || !Array.isArray(data.hands)) throw new Error('Corrupt record payload');

    const rules = decodeRules(data.rules);
    const parseList = arr => (Array.isArray(arr) ? arr : []).map(tok => {
      if (typeof tok === 'number') return tok;
      const id = PC.parseCard(tok);
      if (id < 0 || id > 51) throw new Error('Invalid card code: ' + tok);
      return id;
    });

    const rawTotal = data.total === undefined ? 0 : data.total;
    if (typeof rawTotal !== 'number' || !Number.isInteger(rawTotal) || rawTotal < 0 || rawTotal > MAX_TOTAL) {
      throw new Error('Invalid total in record');
    }
    const rawTurn = data.turn === undefined ? 0 : data.turn;
    if (typeof rawTurn !== 'number' || !Number.isInteger(rawTurn) || rawTurn < 0 || rawTurn >= rules.playerCount) {
      throw new Error('Invalid turn in record');
    }

    let st = createGameState({
      rules,
      total: rawTotal,
      direction: data.direction === -1 ? -1 : 1,
      turn: rawTurn,
      lives: Array.isArray(data.lives) ? data.lives.map(Number) : undefined,
      alive: Array.isArray(data.alive) ? data.alive.map(Boolean) : undefined,
      eliminationOrder: Array.isArray(data.eliminationOrder) ? data.eliminationOrder.map(Number) : [],
      hands: data.hands.map(parseList),
      drawPile: parseList(data.drawPile),
      discardPile: parseList(data.discardPile),
      reshuffleCount: Number(data.reshuffleCount) || 0,
      reshuffleSeed: Number(data.reshuffleSeed) || 0,
      seatTypes: Array.isArray(data.seatTypes) ? data.seatTypes : undefined,
      aiLevels: Array.isArray(data.aiLevels) ? data.aiLevels.map(Number) : undefined,
      seatNames: Array.isArray(data.seatNames) ? data.seatNames : undefined,
      initialMatchScores: Array.isArray(data.initialMatchScores) ? data.initialMatchScores.map(Number) : undefined,
      puzzleId: data.puzzleId || null
    });

    const moves = Array.isArray(data.moves) ? data.moves : [];
    for (const m of moves) {
      if (m.o === 'bust') {
        const res = applyBust(st, Number(m.s));
        if (!res.ok) throw new Error('Illegal bust in record: ' + res.error);
        st = res.state;
      } else {
        const card = typeof m.c === 'number' ? m.c : PC.parseCard(m.c);
        const res = applyAction(st, Number(m.s), { card, op: m.o, target: m.t ?? null });
        if (!res.ok) throw new Error('Illegal move in record: ' + res.error);
        st = res.state;
      }
    }
    return st;
  }

  // ---- 10 Classic Ninety-Nine Endgame Puzzles ----
  function buildPuzzleState(spec) {
    const rules = normalizeRules(spec.rules || RULE_PRESETS.taiwan);
    const parse = arr => arr.map(s => {
      const id = PC.parseCard(s);
      if (id < 0) throw new Error('Bad puzzle card: ' + s);
      return id;
    });
    const hands = spec.hands.map(parse);
    const discardPile = parse(spec.discard || []);
    const used = new Set();
    for (const h of hands) for (const c of h) used.add(c);
    for (const c of discardPile) used.add(c);
    if (used.size !== hands.flat().length + discardPile.length) {
      throw new Error('Duplicate card in puzzle ' + spec.id);
    }
    const drawPile = [];
    for (let c = 0; c < 52; c++) if (!used.has(c)) drawPile.push(c);
    // Deterministic light shuffle of remaining draw pile so puzzle replays stay fixed
    const orderedDraw = shuffleArray(drawPile, seededRandom(spec.seed || 99001));
    return createGameState({
      rules,
      total: spec.total,
      direction: spec.direction || 1,
      turn: spec.turn || 0,
      lives: spec.lives || new Array(rules.playerCount).fill(rules.lives),
      alive: spec.alive || new Array(rules.playerCount).fill(true),
      hands,
      discardPile,
      drawPile: orderedDraw,
      seatTypes: Array.from({ length: rules.playerCount }, (_, i) => i === 0 ? 'human' : 'ai'),
      aiLevels: new Array(rules.playerCount).fill(4),
      puzzleId: spec.id,
      reshuffleSeed: spec.seed || 99001
    });
  }

  const PUZZLE_SPECS = [
    {
      id: 'p1-king-kill',
      titleKey: 'pzTitle1',
      descKey: 'pzDesc1',
      goalKey: 'pzGoal1',
      hintKey: 'pzHint1',
      seed: 99101,
      rules: Object.assign({}, RULE_PRESETS.taiwan, { playerCount: 4, handSize: 5, lives: 1 }),
      total: 91,
      direction: 1,
      turn: 0,
      hands: [
        ['CK', 'C2', 'D3', 'H6', 'S8'],
        ['C6', 'D7', 'H8', 'S9', 'C3'],
        ['D6', 'H7', 'S6', 'C8', 'D9'],
        ['H9', 'S3', 'C7', 'D8', 'H2']
      ],
      discard: ['SK', 'HK', 'DK', 'SA', 'S4', 'H4', 'D4', 'C4', 'SJ', 'HJ', 'DJ', 'CJ', 'S5', 'H5', 'D5', 'C5', 'S10', 'H10', 'D10', 'C10', 'SQ', 'HQ', 'DQ', 'CQ']
    },
    {
      id: 'p2-spade-a-save',
      titleKey: 'pzTitle2',
      descKey: 'pzDesc2',
      goalKey: 'pzGoal2',
      hintKey: 'pzHint2',
      seed: 99102,
      rules: Object.assign({}, RULE_PRESETS.taiwan, { playerCount: 4, handSize: 5, lives: 1 }),
      total: 99,
      direction: 1,
      turn: 0,
      hands: [
        ['SA', 'C6', 'D7', 'H8', 'S9'],
        ['C2', 'D3', 'H6', 'S7', 'HK'],
        ['CA', 'DA', 'HA', 'D6', 'H7'],
        ['S2', 'C3', 'D8', 'H9', 'C8']
      ],
      discard: ['CK', 'S4']
    },
    {
      id: 'p3-reverse-bounce',
      titleKey: 'pzTitle3',
      descKey: 'pzDesc3',
      goalKey: 'pzGoal3',
      hintKey: 'pzHint3',
      seed: 99103,
      rules: Object.assign({}, RULE_PRESETS.taiwan, { playerCount: 4, handSize: 5, lives: 1 }),
      total: 99,
      direction: 1,
      turn: 0,
      hands: [
        ['S4', 'C6', 'D7', 'H8', 'S9'],
        ['SA', 'HK', 'DQ', 'SJ', 'H5'],
        ['C2', 'D3', 'H2', 'S3', 'CA'],
        ['C7', 'D8', 'H9', 'S6', 'D6']
      ],
      discard: ['SK']
    },
    {
      id: 'p4-five-snipe',
      titleKey: 'pzTitle4',
      descKey: 'pzDesc4',
      goalKey: 'pzGoal4',
      hintKey: 'pzHint4',
      seed: 99104,
      rules: Object.assign({}, RULE_PRESETS.taiwan, { playerCount: 4, handSize: 5, lives: 1 }),
      total: 99,
      direction: 1,
      turn: 0,
      hands: [
        ['H5', 'C6', 'D7', 'H8', 'S9'],
        ['SA', 'HK', 'CJ', 'D4', 'S10'],
        ['C8', 'D9', 'H6', 'S7', 'D6'],
        ['DQ', 'SQ', 'S4', 'H4', 'C4']
      ],
      discard: ['DK']
    },
    {
      id: 'p5-pass-survive',
      titleKey: 'pzTitle5',
      descKey: 'pzDesc5',
      goalKey: 'pzGoal5',
      hintKey: 'pzHint5',
      seed: 99105,
      rules: Object.assign({}, RULE_PRESETS.taiwan, { playerCount: 4, handSize: 5, lives: 1 }),
      total: 98,
      direction: 1,
      turn: 0,
      hands: [
        ['HJ', 'C6', 'D7', 'H8', 'S9'],
        ['S2', 'C7', 'D8', 'H9', 'S6'],
        ['D2', 'H3', 'C8', 'D9', 'H6'],
        ['C2', 'D3', 'H7', 'S8', 'CA']
      ],
      discard: ['C9', 'S3']
    },
    {
      id: 'p6-minus-ten-pivot',
      titleKey: 'pzTitle6',
      descKey: 'pzDesc6',
      goalKey: 'pzGoal6',
      hintKey: 'pzHint6',
      seed: 99106,
      rules: Object.assign({}, RULE_PRESETS.taiwan, { playerCount: 4, handSize: 5, lives: 1 }),
      total: 99,
      direction: 1,
      turn: 0,
      hands: [
        ['H10', 'C6', 'D7', 'H8', 'S9'],
        ['C2', 'D3', 'H6', 'S7', 'CK'],
        ['S2', 'C3', 'D6', 'H7', 'C8'],
        ['D2', 'H2', 'S3', 'D8', 'H9']
      ],
      discard: ['SK']
    },
    {
      id: 'p7-minus-twenty-cliff',
      titleKey: 'pzTitle7',
      descKey: 'pzDesc7',
      goalKey: 'pzGoal7',
      hintKey: 'pzHint7',
      seed: 99107,
      rules: Object.assign({}, RULE_PRESETS.taiwan, { playerCount: 4, handSize: 5, lives: 1 }),
      total: 99,
      direction: 1,
      turn: 0,
      hands: [
        ['HQ', 'C6', 'D7', 'H8', 'S9'],
        ['S2', 'D3', 'H6', 'S7', 'C9'],
        ['C2', 'H2', 'D6', 'H7', 'C8'],
        ['D2', 'C3', 'S3', 'D8', 'H9']
      ],
      discard: ['HK']
    },
    {
      id: 'p8-seven-swap-heist',
      titleKey: 'pzTitle8',
      descKey: 'pzDesc8',
      goalKey: 'pzGoal8',
      hintKey: 'pzHint8',
      seed: 99108,
      rules: Object.assign({}, RULE_PRESETS.taiwanCrazy, { playerCount: 4, handSize: 5, lives: 1 }),
      total: 99,
      direction: 1,
      turn: 0,
      hands: [
        ['S7', 'C6', 'D6', 'H8', 'S9'],
        ['C8', 'D8', 'H9', 'C9', 'D9'],
        ['SA', 'SK', 'HJ', 'S4', 'HQ'],
        ['C2', 'D2', 'H2', 'S2', 'C3']
      ],
      discard: ['DK']
    },
    {
      id: 'p9-western-nine-pass',
      titleKey: 'pzTitle9',
      descKey: 'pzDesc9',
      goalKey: 'pzGoal9',
      hintKey: 'pzHint9',
      seed: 99109,
      rules: Object.assign({}, RULE_PRESETS.western, { playerCount: 4, handSize: 4, lives: 3 }),
      total: 99,
      direction: 1,
      turn: 0,
      hands: [
        ['H9', 'C6', 'D7', 'H8'],
        ['C2', 'D3', 'H6', 'S7'],
        ['S2', 'C3', 'D6', 'H7'],
        ['D2', 'H2', 'S3', 'C8']
      ],
      discard: ['SK']
    },
    {
      id: 'p10-stealth-two-kill',
      titleKey: 'pzTitle10',
      descKey: 'pzDesc10',
      goalKey: 'pzGoal10',
      hintKey: 'pzHint10',
      seed: 99110,
      rules: Object.assign({}, RULE_PRESETS.taiwan, { playerCount: 3, handSize: 5, lives: 1 }),
      total: 97,
      direction: 1,
      turn: 0,
      hands: [
        ['C2', 'SK', 'C6', 'D7', 'H8'],
        ['C7', 'D8', 'H9', 'S6', 'D6'],
        ['SA', 'HK', 'HJ', 'S4', 'H5']
      ],
      discard: ['DQ', 'HQ', 'CQ', 'SQ', 'H10', 'D10', 'C10', 'S10']
    }
  ];

  const PUZZLES = PUZZLE_SPECS.map(spec => ({
    id: spec.id,
    titleKey: spec.titleKey,
    descKey: spec.descKey,
    goalKey: spec.goalKey,
    hintKey: spec.hintKey,
    rules: spec.rules,
    total: spec.total
  }));

  function createPuzzleState(puzzleId) {
    const spec = PUZZLE_SPECS.find(p => p.id === puzzleId);
    if (!spec) throw new Error('Unknown puzzle: ' + puzzleId);
    return buildPuzzleState(spec);
  }

  const api = {
    SPADE_A,
    MAX_TOTAL,
    RECORD_HEADER,
    RULE_PRESETS,
    DEFAULT_RULES,
    PUZZLES,
    PUZZLE_SPECS,
    seededRandom,
    shuffleArray,
    shuffleDeck,
    normalizeRules,
    encodeRules,
    decodeRules,
    isKeyCard,
    isSafeAt99,
    sortCards,
    aliveSeatsOf,
    nextAliveSeat,
    cardEffectLabel,
    getCardOptions,
    getLegalActions,
    isBusted,
    computeNetScores,
    cloneState,
    createGameState,
    reshuffleIfNeeded,
    applyBust,
    applyAction,
    makeVisibleState,
    sanitizeStateForPlayer: makeVisibleState,
    exportRecord,
    canExportRecord,
    importRecord,
    createPuzzleState
  };

  root.NinetyNineCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
