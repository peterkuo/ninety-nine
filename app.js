/*
 * Ninety-Nine (九九) — Main UI & Session Controller
 * Features:
 *   - Dynamic 2–6 player party survival table (1–6 Humans + AI backfill Lv.1–6)
 *   - Giant dynamic 0 → 99 SVG circular gauge with color danger zones & CW/CCW direction arrow
 *   - Taiwan mainstream (♠A=0, 4=Rev, 5=Pick, 10=±10, J=Pass, Q=±20, K=99), Western classic,
 *     and Taiwan Crazy 7-Swap presets + 4/5 hand size + 1/3 lives + below-zero clamp/block
 *   - Contextual action sub-choice bar (±10, ±20, +1/+11, 5 target, 7 swap)
 *   - 52-card 4×13 Key-Card Tracker highlighting remaining survival/action cards
 *   - Real-time evaluation ("◎ Eval") with survival odds, target suggestions & key-card ratio
 *   - Undo/Forward iron law (AI always grants; Humans use Request/Reply)
 *   - Pass & Play fullscreen anti-peek curtain
 *   - Online P2P with Mental Poker SRA Mode A deal + Mode B progressive draw + discard reshuffle
 *   - Record IO (NINETYNINE-RECORD v1) export/download/paste-restore + 10 classic puzzles + QR <svg>
 *   - Safe browser storage wrapper (schemaVersion: 1, solo/multi separated) + fatal error escape hatch
 * Zero external dependencies. MIT License (c) 2026 TaiOne.
 */
