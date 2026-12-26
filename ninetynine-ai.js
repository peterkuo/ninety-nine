/*
 * Ninety-Nine (九九) — Strictly Isolated Human-Ceiling AI (Lv.1–Lv.6) & Live Evaluation
 *   - NEVER reads opponents' hidden hands or draw pile order (uses ONLY visibleState).
 *   - Card counting + hypergeometric bust probability + public-history defense inference.
 *   - Zero-allocation CRN (Common Random Numbers) rollouts: worlds pre-drawn OUTSIDE candidate loop.
 *   - Real-time evaluation ("◎ Eval") calibrated to opponentLevel.
 * Zero external dependencies. MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const PC = (typeof require !== 'undefined' && typeof window === 'undefined')
    ? require('./poker-cards.js')
    : root.PokerCards;
  const Core = (typeof require !== 'undefined' && typeof window === 'undefined')
    ? require('./ninetynine-core.js')
    : root.NinetyNineCore;

  // Compute exact unseen cards given viewer's visibleState (myHand + discardPile excluded)
  function getUnseenInfo(vis) {
    const seen = new Uint8Array(52);
    const myHand = vis.myHand || [];
    for (let i = 0; i < myHand.length; i++) {
      const c = myHand[i];
      if (c >= 0 && c < 52) seen[c] = 1;
    }
    const disc = vis.discardPile || [];
    for (let i = 0; i < disc.length; i++) {
      const c = disc[i];
      if (c >= 0 && c < 52) seen[c] = 1;
    }
    const unseen = [];
    let safe99 = 0;
    let kingCount = 0;
    let spadeAAlive = 0;
    for (let c = 0; c < 52; c++) {
      if (!seen[c]) {
        unseen.push(c);
        if (Core.isSafeAt99(c, vis.rules)) safe99++;
        if ((c % 13) === 12) kingCount++;
        if (c === Core.SPADE_A) spadeAAlive = 1;
      }
    }
    return {
      unseen,
      count: unseen.length,
      safe99,
      unsafe99: unseen.length - safe99,
      safeRatio: unseen.length > 0 ? safe99 / unseen.length : 0,
      kingCount,
      spadeAAlive
    };
  }

  // Hypergeometric probability of having ZERO safe cards among h drawn from (totalUnseen, safeCount)
  function probAllUnsafe(totalUnseen, safeCount, handCount) {
    if (handCount <= 0) return 1;
    const unsafe = totalUnseen - safeCount;
    if (unsafe < handCount) return 0;
    if (totalUnseen <= 0) return 0;
    let p = 1;
    for (let i = 0; i < handCount; i++) {
      p *= (unsafe - i) / (totalUnseen - i);
    }
    return p;
  }

  // Estimate each alive opponent's bust probability at 99 using unseen pool + public history cues
  function estimateBustProb99(vis, info) {
    const n = vis.rules.playerCount;
    const out = new Array(n).fill(0);
    const spendDefense = new Array(n).fill(0);
    const hist = vis.history || [];
    for (let i = Math.max(0, hist.length - 12); i < hist.length; i++) {
      const h = hist[i];
      if (h.prevTotal >= 94 && h.card >= 0 && Core.isSafeAt99(h.card, vis.rules)) {
        spendDefense[h.seat]++;
      }
    }
    for (let s = 0; s < n; s++) {
      if (!vis.alive[s]) continue;
      const baseBust = probAllUnsafe(info.count, info.safe99, vis.handCounts[s] || 0);
      // Spending defense at >=94 suggests slightly depleted shield reserve
      const adj = Math.min(0.97, baseBust * (1 + spendDefense[s] * 0.22));
      out[s] = adj;
    }
    return out;
  }

  // Card retention value: higher = more precious to SAVE (burn low-value digits first!)
  function cardKeepValue(card, rules, total) {
    const f = card % 13;
    const isWest = rules.variant === 'western';
    if (rules.swapOnSeven && f === 6) return total >= 90 ? 52 : 42;
    if (isWest) {
      if (f === 12) return 96; // K -> 99
      if (f === 3) return 80;  // 4 -> reverse
      if (f === 9) return 76;  // 10 -> -10
      if (f === 8) return 72;  // 9 -> pass
      if (f === 0) return 10;  // A -> +1/+11 (flexible!)
      if (f === 10 || f === 11) return 2; // J/Q = +10 bulky junk!
      return Math.max(1, 14 - (f + 1)); // burn 8,7,6,5 first!
    }
    // Taiwan mainstream
    if (card === Core.SPADE_A) return 100; // ♠A reset to 0 = ultimate shield
    if (f === 12) return 95; // K = set 99 killer + emergency survive
    if (f === 4) return 82;  // 5 = targeted snipe + shield
    if (f === 11) return 78; // Q = ±20 huge swing
    if (f === 3) return 74;  // 4 = reverse
    if (f === 9) return 70;  // 10 = ±10
    if (f === 10) return 68; // J = pass
    // Non-shield digits ALL bust at 99 -> shed highest bulky digits first (9,8,7,6,3,2,A)
    const rank = f + 1;
    if (rank >= 6) return 12 - rank; // 9->3, 8->4, 7->5, 6->6
    return 15 - rank * 2;            // 3->9, 2->11, A->13 (small digits slightly handier for stealth 99!)
  }

  function evaluateHandStrength(hand, rules, total) {
    let val = 0;
    let shields = 0;
    for (let i = 0; i < hand.length; i++) {
      const c = hand[i];
      val += cardKeepValue(c, rules, total);
      if (Core.isSafeAt99(c, rules)) shields++;
    }
    // Strong synergy for keeping 2+ shields (won't die to a single K!)
    if (shields === 0) val -= 110;
    else if (shields === 1) val -= 20;
    else val += shields * 18;
    return val;
  }

  function predictNextSeat(seat, op, target, direction, alive, rules) {
    const aliveCount = Core.aliveSeatsOf(alive).length;
    if (op === 'target') return target;
    if (op === 'reverse') {
      if (aliveCount === 2 && rules.reverse2pActsSkip) return seat;
      return Core.nextAliveSeat(seat, -direction, alive);
    }
    return Core.nextAliveSeat(seat, direction, alive);
  }

  function classifyReason(act, prevTotal, rules) {
    if (act.op === 'set99' || (act.newTotal === 99 && prevTotal < 99)) return 'lethal99';
    if (act.op === 'set0') return 'reset0';
    if (act.op === 'swap') return 'swap7';
    if (act.op === 'target') return 'snipe5';
    if (act.op === 'reverse') return 'reverse4';
    if (act.op === 'pass') return 'passSafe';
    if (act.op === 'sub10' || act.op === 'sub20') return 'dropTotal';
    if (prevTotal >= 90 && act.newTotal <= 98) return 'survive';
    if (!Core.isSafeAt99(act.card, rules) && act.newTotal <= 89) return 'dumpDigit';
    return 'safePlay';
  }

  // Analytical heuristic score for an action (higher = stronger move)
  function scoreActionHeuristic(vis, act, info, bustProbs, useExactProb) {
    const seat = vis.turn;
    const rules = vis.rules;
    const hand = vis.myHand;
    const remHand = [];
    let removed = false;
    for (let i = 0; i < hand.length; i++) {
      if (!removed && hand[i] === act.card) { removed = true; continue; }
      remHand.push(hand[i]);
    }
    const baseHandVal = evaluateHandStrength(remHand, rules, act.newTotal);
    const keepSpent = cardKeepValue(act.card, rules, vis.total);
    let score = baseHandVal - keepSpent * 0.45;

    const remShields = remHand.reduce((acc, c) => acc + (Core.isSafeAt99(c, rules) ? 1 : 0), 0);
    const nextSeat = predictNextSeat(seat, act.op, act.target, vis.direction, vis.alive, rules);
    const nextBust = nextSeat === seat ? (remShields === 0 ? 1 : 0) : (useExactProb ? (bustProbs[nextSeat] || 0) : 0.3);
    const nextLives = vis.lives[nextSeat] || 1;
    const aliveCount = Core.aliveSeatsOf(vis.alive).length;

    // 1. Pressure & lethal 99 bonus
    if (act.newTotal === 99) {
      if (nextSeat === seat) {
        score -= remShields === 0 ? 900 : 120;
      } else {
        const isLethalShot = nextLives === 1 ? 1.35 : 1.0;
        const stealthBonus = !Core.isSafeAt99(act.card, rules) ? 65 : 0;
        score += (85 + nextBust * 240) * isLethalShot + stealthBonus;
        if (vis.total === 99 && act.op === 'set99') score += 40;
      }
      if (remShields === 0 && aliveCount > 2) score -= 45;
    } else if (act.newTotal >= 90 && act.newTotal < 99) {
      score += (act.newTotal - 89) * 5.2 + nextBust * 35;
      if (vis.total < 85 && Core.isSafeAt99(act.card, rules)) score -= 32;
    }

    // 2. Massive penalty for wasting precious shields at low total
    if (vis.total <= 65) {
      if (act.op === 'set0') score -= 180;
      else if (act.op === 'set99' && nextBust < 0.25) score -= 45;
      else if (act.op === 'pass' || act.op === 'reverse' || act.op === 'target') score -= 65;
      else if (act.op === 'sub10' || act.op === 'sub20') score -= 58;
    }

    // 3. Targeting bonus for 5 (aim at most vulnerable / 1-life opponent!)
    if (act.op === 'target') {
      if (act.target === seat) {
        score -= vis.total >= 95 ? 160 : 85;
      } else {
        score += (useExactProb ? (bustProbs[act.target] || 0) : 0.25) * (vis.total >= 95 ? 210 : 60);
        if (vis.lives[act.target] === 1 && vis.total >= 95) score += 90;
      }
    }

    // 4. Reverse 2P advantage bonus
    if (act.op === 'reverse' && aliveCount === 2 && rules.reverse2pActsSkip) {
      if (vis.total === 99 && remShields === 0) score -= 600;
      else if (vis.total <= 85 && remHand.some(c => !Core.isSafeAt99(c, rules))) score += 28;
    }

    // 5. 7-swap evaluation
    if (act.op === 'swap') {
      const avgCardVal = info.unseen.reduce((a, c) => a + cardKeepValue(c, rules, act.newTotal), 0) / Math.max(1, info.count);
      const expectedOppHandVal = avgCardVal * remHand.length;
      const myRemVal = remHand.reduce((a, c) => a + cardKeepValue(c, rules, act.newTotal), 0);
      score += (expectedOppHandVal - myRemVal) * 0.9;
      if (remShields === 0) score += 95;
      else if (remShields >= 2) score -= 110;
    }

    // 6. Prefer shedding high bulky digits (9,8,7,6) early over flexible low digits
    if (!Core.isSafeAt99(act.card, rules)) {
      const rank = (act.card % 13) + 1;
      if (act.newTotal <= 89) score += rank * 4.5;
      else if (act.newTotal === 99) score += 45;
    }

    // 7. Subtract-10 / Subtract-20 value at high total
    if ((act.op === 'sub10' || act.op === 'sub20') && vis.total >= 90) {
      score += 34;
    }

    // 8. Save ♠A unless truly necessary or dropping dangerous 99
    if (act.op === 'set0' && vis.total === 99) score += 25;

    return score;
  }

  // ---- Zero-Allocation Fast Integer Rollout Engine for CRN (L5/L6) ----
  const FAST_BUF = new Int8Array(64);

  function fastCardKeep(card, isWest, swap7) {
    const f = card % 13;
    if (swap7 && f === 6) return 45;
    if (isWest) {
      if (f === 12) return 95;
      if (f === 3) return 80;
      if (f === 9) return 75;
      if (f === 8) return 70;
      if (f === 0) return 10;
      if (f === 10 || f === 11) return 2;
      return 14 - (f + 1);
    }
    if (card === 39) return 100;
    if (f === 12) return 95;
    if (f === 4) return 82;
    if (f === 11) return 78;
    if (f === 3) return 74;
    if (f === 9) return 70;
    if (f === 10) return 68;
    const r = f + 1;
    return r >= 6 ? (12 - r) : (24 - r * 3);
  }

  function fastIsSafe99(card, isWest, swap7) {
    const f = card % 13;
    if (f === 3 || f === 9 || f === 12) return true;
    if (swap7 && f === 6) return true;
    if (isWest) return f === 8;
    return card === 39 || f === 4 || f === 10 || f === 11;
  }

  function fastNextAlive(seat, dir, alive, n) {
    for (let k = 1; k <= n; k++) {
      const i = (seat + dir * k + n * 2) % n;
      if (alive[i]) return i;
    }
    return seat;
  }

  // Picks greedy fast move in rollout without allocating objects or visibleState
  function fastRolloutPick(hand, handLen, total, seat, dir, alive, lives, n, isWest, swap7, blockZero, rev2p) {
    let bestScore = -1e9;
    let bestCardIdx = -1;
    let bestOp = 0; // 0=normal add, 1=set0, 2=set99, 3=rev, 4=pass, 5=sub10, 6=sub20, 7=target, 8=swap
    let bestTarget = -1;
    let bestNewTotal = total;
    let aliveCnt = 0;
    for (let s = 0; s < n; s++) if (alive[s]) aliveCnt++;

    for (let i = 0; i < handLen; i++) {
      const c = hand[i];
      const f = c % 13;

      const consider = (op, newT, tgt) => {
        let sc = -fastCardKeep(c, isWest, swap7) * 0.6;
        if (newT === 99) {
          if (op === 3 && aliveCnt === 2 && rev2p) sc -= 500;
          else sc += 110 + (f < 9 ? 40 : 0);
        } else if (total <= 65 && fastIsSafe99(c, isWest, swap7)) {
          sc -= 90;
        } else if (newT <= 89 && !fastIsSafe99(c, isWest, swap7)) {
          sc += (f + 1) * 4.5;
        } else if (total >= 90 && (op === 5 || op === 6 || op === 1 || op === 4 || op === 3)) {
          sc += 28;
        }
        if (op === 7 && tgt === seat) sc -= 120;
        if (sc > bestScore) {
          bestScore = sc;
          bestCardIdx = i;
          bestOp = op;
          bestTarget = tgt;
          bestNewTotal = newT;
        }
      };

      if (swap7 && f === 6) {
        const opp = fastNextAlive(seat, dir, alive, n);
        if (opp !== seat) consider(8, total, opp);
        continue;
      }
      if (isWest) {
        if (f === 0) {
          if (total + 1 <= 99) consider(0, total + 1, -1);
          if (total + 11 <= 99) consider(0, total + 11, -1);
        } else if (f === 3) consider(3, total, -1);
        else if (f === 8) consider(4, total, -1);
        else if (f === 9) {
          if (!blockZero || total - 10 >= 0) consider(5, total >= 10 ? total - 10 : 0, -1);
        } else if (f === 10 || f === 11) {
          if (total + 10 <= 99) consider(0, total + 10, -1);
        } else if (f === 12) consider(2, 99, -1);
        else if (total + f + 1 <= 99) consider(0, total + f + 1, -1);
      } else {
        if (c === 39) consider(1, 0, -1);
        else if (f === 0) {
          if (total + 1 <= 99) consider(0, total + 1, -1);
        } else if (f === 3) consider(3, total, -1);
        else if (f === 4) {
          let tgt = fastNextAlive(seat, dir, alive, n);
          for (let s = 0; s < n; s++) {
            if (alive[s] && s !== seat && lives[s] < lives[tgt]) tgt = s;
          }
          consider(7, total, tgt);
        } else if (f === 9) {
          if (total + 10 <= 99) consider(0, total + 10, -1);
          if (!blockZero || total - 10 >= 0) consider(5, total >= 10 ? total - 10 : 0, -1);
        } else if (f === 10) consider(4, total, -1);
        else if (f === 11) {
          if (total + 20 <= 99) consider(0, total + 20, -1);
          if (!blockZero || total - 20 >= 0) consider(6, total >= 20 ? total - 20 : 0, -1);
        } else if (f === 12) consider(2, 99, -1);
        else if (total + f + 1 <= 99) consider(0, total + f + 1, -1);
      }
    }
    if (bestCardIdx < 0) return null;
    FAST_BUF[0] = bestCardIdx;
    FAST_BUF[1] = bestOp;
    FAST_BUF[2] = bestTarget;
    FAST_BUF[3] = bestNewTotal;
    return FAST_BUF;
  }

  // Run one CRN rollout from after rootSeat's candidate action in a pre-drawn world
  function runSingleCRNPlayout(vis, rootSeat, act, worldOppHands, worldDraw, worldDrawLen, maxPlies) {
    const n = vis.rules.playerCount;
    const isWest = vis.rules.variant === 'western';
    const swap7 = vis.rules.swapOnSeven;
    const blockZero = vis.rules.belowZeroMode === 'block';
    const rev2p = vis.rules.reverse2pActsSkip;

    const hands = new Array(n);
    const hLens = new Int8Array(n);
    const alive = new Uint8Array(n);
    const lives = new Int8Array(n);
    for (let s = 0; s < n; s++) {
      alive[s] = vis.alive[s] ? 1 : 0;
      lives[s] = vis.lives[s];
      if (s === rootSeat) {
        const mh = vis.myHand;
        const arr = new Int8Array(8);
        let k = 0;
        let dropped = false;
        for (let i = 0; i < mh.length; i++) {
          if (!dropped && mh[i] === act.card) { dropped = true; continue; }
          arr[k++] = mh[i];
        }
        hands[s] = arr;
        hLens[s] = k;
      } else {
        const oh = worldOppHands[s];
        const arr = new Int8Array(8);
        for (let i = 0; i < oh.length; i++) arr[i] = oh[i];
        hands[s] = arr;
        hLens[s] = oh.length;
      }
    }

    let drawIdx = 0;
    let total = act.newTotal;
    let dir = vis.direction;
    let turn = predictNextSeat(rootSeat, act.op, act.target, dir, vis.alive, vis.rules);
    if (act.op === 'reverse') dir = -dir;
    if (drawIdx < worldDrawLen && hLens[rootSeat] < hands[rootSeat].length) {
      hands[rootSeat][hLens[rootSeat]++] = worldDraw[drawIdx++];
    }
    if (act.op === 'swap' && act.target >= 0) {
      const tmpH = hands[rootSeat], tmpL = hLens[rootSeat];
      hands[rootSeat] = hands[act.target]; hLens[rootSeat] = hLens[act.target];
      hands[act.target] = tmpH; hLens[act.target] = tmpL;
    }

    let aliveCnt = 0;
    for (let s = 0; s < n; s++) if (alive[s]) aliveCnt++;
    let rootElimPly = -1;

    for (let ply = 0; ply < maxPlies && aliveCnt > 1; ply++) {
      const pick = fastRolloutPick(hands[turn], hLens[turn], total, turn, dir, alive, lives, n, isWest, swap7, blockZero, rev2p);
      if (!pick) {
        lives[turn]--;
        if (lives[turn] <= 0) {
          alive[turn] = 0;
          aliveCnt--;
          hLens[turn] = 0;
          if (turn === rootSeat) { rootElimPly = ply; break; }
        }
        total = 0;
        turn = fastNextAlive(turn, dir, alive, n);
        continue;
      }
      const cIdx = pick[0], op = pick[1], tgt = pick[2];
      total = pick[3];
      // Remove played card
      hands[turn][cIdx] = hands[turn][--hLens[turn]];
      if (drawIdx < worldDrawLen && hLens[turn] < hands[turn].length) {
        hands[turn][hLens[turn]++] = worldDraw[drawIdx++];
      }
      if (op === 8 && tgt >= 0) {
        const tmpH = hands[turn], tmpL = hLens[turn];
        hands[turn] = hands[tgt]; hLens[turn] = hLens[tgt];
        hands[tgt] = tmpH; hLens[tgt] = tmpL;
        turn = fastNextAlive(turn, dir, alive, n);
      } else if (op === 3) {
        dir = -dir;
        turn = (aliveCnt === 2 && rev2p) ? turn : fastNextAlive(turn, dir, alive, n);
      } else if (op === 7 && tgt >= 0) {
        turn = tgt;
      } else {
        turn = fastNextAlive(turn, dir, alive, n);
      }
    }

    if (!alive[rootSeat]) return (rootElimPly >= 0 ? rootElimPly * 0.01 : 0) - 0.5;
    if (aliveCnt === 1) return 1.0;
    // Survival score + lives advantage + remaining hand shields
    let myShields = 0;
    for (let i = 0; i < hLens[rootSeat]; i++) if (fastIsSafe99(hands[rootSeat][i], isWest, swap7)) myShields++;
    const oppAlive = aliveCnt - 1;
    return 0.52 + (1 / (oppAlive + 1)) * 0.28 + lives[rootSeat] * 0.08 + Math.min(3, myShields) * 0.06;
  }

  // Deterministic seed hash from strictly public visible state (NEVER includes hidden info)
  function stateSeed(vis) {
    let h = 2166136261 >>> 0;
    const mix = x => { h ^= (x + 17) & 0xff; h = Math.imul(h, 16777619) >>> 0; };
    mix(vis.total); mix(vis.direction + 2); mix(vis.turn); mix(vis.history.length);
    for (let i = 0; i < vis.myHand.length; i++) mix(vis.myHand[i]);
    for (let i = 0; i < vis.discardPile.length; i++) mix(vis.discardPile[i]);
    return h >>> 0;
  }

  function preDrawCRNWorlds(vis, info, numWorlds, seed) {
    const rng = Core.seededRandom(seed);
    const n = vis.rules.playerCount;
    const rootSeat = vis.turn;
    const worlds = [];
    for (let w = 0; w < numWorlds; w++) {
      const pool = info.unseen.slice();
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const t = pool[i]; pool[i] = pool[j]; pool[j] = t;
      }
      let p = 0;
      const oppHands = new Array(n);
      for (let s = 0; s < n; s++) {
        if (s === rootSeat || !vis.alive[s]) { oppHands[s] = []; continue; }
        const cnt = vis.handCounts[s] || 0;
        const arr = [];
        for (let k = 0; k < cnt && p < pool.length; k++) arr.push(pool[p++]);
        oppHands[s] = arr;
      }
      const draw = pool.slice(p);
      worlds.push({ oppHands, draw, drawLen: draw.length });
    }
    return worlds;
  }

  function rankActions(vis, opts) {
    const o = opts || {};
    const legal = Core.getLegalActions(vis, vis.turn);
    if (!legal.length) return [];
    const info = getUnseenInfo(vis);
    const bustProbs = estimateBustProb99(vis, info);

    const scored = legal.map(act => ({
      act,
      heur: scoreActionHeuristic(vis, act, info, bustProbs, o.useExactProb !== false),
      rollout: 0,
      totalScore: 0,
      reason: classifyReason(act, vis.total, vis.rules)
    }));
    scored.sort((a, b) => b.heur - a.heur);

    const rollouts = o.rollouts || 0;
    if (rollouts > 0 && scored.length > 1) {
      const topK = Math.min(scored.length, o.topK || 8);
      const maxPlies = o.maxPlies || 120;
      const worlds = preDrawCRNWorlds(vis, info, rollouts, o.seed != null ? o.seed : stateSeed(vis));
      const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const budgetMs = o.budgetMs || 260;

      // Evaluate topK candidates across the EXACT SAME pre-drawn CRN worlds!
      const sums = new Float64Array(topK);
      let completedWorlds = 0;
      for (let w = 0; w < worlds.length; w++) {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (w >= 10 && now - tStart > budgetMs) break;
        const wd = worlds[w];
        for (let k = 0; k < topK; k++) {
          sums[k] += runSingleCRNPlayout(vis, vis.turn, scored[k].act, wd.oppHands, wd.draw, wd.drawLen, maxPlies);
        }
        completedWorlds++;
      }
      if (completedWorlds > 0) {
        const weight = o.rolloutWeight != null ? o.rolloutWeight : 280;
        for (let k = 0; k < topK; k++) {
          scored[k].rollout = sums[k] / completedWorlds;
          scored[k].totalScore = scored[k].heur + scored[k].rollout * weight;
        }
        for (let k = topK; k < scored.length; k++) {
          scored[k].totalScore = scored[k].heur - 500;
        }
        scored.sort((a, b) => b.totalScore - a.totalScore);
      } else {
        for (const s of scored) s.totalScore = s.heur;
      }
    } else {
      for (const s of scored) s.totalScore = s.heur;
    }

    return scored;
  }

  function chooseAction(vis, level, opts) {
    const lvl = Math.max(1, Math.min(6, Number(level) || 3));
    const legal = Core.getLegalActions(vis, vis.turn);
    if (!legal.length) return { type: 'bust', op: 'bust', card: -1, target: null, reason: 'bust' };
    if (legal.length === 1) return Object.assign({}, legal[0], { reason: classifyReason(legal[0], vis.total, vis.rules) });

    const o = opts || {};
    const rng = Core.seededRandom(o.seed != null ? o.seed : (stateSeed(vis) ^ (lvl * 9973)));

    // L1: Casual novice — random legal play
    if (lvl === 1) {
      const idx = Math.floor(rng() * legal.length);
      return Object.assign({}, legal[idx], { reason: classifyReason(legal[idx], vis.total, vis.rules) });
    }

    // L2: Beginner — basic ceiling awareness, picks among top ~55% heuristic with noise
    if (lvl === 2) {
      const ranked = rankActions(vis, { rollouts: 0, advanced: false });
      const poolN = Math.max(1, Math.min(ranked.length, Math.ceil(ranked.length * 0.55)));
      if (rng() < 0.40) return Object.assign({}, ranked[0].act, { reason: ranked[0].reason });
      const pick = Math.floor(rng() * poolN);
      return Object.assign({}, ranked[pick].act, { reason: ranked[pick].reason });
    }

    // L3: Club — clean greedy survival without lookahead or target optimization
    if (lvl === 3) {
      let best = legal[0], bestS = -1e9;
      for (const act of legal) {
        let s = -cardKeepValue(act.card, vis.rules, vis.total) * 0.5;
        if (act.newTotal === 99) s += act.op === 'target' ? -10 : 75;
        else if (vis.total <= 65 && Core.isSafeAt99(act.card, vis.rules)) s -= 90;
        else if (!Core.isSafeAt99(act.card, vis.rules) && act.newTotal <= 89) s += ((act.card % 13) + 1) * 4.0;
        else if (vis.total >= 90 && (act.op === 'sub10' || act.op === 'sub20' || act.op === 'set0')) s += 32;
        if (act.op === 'target') s += act.target === vis.turn ? -150 : 25;
        if (act.op === 'reverse' && Core.aliveSeatsOf(vis.alive).length === 2 && vis.rules.reverse2pActsSkip && act.newTotal === 99) s -= 200;
        if (s > bestS) { bestS = s; best = act; }
      }
      return Object.assign({}, best, { reason: classifyReason(best, vis.total, vis.rules) });
    }

    // L4: Strong — basic analytical heuristic without exact card-counting probability or CRN
    if (lvl === 4) {
      const ranked = rankActions(vis, { rollouts: 0, useExactProb: false });
      return Object.assign({}, ranked[0].act, { reason: ranked[0].reason });
    }

    // L5: Expert — exact Bayesian card-counting + hypergeometric bust prob + zero-alloc CRN (28 worlds)
    if (lvl === 5) {
      const ranked = rankActions(vis, {
        useExactProb: true,
        rollouts: o.rollouts != null ? o.rollouts : 28,
        rolloutWeight: 180,
        topK: 8,
        maxPlies: 120,
        budgetMs: o.budgetMs != null ? o.budgetMs : 150,
        seed: stateSeed(vis)
      });
      return Object.assign({}, ranked[0].act, { reason: ranked[0].reason });
    }

    // L6: Grandmaster / Human Ceiling — deep zero-allocation CRN (80 common worlds, 200 plies)
    const ranked = rankActions(vis, {
      useExactProb: true,
      rollouts: o.rollouts != null ? o.rollouts : 80,
      rolloutWeight: 320,
      topK: 12,
      maxPlies: 200,
      budgetMs: o.budgetMs != null ? o.budgetMs : 320,
      seed: stateSeed(vis)
    });
    return Object.assign({}, ranked[0].act, { reason: ranked[0].reason });
  }

  // Real-time evaluation panel ("◎ Eval") calibrated to opponentLevel
  function evaluatePosition(vis, opts) {
    const o = opts || {};
    const opponentLevel = Math.max(1, Math.min(6, Number(o.opponentLevel) || 3));
    const info = getUnseenInfo(vis);
    const bustProbs = estimateBustProb99(vis, info);
    const legal = Core.getLegalActions(vis, vis.turn);
    const ranked = rankActions(vis, {
      rollouts: o.rollouts != null ? o.rollouts : 12,
      topK: 8,
      maxPlies: 32,
      budgetMs: o.budgetMs != null ? o.budgetMs : 150,
      seed: stateSeed(vis)
    });

    const myHand = vis.myHand || [];
    const myShields = myHand.reduce((a, c) => a + (Core.isSafeAt99(c, vis.rules) ? 1 : 0), 0);
    const aliveCount = Core.aliveSeatsOf(vis.alive).length;
    const baseSurvival = legal.length === 0 ? 0 : Math.min(0.99,
      myShields >= 2 ? 0.94 :
      myShields === 1 ? (vis.total >= 90 ? 0.72 : 0.85) :
      Math.max(0.18, 1 - (vis.total / 108))
    );

    // Calibrate estimated win rate based on alive players, shields, lives & opponentLevel
    const fairShare = 1 / Math.max(2, aliveCount);
    const lvlEdge = (4 - opponentLevel) * 0.055; // vs L1 higher, vs L6 tougher
    const shieldEdge = (myShields - 1.2) * 0.11;
    const lifeEdge = ((vis.lives[vis.turn] || 1) - 1) * 0.07;
    const winRate = legal.length === 0
      ? 0.02
      : Math.max(0.05, Math.min(0.96, fairShare + lvlEdge + shieldEdge + lifeEdge + (ranked[0]?.rollout ? (ranked[0].rollout - 0.5) * 0.35 : 0)));

    const warnings = [];
    if (legal.length === 0) {
      warnings.push({ type: 'busted' });
    } else if (vis.total >= 95 && myShields === 0) {
      warnings.push({ type: 'danger99' });
    } else if (myShields === 0) {
      warnings.push({ type: 'noDefenseLeft' });
    }
    if (info.kingCount > 0 && vis.total >= 70) {
      warnings.push({ type: 'kStillOut', count: info.kingCount });
    }

    const bestTargetSuggestions = {};
    for (const item of ranked) {
      if (item.act.op === 'target' || item.act.op === 'swap') {
        if (bestTargetSuggestions[item.act.card] === undefined) {
          bestTargetSuggestions[item.act.card] = item.act.target;
        }
      }
    }

    const topMoves = ranked.slice(0, 5).map(item => ({
      card: item.act.card,
      op: item.act.op,
      target: item.act.target,
      newTotal: item.act.newTotal,
      score: Math.round(item.totalScore),
      survivalProb: Number(Math.max(0.05, Math.min(0.99, baseSurvival + (item.act.newTotal === 99 && item.act.target !== vis.turn ? 0.06 : 0))).toFixed(2)),
      reason: item.reason
    }));

    return {
      opponentLevel,
      winRate,
      survivalProb: baseSurvival,
      unseenCount: info.count,
      unseenSafe99: info.safe99,
      unseenSafeRatio: info.safeRatio,
      kingCount: info.kingCount,
      spadeAAlive: info.spadeAAlive,
      myShields,
      bustProbs,
      warnings,
      bestTargetSuggestions,
      bestAction: topMoves[0] || null,
      topMoves
    };
  }

  const api = {
    getUnseenInfo,
    probAllUnsafe,
    estimateBustProb99,
    cardKeepValue,
    evaluateHandStrength,
    rankActions,
    chooseAction,
    evaluatePosition
  };

  root.NinetyNineAI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