(() => {
  'use strict';

  const PC = window.PokerCards;
  const Core = window.NinetyNineCore;
  const AI = window.NinetyNineAI;
  const MP = window.MentalPoker;

  const STORAGE_KEY = 'ninety-nine:state:v1';
  const SCHEMA_VERSION = 1;
  const DIAL_CIRC = 364.42; // 2 * PI * 58

  function zeroScores() { return [0, 0, 0, 0, 0, 0]; }

  const DEFAULT_PREFS = {
    schemaVersion: SCHEMA_VERSION,
    lang: null,
    felt: 'pine',
    shellTheme: 'warm',
    shellCustomColor: '#e6dfd3',
    sideWidth: null,
    fourColor: false,
    showBadges: true,
    sortMode: 'rank',
    trackerSort: 'key',
    aiLevel: 3,
    evalOn: false,
    soloScores: zeroScores(),
    multiScores: zeroScores(),
    soloRounds: 0,
    multiRounds: 0
  };

  function normScoreArr(arr) {
    const out = zeroScores();
    if (Array.isArray(arr)) {
      for (let i = 0; i < 6; i++) {
        const v = Number(arr[i]);
        out[i] = Number.isFinite(v) ? (v === 0 ? 0 : Math.trunc(v)) : 0;
      }
    }
    return out;
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return Object.assign({}, DEFAULT_PREFS, { soloScores: zeroScores(), multiScores: zeroScores() });
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || parsed.schemaVersion !== SCHEMA_VERSION) {
        return Object.assign({}, DEFAULT_PREFS, { soloScores: zeroScores(), multiScores: zeroScores() });
      }
      return Object.assign({}, DEFAULT_PREFS, parsed, {
        soloScores: normScoreArr(parsed.soloScores),
        multiScores: normScoreArr(parsed.multiScores),
        aiLevel: Math.max(1, Math.min(6, Number(parsed.aiLevel) || 3))
      });
    } catch {
      return Object.assign({}, DEFAULT_PREFS, { soloScores: zeroScores(), multiScores: zeroScores() });
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch { /* Safe fallback in restricted/private mode */ }
  }

  function showFatal(msg) {
    const ov = document.getElementById('fatalOverlay');
    const txt = document.getElementById('fatalMsg');
    if (txt) txt.textContent = String(msg || 'Unknown error');
    if (ov) ov.hidden = false;
  }
  window.addEventListener('error', ev => { if (ev?.error) showFatal(ev.error.message); });
  window.addEventListener('unhandledrejection', ev => {
    const msg = ev?.reason?.message || String(ev?.reason || '');
    if (msg && !/AbortError|NotAllowedError|clipboard/i.test(msg)) console.warn('Unhandled:', msg);
  });

  // ---- Runtime State ----
  let prefs = loadPrefs();
  let currentLang = 'en';
  let playMode = 'solo'; // 'solo' | 'local' | 'p2p'
  let viewingSeat = 0;
  let isSpectator = false;
  let rules = Core.normalizeRules(Core.DEFAULT_RULES);
  let seatTypes = ['human', 'ai', 'ai', 'ai', 'ai', 'ai'];
  let aiLevels = [3, 3, 3, 3, 3, 3];
  let assistPolicy = 'off'; // 'off' | 'all' | 'seat0'
  let gameState = null;
  let undoStack = [];
  let redoStack = [];
  let undoDrawStack = [];
  let redoDrawStack = [];
  let selectedCard = null;
  let hintedAction = null;
  let lastEval = null;
  let aiTimer = null;
  let toastTimer = null;
  let activeTab = 'table';
  let activeSideTab = 'tracker';
  let curtainLocked = false;
  let pendingUndoFrom = null;
  let reviewOverlayHidden = false;
  let modalPlayMode = 'solo';
  let aiControllerEpoch = 0;
  let roundScored = false;
  let activeShareText = '';
  const confirmTimers = new Map();

  // P2P State (Mental Poker SRA Mode A + Mode B progressive draw + discard reshuffle)
  let transport = null;
  let p2pRoomCode = '';
  let p2pPeers = new Map();
  let p2pIsHost = false;
  let p2pMySeat = 0;
  let p2pSpectatorCount = 0;
  let p2pReconnectTimers = new Map();
  let p2pMpSession = null;
  let p2pActiveDrawSession = null;
  let p2pDrawLookup = null;
  let p2pSyncedRound = -1;
  let p2pSyncedSeq = -1;
  let p2pPendingAction = false;
  let p2pReqSeq = 0;

  function resetRemoteSeatsToAi() {
    for (let s = 1; s < 6; s++) {
      if (seatTypes[s] === 'human' && playMode !== 'local') seatTypes[s] = 'ai';
    }
    if (gameState && playMode !== 'local') {
      for (let s = 1; s < gameState.seatTypes.length; s++) {
        gameState.seatTypes[s] = 'ai';
      }
    }
  }

  function cleanupP2P(resetMode) {
    aiControllerEpoch++;
    clearTimeout(aiTimer);
    aiTimer = null;
    if (transport) {
      try { transport.close(); } catch { /* ignore */ }
      transport = null;
    }
    p2pPeers.clear();
    p2pReconnectTimers.forEach(clearTimeout);
    p2pReconnectTimers.clear();
    p2pSpectatorCount = 0;
    p2pMpSession = null;
    p2pActiveDrawSession = null;
    p2pDrawLookup = null;
    undoDrawStack = [];
    redoDrawStack = [];
    p2pSyncedRound = -1;
    p2pSyncedSeq = -1;
    p2pPendingAction = false;
    pendingUndoFrom = null;
    if (resetMode) {
      p2pIsHost = false;
      p2pMySeat = 0;
      viewingSeat = 0;
      isSpectator = false;
      p2pRoomCode = '';
      resetRemoteSeatsToAi();
    }
  }

  const $ = id => document.getElementById(id);

  function t(key, vars) {
    const dict = messages[currentLang] || messages.en;
    let str = dict[key] || messages.en[key] || '';
    if (vars) {
      for (const [k, v] of Object.entries(vars)) str = str.replaceAll('{' + k + '}', String(v));
    }
    return str;
  }

  function formatPlainCard(id) { return PC.cardLabel(id); }

  function showToast(text) {
    const el = $('appToast');
    if (!el) return;
    el.textContent = text;
    if (typeof el.showPopover === 'function') {
      try { el.showPopover(); } catch { el.hidden = false; }
    } else {
      el.hidden = false;
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (typeof el.hidePopover === 'function') {
        try { el.hidePopover(); } catch { el.hidden = true; }
      } else {
        el.hidden = true;
      }
    }, 1900);
  }

  function resolveInitialLang() {
    const qLang = new URLSearchParams(location.search).get('lang');
    if (qLang && messages[qLang]) return qLang;
    if (qLang) {
      const m = matchLanguage(qLang);
      if (m) return m;
    }
    if (prefs.lang && messages[prefs.lang]) return prefs.lang;
    return detectLanguage(navigator.languages, navigator.language);
  }

  function applyLanguage(lang) {
    currentLang = messages[lang] ? lang : 'en';
    document.documentElement.lang = currentLang;
    document.documentElement.dir = currentLang === 'ar' ? 'rtl' : 'ltr';
    document.title = t('appTitle');

    for (const el of document.querySelectorAll('[data-text]')) {
      const k = el.dataset.text;
      if (k === 'helpSections') continue;
      if (messages.en[k]) el.textContent = t(k);
    }

    for (const k of ['helpPlay', 'helpTaiwan', 'helpWestern', 'helpUndo', 'helpEval', 'helpCrypto', 'helpLeisure']) {
      const p = document.querySelector('.help-sections [data-text="' + k + '"]');
      if (p) {
        p.replaceChildren();
        const raw = t(k);
        const parts = raw.split(/\*\*([^*]+)\*\*/g);
        parts.forEach((part, idx) => {
          if (idx % 2 === 1) {
            const strong = document.createElement('strong');
            strong.textContent = part;
            p.append(strong);
          } else if (part) {
            p.append(document.createTextNode(part));
          }
        });
      }
    }

    const verEl = $('version');
    if (verEl) verEl.textContent = RELEASE + ' by TaiOne';

    const fb = $('feedbackLink');
    if (fb) {
      fb.setAttribute('href', 'https://peterkuo.github.io/webApps/feedback/?app=ninety-nine&v=' +
        encodeURIComponent(RELEASE) + '&lang=' + encodeURIComponent(currentLang));
    }

    const lvlSel = $('levelSelect');
    if (lvlSel) {
      const curVal = String(prefs.aiLevel);
      lvlSel.replaceChildren();
      for (let i = 1; i <= 6; i++) {
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = t('aiLevel', { n: i });
        lvlSel.append(opt);
      }
      lvlSel.value = curVal;
      lvlSel.setAttribute('aria-label', t('levelLabel'));
    }

    const langSel = $('language');
    if (langSel && !langSel.options.length) populateLangSelect();
    if (langSel) {
      langSel.options[0].textContent = t('auto');
      langSel.value = prefs.lang || '';
      langSel.setAttribute('aria-label', t('language'));
    }

    if (gameState && playMode !== 'p2p') {
      gameState.seatNames = defaultSeatNames(gameState.rules.playerCount);
    }

    const offlineEl = $('offline');
    if (offlineEl) offlineEl.setAttribute('download', 'ninety-nine.html');

    const rcBtn = $('resultCloseBtn');
    if (rcBtn) rcBtn.setAttribute('aria-label', t('close'));
    const evalTag = $('evalStatusTag');
    if (evalTag) evalTag.setAttribute('title', t('evalBtn'));
    const swatchKeys = { warm: 'shellWarm', parchment: 'shellParchment', moss: 'shellMoss', stone: 'shellStone', pineDark: 'shellPineDark', walnut: 'shellWalnut' };
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      const lbl = t(swatchKeys[btn.dataset.swatch] || 'shellWarm');
      if (lbl) { btn.setAttribute('aria-label', lbl); btn.title = lbl; }
    });
    const shellGrp = $('helpShellSwatches');
    if (shellGrp) shellGrp.setAttribute('aria-label', t('shellTheme'));
    const customInp = $('helpShellColor');
    if (customInp) customInp.setAttribute('aria-label', t('shellCustom'));
    const customWrap = customInp && customInp.closest('.shell-swatch-custom');
    if (customWrap) customWrap.title = t('shellCustom');
    const resizer = $('paneResizer');
    if (resizer) resizer.setAttribute('aria-label', t('resizeSidebar'));

    renderAll();
  }

  function populateLangSelect() {
    const sel = $('language');
    if (!sel) return;
    sel.replaceChildren();
    const autoOpt = document.createElement('option');
    autoOpt.value = '';
    autoOpt.textContent = t('auto');
    sel.append(autoOpt);
    for (const [code, dict] of Object.entries(messages)) {
      const opt = document.createElement('option');
      opt.value = code;
      opt.textContent = dict.name;
      sel.append(opt);
    }
  }

  function defaultSeatNames(n) {
    if (playMode === 'local' || playMode === 'p2p') {
      return Array.from({ length: n }, (_, i) => t('seatLabel', { n: i + 1 }));
    }
    const labels = [t('southYou'), t('west'), t('north'), t('east'), t('seatLabel', { n: 5 }), t('seatLabel', { n: 6 })];
    if (n === 2) return [t('southYou'), t('north')];
    if (n === 3) return [t('southYou'), t('west'), t('east')];
    if (n === 4) return [t('southYou'), t('west'), t('north'), t('east')];
    return labels.slice(0, n);
  }

  const SHELL_PRESETS = {
    warm: { tone: 'light', bg: '#f4f1e8' },
    parchment: { tone: 'light', bg: '#ded8ca' },
    moss: { tone: 'light', bg: '#d1ddd5' },
    stone: { tone: 'light', bg: '#d7dcd9' },
    pineDark: { tone: 'dark', bg: '#17211d' },
    walnut: { tone: 'dark', bg: '#1e1b18' }
  };
  const SHELL_CUSTOM_VARS = ['--bg', '--surface', '--surface-2', '--line', '--ink', '--muted', '--accent', '--accent-ink', '--danger'];
  function parseHexColor(hex) { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim()); if (!m) return null; const v = parseInt(m[1], 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; }
  function rgbToHex(rgb) { return '#' + rgb.map(n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join(''); }
  function mixRgb(a, b, ratio) { return [a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio, a[2] + (b[2] - a[2]) * ratio]; }
  function relLum(rgb) { const f = c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); }; return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]); }
  function contrastRatio(a, b) { const l1 = relLum(a), l2 = relLum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); }
  function applyShellTheme() {
    const root = document.documentElement;
    const theme = prefs.shellTheme || 'warm';
    const customHex = parseHexColor(prefs.shellCustomColor) ? prefs.shellCustomColor : '#e6dfd3';
    for (const v of SHELL_CUSTOM_VARS) root.style.removeProperty(v);
    let metaBg = '#f4f1e8';
    if (theme === 'custom') {
      const bg = parseHexColor(customHex);
      const isDark = relLum(bg) < 0.25;
      const white = [255, 255, 255], black = [0, 0, 0];
      const surface = isDark ? mixRgb(bg, white, 0.065) : mixRgb(bg, white, relLum(bg) > 0.78 ? 0.55 : 0.28);
      const surface2 = isDark ? mixRgb(bg, white, 0.13) : mixRgb(bg, black, 0.075);
      const line = isDark ? mixRgb(bg, white, 0.26) : mixRgb(bg, black, 0.18);
      let ink = isDark ? [237, 244, 240] : [22, 24, 21];
      if (contrastRatio(ink, bg) < 7 || contrastRatio(ink, surface) < 7) ink = contrastRatio(white, bg) >= contrastRatio(black, bg) ? white : black;
      const tone = relLum(ink) > 0.5 ? 'dark' : 'light';
      let muted = mixRgb(ink, surface, 0.28);
      if (contrastRatio(muted, surface) < 4.8) muted = mixRgb(ink, surface, 0.16);
      root.dataset.shell = 'custom'; root.dataset.themeTone = tone;
      root.style.setProperty('--bg', rgbToHex(bg)); root.style.setProperty('--surface', rgbToHex(surface));
      root.style.setProperty('--surface-2', rgbToHex(surface2)); root.style.setProperty('--line', rgbToHex(line));
      root.style.setProperty('--ink', rgbToHex(ink)); root.style.setProperty('--muted', rgbToHex(muted));
      root.style.setProperty('--accent', tone === 'dark' ? '#83d4ad' : '#254a3c');
      root.style.setProperty('--accent-ink', tone === 'dark' ? '#102019' : '#f7f9f8');
      root.style.setProperty('--danger', tone === 'dark' ? '#ff8a80' : '#a8261c');
      metaBg = rgbToHex(bg);
    } else {
      const preset = SHELL_PRESETS[theme] || SHELL_PRESETS.warm;
      root.dataset.shell = SHELL_PRESETS[theme] ? theme : 'warm'; root.dataset.themeTone = preset.tone; metaBg = preset.bg;
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', metaBg);
    const activeKey = theme === 'custom' ? 'custom' : (SHELL_PRESETS[theme] ? theme : 'warm');
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      const on = btn.dataset.swatch === activeKey; btn.classList.toggle('active', on); btn.setAttribute('aria-checked', String(on));
    });
    const customWrap = $('helpShellColor')?.closest('.shell-swatch-custom');
    if (customWrap) customWrap.classList.toggle('active', activeKey === 'custom');
    const customInp = $('helpShellColor');
    if (customInp) customInp.value = customHex;
  }
  function trackerSuitColor(suit) {
    if (prefs.fourColor) return ['var(--suit-club)', 'var(--suit-diamond)', 'var(--suit-red)', 'var(--suit-black)'][suit];
    return suit === 1 || suit === 2 ? 'var(--suit-red)' : 'var(--suit-black)';
  }

  function applyAppearance() {
    document.documentElement.dataset.felt = prefs.felt || 'pine';
    const feltEl = $('feltSelect');
    if (feltEl) feltEl.value = prefs.felt || 'pine';
    const fcEl = $('fourColorToggle');
    if (fcEl) fcEl.checked = Boolean(prefs.fourColor);
    const sbEl = $('showBadgesToggle');
    if (sbEl) sbEl.checked = prefs.showBadges !== false;
    const spEl = $('helpAiSpeedSelect');
    if (spEl) spEl.value = prefs.aiSpeed || 'normal';
    applyShellTheme();
  }

  function isEvalAllowed() {
    if (isSpectator) return false;
    if (playMode === 'solo' || (gameState && gameState.puzzleId)) return true;
    if (assistPolicy === 'all') return true;
    if (assistPolicy === 'seat0' && viewingSeat === 0) return true;
    return false;
  }

  function isMultiScoreMode() { return playMode === 'local' || playMode === 'p2p'; }
  function currentTotals() { return isMultiScoreMode() ? prefs.multiScores : prefs.soloScores; }

  function addRoundScores(netScores) {
    if (roundScored || (gameState && gameState.puzzleId)) return;
    roundScored = true;
    const arr = isMultiScoreMode() ? prefs.multiScores : prefs.soloScores;
    for (let s = 0; s < netScores.length; s++) {
      const nextV = (arr[s] || 0) + (netScores[s] || 0);
      arr[s] = nextV === 0 ? 0 : nextV;
    }
    if (isMultiScoreMode()) prefs.multiRounds = (prefs.multiRounds || 0) + 1;
    else prefs.soloRounds = (prefs.soloRounds || 0) + 1;
    savePrefs();
  }

  function ruleSummaryLabel() {
    const r = gameState ? gameState.rules : rules;
    const base = r.preset === 'taiwan' ? t('presetTaiwan')
      : r.preset === 'western' ? t('presetWestern')
      : r.preset === 'taiwanCrazy' ? t('presetCrazy')
      : Core.encodeRules(r);
    const swapTag = (r.swapOnSeven && r.preset !== 'taiwanCrazy') ? ' · 7⇄' : '';
    return `${base}${swapTag} · ${r.playerCount}P · ${r.lives === 3 ? '3♥' : '1♥'}`;
  }

  window.ninetyNineCanRefresh = () => !gameState || gameState.history.length === 0 || gameState.phase === 'ended';

  function effectBadgeText(card, r) {
    const f = PC.faceOf(card);
    if (r.swapOnSeven && f === 6) return '7⇄';
    if (r.variant === 'western') {
      if (f === 0) return '+1/11';
      if (f === 3) return '↻';
      if (f === 8) return 'PASS';
      if (f === 9) return '−10';
      if (f === 10 || f === 11) return '+10';
      if (f === 12) return '→99';
      return '';
    }
    if (card === Core.SPADE_A) return '→0';
    if (f === 3) return '↻';
    if (f === 4) return 'PICK';
    if (f === 9) return '±10';
    if (f === 10) return 'PASS';
    if (f === 11) return '±20';
    if (f === 12) return '→99';
    return '';
  }

  function formatOpLabel(op, target, newTotal, r) {
    const seatName = target !== null && target !== undefined && gameState ? gameState.seatNames[target] : '';
    if (op === 'set0') return t('opSet0');
    if (op === 'set99') return t('opSet99');
    if (op === 'reverse') return t('opReverse');
    if (op === 'pass') return t('opPass');
    if (op === 'add1') return '+1 → ' + newTotal;
    if (op === 'add11') return '+11 → ' + newTotal;
    if (op === 'add10') return '+10 → ' + newTotal;
    if (op === 'sub10') return '−10 → ' + newTotal;
    if (op === 'add20') return '+20 → ' + newTotal;
    if (op === 'sub20') return '−20 → ' + newTotal;
    if (op === 'target') return t('opTarget', { name: seatName });
    if (op === 'swap') return t('opSwap', { name: seatName });
    if (op === 'bust') return t('opBust');
    void r;
    return `→ ${newTotal}`;
  }

  // ---- Start New Round / Puzzle ----
  function startNewRound(opts) {
    aiControllerEpoch++;
    clearTimeout(aiTimer);
    aiTimer = null;
    selectedCard = null;
    hintedAction = null;
    lastEval = null;
    reviewOverlayHidden = false;
    roundScored = false;
    p2pPendingAction = false;
    undoStack = [];
    redoStack = [];
    undoDrawStack = [];
    redoDrawStack = [];

    const o = opts || {};
    const roundNo = (o.resetRound || !gameState) ? 1 : (gameState.roundNo + 1);
    const n = rules.playerCount;
    const starter = (o.resetRound || !gameState) ? 0 : ((gameState.winner !== null ? gameState.winner : 0) % n);

    if (o.puzzleId) {
      gameState = Core.createPuzzleState(o.puzzleId);
      rules = gameState.rules;
      gameState.seatNames = defaultSeatNames(gameState.rules.playerCount);
      viewingSeat = gameState.turn;
      playMode = 'solo';
      curtainLocked = false;
    } else if (o.customState) {
      gameState = o.customState;
      rules = gameState.rules;
      if (!gameState.seatNames || !gameState.seatNames.length) {
        gameState.seatNames = defaultSeatNames(gameState.rules.playerCount);
      }
      viewingSeat = gameState.alive[gameState.turn] ? gameState.turn : 0;
      curtainLocked = false;
    } else {
      let hands = null, drawPile = null;
      if (playMode === 'p2p' && p2pIsHost && MP) {
        const pids = Array.from({ length: n }, (_, i) => 'S' + i);
        p2pMpSession = MP.runFullProtocol(pids, { deckSize: 52, handSize: rules.handSize });
        const dealt = p2pMpSession.dealHands();
        hands = pids.map(id => dealt[id]);
        p2pActiveDrawSession = p2pMpSession;
        p2pDrawLookup = null;
        // Keep draw slots sealed until each turn invokes flipNextPublicCard()
        drawPile = p2pMpSession.plan.publicStock.map((_, idx) => -(idx + 1));
      }

      gameState = Core.createGameState({
        rules,
        hands,
        drawPile,
        discardPile: [],
        roundNo,
        turn: starter,
        seatTypes: seatTypes.slice(0, n),
        aiLevels: aiLevels.slice(0, n),
        seatNames: defaultSeatNames(n),
        assistPolicy,
        cryptoProofVerified: null,
        initialMatchScores: currentTotals().slice(0, n)
      });
      viewingSeat = playMode === 'local'
        ? (gameState.seatTypes[gameState.turn] === 'human' ? gameState.turn : Math.max(0, gameState.seatTypes.indexOf('human')))
        : (playMode === 'p2p' ? p2pMySeat : 0);
      curtainLocked = playMode === 'local' && gameState.seatTypes[gameState.turn] === 'human';
    }

    if (playMode === 'p2p' && p2pIsHost) {
      broadcastP2PDeal();
    }

    renderAll();
    if (prefs.evalOn && isEvalAllowed() && isMyActiveTurn()) refreshEval();
    scheduleAIIfNeeded();
  }

  function isMyActiveTurn() {
    if (!gameState || gameState.phase !== 'playing' || isSpectator) return false;
    if (playMode === 'local') {
      return !curtainLocked && gameState.seatTypes[gameState.turn] === 'human';
    }
    return gameState.turn === viewingSeat && gameState.seatTypes[viewingSeat] === 'human';
  }

  let aiPendingRun = null;
  const AI_SPEED_MS = {
    slow:   1400,
    normal: 900,
    fast:   450
  };
  function currentAiDelay() {
    return AI_SPEED_MS[prefs.aiSpeed] || AI_SPEED_MS.normal;
  }
  function setAiWaitingFlag(waiting) {
    const felt = document.querySelector('.table-felt');
    if (!felt) return;
    if (waiting) felt.dataset.aiWaiting = '1';
    else delete felt.dataset.aiWaiting;
  }
  function flushPendingPacing() {
    if (aiTimer && aiPendingRun) {
      const fn = aiPendingRun;
      clearTimeout(aiTimer);
      aiTimer = null;
      aiPendingRun = null;
      setAiWaitingFlag(false);
      fn();
      return true;
    }
    return false;
  }

  function scheduleAIIfNeeded() {
    clearTimeout(aiTimer);
    aiTimer = null;
    aiPendingRun = null;
    setAiWaitingFlag(false);
    if (!gameState || gameState.phase !== 'playing') return;
    if (playMode === 'p2p' && !p2pIsHost) return;
    const seat = gameState.turn;
    if (gameState.seatTypes[seat] !== 'ai') return;
    const epoch = aiControllerEpoch;
    const roundNo = gameState.roundNo;
    const runMove = () => {
      aiTimer = null;
      aiPendingRun = null;
      setAiWaitingFlag(false);
      if (epoch !== aiControllerEpoch) return;
      if (!gameState || gameState.phase !== 'playing' || gameState.roundNo !== roundNo || gameState.turn !== seat) return;
      if (gameState.seatTypes[seat] !== 'ai') return;
      if (Core.isBusted(gameState, seat)) {
        commitAction(seat, { type: 'bust' }, { fromAI: true });
        return;
      }
      const vis = Core.makeVisibleState(gameState, seat);
      const lvl = gameState.aiLevels[seat] || prefs.aiLevel || 3;
      const act = AI.chooseAction(vis, lvl, {
        rollouts: lvl === 6 ? 24 : (lvl === 5 ? 12 : 0),
        budgetMs: lvl === 6 ? 220 : 120
      });
      commitAction(seat, act, { fromAI: true });
    };
    aiPendingRun = runMove;
    setAiWaitingFlag(true);
    aiTimer = setTimeout(runMove, currentAiDelay());
  }

  function captureP2PDrawSnap() {
    if (!p2pActiveDrawSession) return null;
    return {
      session: p2pActiveDrawSession,
      stockCursor: p2pActiveDrawSession.plan ? p2pActiveDrawSession.plan.stockCursor : 0,
      lookup: p2pDrawLookup ? p2pDrawLookup.slice() : null
    };
  }

  function restoreP2PDrawSnap(snap) {
    if (!snap) return;
    p2pActiveDrawSession = snap.session;
    if (p2pActiveDrawSession && p2pActiveDrawSession.plan) {
      p2pActiveDrawSession.plan.stockCursor = snap.stockCursor;
    }
    p2pDrawLookup = snap.lookup ? snap.lookup.slice() : null;
  }

  // Host draws next sealed card via Mental Poker Mode B (reshuffling public discards with a fresh SRA round when exhausted)
  function hostDecryptNextDraw(discardPileAfterPlay) {
    if (!p2pActiveDrawSession) return { card: -1, reshuffledIds: null };
    let fl = p2pActiveDrawSession.flipNextPublicCard();
    let reshuffledIds = null;
    if (!fl && discardPileAfterPlay.length > 1) {
      const recyclable = discardPileAfterPlay.slice(0, -1);
      const pids = Array.from({ length: gameState.rules.playerCount }, (_, i) => 'S' + i);
      p2pActiveDrawSession = MP.runFullProtocol(pids, { deckSize: recyclable.length, handSize: 0 });
      p2pDrawLookup = recyclable;
      fl = p2pActiveDrawSession.flipNextPublicCard();
      if (fl) {
        fl = { slot: fl.slot, card: recyclable[fl.card], tokens: fl.tokens };
        reshuffledIds = recyclable;
      }
    } else if (fl && p2pDrawLookup) {
      fl = { slot: fl.slot, card: p2pDrawLookup[fl.card], tokens: fl.tokens };
    }
    if (fl) {
      return { card: fl.card, reshuffledIds };
    }
    return { card: -1, reshuffledIds: null };
  }

  function commitAction(seat, action, meta) {
    if (!gameState || gameState.phase !== 'playing') return false;
    if (playMode === 'p2p' && !p2pIsHost && !(meta && meta.fromNet)) {
      if (p2pPendingAction) return false;
      p2pPendingAction = true;
      const reqId = `c_${p2pMySeat}_${gameState.roundNo}_${++p2pReqSeq}`;
      transport.sendTo(transport.hostPeerId, {
        type: 'action',
        seat,
        action: Object.assign({}, action, { reqId, controllerEpoch: gameState.controllerEpoch || 0 })
      });
      selectedCard = null;
      renderAll();
      return true;
    }

    const isBustAct = action && (action.type === 'bust' || action.op === 'bust');
    // Pre-validate legality before touching Mental Poker draw session or mutating state
    const dryRes = isBustAct
      ? Core.applyBust(gameState, seat, action)
      : Core.applyAction(gameState, seat, action);
    if (!dryRes.ok) {
      showToast(t('errInvalidAction'));
      return false;
    }
    if (dryRes.duplicate || dryRes.stale || dryRes.staleEpoch) {
      return true;
    }

    const prevSnapshot = Core.cloneState(gameState);
    const prevDrawSnap = captureP2PDrawSnap();
    let workingState = gameState;
    let forcedDraw = undefined;
    let didReshuffle = false;

    if (playMode === 'p2p' && p2pIsHost && p2pMpSession && !isBustAct) {
      const predictedDiscard = gameState.discardPile.concat([action.card]);
      const dRes = hostDecryptNextDraw(predictedDiscard);
      if (dRes.card >= 0) {
        forcedDraw = dRes.card;
        if (dRes.reshuffledIds) {
          workingState = Core.cloneState(gameState);
          workingState.drawPile = dRes.reshuffledIds.map((_, idx) => -(idx + 1));
          workingState.discardPile = [];
          workingState.reshuffleCount++;
          didReshuffle = true;
        }
      }
    }

    const res = isBustAct
      ? Core.applyBust(workingState, seat, action)
      : Core.applyAction(workingState, seat, action, { forcedDraw });

    if (!res.ok) {
      restoreP2PDrawSnap(prevDrawSnap);
      showToast(t('errInvalidAction'));
      return false;
    }
    if (didReshuffle && res.state.history.length > 0) {
      res.state.history[res.state.history.length - 1].reshuffled = true;
    }
    undoStack.push(prevSnapshot);
    redoStack = [];
    undoDrawStack.push(prevDrawSnap);
    redoDrawStack = [];
    gameState = res.state;
    selectedCard = null;
    hintedAction = null;
    lastEval = null;

    const lastHist = gameState.history[gameState.history.length - 1];
    if (lastHist) {
      if (lastHist.op === 'bust') {
        showToast(lastHist.eliminated
          ? t('toastEliminated', { name: gameState.seatNames[lastHist.seat] })
          : t('toastLoseLife', { name: gameState.seatNames[lastHist.seat], l: lastHist.livesLeft }));
      } else if (lastHist.reshuffled) {
        showToast(t('toastReshuffled'));
      } else if (lastHist.op === 'set99') {
        showToast(t('toastSet99', { name: gameState.seatNames[lastHist.seat] }));
      } else if (lastHist.op === 'set0') {
        showToast(t('toastSet0', { name: gameState.seatNames[lastHist.seat] }));
      } else if (lastHist.op === 'swap') {
        showToast(t('toastSwapped', { name: gameState.seatNames[lastHist.seat], target: gameState.seatNames[lastHist.target] }));
      }
    }

    if (gameState.phase === 'ended') {
      if (playMode === 'p2p' && p2pMpSession) {
        const proof = p2pMpSession.buildProofBundle();
        const ver = MP.verifyProofBundle(proof);
        gameState.cryptoProofVerified = ver.ok;
        if (p2pIsHost) transport.broadcast({ type: 'proof', proof, verified: ver.ok });
      }
      addRoundScores(gameState.netScores);
      reviewOverlayHidden = false;
    }

    if (playMode === 'p2p' && p2pIsHost) {
      broadcastP2PState();
    }

    if (playMode === 'local' && gameState.phase === 'playing') {
      const nextSeat = gameState.turn;
      if (nextSeat !== seat && gameState.seatTypes[nextSeat] === 'human') {
        viewingSeat = nextSeat;
        curtainLocked = true;
      }
    }

    renderAll();
    if (prefs.evalOn && isEvalAllowed() && isMyActiveTurn()) refreshEval();
    scheduleAIIfNeeded();
    return true;
  }

  // ---- Undo / Forward Iron Law ----
  function handleUndo() {
    if (!undoStack.length) {
      showToast(t('nothingToUndo'));
      return;
    }
    if (playMode === 'p2p') {
      const humanCount = gameState.seatTypes.filter(x => x === 'human').length;
      if (humanCount <= 1) {
        applyUndoStep();
        if (p2pIsHost) broadcastP2PState();
      } else {
        const msg = { type: 'undo_req', fromSeat: viewingSeat, name: gameState.seatNames[viewingSeat] };
        if (p2pIsHost) transport.broadcast(msg, 'player');
        else transport.sendTo(transport.hostPeerId, msg);
        showToast(t('undoRequestTitle') + '…');
      }
      return;
    }
    if (playMode === 'local') {
      const humanCount = gameState.seatTypes.filter(x => x === 'human').length;
      if (humanCount >= 2) {
        pendingUndoFrom = 'local';
        $('undoReqDesc').textContent = t('undoRequestDesc', { name: gameState.seatNames[viewingSeat] });
        $('undoReqDialog').showModal();
        return;
      }
    }
    // Solo vs AI: ALWAYS granted freely (pop back to player's own turn!)
    aiControllerEpoch++;
    clearTimeout(aiTimer);
    aiTimer = null;
    const prevSeq = gameState.seq || 0;
    const prevEpoch = gameState.controllerEpoch || 0;
    const prevSeen = Array.isArray(gameState.seenReqIds) ? gameState.seenReqIds.slice() : [];
    let popped = undoStack.pop();
    redoStack.push(Core.cloneState(gameState));
    while (undoStack.length && popped.seatTypes[popped.turn] === 'ai') {
      redoStack.push(popped);
      popped = undoStack.pop();
    }
    popped.seq = prevSeq + 1;
    popped.controllerEpoch = prevEpoch + 1;
    popped.seenReqIds = prevSeen;
    gameState = popped;
    selectedCard = null;
    hintedAction = null;
    lastEval = null;
    reviewOverlayHidden = true;
    renderAll();
    if (prefs.evalOn && isEvalAllowed() && isMyActiveTurn()) refreshEval();
  }

  function applyUndoStep() {
    if (!undoStack.length) return;
    aiControllerEpoch++;
    clearTimeout(aiTimer);
    aiTimer = null;
    const prevSeq = gameState.seq || 0;
    const prevEpoch = gameState.controllerEpoch || 0;
    const prevSeen = Array.isArray(gameState.seenReqIds) ? gameState.seenReqIds.slice() : [];
    redoStack.push(Core.cloneState(gameState));
    redoDrawStack.push(captureP2PDrawSnap());
    const popped = undoStack.pop();
    restoreP2PDrawSnap(undoDrawStack.pop());
    popped.seq = prevSeq + 1;
    popped.controllerEpoch = prevEpoch + 1;
    popped.seenReqIds = prevSeen;
    gameState = popped;
    selectedCard = null;
    hintedAction = null;
    lastEval = null;
    reviewOverlayHidden = true;
    renderAll();
  }

  function handleRedo() {
    if (!redoStack.length) return;
    aiControllerEpoch++;
    clearTimeout(aiTimer);
    aiTimer = null;
    const prevSeq = gameState.seq || 0;
    const prevEpoch = gameState.controllerEpoch || 0;
    const prevSeen = Array.isArray(gameState.seenReqIds) ? gameState.seenReqIds.slice() : [];
    undoStack.push(Core.cloneState(gameState));
    undoDrawStack.push(captureP2PDrawSnap());
    const popped = redoStack.pop();
    restoreP2PDrawSnap(redoDrawStack.pop());
    popped.seq = prevSeq + 1;
    popped.controllerEpoch = prevEpoch + 1;
    popped.seenReqIds = prevSeen;
    gameState = popped;
    selectedCard = null;
    hintedAction = null;
    lastEval = null;
    if (gameState.phase === 'ended') reviewOverlayHidden = false;
    renderAll();
    // Resume only at the live end of solo history. Earlier positions stay paused.
    if (playMode === 'solo' && !redoStack.length && !gameState.puzzleId) scheduleAIIfNeeded();
  }

  // ---- Evaluation ("◎ Eval") ----
  function refreshEval() {
    if (!gameState || !isEvalAllowed() || curtainLocked || gameState.phase !== 'playing') {
      lastEval = null;
      renderEval();
      return;
    }
    const vis = Core.makeVisibleState(gameState, viewingSeat);
    const n = gameState.rules.playerCount;
    const oppLevels = [];
    for (let s = 0; s < n; s++) {
      if (s !== viewingSeat && gameState.alive[s]) oppLevels.push(gameState.aiLevels[s] || prefs.aiLevel || 3);
    }
    const avgOpp = Math.round(oppLevels.reduce((a, b) => a + b, 0) / Math.max(1, oppLevels.length));
    lastEval = AI.evaluatePosition(vis, { opponentLevel: avgOpp, rollouts: 14, budgetMs: 160 });
    renderEval();
  }

  function handleHint() {
    if (!gameState || !isMyActiveTurn()) return;
    if (Core.isBusted(gameState, viewingSeat)) {
      showToast(t('bustedPrompt'));
      return;
    }
    const vis = Core.makeVisibleState(gameState, viewingSeat);
    const ev = AI.evaluatePosition(vis, { opponentLevel: prefs.aiLevel, rollouts: 12, budgetMs: 130 });
    if (ev.bestAction) {
      hintedAction = ev.bestAction;
      selectedCard = ev.bestAction.card;
      const lbl = formatPlainCard(ev.bestAction.card) + ' ' +
        formatOpLabel(ev.bestAction.op, ev.bestAction.target, ev.bestAction.newTotal, gameState.rules);
      showToast('◎ ' + lbl);
      renderAll();
    }
  }

  function toggleEval() {
    if (!isEvalAllowed()) {
      showToast(t('evalLocked'));
      return;
    }
    prefs.evalOn = !prefs.evalOn;
    savePrefs();
    if (prefs.evalOn) {
      // Auto-switch right pane (desktop) or mobile tab so user sees evaluation immediately!
      if (window.innerWidth < 960) setActiveTab('eval');
      else setSideTab('eval');
      if (isMyActiveTurn()) refreshEval();
      else renderEval();
    } else {
      lastEval = null;
      renderAll();
    }
  }

  // ---- Rendering ----
  function renderAll() {
    if (!gameState) return;
    renderHeader();
    renderSeats();
    renderCenter();
    renderPuzzleBanner();
    renderActionChoiceBar();
    renderHand();
    renderScoreboard();
    renderTracker();
    renderLog();
    renderEval();
    renderResultOverlay();
    renderCurtain();
    renderToolbarState();
  }

  function renderHeader() {
    const badge = $('modeBadge');
    if (badge) {
      if (isSpectator) badge.textContent = t('modeSpectate');
      else if (gameState.puzzleId) badge.textContent = t('modePuzzle');
      else if (playMode === 'local') badge.textContent = t('modeLocal');
      else if (playMode === 'p2p') badge.textContent = t('modeP2P') + (p2pRoomCode ? ' · ' + p2pRoomCode : '');
      else badge.textContent = t('modeSolo');
    }
    $('ruleTag').textContent = ruleSummaryLabel();
    const cb = $('cryptoBadge');
    if (cb) {
      if (playMode === 'p2p') {
        cb.hidden = false;
        cb.textContent = gameState.cryptoProofVerified === false ? t('cryptoFailed') : t('cryptoVerified');
      } else {
        cb.hidden = true;
      }
    }
    const hb = $('hostAiBadge');
    if (hb) {
      hb.hidden = !(playMode === 'p2p' && gameState.seatTypes.includes('ai'));
      hb.textContent = t('hostAiNotice');
    }
    const srChip = $('showResultChip');
    if (srChip) srChip.hidden = !(gameState.phase === 'ended' && reviewOverlayHidden);
    $('levelSelect').value = String(prefs.aiLevel);
  }

  function renderLivesText(count, maxLives) {
    if (maxLives <= 1) return count > 0 ? '♥' : '✕';
    let s = '';
    for (let i = 0; i < maxLives; i++) s += i < count ? '♥' : '♡';
    return s;
  }

  function renderSeats() {
    const n = gameState.rules.playerCount;
    const felt = $('tableFelt');
    felt.className = `table-felt p-count-${n}`;
    const oppEl = $('oppSeats');
    const selfEl = $('seatSelf');
    oppEl.replaceChildren();
    selfEl.replaceChildren();
    selfEl.classList.remove('active-turn');

    const seatAt = rel => isSpectator ? rel : (viewingSeat + rel) % n;
    const selfSeat = seatAt(0);
    const myTurn = isMyActiveTurn();
    const needTarget = myTurn && selectedCard !== null &&
      Core.getCardOptions(selectedCard, gameState.total, viewingSeat, gameState.alive, gameState.rules)
        .some(o => o.op === 'target' || o.op === 'swap');

    for (let rel = 1; rel < n; rel++) {
      const s = seatAt(rel);
      const chip = document.createElement('div');
      chip.className = 'seat-chip';
      if (!gameState.alive[s]) chip.classList.add('eliminated');
      else if (gameState.phase === 'playing' && gameState.turn === s) chip.classList.add('active-turn');
      if (needTarget && gameState.alive[s]) chip.classList.add('targetable');

      const nm = document.createElement('span');
      nm.className = 'seat-name';
      nm.textContent = gameState.seatNames[s];
      const role = document.createElement('span');
      role.className = 'seat-role';
      role.textContent = gameState.seatTypes[s] === 'ai'
        ? (t('ai') + ' ' + gameState.aiLevels[s])
        : t('human');
      const cnt = document.createElement('span');
      cnt.className = 'seat-count';
      cnt.textContent = String(gameState.hands[s].length);
      const lv = document.createElement('span');
      lv.className = 'seat-lives';
      lv.textContent = renderLivesText(gameState.lives[s], gameState.rules.lives);
      chip.append(nm, role, cnt, lv);
      if (!gameState.alive[s]) {
        const out = document.createElement('span');
        out.className = 'seat-out-tag';
        out.textContent = t('outBadge');
        chip.append(out);
      }
      if (needTarget && gameState.alive[s]) {
        chip.onclick = () => {
          if (!isMyActiveTurn()) return;
          const opts = Core.getCardOptions(selectedCard, gameState.total, viewingSeat, gameState.alive, gameState.rules);
          const hit = opts.find(o => o.target === s);
          if (hit) commitAction(viewingSeat, hit);
        };
      }
      oppEl.append(chip);
    }

    selfEl.classList.toggle('active-turn', gameState.phase === 'playing' && gameState.turn === selfSeat);
    const selfChip = document.createElement('div');
    selfChip.className = 'self-chip';
    const snm = document.createElement('strong');
    snm.textContent = gameState.seatNames[selfSeat];
    const scnt = document.createElement('span');
    scnt.className = 'seat-count';
    scnt.textContent = String(gameState.hands[selfSeat].length);
    const slv = document.createElement('span');
    slv.className = 'seat-lives';
    slv.textContent = renderLivesText(gameState.lives[selfSeat], gameState.rules.lives);
    selfChip.append(snm, scnt, slv);
    if (!gameState.alive[selfSeat]) {
      const out = document.createElement('span');
      out.className = 'seat-out-tag';
      out.textContent = t('outBadge');
      selfChip.append(out);
    }
    const preview = document.createElement('span');
    preview.id = 'comboPreview';
    preview.className = 'combo-preview';
    preview.setAttribute('aria-live', 'polite');
    selfEl.append(selfChip, preview);
  }

  function renderCenter() {
    const val = gameState.total;
    $('totalValue').textContent = String(val);
    const wrap = $('dialWrap');
    const zone = val >= 99 ? 'max' : val >= 90 ? 'danger' : val >= 70 ? 'warm' : 'safe';
    wrap.dataset.zone = zone;
    const prog = $('dialProgress');
    if (prog) {
      const frac = Math.max(0, Math.min(1, val / 99));
      prog.setAttribute('stroke-dashoffset', (DIAL_CIRC * (1 - frac)).toFixed(2));
    }

    const dirEl = $('dirBadge');
    const isCCW = gameState.direction === -1;
    dirEl.classList.toggle('ccw', isCCW);
    dirEl.textContent = isCCW ? t('dirCCW') : t('dirCW');

    $('drawCount').textContent = String(gameState.drawCount ?? gameState.drawPile.length);
    const rb = $('reshuffleBadge');
    if (rb) {
      if (gameState.reshuffleCount > 0) {
        rb.hidden = false;
        rb.textContent = t('reshuffleTag', { n: gameState.reshuffleCount });
      } else {
        rb.hidden = true;
      }
    }

    const lastSlot = $('lastPlayedSlot');
    lastSlot.replaceChildren();
    if (gameState.discardPile.length > 0) {
      const topCard = gameState.discardPile[gameState.discardPile.length - 1];
      lastSlot.innerHTML = PC.renderCardSVG(topCard, { fourColor: prefs.fourColor });
    } else {
      const em = document.createElement('span');
      em.className = 'empty-card-slot';
      em.textContent = '—';
      lastSlot.append(em);
    }

    const banner = $('turnBanner');
    const myTurn = isMyActiveTurn();
    if (gameState.phase === 'ended') {
      banner.textContent = t('winnerText', { name: gameState.seatNames[gameState.winner], r: gameState.roundNo });
    } else if (myTurn && Core.isBusted(gameState, viewingSeat)) {
      banner.textContent = t('bustedPrompt');
    } else if (myTurn) {
      banner.textContent = t('yourTurn');
    } else {
      banner.textContent = t('seatTurn', { name: gameState.seatNames[gameState.turn] });
    }

    const recentBox = $('recentSeatPlays');
    if (recentBox) {
      recentBox.replaceChildren();
      const lastBySeat = new Map();
      let latestSeat = -1;
      if (Array.isArray(gameState.history) && gameState.history.length) {
        const start = Math.max(0, gameState.history.length - gameState.playerCount * 2);
        for (let i = start; i < gameState.history.length; i++) {
          const h = gameState.history[i];
          if (!h || h.seat == null) continue;
          lastBySeat.set(h.seat, h);
          latestSeat = h.seat;
        }
      }
      if (lastBySeat.size > 0) {
        for (let s = 0; s < gameState.playerCount; s++) {
          const h = lastBySeat.get(s);
          if (!h) continue;
          const cell = document.createElement('div');
          cell.className = 'rsp-item ' + (s === latestSeat ? 'is-latest' : 'is-older');
          const lbl = document.createElement('span');
          lbl.className = 'rsp-name';
          lbl.textContent = gameState.seatNames[s] || '';
          cell.append(lbl);
          if (Number.isInteger(h.card) && h.card >= 0) {
            const cw = document.createElement('span');
            cw.className = 'rsp-card';
            cw.innerHTML = PC.renderCardSVG(h.card, { fourColor: prefs.fourColor });
            cell.append(cw);
            if (h.op) {
              const tg = document.createElement('span');
              tg.className = 'rsp-tag';
              tg.textContent = formatOpLabel(h.op, h.target, h.totalAfter);
              cell.append(tg);
            }
          } else {
            const tg = document.createElement('span');
            tg.className = 'rsp-tag';
            tg.textContent = '×';
            cell.append(tg);
          }
          recentBox.append(cell);
        }
      }
    }

    const meb = $('mobileEvalBar');
    if (meb) {
      if (prefs.evalOn && isEvalAllowed() && lastEval && myTurn && lastEval.bestAction) {
        const pct = Math.round(lastEval.survivalProb * 100);
        const ba = lastEval.bestAction;
        meb.hidden = false;
        meb.textContent = `◎ ${pct}% · ${formatPlainCard(ba.card)} ${formatOpLabel(ba.op, ba.target, ba.newTotal, gameState.rules)}`;
      } else {
        meb.hidden = true;
      }
    }
  }

  function renderPuzzleBanner() {
    const pb = $('puzzleBanner');
    if (!gameState.puzzleId) { pb.hidden = true; return; }
    const pz = Core.PUZZLES.find(p => p.id === gameState.puzzleId);
    if (!pz) { pb.hidden = true; return; }
    pb.hidden = false;
    $('puzzleTitle').textContent = t(pz.titleKey) + ' — ' + t(pz.goalKey);
  }

  function renderActionChoiceBar() {
    const bar = $('actionChoiceBar');
    bar.replaceChildren();
    const myTurn = isMyActiveTurn();
    if (!myTurn || selectedCard === null || Core.isBusted(gameState, viewingSeat)) {
      bar.hidden = true;
      return;
    }
    const opts = Core.getCardOptions(selectedCard, gameState.total, viewingSeat, gameState.alive, gameState.rules);
    const face = PC.faceOf(selectedCard);
    const isDualCard = (gameState.rules.variant === 'taiwan' && (face === 9 || face === 11)) ||
      (gameState.rules.variant === 'western' && face === 0);
    if (opts.length <= 1 && !isDualCard) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    const prompt = document.createElement('span');
    prompt.className = 'choice-prompt';
    prompt.textContent = `${formatPlainCard(selectedCard)}:`;
    bar.append(prompt);

    const bestTarget = lastEval?.bestTargetSuggestions?.[selectedCard];
    // For dual-choice cards (10, Q, Western A), also display disabled out-of-range side so learners see why!
    if (isDualCard && opts.length === 1) {
      const only = opts[0];
      if (face === 9 && only.op === 'sub10') {
        const dis = document.createElement('button');
        dis.type = 'button'; dis.className = 'choice-btn'; dis.disabled = true;
        dis.textContent = '+10 → ' + (gameState.total + 10);
        bar.append(dis);
      } else if (face === 11 && only.op === 'sub20') {
        const dis = document.createElement('button');
        dis.type = 'button'; dis.className = 'choice-btn'; dis.disabled = true;
        dis.textContent = '+20 → ' + (gameState.total + 20);
        bar.append(dis);
      } else if (face === 0 && only.op === 'add1') {
        const dis = document.createElement('button');
        dis.type = 'button'; dis.className = 'choice-btn'; dis.disabled = true;
        dis.textContent = '+11 → ' + (gameState.total + 11);
        bar.append(dis);
      }
    }
    for (const opt of opts) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'choice-btn';
      btn.textContent = formatOpLabel(opt.op, opt.target, opt.newTotal, gameState.rules);
      if (prefs.evalOn && lastEval?.bestAction &&
          lastEval.bestAction.card === opt.card &&
          lastEval.bestAction.op === opt.op &&
          lastEval.bestAction.target === opt.target) {
        btn.classList.add('recommended');
      } else if (prefs.evalOn && (opt.op === 'target' || opt.op === 'swap') && bestTarget === opt.target) {
        btn.classList.add('recommended');
      }
      if (opt.op === 'target' && opt.target === viewingSeat && gameState.total >= 95) {
        btn.classList.add('danger-opt');
      }
      btn.onclick = () => {
        if (!isMyActiveTurn()) return;
        commitAction(viewingSeat, opt);
      };
      bar.append(btn);
    }
  }

  function renderHand() {
    const handEl = $('playerHand');
    handEl.replaceChildren();
    const myTurn = isMyActiveTurn();
    const busted = myTurn && Core.isBusted(gameState, viewingSeat);
    const rawHand = gameState.hands[viewingSeat] || [];
    const sorted = Core.sortCards(rawHand, prefs.sortMode);

    if (curtainLocked || isSpectator) {
      for (let i = 0; i < Math.min(sorted.length, 5); i++) {
        const div = document.createElement('div');
        div.className = 'card-btn';
        div.innerHTML = PC.renderCardSVG(0, { faceDown: true });
        handEl.append(div);
      }
    } else {
      for (const id of sorted) {
        const opts = Core.getCardOptions(id, gameState.total, viewingSeat, gameState.alive, gameState.rules);
        const legal = opts.length > 0;
        const isSel = selectedCard === id;
        const isHint = prefs.evalOn && hintedAction && hintedAction.card === id;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'card-btn';
        if (isSel) btn.classList.add('selected');
        if (myTurn && !legal) btn.classList.add('illegal');
        if (prefs.showBadges !== false && Core.isKeyCard(id, gameState.rules)) btn.classList.add('key-glow');
        if (isHint) btn.classList.add('hinted');
        btn.dataset.cardId = String(id);
        btn.setAttribute('aria-pressed', isSel ? 'true' : 'false');
        btn.setAttribute('aria-label', formatPlainCard(id));
        btn.disabled = myTurn && !legal;
        btn.innerHTML = PC.renderCardSVG(id, {
          fourColor: prefs.fourColor,
          selected: isSel,
          hinted: isHint
        });
        const eff = prefs.showBadges !== false ? effectBadgeText(id, gameState.rules) : '';
        if (eff) {
          const pip = document.createElement('span');
          const f = PC.faceOf(id);
          pip.className = 'eff-pip' + (f === 12 ? ' kill' : (id === Core.SPADE_A || f === 10 || (gameState.rules.variant === 'western' && f === 8)) ? ' save' : ' ctrl');
          pip.textContent = eff;
          btn.append(pip);
        }
        btn.onclick = () => {
          if (!myTurn) {
            showToast(t('waitYourTurn'));
            return;
          }
          if (!legal) {
            showToast(t('cardExceeds99'));
            return;
          }
          selectedCard = selectedCard === id ? null : id;
          renderSeats();
          renderActionChoiceBar();
          renderHand();
        };
        btn.ondblclick = () => {
          if (!myTurn || !legal) return;
          if (opts.length === 1) commitAction(viewingSeat, opts[0]);
        };
        handEl.append(btn);
      }
    }

    const primaryBtn = $('primaryActionBtn');
    const preview = $('comboPreview');
    primaryBtn.classList.remove('bust-danger');
    if (busted) {
      primaryBtn.textContent = t('bustResetBtn');
      primaryBtn.disabled = false;
      primaryBtn.classList.add('bust-danger');
      if (preview) preview.textContent = t('bustedPrompt');
    } else if (myTurn && selectedCard !== null) {
      const opts = Core.getCardOptions(selectedCard, gameState.total, viewingSeat, gameState.alive, gameState.rules);
      if (opts.length === 1) {
        primaryBtn.textContent = t('playBtn') + ' ' + formatPlainCard(selectedCard);
        primaryBtn.disabled = false;
        if (preview) preview.textContent = formatOpLabel(opts[0].op, opts[0].target, opts[0].newTotal, gameState.rules);
      } else if (opts.length > 1) {
        primaryBtn.textContent = t('chooseOptionBtn');
        primaryBtn.disabled = true;
        if (preview) preview.textContent = t('chooseOptionHint', { c: formatPlainCard(selectedCard) });
      } else {
        primaryBtn.textContent = t('playBtn');
        primaryBtn.disabled = true;
        if (preview) preview.textContent = '';
      }
    } else {
      primaryBtn.textContent = t('playBtn');
      primaryBtn.disabled = true;
      if (preview) preview.textContent = '';
    }

    $('hintBtn').disabled = !myTurn;
    $('sortBtn').textContent = prefs.sortMode === 'suit' ? t('sortSuit') : t('sortRank');
  }

  function renderScoreboard() {
    const grid = $('scoreboardGrid');
    const n = gameState.rules.playerCount;
    grid.className = 'scoreboard-grid n' + n;
    grid.replaceChildren();
    const totals = currentTotals();
    for (let s = 0; s < n; s++) {
      const cell = document.createElement('div');
      cell.className = 'sb-cell';
      const nm = document.createElement('span');
      nm.className = 'sb-name';
      nm.textContent = gameState.seatNames[s];
      nm.title = gameState.seatNames[s];
      const val = document.createElement('span');
      const v = totals[s] || 0;
      val.className = 'sb-val ' + (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
      val.dir = 'ltr';
      val.textContent = (v > 0 ? '+' : '') + v;
      cell.append(nm, val);
      grid.append(cell);
    }
    $('scoreScopeNote').textContent = isMultiScoreMode() ? t('scoreMulti') : t('scoreSolo');
  }

  // Card Tracker Assistant: 52-card 4×13 matrix highlighting remaining key action/survival cards
  function renderTracker() {
    const matrixEl = $('deckMatrix');
    const sumEl = $('trackerSummary');
    const remainBar = $('actionRemainBar');
    const listEl = $('playerPlayedList');
    const mineLegendWrap = $('trackerLegendMineWrap');
    if (!matrixEl || !listEl || !gameState) return;

    const playedSet = new Set(gameState.discardPile);
    const showMine = !isSpectator && !curtainLocked && gameState.hands[viewingSeat];
    const mySet = new Set(showMine ? gameState.hands[viewingSeat] : []);
    if (mineLegendWrap) mineLegendWrap.hidden = !showMine;

    const playedCount = playedSet.size;
    const myCount = mySet.size;
    const unseenCount = Math.max(0, 52 - playedCount - myCount);
    let unseenKeys = 0;
    for (let c = 0; c < 52; c++) {
      if (!playedSet.has(c) && !mySet.has(c) && Core.isKeyCard(c, gameState.rules)) unseenKeys++;
    }
    if (sumEl) {
      sumEl.textContent = t('trackerStats', { u: unseenCount, k: unseenKeys, p: playedCount });
    }

    // Remaining key action/survival cards bar
    if (remainBar) {
      remainBar.replaceChildren();
      const keyRanks = gameState.rules.variant === 'western'
        ? [{ label: 'K', f: 12 }, { label: '10', f: 9 }, { label: '9', f: 8 }, { label: '4', f: 3 }]
        : [{ label: '♠A', id: Core.SPADE_A }, { label: 'K', f: 12 }, { label: 'Q', f: 11 }, { label: 'J', f: 10 }, { label: '10', f: 9 }, { label: '5', f: 4 }, { label: '4', f: 3 }];
      if (gameState.rules.swapOnSeven) keyRanks.push({ label: '7⇄', f: 6 });

      for (const spec of keyRanks) {
        let cnt = 0;
        if (spec.id !== undefined) {
          if (!playedSet.has(spec.id) && !mySet.has(spec.id)) cnt = 1;
        } else {
          for (let s = 0; s < 4; s++) {
            const cid = PC.makeCard(s, spec.f);
            if (!playedSet.has(cid) && !mySet.has(cid)) cnt++;
          }
        }
        const pill = document.createElement('span');
        pill.className = 'key-pill' + (cnt === 0 ? ' zero' : cnt >= 2 || (spec.id !== undefined && cnt === 1) ? ' hot' : '');
        pill.dir = 'ltr';
        pill.textContent = `${spec.label}×${cnt}`;
        remainBar.append(pill);
      }
    }

    const faceOrder = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    const suitOrder = [3, 2, 1, 0]; // ♠ ♥ ♦ ♣
    matrixEl.replaceChildren();

    const corner = document.createElement('div');
    corner.className = 'dm-head';
    matrixEl.append(corner);
    for (const f of faceOrder) {
      const hd = document.createElement('div');
      const isKeyRank = (f === 3 || f === 9 || f === 12 || (gameState.rules.swapOnSeven && f === 6) ||
        (gameState.rules.variant === 'western' ? f === 8 : (f === 4 || f === 10 || f === 11)));
      hd.className = 'dm-head' + (isKeyRank ? ' key-col' : '');
      hd.textContent = PC.FACE_LABELS[f];
      matrixEl.append(hd);
    }

    const unseenByFace = new Array(13).fill(0);
    for (const s of suitOrder) {
      const sc = trackerSuitColor(s);
      const sl = document.createElement('div');
      sl.className = 'dm-suit';
      sl.style.color = sc;
      sl.textContent = PC.SUIT_SYMBOLS[s];
      matrixEl.append(sl);

      for (const f of faceOrder) {
        const id = PC.makeCard(s, f);
        const isPlayed = playedSet.has(id);
        const isMine = !isPlayed && mySet.has(id);
        if (!isPlayed && !isMine) unseenByFace[f]++;
        const cell = document.createElement('div');
        const stateCls = isPlayed ? 'played' : isMine ? 'mine' : 'unseen';
        cell.className = 'dm-cell ' + stateCls;
        if (stateCls === 'unseen') {
          if (id === Core.SPADE_A && gameState.rules.variant !== 'western') cell.classList.add('spade-a-card');
          else if (Core.isKeyCard(id, gameState.rules)) cell.classList.add('key-card');
        }
        cell.style.color = sc;
        cell.textContent = PC.FACE_LABELS[f];
        const eff = effectBadgeText(id, gameState.rules);
        cell.title = PC.cardLabel(id) + (eff ? ` (${eff})` : '');
        matrixEl.append(cell);
      }
    }

    const remCorner = document.createElement('div');
    remCorner.className = 'dm-rem';
    remCorner.textContent = '#';
    matrixEl.append(remCorner);
    for (const f of faceOrder) {
      const cnt = unseenByFace[f];
      const rc = document.createElement('div');
      rc.className = 'dm-rem' + (cnt === 0 ? ' zero' : cnt === 4 ? ' hot' : '');
      rc.textContent = String(cnt);
      matrixEl.append(rc);
    }

    const trSortBtn = $('trackerSortBtn');
    if (trSortBtn) trSortBtn.textContent = prefs.trackerSort === 'order' ? t('trackerSortOrder') : t('trackerSortKey');

    const n = gameState.rules.playerCount;
    listEl.replaceChildren();
    for (let rel = 0; rel < n; rel++) {
      const seat = isSpectator ? rel : (viewingSeat + rel) % n;
      const playedBySeat = gameState.history.filter(h => h.seat === seat && h.card >= 0).map(h => h.card);
      const cardBox = document.createElement('div');
      cardBox.className = 'played-seat-card';
      const head = document.createElement('div');
      head.className = 'played-seat-head';
      const nm = document.createElement('strong');
      nm.textContent = gameState.seatNames[seat];
      const meta = document.createElement('span');
      meta.className = 'played-seat-meta';
      meta.textContent = `${renderLivesText(gameState.lives[seat], gameState.rules.lives)} · ${playedBySeat.length}`;
      head.append(nm, meta);
      cardBox.append(head);

      const body = document.createElement('div');
      body.className = 'played-groups';
      if (!playedBySeat.length) {
        const em = document.createElement('span');
        em.className = 'played-empty';
        em.textContent = t('trackerNoneYet');
        body.append(em);
      } else {
        const ordered = prefs.trackerSort === 'order'
          ? playedBySeat
          : playedBySeat.slice().sort((a, b) => Number(Core.isKeyCard(b, gameState.rules)) - Number(Core.isKeyCard(a, gameState.rules)));
        for (const id of ordered) {
          const sp = document.createElement('span');
          sp.className = 'played-card-tok' + (Core.isKeyCard(id, gameState.rules) ? ' hi' : '');
          sp.style.color = trackerSuitColor(PC.suitOf(id));
          sp.textContent = formatPlainCard(id);
          body.append(sp);
        }
      }
      cardBox.append(body);
      listEl.append(cardBox);
    }
  }

  function renderLog() {
    const log = $('moveLog');
    log.replaceChildren();
    for (const h of gameState.history) {
      const li = document.createElement('li');
      const seat = document.createElement('span');
      seat.className = 'log-seat';
      seat.textContent = gameState.seatNames[h.seat] + ':';
      li.append(seat);

      if (h.op === 'bust') {
        const bst = document.createElement('span');
        bst.className = 'log-bust';
        bst.textContent = h.eliminated ? ' ' + t('logEliminated') : ' ' + t('logBustReset', { l: h.livesLeft });
        li.append(bst);
      } else {
        li.append(document.createTextNode(` ${formatPlainCard(h.card)} ${formatOpLabel(h.op, h.target, h.newTotal, gameState.rules)} `));
        const tot = document.createElement('span');
        tot.className = 'log-total';
        tot.textContent = `[${h.newTotal}]`;
        li.append(tot);
        if (h.reshuffled) {
          li.append(document.createTextNode(' ' + t('logReshuffle')));
        }
      }
      log.append(li);
    }
    log.scrollTop = log.scrollHeight;
  }

  function renderEval() {
    const tag = $('evalStatusTag');
    const body = $('evalBody');
    const btn = $('evalToggleBtn');
    const mBtn = $('mEvalBtn');
    const allowed = isEvalAllowed();
    const pressed = Boolean(prefs.evalOn && allowed);
    btn.setAttribute('aria-pressed', String(pressed));
    btn.disabled = !allowed;
    if (mBtn) {
      mBtn.setAttribute('aria-pressed', String(pressed));
      mBtn.disabled = !allowed;
    }

    if (curtainLocked) {
      tag.textContent = t('evalOff');
      tag.className = 'status-pill';
      tag.setAttribute('aria-pressed', 'false');
      tag.disabled = true;
      body.replaceChildren();
      const p = document.createElement('p');
      p.className = 'eval-empty';
      p.textContent = t('evalPrompt');
      body.append(p);
      return;
    }
    if (!allowed) {
      tag.textContent = t('evalLocked');
      tag.className = 'status-pill';
      tag.setAttribute('aria-pressed', 'false');
      tag.disabled = true;
      body.replaceChildren();
      const p = document.createElement('p');
      p.className = 'eval-empty';
      p.textContent = t('evalLocked');
      body.append(p);
      return;
    }
    tag.disabled = false;
    tag.setAttribute('aria-pressed', String(pressed));
    if (!prefs.evalOn) {
      tag.textContent = t('evalOff');
      tag.className = 'status-pill';
      body.replaceChildren();
      const p = document.createElement('p');
      p.className = 'eval-empty';
      p.textContent = t('evalPrompt');
      body.append(p);
      return;
    }
    tag.textContent = t('evalOn');
    tag.className = 'status-pill on';
    body.replaceChildren();
    if (!lastEval) {
      const p = document.createElement('p');
      p.className = 'eval-empty';
      p.textContent = gameState.phase === 'ended' ? t('roundComplete') : t('evalPrompt');
      body.append(p);
      return;
    }

    const sum = document.createElement('div');
    sum.className = 'eval-summary';
    const lbl = document.createElement('span');
    lbl.textContent = t('evalWinRate', { n: lastEval.opponentLevel });
    const rate = document.createElement('span');
    rate.className = 'eval-rate';
    rate.dir = 'ltr';
    rate.textContent = Math.round(lastEval.winRate * 100) + '%';
    sum.append(lbl, rate);
    body.append(sum);

    const ratioInfo = document.createElement('div');
    ratioInfo.className = 'hint-note';
    ratioInfo.textContent = t('evalUnseenSummary', {
      s: lastEval.unseenSafe99,
      n: lastEval.unseenCount,
      pct: Math.round(lastEval.unseenSafeRatio * 100),
      k: lastEval.kingCount
    });
    body.append(ratioInfo);

    for (const w of lastEval.warnings) {
      const warn = document.createElement('div');
      warn.className = 'eval-warn';
      if (w.type === 'busted') warn.textContent = t('warnBusted');
      else if (w.type === 'danger99') warn.textContent = t('warnDanger99');
      else if (w.type === 'noDefenseLeft') warn.textContent = t('warnNoDefense');
      else if (w.type === 'kStillOut') warn.textContent = t('warnKingOut', { n: w.count });
      body.append(warn);
    }

    const list = document.createElement('ul');
    list.className = 'eval-move-list';
    for (const mv of lastEval.topMoves) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'eval-move-item';
      const ct = document.createElement('span');
      ct.className = 'eval-cards-txt';
      ct.textContent = `${formatPlainCard(mv.card)} ${formatOpLabel(mv.op, mv.target, mv.newTotal, gameState.rules)}`;
      const mt = document.createElement('span');
      mt.className = 'eval-meta';
      mt.textContent = `${Math.round(mv.survivalProb * 100)}% · ${t('reason_' + mv.reason)}`;
      b.append(ct, mt);
      b.onclick = () => {
        hintedAction = mv;
        selectedCard = mv.card;
        setActiveTab('table');
        renderSeats();
        renderActionChoiceBar();
        renderHand();
      };
      li.append(b);
      list.append(li);
    }
    body.append(list);
  }

  function renderResultOverlay() {
    const ov = $('roundResult');
    if (gameState.phase !== 'ended' || reviewOverlayHidden) {
      ov.hidden = true;
      return;
    }
    ov.hidden = false;
    $('resultHeadline').textContent = t('roundComplete');
    $('resultSub').textContent = t('winnerText', { name: gameState.seatNames[gameState.winner], r: gameState.roundNo });

    const rc = $('resultCrypto');
    if (playMode === 'p2p') {
      rc.hidden = false;
      rc.textContent = gameState.cryptoProofVerified === false ? t('cryptoFailed') : t('cryptoVerified');
    } else {
      rc.hidden = true;
    }

    const rs = $('resultScores');
    rs.replaceChildren();
    const n = gameState.rules.playerCount;
    for (let s = 0; s < n; s++) {
      const row = document.createElement('div');
      row.className = 'rs-row';
      const nm = document.createElement('span');
      nm.textContent = gameState.seatNames[s] + (s === gameState.winner ? ' ★' : '');
      const sc = document.createElement('span');
      sc.dir = 'ltr';
      const net = gameState.netScores[s];
      sc.textContent = `${net >= 0 ? '+' : ''}${net}`;
      row.append(nm, sc);
      rs.append(row);
    }

    const sd = $('showdownPiles');
    sd.replaceChildren();
    for (let s = 0; s < n; s++) {
      const row = document.createElement('div');
      row.className = 'sd-row';
      const nm = document.createElement('strong');
      nm.textContent = `${gameState.seatNames[s]} (${renderLivesText(gameState.lives[s], gameState.rules.lives)}):`;
      const cards = document.createElement('span');
      cards.className = 'sd-cards';
      const h = gameState.hands[s] || [];
      cards.textContent = h.length ? h.map(formatPlainCard).join(' ') : '—';
      row.append(nm, cards);
      sd.append(row);
    }
  }

  function renderCurtain() {
    const el = $('passCurtain');
    if (!curtainLocked || playMode !== 'local' || gameState.phase !== 'playing') {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    $('curtainTitle').textContent = t('passCurtainTitle', { name: gameState.seatNames[gameState.turn] });
    $('curtainDesc').textContent = t('passCurtainDesc');
  }

  function renderToolbarState() {
    // Always update shared desktop + mobile quick toolbar before any early return
    const undoDis = undoStack.length === 0 || isSpectator;
    const redoDis = redoStack.length === 0 || isSpectator;
    $('undoBtn').disabled = undoDis;
    $('redoBtn').disabled = redoDis;
    const mUndo = $('mUndoBtn');
    if (mUndo) mUndo.disabled = undoDis;
  }

  function setActiveTab(tab) {
    activeTab = tab;
    document.querySelector('.workspace').dataset.tab = tab;
    for (const btn of document.querySelectorAll('.tab-btn')) {
      btn.classList.toggle('active', btn.dataset.tabTarget === tab);
    }
    if (tab !== 'table') setSideTab(tab);
  }

  function setSideTab(tab) {
    activeSideTab = tab;
    const ps = $('paneSide');
    if (ps) ps.dataset.sideTab = tab;
    for (const btn of document.querySelectorAll('.side-tab-btn')) {
      const on = btn.dataset.sideTarget === tab;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', String(on));
    }
  }

  // ---- Mode & Rules Modal Helpers ----
  function syncRuleInputsFromState(r) {
    $('rPlayerCount').value = String(r.playerCount);
    $('rVariant').value = r.variant;
    $('rHandSize').value = String(r.handSize);
    $('rLives').value = String(r.lives);
    $('rBelowZero').value = r.belowZeroMode;
    $('rSwapSeven').checked = Boolean(r.swapOnSeven);
    $('rRev2pSkip').checked = Boolean(r.reverse2pActsSkip);
    for (const b of document.querySelectorAll('#presetSegRow .seg-btn')) {
      b.classList.toggle('active', b.dataset.preset === r.preset);
    }
    renderSeatConfigUI(r.playerCount);
  }

  function readRulesFromInputs() {
    return Core.normalizeRules({
      playerCount: Number($('rPlayerCount').value),
      variant: $('rVariant').value,
      handSize: Number($('rHandSize').value),
      lives: Number($('rLives').value),
      belowZeroMode: $('rBelowZero').value,
      swapOnSeven: $('rSwapSeven').checked,
      reverse2pActsSkip: $('rRev2pSkip').checked
    });
  }

  function renderSeatConfigUI(n) {
    const count = n || Number($('rPlayerCount')?.value) || rules.playerCount;
    const box = $('seatConfigBox');
    box.replaceChildren();
    for (let s = 0; s < count; s++) {
      const row = document.createElement('div');
      row.className = 'seat-cfg-row';
      const lbl = document.createElement('strong');
      lbl.textContent = t('seatLabel', { n: s + 1 });
      const typeSel = document.createElement('select');
      typeSel.className = 'ctrl-select';
      const optH = document.createElement('option');
      optH.value = 'human'; optH.textContent = t('human');
      const optA = document.createElement('option');
      optA.value = 'ai'; optA.textContent = t('ai');
      typeSel.append(optH, optA);
      typeSel.value = seatTypes[s] || (s === 0 ? 'human' : 'ai');

      const lvlSel = document.createElement('select');
      lvlSel.className = 'ctrl-select';
      for (let i = 1; i <= 6; i++) {
        const o = document.createElement('option');
        o.value = String(i);
        o.textContent = 'Lv.' + i;
        lvlSel.append(o);
      }
      lvlSel.value = String(aiLevels[s] || 3);
      lvlSel.disabled = typeSel.value !== 'ai';
      typeSel.onchange = () => {
        seatTypes[s] = typeSel.value;
        lvlSel.disabled = typeSel.value !== 'ai';
      };
      lvlSel.onchange = () => { aiLevels[s] = Number(lvlSel.value); };
      row.append(lbl, typeSel, lvlSel);
      box.append(row);
    }
  }

  // ---- P2P Room Logic ----
  function makePublicBroadcastState() {
    return {
      rules: gameState.rules,
      phase: gameState.phase,
      roundNo: gameState.roundNo,
      total: gameState.total,
      direction: gameState.direction,
      turn: gameState.turn,
      handCounts: gameState.hands.map(h => h.length),
      drawCount: gameState.drawPile.length,
      discardPile: gameState.discardPile.slice(),
      lives: gameState.lives.slice(),
      alive: gameState.alive.slice(),
      eliminationOrder: gameState.eliminationOrder.slice(),
      reshuffleCount: gameState.reshuffleCount,
      winner: gameState.winner,
      netScores: gameState.netScores.slice(),
      history: gameState.history.map(h => ({
        seat: h.seat, card: h.card, op: h.op, target: h.target,
        prevTotal: h.prevTotal, newTotal: h.newTotal, direction: h.direction,
        eliminated: h.eliminated, livesLeft: h.livesLeft, reshuffled: h.reshuffled
      })),
      seatTypes: gameState.seatTypes.slice(),
      aiLevels: gameState.aiLevels.slice(),
      seatNames: gameState.seatNames.slice(),
      assistPolicy: gameState.assistPolicy,
      cryptoProofVerified: gameState.cryptoProofVerified,
      seq: gameState.seq || 0,
      controllerEpoch: gameState.controllerEpoch || 0,
      showdownHands: gameState.phase === 'ended' ? gameState.hands : null
    };
  }

  function broadcastP2PDeal() {
    if (!transport || !p2pIsHost) return;
    for (const [pid, peer] of p2pPeers) {
      if (peer.role === 'spectator') {
        transport.sendTo(pid, { type: 'state', publicState: makePublicBroadcastState() });
      } else {
        transport.sendTo(pid, {
          type: 'deal',
          seat: peer.seat,
          hand: gameState.hands[peer.seat],
          publicState: makePublicBroadcastState()
        });
      }
    }
  }

  function broadcastP2PState() {
    if (!transport || !p2pIsHost) return;
    for (const [pid, peer] of p2pPeers) {
      if (peer.role === 'spectator') {
        transport.sendTo(pid, { type: 'state', publicState: makePublicBroadcastState() });
      } else {
        transport.sendTo(pid, {
          type: 'state',
          hand: gameState.hands[peer.seat],
          publicState: makePublicBroadcastState()
        });
      }
    }
  }

  function applyPublicNetState(pub, myHand) {
    if (!pub || typeof pub !== 'object') return;
    const pubRound = Number.isInteger(pub.roundNo) ? pub.roundNo : 1;
    const pubSeq = Number.isInteger(pub.seq) ? pub.seq : -1;
    if (p2pSyncedRound >= 0 && pubRound < p2pSyncedRound) return;
    if (pubRound === p2pSyncedRound && pubSeq >= 0 && pubSeq <= p2pSyncedSeq) return;
    p2pSyncedRound = pubRound;
    p2pSyncedSeq = pubSeq;
    p2pPendingAction = false;

    const prevPhase = gameState?.phase;
    rules = Core.normalizeRules(pub.rules);
    const n = rules.playerCount;
    if (!gameState || gameState.rules.playerCount !== n) {
      gameState = Core.createGameState({ rules, roundNo: pubRound, skipInitialSnap: true });
    }
    gameState.rules = rules;
    gameState.phase = pub.phase || 'playing';
    gameState.roundNo = pubRound;
    gameState.total = Number.isFinite(pub.total) ? Math.max(0, Math.min(99, Math.trunc(pub.total))) : 0;
    gameState.direction = pub.direction === -1 ? -1 : 1;
    gameState.turn = Number.isInteger(pub.turn) && pub.turn >= 0 && pub.turn < n ? pub.turn : 0;
    gameState.seq = pubSeq >= 0 ? pubSeq : (gameState.seq || 0);
    gameState.controllerEpoch = Number.isInteger(pub.controllerEpoch) ? pub.controllerEpoch : (gameState.controllerEpoch || 0);
    gameState.drawPile = new Array(Math.max(0, Number.isFinite(pub.drawCount) ? Math.trunc(pub.drawCount) : 0)).fill(-1);
    gameState.discardPile = Array.isArray(pub.discardPile) ? pub.discardPile.slice() : [];
    gameState.lives = Array.isArray(pub.lives) ? pub.lives.slice() : new Array(n).fill(rules.lives);
    gameState.alive = Array.isArray(pub.alive) ? pub.alive.slice() : new Array(n).fill(true);
    gameState.eliminationOrder = Array.isArray(pub.eliminationOrder) ? pub.eliminationOrder.slice() : [];
    gameState.reshuffleCount = Number(pub.reshuffleCount) || 0;
    gameState.winner = pub.winner ?? null;
    gameState.netScores = Array.isArray(pub.netScores) ? pub.netScores.slice() : new Array(n).fill(0);
    gameState.history = Array.isArray(pub.history) ? pub.history.slice() : [];
    gameState.seatTypes = Array.isArray(pub.seatTypes) ? pub.seatTypes.slice() : gameState.seatTypes;
    gameState.aiLevels = Array.isArray(pub.aiLevels) ? pub.aiLevels.slice() : gameState.aiLevels;
    gameState.seatNames = Array.isArray(pub.seatNames) ? pub.seatNames.slice() : gameState.seatNames;
    gameState.assistPolicy = pub.assistPolicy || 'off';
    gameState.cryptoProofVerified = pub.cryptoProofVerified ?? null;
    assistPolicy = gameState.assistPolicy;

    const handCounts = Array.isArray(pub.handCounts) ? pub.handCounts : new Array(n).fill(0);
    for (let s = 0; s < n; s++) {
      if (Array.isArray(pub.showdownHands) && Array.isArray(pub.showdownHands[s])) {
        gameState.hands[s] = pub.showdownHands[s].slice();
      } else if (s === p2pMySeat && Array.isArray(myHand) && !isSpectator) {
        gameState.hands[s] = myHand.slice();
      } else {
        gameState.hands[s] = new Array(Math.max(0, Number(handCounts[s]) || 0)).fill(-1);
      }
    }
    if (gameState.phase === 'ended' && prevPhase !== 'ended') {
      reviewOverlayHidden = false;
    }
    selectedCard = null;
    renderAll();
  }

  function startP2PRoom(opts) {
    if (typeof window.NinetyNineP2P === 'undefined') {
      showToast(t('roomOfflineMsg'));
      return;
    }
    cleanupP2P(false);

    const o = opts || {};
    playMode = 'p2p';
    modalPlayMode = 'p2p';
    p2pIsHost = Boolean(o.isHost);
    isSpectator = o.role === 'spectator';
    p2pRoomCode = o.roomCode || window.NinetyNineP2P.genRoomCode();
    const transportMode = o.transportMode || $('p2pTransportSelect')?.value || 'webrtc';

    transport = new window.NinetyNineP2P.PeerTransport({
      mode: transportMode,
      roomCode: p2pRoomCode,
      isHost: p2pIsHost,
      role: o.role || 'player',
      onStatus: (status, detail) => {
        if (status === 'ready') {
          updateP2PInfo();
          if (p2pIsHost) {
            p2pMySeat = 0;
            viewingSeat = 0;
            startNewRound({ resetRound: true });
          }
        } else if (status === 'rejected' && detail === 'spectator_full') {
          showToast(t('spectatorFull'));
        } else if (status === 'error') {
          showToast('P2P: ' + detail);
        }
      },
      onPeerJoin: (peerId, role) => {
        if (!p2pIsHost || !gameState) return;
        const n = gameState.rules.playerCount;
        if (role === 'spectator') {
          p2pSpectatorCount++;
          p2pPeers.set(peerId, { seat: -1, role: 'spectator' });
          transport.sendTo(peerId, { type: 'state', publicState: makePublicBroadcastState() });
        } else {
          let assignedSeat = -1;
          for (let s = 1; s < n; s++) {
            const occupied = [...p2pPeers.values()].some(p => p.seat === s && p.role === 'player');
            if (!occupied) { assignedSeat = s; break; }
          }
          if (assignedSeat >= 0) {
            if (p2pReconnectTimers.has(assignedSeat)) {
              clearTimeout(p2pReconnectTimers.get(assignedSeat));
              p2pReconnectTimers.delete(assignedSeat);
            }
            seatTypes[assignedSeat] = 'human';
            gameState.seatTypes[assignedSeat] = 'human';
            gameState.controllerEpoch = (gameState.controllerEpoch || 0) + 1;
            aiControllerEpoch++;
            p2pPeers.set(peerId, { seat: assignedSeat, role: 'player' });
            transport.sendTo(peerId, {
              type: 'deal',
              seat: assignedSeat,
              hand: gameState.hands[assignedSeat],
              publicState: makePublicBroadcastState()
            });
            showToast(t('peerJoined', { name: gameState.seatNames[assignedSeat] }));
            broadcastP2PState();
          } else {
            p2pPeers.set(peerId, { seat: -1, role: 'spectator' });
            transport.sendTo(peerId, { type: 'state', publicState: makePublicBroadcastState() });
          }
        }
        updateP2PInfo();
      },
      onPeerLeave: (peerId, reason) => {
        const peer = p2pPeers.get(peerId);
        if (!peer) return;
        p2pPeers.delete(peerId);
        if (peer.role === 'spectator') {
          p2pSpectatorCount = Math.max(0, p2pSpectatorCount - 1);
          updateP2PInfo();
          return;
        }
        const seat = peer.seat;
        if (seat < 0 || !gameState) return;
        if (reason === 'voluntary') {
          if (p2pReconnectTimers.has(seat)) {
            clearTimeout(p2pReconnectTimers.get(seat));
            p2pReconnectTimers.delete(seat);
          }
          seatTypes[seat] = 'ai';
          gameState.seatTypes[seat] = 'ai';
          gameState.controllerEpoch = (gameState.controllerEpoch || 0) + 1;
          aiControllerEpoch++;
          showToast(t('peerHandover', { name: gameState.seatNames[seat] }));
          renderAll();
          broadcastP2PState();
          scheduleAIIfNeeded();
        } else {
          if (p2pReconnectTimers.has(seat)) {
            clearTimeout(p2pReconnectTimers.get(seat));
          }
          const waitSec = Math.round(window.NinetyNineP2P.RECONNECT_WINDOW_MS / 1000);
          showToast(t('peerDisconnected', { name: gameState.seatNames[seat], s: waitSec }));
          const tmr = setTimeout(() => {
            p2pReconnectTimers.delete(seat);
            if (!gameState || gameState.phase === 'ended') return;
            gameState.phase = 'ended';
            gameState.seq = (gameState.seq || 0) + 1;
            gameState.controllerEpoch = (gameState.controllerEpoch || 0) + 1;
            aiControllerEpoch++;
            if (gameState.winner === null) {
              const alive = Core.aliveSeatsOf(gameState.alive);
              gameState.winner = alive.length ? alive[0] : 0;
              gameState.netScores = Core.computeNetScores(gameState.rules.playerCount, gameState.winner, gameState.eliminationOrder, gameState.lives, gameState.alive);
            }
            addRoundScores(gameState.netScores);
            showToast(t('peerTimeout', { name: gameState.seatNames[seat] }));
            renderAll();
            broadcastP2PState();
          }, window.NinetyNineP2P.RECONNECT_WINDOW_MS);
          p2pReconnectTimers.set(seat, tmr);
        }
        updateP2PInfo();
      },
      onMessage: (msg, fromPeer) => handleP2PMessage(msg, fromPeer)
    });
    transport.start();
    updateP2PInfo();
  }

  function handleP2PMessage(msg, fromPeer) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'deal' && !p2pIsHost) {
      if (!Number.isInteger(msg.seat) || msg.seat < 0 || msg.seat >= 6) return;
      p2pMySeat = msg.seat;
      viewingSeat = p2pMySeat;
      isSpectator = false;
      p2pSyncedSeq = -1;
      applyPublicNetState(msg.publicState, Array.isArray(msg.hand) ? msg.hand : []);
      return;
    }
    if (msg.type === 'state' && !p2pIsHost) {
      applyPublicNetState(msg.publicState, Array.isArray(msg.hand) ? msg.hand : null);
      return;
    }
    if (msg.type === 'action' && p2pIsHost) {
      const peer = p2pPeers.get(fromPeer);
      if (peer && peer.role === 'player' && Number.isInteger(msg.seat) && peer.seat === msg.seat && msg.action && typeof msg.action === 'object') {
        commitAction(msg.seat, msg.action, { fromNet: true });
      }
      return;
    }
    if (msg.type === 'proof' && !p2pIsHost && MP) {
      const ver = MP.verifyProofBundle(msg.proof);
      if (gameState) {
        gameState.cryptoProofVerified = Boolean(ver.ok && msg.verified);
        renderHeader();
        renderResultOverlay();
      }
      return;
    }
    if (msg.type === 'undo_req') {
      if (p2pIsHost) {
        const peer = p2pPeers.get(fromPeer);
        if (!peer || peer.role !== 'player') return;
      }
      pendingUndoFrom = fromPeer;
      $('undoReqDesc').textContent = t('undoRequestDesc', { name: msg.name || 'Player' });
      $('undoReqDialog').showModal();
      return;
    }
    if (msg.type === 'undo_reply') {
      if (p2pIsHost) {
        const peer = p2pPeers.get(fromPeer);
        if (!peer || peer.role !== 'player') return;
      }
      if (pendingUndoFrom && pendingUndoFrom !== fromPeer && !p2pIsHost) return;
      if (msg.accepted && p2pIsHost) {
        applyUndoStep();
        broadcastP2PState();
      } else if (!msg.accepted) {
        showToast(t('undoDeclined'));
      }
      pendingUndoFrom = null;
    }
  }

  function updateP2PInfo() {
    const info = $('p2pRoomInfo');
    const leaveRow = $('p2pLeaveRow');
    if (!p2pRoomCode) {
      info.hidden = true;
      leaveRow.hidden = true;
      return;
    }
    info.hidden = false;
    leaveRow.hidden = false;
    info.textContent = `${t('roomCodeLabel')}: ${p2pRoomCode} · ${t('spectatorsCount', { n: p2pSpectatorCount, max: 8 })}`;
  }

  // ---- Sharing & QR Code ----
  function buildShareUrl() {
    const base = location.origin + location.pathname;
    const params = new URLSearchParams();
    params.set('lang', currentLang);
    if (playMode === 'p2p' && p2pRoomCode) {
      params.set('room', p2pRoomCode);
      return base + '?' + params.toString();
    }
    const hash = new URLSearchParams();
    hash.set('rules', Core.encodeRules(gameState ? gameState.rules : rules));
    if (gameState && gameState.puzzleId) hash.set('puzzle', gameState.puzzleId);
    return base + '?' + params.toString() + '#' + hash.toString();
  }

  function openShareDialog(overrideUrl, overrideDesc, reportText) {
    const url = overrideUrl || buildShareUrl();
    activeShareText = reportText || '';
    $('shareUrlInput').value = url;
    $('shareDesc').textContent = overrideDesc || (playMode === 'p2p' && p2pRoomCode
      ? t('shareRoomDesc', { code: p2pRoomCode })
      : t('shareGameDesc'));
    const qrBox = $('shareQrBox');
    qrBox.replaceChildren();
    try {
      const qr = window.QrEncode(url, 'M');
      qrBox.innerHTML = qr.toSvg({ pixelSize: 184, margin: 2 });
    } catch {
      qrBox.textContent = url;
    }
    const canRec = Boolean(gameState && playMode !== 'p2p' && Core.canExportRecord(gameState));
    const recBtn = $('shareCopyRecordBtn');
    if (recBtn) recBtn.hidden = !canRec;
    $('shareNativeBtn').hidden = !(typeof navigator.share === 'function');
    $('shareDialog').showModal();
  }

  function buildResultShareReport() {
    if (!gameState || gameState.winner === null) return '';
    const winnerName = gameState.seatNames[gameState.winner] || t('southYou');
    return t('shareBattleReport', {
      name: winnerName,
      rule: ruleSummaryLabel(),
      moves: gameState.history.length
    });
  }

  function runTwoTapConfirm(btn, key, toastMsg, actionFn) {
    if (btn && btn.dataset.armed === '1') {
      clearTimeout(confirmTimers.get(key));
      confirmTimers.delete(key);
      btn.dataset.armed = '';
      btn.classList.remove('armed-confirm');
      actionFn();
      return;
    }
    if (btn) {
      btn.dataset.armed = '1';
      btn.classList.add('armed-confirm');
      clearTimeout(confirmTimers.get(key));
      confirmTimers.set(key, setTimeout(() => {
        btn.dataset.armed = '';
        btn.classList.remove('armed-confirm');
        confirmTimers.delete(key);
      }, 3500));
    }
    showToast(toastMsg);
  }

  async function copyText(text, okMsg) {
    try {
      await copyWithFallback(text);
      showToast(okMsg);
    } catch { showToast(t('copyFallback')); }
  }

  function renderPuzzleList() {
    const list = $('puzzleList');
    list.replaceChildren();
    for (const pz of Core.PUZZLES) {
      const card = document.createElement('div');
      card.className = 'puzzle-item';
      const h3 = document.createElement('h3');
      h3.textContent = t(pz.titleKey);
      const p = document.createElement('p');
      p.textContent = t(pz.descKey);
      const actions = document.createElement('div');
      actions.className = 'puzzle-item-actions';
      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'mini-btn';
      playBtn.textContent = t('playPuzzle');
      playBtn.onclick = () => {
        $('puzzleDialog').close();
        startNewRound({ puzzleId: pz.id, resetRound: true });
        setActiveTab('table');
      };
      const shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.className = 'mini-btn';
      shareBtn.textContent = t('share');
      shareBtn.onclick = () => {
        const base = location.origin + location.pathname;
        const pUrl = `${base}?lang=${encodeURIComponent(currentLang)}#puzzle=${encodeURIComponent(pz.id)}&rules=${encodeURIComponent(Core.encodeRules(pz.rules))}`;
        openShareDialog(pUrl, t(pz.titleKey));
      };
      actions.append(playBtn, shareBtn);
      card.append(h3, p, actions);
      list.append(card);
    }
  }

  // ---- Wire DOM Event Handlers ----
  function wireEvents() {
    $('language').onchange = e => {
      prefs.lang = e.target.value || null;
      savePrefs();
      applyLanguage(resolveInitialLang());
    };
    $('levelSelect').onchange = e => {
      const lvl = Math.max(1, Math.min(6, Number(e.target.value) || 3));
      prefs.aiLevel = lvl;
      savePrefs();
      for (let s = 1; s < 6; s++) aiLevels[s] = lvl;
      if (gameState) {
        for (let s = 0; s < gameState.rules.playerCount; s++) {
          if (gameState.seatTypes[s] === 'ai') gameState.aiLevels[s] = lvl;
        }
        renderSeats();
        if (prefs.evalOn && isEvalAllowed() && isMyActiveTurn()) refreshEval();
      }
      showToast(t('aiLevel', { n: lvl }));
    };

    $('shareBtn').onclick = () => openShareDialog();
    $('resultShareBtn').onclick = () => {
      const report = buildResultShareReport();
      openShareDialog(null, report || null, report);
    };
    $('help').onclick = () => $('helpDialog').showModal();
    $('close').onclick = () => $('helpDialog').close();

    for (const btn of document.querySelectorAll('[data-close]')) {
      btn.onclick = () => {
        const d = $(btn.dataset.close);
        if (d) d.close();
      };
    }

    $('primaryActionBtn').onclick = () => {
      if (!isMyActiveTurn()) return;
      if (Core.isBusted(gameState, viewingSeat)) {
        commitAction(viewingSeat, { type: 'bust' });
        return;
      }
      if (selectedCard === null) return;
      const opts = Core.getCardOptions(selectedCard, gameState.total, viewingSeat, gameState.alive, gameState.rules);
      if (opts.length === 1) commitAction(viewingSeat, opts[0]);
      else showToast(t('chooseOptionHint', { c: formatPlainCard(selectedCard) }));
    };
    $('hintBtn').onclick = handleHint;
    $('sortBtn').onclick = () => {
      prefs.sortMode = prefs.sortMode === 'suit' ? 'rank' : 'suit';
      savePrefs();
      renderHand();
    };
    $('tableFelt').addEventListener('click', ev => {
      if (selectedCard === null) return;
      if (ev.target.closest('button, .seat-chip, .action-choice-bar')) return;
      selectedCard = null;
      hintedAction = null;
      renderSeats();
      renderActionChoiceBar();
      renderHand();
    });

    $('undoBtn').onclick = handleUndo;
    $('redoBtn').onclick = handleRedo;
    $('evalToggleBtn').onclick = toggleEval;
    const evalTag = $('evalStatusTag');
    if (evalTag) evalTag.onclick = toggleEval;
    $('newRoundBtn').onclick = () => {
      const midGame = gameState && gameState.phase === 'playing' && gameState.history.length > 0;
      if (!midGame) { startNewRound(); return; }
      runTwoTapConfirm($('newRoundBtn'), 'newRound', t('confirmNewRound'), () => startNewRound());
    };
    $('resultNextBtn').onclick = () => startNewRound();
    $('resultReplayBtn').onclick = () => {
      reviewOverlayHidden = true;
      renderResultOverlay();
      renderHeader();
    };
    const rcBtn = $('resultCloseBtn');
    if (rcBtn) rcBtn.onclick = () => {
      reviewOverlayHidden = true;
      renderResultOverlay();
      renderHeader();
    };
    $('showResultChip').onclick = () => {
      reviewOverlayHidden = false;
      renderResultOverlay();
      renderHeader();
    };

    const mUndo = $('mUndoBtn');
    const mEval = $('mEvalBtn');
    const mMode = $('mModeBtn');
    if (mUndo) mUndo.onclick = handleUndo;
    if (mEval) mEval.onclick = toggleEval;
    if (mMode) mMode.onclick = () => $('modeBtn').click();

    $('modeBtn').onclick = () => {
      modalPlayMode = playMode;
      for (const b of document.querySelectorAll('#modeSegRow .seg-btn[data-mode]')) {
        b.classList.toggle('active', b.dataset.mode === modalPlayMode);
      }
      $('p2pLobbyBox').hidden = modalPlayMode !== 'p2p';
      $('assistPolicySelect').value = assistPolicy;
      syncRuleInputsFromState(gameState ? gameState.rules : rules);
      updateP2PInfo();
      $('modeDialog').showModal();
    };

    $('resetScoreBtn').onclick = () => {
      const hasScore = currentTotals().some(v => v !== 0);
      const doReset = () => {
        if (isMultiScoreMode()) { prefs.multiScores = zeroScores(); prefs.multiRounds = 0; }
        else { prefs.soloScores = zeroScores(); prefs.soloRounds = 0; }
        savePrefs();
        renderScoreboard();
        showToast(t('scoreResetDone'));
      };
      if (!hasScore) { doReset(); return; }
      runTwoTapConfirm($('resetScoreBtn'), 'resetScore', t('confirmResetScore'), doReset);
    };

    $('trackerSortBtn').onclick = () => {
      prefs.trackerSort = prefs.trackerSort === 'order' ? 'key' : 'order';
      savePrefs();
      renderTracker();
    };

    $('puzzleHintBtn').onclick = () => {
      const pz = Core.PUZZLES.find(p => p.id === gameState.puzzleId);
      if (pz) showToast(t(pz.hintKey));
    };
    const pRetry = $('puzzleRetryBtn');
    if (pRetry) {
      pRetry.onclick = () => {
        if (gameState && gameState.puzzleId) startNewRound({ puzzleId: gameState.puzzleId, resetRound: true });
      };
    }
    const pNext = $('puzzleNextBtn');
    if (pNext) {
      pNext.onclick = () => {
        if (!gameState || !gameState.puzzleId) return;
        const idx = Core.PUZZLES.findIndex(p => p.id === gameState.puzzleId);
        const nextPz = Core.PUZZLES[(idx + 1) % Core.PUZZLES.length];
        if (nextPz) startNewRound({ puzzleId: nextPz.id, resetRound: true });
      };
    }

    for (const btn of document.querySelectorAll('.tab-btn')) {
      btn.onclick = () => setActiveTab(btn.dataset.tabTarget);
    }
    for (const btn of document.querySelectorAll('.side-tab-btn')) {
      btn.onclick = () => setSideTab(btn.dataset.sideTarget);
    }

    $('curtainRevealBtn').onclick = () => {
      curtainLocked = false;
      renderCurtain();
      renderHand();
      if (prefs.evalOn && isEvalAllowed() && isMyActiveTurn()) refreshEval();
    };

    $('undoAcceptBtn').onclick = () => {
      $('undoReqDialog').close();
      if (pendingUndoFrom === 'local') {
        applyUndoStep();
      } else if (pendingUndoFrom) {
        if (p2pIsHost) {
          applyUndoStep();
          broadcastP2PState();
        } else {
          transport.sendTo(transport.hostPeerId, { type: 'undo_reply', accepted: true });
        }
      }
      pendingUndoFrom = null;
    };
    $('undoDeclineBtn').onclick = () => {
      $('undoReqDialog').close();
      if (pendingUndoFrom && pendingUndoFrom !== 'local') {
        transport.sendTo(pendingUndoFrom, { type: 'undo_reply', accepted: false });
      }
      pendingUndoFrom = null;
    };

    // Mode dialog controls
    for (const b of document.querySelectorAll('#modeSegRow .seg-btn[data-mode]')) {
      b.onclick = () => {
        modalPlayMode = b.dataset.mode;
        for (const x of document.querySelectorAll('#modeSegRow .seg-btn[data-mode]')) x.classList.toggle('active', x === b);
        $('p2pLobbyBox').hidden = modalPlayMode !== 'p2p';
        if (modalPlayMode === 'local') {
          seatTypes[0] = 'human';
          seatTypes[1] = 'human';
        }
        renderSeatConfigUI(Number($('rPlayerCount').value));
      };
    }
    const modePuzzlesBtn = $('modePuzzlesBtn');
    if (modePuzzlesBtn) {
      modePuzzlesBtn.onclick = () => {
        $('modeDialog').close();
        renderPuzzleList();
        $('puzzleDialog').showModal();
      };
    }
    const modeNewRoundBtn = $('modeNewRoundBtn');
    if (modeNewRoundBtn) {
      modeNewRoundBtn.onclick = () => {
        $('modeDialog').close();
        startNewRound();
      };
    }
    for (const b of document.querySelectorAll('#presetSegRow .seg-btn')) {
      b.onclick = () => {
        const preset = Core.RULE_PRESETS[b.dataset.preset];
        if (!preset) return;
        const curN = Number($('rPlayerCount').value) || 4;
        const merged = Core.normalizeRules(Object.assign({}, preset, { playerCount: curN }));
        syncRuleInputsFromState(merged);
      };
    }
    $('rPlayerCount').onchange = () => renderSeatConfigUI(Number($('rPlayerCount').value));

    $('applyModeBtn').onclick = () => {
      rules = readRulesFromInputs();
      assistPolicy = $('assistPolicySelect').value;
      playMode = modalPlayMode;
      if (playMode !== 'p2p' && (transport || p2pRoomCode || isSpectator)) {
        cleanupP2P(true);
      }
      if (playMode === 'p2p' && !p2pRoomCode) {
        showToast(t('p2pNeedRoom'));
        return;
      }
      $('modeDialog').close();
      if (playMode !== 'p2p' || p2pIsHost) {
        startNewRound({ resetRound: true });
      } else {
        renderAll();
      }
    };

    $('createRoomBtn').onclick = () => {
      rules = readRulesFromInputs();
      assistPolicy = $('assistPolicySelect').value;
      startP2PRoom({ isHost: true, role: 'player' });
      if (p2pRoomCode) {
        $('modeDialog').close();
        showToast(t('roomCreatedToast', { code: p2pRoomCode }));
      }
    };
    $('joinRoomBtn').onclick = () => {
      const code = window.NinetyNineP2P ? window.NinetyNineP2P.normalizeRoomCode($('joinRoomInput').value) : '';
      if (code.length !== 4) {
        showToast(t('invalidRoomCode'));
        return;
      }
      startP2PRoom({ isHost: false, roomCode: code, role: 'player' });
      $('modeDialog').close();
    };
    $('spectateBtn').onclick = () => {
      const code = window.NinetyNineP2P ? window.NinetyNineP2P.normalizeRoomCode($('joinRoomInput').value) : '';
      if (code.length !== 4) {
        showToast(t('invalidRoomCode'));
        return;
      }
      startP2PRoom({ isHost: false, roomCode: code, role: 'spectator' });
      $('modeDialog').close();
    };
    $('leaveToAiBtn').onclick = () => {
      if (transport) {
        transport.leaveVoluntarily();
        transport = null;
      }
      playMode = 'solo';
      cleanupP2P(true);
      updateP2PInfo();
      showToast(t('leftToAiToast'));
      renderAll();
    };
    $('disconnectBtn').onclick = () => {
      playMode = 'solo';
      cleanupP2P(true);
      updateP2PInfo();
      showToast(t('roomClosedToast'));
      renderAll();
    };

    // Appearance controls
    const feltSel = $('feltSelect');
    if (feltSel) {
      feltSel.onchange = () => {
        prefs.felt = feltSel.value;
        savePrefs();
        applyAppearance();
      };
    }
    const fcToggle = $('fourColorToggle');
    if (fcToggle) {
      fcToggle.onchange = () => {
        prefs.fourColor = fcToggle.checked;
        savePrefs();
        applyAppearance();
        renderAll();
      };
    }
    const sbToggle = $('showBadgesToggle');
    if (sbToggle) {
      sbToggle.onchange = () => {
        prefs.showBadges = sbToggle.checked;
        savePrefs();
        renderHand();
      };
    }
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      btn.onclick = () => { prefs.shellTheme = btn.dataset.swatch; savePrefs(); applyShellTheme(); };
    });
    if ($('helpShellColor')) {
      $('helpShellColor').oninput = e => { prefs.shellTheme = 'custom'; prefs.shellCustomColor = e.target.value; savePrefs(); applyShellTheme(); };
    }
    if ($('helpAiSpeedSelect')) {
      $('helpAiSpeedSelect').onchange = e => { prefs.aiSpeed = e.target.value; savePrefs(); };
    }
    const feltArea = document.querySelector('.table-felt');
    if (feltArea) {
      feltArea.addEventListener('click', e => {
        if (e.target.closest('button, a, select, input, .player-hand, .round-result')) return;
        flushPendingPacing();
      });
    }
    initSidebarResizer();

    // Record IO Dialog
    $('ioBtn').onclick = () => {
      const canExport = Boolean(gameState && playMode !== 'p2p' && Core.canExportRecord(gameState));
      if (canExport) {
        $('ioTextarea').value = Core.exportRecord(gameState);
        $('ioTextarea').placeholder = '';
        $('ioStatus').textContent = '';
        $('ioCopyBtn').disabled = false;
        $('ioDownloadBtn').disabled = false;
      } else {
        $('ioTextarea').value = '';
        $('ioTextarea').placeholder = t('p2pRecordUnavailable');
        $('ioStatus').textContent = t('p2pRecordUnavailable');
        $('ioCopyBtn').disabled = true;
        $('ioDownloadBtn').disabled = true;
      }
      $('ioDialog').showModal();
    };
    $('ioCopyBtn').onclick = () => copyText($('ioTextarea').value, t('copied'));
    $('ioDownloadBtn').onclick = () => {
      const blob = new Blob([$('ioTextarea').value], { type: 'text/plain;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.setAttribute('href', blobUrl);
      a.setAttribute('download', 'ninety-nine-record.txt');
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 500);
    };
    $('ioImportBtn').onclick = () => {
      try {
        const restored = Core.importRecord($('ioTextarea').value);
        $('ioDialog').close();
        playMode = 'solo';
        startNewRound({ customState: restored });
        showToast(t('recordLoaded'));
      } catch (err) {
        $('ioStatus').textContent = t('recordInvalid') + ' (' + err.message + ')';
      }
    };

    // Puzzles Dialog
    $('puzzleBtn').onclick = () => {
      renderPuzzleList();
      $('puzzleDialog').showModal();
    };

    // Share Dialog
    $('shareCopyLinkBtn').onclick = () => {
      const url = $('shareUrlInput').value;
      copyText(activeShareText ? activeShareText + '\n' + url : url, t('copied'));
    };
    $('shareCopyRecordBtn').onclick = () => {
      if (!gameState || playMode === 'p2p' || !Core.canExportRecord(gameState)) {
        showToast(t('p2pRecordUnavailable'));
        return;
      }
      copyText(Core.exportRecord(gameState), t('copied'));
    };
    $('shareNativeBtn').onclick = () => {
      if (typeof navigator.share === 'function') {
        const payload = { title: t('appTitle'), url: $('shareUrlInput').value };
        if (activeShareText) payload.text = activeShareText;
        navigator.share(payload).catch(() => {});
      }
    };

    // Fatal Error Escape Hatch (uses location.replace for safe refresh)
    $('fatalResetBtn').onclick = () => {
      try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
      location.replace(location.href);
    };
    $('fatalReloadBtn').onclick = () => location.replace(location.href);

    // Keyboard shortcuts (? -> Help, 1-5 -> select card, Enter -> play, Z -> undo, H -> hint, Esc -> deselect)
    document.addEventListener('keydown', ev => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if (document.querySelector('dialog[open]')) return;
      if (ev.key === '?') {
        ev.preventDefault();
        $('helpDialog').showModal();
        return;
      }
      if (ev.key === 'Escape' && selectedCard !== null) {
        selectedCard = null;
        hintedAction = null;
        renderSeats();
        renderActionChoiceBar();
        renderHand();
        return;
      }
      if (/^[1-5]$/.test(ev.key) && isMyActiveTurn() && !curtainLocked) {
        const idx = Number(ev.key) - 1;
        const btns = document.querySelectorAll('#playerHand .card-btn');
        if (btns[idx] && !btns[idx].disabled) {
          ev.preventDefault();
          btns[idx].click();
        }
        return;
      }
      if (ev.key === 'Enter' && isMyActiveTurn() && !curtainLocked) {
        const pBtn = $('primaryActionBtn');
        if (pBtn && !pBtn.disabled) {
          ev.preventDefault();
          pBtn.click();
        }
        return;
      }
      if ((ev.key === 'z' || ev.key === 'Z') && !curtainLocked) {
        ev.preventDefault();
        handleUndo();
        return;
      }
      if ((ev.key === 'h' || ev.key === 'H') && isMyActiveTurn() && !curtainLocked) {
        ev.preventDefault();
        handleHint();
      }
    });
  }

  function initSidebarResizer() {
    const resizer = $('paneResizer');
    const shell = document.querySelector('.app-shell');
    if (!resizer || !shell) return;
    const DEFAULT_W = 344;
    const clampW = w => { const maxW = Math.max(300, Math.min(640, Math.floor(window.innerWidth * 0.5))); return { val: Math.max(300, Math.min(maxW, Math.round(w))), maxW }; };
    const applyW = (w, persist) => { const { val, maxW } = clampW(w); shell.style.setProperty('--side-w', val + 'px'); resizer.setAttribute('aria-valuemax', String(maxW)); resizer.setAttribute('aria-valuenow', String(val)); if (persist) { prefs.sideWidth = val; savePrefs(); } };
    applyW(prefs.sideWidth != null && Number.isFinite(Number(prefs.sideWidth)) ? Number(prefs.sideWidth) : DEFAULT_W, false);
    window.addEventListener('resize', () => { if (window.innerWidth >= 960) applyW(prefs.sideWidth != null && Number.isFinite(Number(prefs.sideWidth)) ? Number(prefs.sideWidth) : DEFAULT_W, false); });
    let dragging = false;
    resizer.addEventListener('pointerdown', e => { if (window.innerWidth < 960) return; dragging = true; document.body.classList.add('resizing-sidebar'); try { resizer.setPointerCapture(e.pointerId); } catch { /* ignore */ } e.preventDefault(); });
    resizer.addEventListener('pointermove', e => { if (!dragging) return; const rect = shell.getBoundingClientRect(); const raw = document.documentElement.dir === 'rtl' ? (e.clientX - rect.left - 8) : (rect.right - e.clientX - 8); applyW(raw, false); });
    const endDrag = () => { if (!dragging) return; dragging = false; document.body.classList.remove('resizing-sidebar'); applyW(Number(resizer.getAttribute('aria-valuenow')) || DEFAULT_W, true); };
    resizer.addEventListener('pointerup', endDrag); resizer.addEventListener('pointercancel', endDrag);
    resizer.addEventListener('dblclick', () => applyW(DEFAULT_W, true));
    resizer.addEventListener('keydown', e => {
      const cur = Number(resizer.getAttribute('aria-valuenow')) || DEFAULT_W;
      const step = e.shiftKey ? 32 : 16;
      const rtl = document.documentElement.dir === 'rtl';
      if (e.key === 'ArrowLeft') { e.preventDefault(); applyW(cur + (rtl ? -step : step), true); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); applyW(cur + (rtl ? step : -step), true); }
      else if (e.key === 'Home') { e.preventDefault(); applyW(300, true); }
      else if (e.key === 'End') { e.preventDefault(); applyW(640, true); }
    });
  }

  function applyHashAndQuery() {
    const q = new URLSearchParams(location.search);
    const roomParam = q.get('room');
    const hashStr = location.hash.startsWith('#') ? location.hash.slice(1) : location.hash;
    const h = new URLSearchParams(hashStr);

    if (h.get('rules')) {
      rules = Core.decodeRules(h.get('rules'));
    }
    if (h.get('puzzle')) {
      try {
        startNewRound({ puzzleId: h.get('puzzle'), resetRound: true });
        return;
      } catch { /* fallback normal start */ }
    }
    startNewRound({ resetRound: true });
    if (roomParam && /^[A-Z0-9]{4}$/i.test(roomParam)) {
      $('joinRoomInput').value = roomParam.toUpperCase();
      modalPlayMode = 'p2p';
      $('p2pLobbyBox').hidden = false;
      $('modeDialog').showModal();
    }
  }

  // Expose safe testing/automation hooks for E2E verification
  window.NinetyNineApp = {
    getState: () => ({
      phase: gameState?.phase,
      total: gameState?.total,
      direction: gameState?.direction,
      turn: gameState?.turn,
      handCount: gameState?.hands?.[viewingSeat]?.length || 0,
      drawCount: gameState?.drawPile?.length || 0,
      discardCount: gameState?.discardPile?.length || 0,
      reshuffleCount: gameState?.reshuffleCount || 0,
      lives: gameState?.lives?.slice(),
      alive: gameState?.alive?.slice(),
      selectedCard,
      undoCount: undoStack.length,
      redoCount: redoStack.length,
      room: p2pRoomCode,
      variant: gameState?.rules?.variant,
      playerCount: gameState?.rules?.playerCount,
      cryptoProofVerified: gameState?.cryptoProofVerified
    }),
    loadPuzzle: id => startNewRound({ puzzleId: id, resetRound: true }),
    startLocalP2P: opts => startP2PRoom(Object.assign({ transportMode: 'local' }, opts)),
    resetGame: () => startNewRound({ resetRound: true }),
    selectCardById: id => {
      selectedCard = id;
      renderSeats();
      renderActionChoiceBar();
      renderHand();
    },
    setModeConfig: cfg => {
      if (cfg.rules) rules = Core.normalizeRules(cfg.rules);
      if (cfg.playMode) playMode = cfg.playMode;
      startNewRound({ resetRound: true });
    }
  };

  function boot() {
    populateLangSelect();
    applyAppearance();
    wireEvents();
    applyLanguage(resolveInitialLang());
    applyHashAndQuery();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();

async function copyWithFallback(text) {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    // Clipboard access can be unavailable even on a secure origin.
  }
  const active = document.activeElement;
  const field = document.createElement('textarea');
  field.readOnly = true;
  field.value = text;
  field.style.cssText = 'position:fixed;inset:0 auto auto 0;opacity:0;font-size:16px';
  (active?.closest('dialog[open]') || document.querySelector('dialog[open]') || document.body).append(field);
  try {
    field.focus({ preventScroll: true });
    field.select();
    if (!document.execCommand('copy')) throw new Error('Copy unavailable');
  } finally {
    field.remove();
    active?.focus({ preventScroll: true });
  }
}
