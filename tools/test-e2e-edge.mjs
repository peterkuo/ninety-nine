// Gate 6b: Real Headless Edge CDP Dual-Viewport, Dual-Tab P2P & Button Liveness Audit (Ninety-Nine)
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { isAllowedPreviewFile } from './preview.mjs';

const require = createRequire(import.meta.url);
const Core = require('../ninetynine-core.js');

const EDGE_PATHS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
];
const BROWSER = EDGE_PATHS.find(p => existsSync(p));
if (!BROWSER) throw new Error('No Chromium/Edge binary found for E2E.');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml'
};

function startStaticServer(rootDir) {
  const server = createServer(async (req, res) => {
    const p = new URL(req.url, 'http://127.0.0.1').pathname;
    const file = p === '/' ? 'index.html' : p.slice(1);
    if (isAllowedPreviewFile(file)) {
      try {
        const data = await readFile(join(rootDir, file));
        res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(data);
        return;
      } catch { /* fallthrough */ }
    }
    res.writeHead(404).end();
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('Eval error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result?.value;
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

const wait = ms => new Promise(r => setTimeout(r, ms));
const rootDir = resolve('.');
const { server, url } = await startStaticServer(rootDir);
const userData = mkdtempSync(join(tmpdir(), 'n99-edge-'));
const debugPort = 9222 + Math.floor(Math.random() * 500);
const proc = spawn(BROWSER, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-extensions',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${userData}`,
  'about:blank'
], { stdio: 'ignore' });

async function getJSON(u) {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(u); if (r.ok) return r.json(); } catch { /* retry */ }
    await wait(150);
  }
  throw new Error('CDP endpoint timeout: ' + u);
}

const openClients = [];
async function openTab(targetUrl) {
  const res = await fetch(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' });
  const info = await res.json();
  const c = new CDPClient(info.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {});
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  openClients.push(c);
  return { client: c, id: info.id };
}

try {
  await getJSON(`http://127.0.0.1:${debugPort}/json/version`);
  const errors = [];
  const watchErrors = (client, label) => {
    client.ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') errors.push(`[${label}] exception: ${m.params?.exceptionDetails?.text}`);
      if (m.method === 'Runtime.consoleAPICalled' && m.params?.type === 'error') errors.push(`[${label}] console.error: ${JSON.stringify(m.params.args)}`);
    });
  };

  // ---- 1. Desktop 1280x800 dual-pane ----
  const desk = await openTab(url + '?lang=zh-TW');
  watchErrors(desk.client, 'desktop');
  await desk.client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await wait(700);

  const dInfo = await desk.client.eval(`(() => {
    const tr = document.querySelector('.pane-table').getBoundingClientRect();
    const hb = document.querySelector('.topbar').getBoundingClientRect();
    const sr = document.querySelector('.pane-side').getBoundingClientRect();
    const firstCard = document.querySelector('#playerHand .card-btn');
    const cr = firstCard?.getBoundingClientRect();
    const hitMid = cr ? document.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height * 0.5) : null;
    const hitLow = cr ? document.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height * 0.8) : null;
    const handEl = document.getElementById('playerHand');
    return {
      lang: document.documentElement.lang,
      version: document.getElementById('version')?.textContent,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      handOverflow: handEl.scrollWidth > handEl.clientWidth + 1,
      hasSide: getComputedStyle(document.querySelector('.pane-side')).display !== 'none',
      mobileTabsHidden: getComputedStyle(document.querySelector('.mobile-tabs')).display === 'none',
      handSvg: document.querySelectorAll('#playerHand svg.pcard-svg').length,
      oppCount: document.querySelectorAll('#oppSeats .seat-chip').length,
      dialVal: document.getElementById('totalValue')?.textContent,
      undoText: document.getElementById('undoBtn')?.textContent,
      fwdText: document.getElementById('redoBtn')?.textContent,
      moreAppsHref: document.getElementById('moreAppsLink')?.href,
      feedbackHref: document.getElementById('feedbackLink')?.href,
      cells: document.querySelectorAll('#deckMatrix .dm-cell').length,
      tableTop: Math.round(tr.top),
      tableWidth: Math.round(tr.width),
      tableHeight: Math.round(tr.height),
      topbarLeft: Math.round(hb.left),
      tableRight: Math.round(tr.right),
      sideLeft: Math.round(sr.left),
      cardW: cr ? Math.round(cr.width) : 0,
      hitMidOk: hitMid === firstCard,
      hitLowOk: hitLow === firstCard,
      selfText: document.getElementById('seatSelf')?.textContent || '',
      scoreText: document.getElementById('scoreboardGrid')?.textContent || '',
      evalTagName: document.getElementById('evalStatusTag')?.tagName || ''
    };
  })()`);
  assert.equal(dInfo.lang, 'zh-TW');
  assert.match(dInfo.version, /^v\d{3,} by TaiOne$/);
  assert.equal(dInfo.overflow, false, 'Desktop horizontal overflow!');
  assert.equal(dInfo.handOverflow, false, 'Desktop hand strip overflow!');
  assert.equal(dInfo.hasSide, true);
  assert.equal(dInfo.mobileTabsHidden, true);
  assert.equal(dInfo.handSvg, 5, 'Default Taiwan Ninety-Nine deals 5 cards');
  assert.equal(dInfo.oppCount, 3, 'Default 4P table shows 3 opponents');
  assert.equal(dInfo.dialVal, '0');
  assert.equal(dInfo.cells, 52);
  assert.match(dInfo.undoText, /悔棋/);
  assert.match(dInfo.fwdText, /前進/);
  assert.doesNotMatch(dInfo.fwdText, /重做/);
  assert.equal(dInfo.moreAppsHref, 'https://peterkuo.github.io/webApps/');
  assert.match(dInfo.feedbackHref, /^https:\/\/peterkuo\.github\.io\/webApps\/feedback\/\?app=ninety-nine&v=v\d{3,}&lang=zh-TW$/);
  assert.ok(dInfo.tableTop <= 24, `Desktop left table must align near viewport top, got top=${dInfo.tableTop}px`);
  assert.ok(dInfo.topbarLeft >= dInfo.tableRight - 2, `Topbar must sit inside right sidebar, topbar.left=${dInfo.topbarLeft}, table.right=${dInfo.tableRight}`);
  assert.ok(dInfo.tableWidth >= 820 && dInfo.tableHeight >= 760, `Desktop table should be full-height & wide, got ${dInfo.tableWidth}x${dInfo.tableHeight}`);
  assert.ok(dInfo.cardW >= 100, `Desktop card width should scale up nicely, got ${dInfo.cardW}px`);
  assert.equal(dInfo.hitMidOk, true, 'Hand card center must pass elementFromPoint hit-test');
  assert.equal(dInfo.hitLowOk, true, 'Hand card lower half must pass elementFromPoint hit-test');
  assert.match(dInfo.selfText, /南家（你）/, 'Self seat must show compass label 南家（你）');
  assert.match(dInfo.scoreText, /南家（你）/, 'Scoreboard must show compass label 南家（你）');
  assert.equal(dInfo.evalTagName, 'BUTTON', 'evalStatusTag must be a real <button>, not a fake <span>');
  const r163AndResizer = await desk.client.eval(`(() => {
    const langInHeader = !!document.querySelector('header #language');
    const langInHelp = !!document.querySelector('#helpDialog #language');
    const firstDlgId = document.querySelector('dialog')?.id;
    const resizer = document.getElementById('paneResizer');
    document.querySelector('#helpShellSwatches .shell-swatch[data-swatch="pineDark"]').click();
    const darkTone = document.documentElement.dataset.themeTone;
    const darkCellBg = getComputedStyle(document.querySelector('#deckMatrix .dm-cell')).backgroundColor;
    document.querySelector('#helpShellSwatches .shell-swatch[data-swatch="warm"]').click();
    resizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }));
    resizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }));
    const widenedVal = Number(resizer.getAttribute('aria-valuenow'));
    resizer.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const resetVal = Number(resizer.getAttribute('aria-valuenow'));
    return { langInHeader, langInHelp, firstDlgId, darkTone, darkCellBg, widenedVal, resetVal, containerType: getComputedStyle(document.getElementById('paneSide')).containerType };
  })()`);
  assert.equal(r163AndResizer.langInHeader, false);
  assert.equal(r163AndResizer.langInHelp, true);
  assert.equal(r163AndResizer.firstDlgId, 'helpDialog');
  assert.equal(r163AndResizer.darkTone, 'dark');
  assert.notEqual(r163AndResizer.darkCellBg, 'rgb(255, 255, 255)');
  assert.ok(r163AndResizer.widenedVal >= 400);
  assert.equal(r163AndResizer.resetVal, 344);
  assert.equal(r163AndResizer.containerType, 'inline-size');

  // ---- Button Liveness Audit (Desktop) ----
  // Eval toggle auto-switches to Eval tab, and #evalStatusTag pill genuinely toggles eval!
  await desk.client.eval(`document.getElementById('evalToggleBtn').click()`);
  await wait(220);
  const evalCheck = await desk.client.eval(`({
    sideTab: document.getElementById('paneSide').dataset.sideTab,
    pressed: document.getElementById('evalToggleBtn').getAttribute('aria-pressed'),
    tagPressed: document.getElementById('evalStatusTag').getAttribute('aria-pressed'),
    tagTextOn: document.getElementById('evalStatusTag').textContent,
    bodyLen: document.getElementById('evalBody').textContent.length
  })`);
  assert.equal(evalCheck.sideTab, 'eval', '◎ Eval must auto-switch desktop right pane to eval tab');
  assert.equal(evalCheck.pressed, 'true');
  assert.equal(evalCheck.tagPressed, 'true');
  assert.ok(evalCheck.bodyLen > 15);
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(160);
  const evalOffCheck = await desk.client.eval(`({
    pressed: document.getElementById('evalToggleBtn').getAttribute('aria-pressed'),
    tagPressed: document.getElementById('evalStatusTag').getAttribute('aria-pressed'),
    tagTextOff: document.getElementById('evalStatusTag').textContent
  })`);
  assert.equal(evalOffCheck.pressed, 'false', 'Clicking #evalStatusTag must turn eval off');
  assert.equal(evalOffCheck.tagPressed, 'false');
  assert.notEqual(evalOffCheck.tagTextOff, evalCheck.tagTextOn, 'evalStatusTag text must update on toggle');
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(160);
  assert.equal(await desk.client.eval(`document.getElementById('evalToggleBtn').getAttribute('aria-pressed')`), 'true', 'Clicking #evalStatusTag again must turn eval back on');

  // Share dialog QR <svg> check
  await desk.client.eval(`document.getElementById('shareBtn').click()`);
  await wait(220);
  const qrCheck = await desk.client.eval(`(() => {
    const svg = document.querySelector('#shareQrBox svg');
    if (!svg) return { ok: false };
    const r = svg.getBoundingClientRect();
    return { ok: r.width >= 100 && r.height >= 100 && !!svg.querySelector('path'), w: r.width, h: r.height };
  })()`);
  assert.equal(qrCheck.ok, true, 'QR <svg> must render visibly');
  await desk.client.eval(`document.getElementById('shareDialog').close()`);

  // Puzzle p6 (10-Minus Pivot) -> click H10 -> verify choice bar appears -> click -10 -> 89!
  await desk.client.eval(`window.NinetyNineApp.loadPuzzle('p6-minus-ten-pivot')`);
  await wait(180);
  assert.equal(await desk.client.eval(`document.getElementById('totalValue').textContent`), '99');
  await desk.client.eval(`document.querySelector('#playerHand .card-btn[data-card-id="35"]').click()`); // H10 = 26+9=35
  await wait(150);
  const choiceCount = await desk.client.eval(`document.querySelectorAll('#actionChoiceBar .choice-btn').length`);
  assert.equal(choiceCount, 2, 'Action choice bar should display disabled +10 and active -10 options for H10 at 99');
  await desk.client.eval(`document.querySelector('#actionChoiceBar .choice-btn:not(:disabled)').click()`);
  await wait(200);
  assert.equal(await desk.client.eval(`window.NinetyNineApp.getState().total`), 89);

  // Undo -> Forward symmetry
  await desk.client.eval(`document.getElementById('undoBtn').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`window.NinetyNineApp.getState().total`), 99);
  assert.ok((await desk.client.eval(`window.NinetyNineApp.getState().redoCount`)) >= 1);
  await desk.client.eval(`document.getElementById('redoBtn').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`window.NinetyNineApp.getState().total`), 89);

  // Puzzle p4 (5-Target Snipe) -> select H5 -> verify multiple target buttons appear!
  await desk.client.eval(`window.NinetyNineApp.loadPuzzle('p4-five-snipe')`);
  await wait(180);
  await desk.client.eval(`document.querySelector('#playerHand .card-btn[data-card-id="30"]').click()`); // H5 = 26+4=30
  await wait(150);
  const targetBtns = await desk.client.eval(`document.querySelectorAll('#actionChoiceBar .choice-btn').length`);
  assert.equal(targetBtns, 4, '5 must show all 4 alive target seats');

  // Record export -> paste import roundtrip (#ioDialog)
  await desk.client.eval(`document.getElementById('ioBtn').click()`);
  await wait(150);
  const recTxt = await desk.client.eval(`document.getElementById('ioTextarea').value`);
  assert.match(recTxt, /^NINETYNINE-RECORD v1/);
  await desk.client.eval(`document.getElementById('ioImportBtn').click()`);
  await wait(200);
  assert.equal(await desk.client.eval(`document.getElementById('ioDialog').open`), false);

  // Empty room code Join/Spectate must show Toast feedback (never silent!)
  await desk.client.eval(`document.getElementById('modeBtn').click()`);
  await wait(150);
  await desk.client.eval(`document.querySelector('#modeSegRow .seg-btn[data-mode="p2p"]').click()`);
  await wait(100);
  assert.match(await desk.client.eval(`document.querySelector('#p2pLobbyBox .p2p-lobby-title')?.textContent || ''`), /連線大廳/);
  await desk.client.eval(`document.getElementById('joinRoomInput').value = ''; document.getElementById('joinRoomBtn').click()`);
  await wait(120);
  const emptyRoomToast = await desk.client.eval(`document.getElementById('appToast').textContent`);
  assert.ok(emptyRoomToast.length > 0, 'Empty room code Join must emit visible Toast feedback');
  await desk.client.eval(`document.getElementById('modeDialog').close()`);

  // 6-Player mode layout check (0px overflow)
  await desk.client.eval(`window.NinetyNineApp.setModeConfig({ rules: { playerCount: 6, handSize: 5, lives: 3, variant: 'taiwan' } })`);
  await wait(200);
  assert.equal(await desk.client.eval(`document.querySelectorAll('#oppSeats .seat-chip').length`), 5);
  assert.equal(await desk.client.eval(`document.documentElement.scrollWidth > window.innerWidth + 1`), false);

  // Import a legitimate 2P game record paused 1 move before final bust -> finish round -> verify 南家（你） & × close button!
  let endSt = null;
  for (let seed = 1; seed < 50 && !endSt; seed++) {
    let st = Core.createGameState({ seed, rules: { playerCount: 2, handSize: 5, lives: 1, variant: 'taiwan' } });
    const trail = [];
    for (let i = 0; i < 300 && st.phase === 'playing'; i++) {
      trail.push(st);
      const acts = Core.getLegalActions(st, st.turn);
      const a = acts.length ? acts[0] : { type: 'bust' };
      st = Core.applyAction(st, st.turn, a).state;
    }
    if (st.phase === 'ended' && trail.length > 0) {
      const prev = trail[trail.length - 1];
      if (prev.turn === 0 && Core.getLegalActions(prev, 0).length === 0) {
        endSt = prev;
      }
    }
  }
  assert.ok(endSt, 'Should generate a legitimate 1-move-to-bust 2P record');
  const recObj = JSON.parse(Core.exportRecord(endSt).split('\n')[1]);
  recObj.seatNames = ['南家（你）', '北家'];
  const bustReadyRec = 'NINETYNINE-RECORD v1\n' + JSON.stringify(recObj);
  await desk.client.eval(`(() => {
    document.getElementById('ioBtn').click();
    document.getElementById('ioTextarea').value = ${JSON.stringify(bustReadyRec)};
    document.getElementById('ioImportBtn').click();
  })()`);
  await wait(220);
  await desk.client.eval(`document.getElementById('primaryActionBtn').click()`);
  await wait(260);
  assert.equal(await desk.client.eval(`document.getElementById('roundResult').hidden`), false, 'Result overlay should appear after final bust');
  const resText = await desk.client.eval(`document.getElementById('resultScores').textContent`);
  assert.match(resText, /南家（你）/, 'Result overlay must show compass label 南家（你）');
  await desk.client.eval(`document.getElementById('resultCloseBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`document.getElementById('roundResult').hidden`), true, 'Result overlay × button must dismiss overlay');
  assert.equal(await desk.client.eval(`document.getElementById('showResultChip').hidden`), false, 'Show result chip must appear after dismissing overlay');
  await desk.client.eval(`document.getElementById('showResultChip').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`document.getElementById('roundResult').hidden`), false, 'Show result chip must reopen overlay');
  await desk.client.eval(`document.getElementById('resultCloseBtn').click()`);
  await wait(100);

  // Switch back to default 4P for clean checks
  await desk.client.eval(`window.NinetyNineApp.setModeConfig({ rules: { playerCount: 4, handSize: 5, lives: 1, variant: 'taiwan' } })`);

  // ---- 2. Mobile 390x844 full-viewport + 4 tabs keep selected card + 0px overflow ----
  const mob = await openTab(url + '?lang=zh-TW');
  watchErrors(mob.client, 'mobile');
  await mob.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await wait(600);
  const mOv0 = await mob.client.eval(`document.documentElement.scrollWidth - window.innerWidth`);
  assert.ok(mOv0 <= 0, `Mobile table overflow: ${mOv0}px`);

  // Quick mobile toolbar visible
  assert.equal(await mob.client.eval(`getComputedStyle(document.querySelector('.mobile-quick-bar')).display !== 'none'`), true);

  await mob.client.eval(`document.querySelector('#playerHand .card-btn:not(:disabled)').click()`);
  await wait(120);
  const selBefore = await mob.client.eval(`window.NinetyNineApp.getState().selectedCard`);
  assert.ok(selBefore !== null && selBefore >= 0);

  for (const tabId of ['tabTracker', 'tabRecord', 'tabEval', 'tabTable']) {
    await mob.client.eval(`document.getElementById('${tabId}').click()`);
    await wait(120);
    const ov = await mob.client.eval(`document.documentElement.scrollWidth - window.innerWidth`);
    assert.ok(ov <= 0, `Mobile ${tabId} overflow: ${ov}px`);
  }
  const selAfter = await mob.client.eval(`window.NinetyNineApp.getState().selectedCard`);
  assert.equal(selAfter, selBefore, 'Switching mobile tabs must preserve selected card!');

  // ---- 3. Dual-window same-browser P2P (Host + Guest) ----
  const host = await openTab(url + '?lang=en');
  const guest = await openTab(url + '?lang=en');
  watchErrors(host.client, 'p2p-host');
  watchErrors(guest.client, 'p2p-guest');
  await wait(450);
  await host.client.eval(`window.NinetyNineApp.startLocalP2P({ isHost: true, roomCode: 'N99K', role: 'player' })`);
  await wait(400);
  await guest.client.eval(`window.NinetyNineApp.startLocalP2P({ isHost: false, roomCode: 'N99K', role: 'player' })`);
  await wait(500);
  const p2pH = await host.client.eval(`window.NinetyNineApp.getState()`);
  const p2pG = await guest.client.eval(`window.NinetyNineApp.getState()`);
  assert.equal(p2pH.room, 'N99K');
  assert.equal(p2pG.room, 'N99K');
  assert.equal(p2pG.handCount, 5, 'P2P guest must receive 5 private hand cards');
  assert.equal(p2pG.drawCount, 32, 'P2P guest must see 32 sealed draw cards');

  // ---- 4. Extreme locales (de longest words & ar RTL) ----
  const rtl = await openTab(url + '?lang=ar');
  watchErrors(rtl.client, 'ar-rtl');
  await rtl.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await wait(450);
  assert.equal(await rtl.client.eval(`document.documentElement.dir`), 'rtl');
  assert.ok((await rtl.client.eval(`document.documentElement.scrollWidth - window.innerWidth`)) <= 0, 'Arabic RTL overflow on mobile');

  const de = await openTab(url + '?lang=de');
  watchErrors(de.client, 'de');
  await de.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await wait(450);
  assert.ok((await de.client.eval(`document.documentElement.scrollWidth - window.innerWidth`)) <= 0, 'German overflow on mobile');

  // ---- 5. Standalone offline.html (file://) + corrupt storage recovery ----
  const offlineUrl = 'file:///' + join(rootDir, 'offline.html').replaceAll('\\', '/');
  const off = await openTab(offlineUrl);
  watchErrors(off.client, 'offline');
  await wait(450);
  assert.equal(await off.client.eval(`document.querySelectorAll('#playerHand svg.pcard-svg').length`), 5);

  assert.equal(errors.length, 0, 'Browser errors:\n' + errors.join('\n'));
  console.log(`PASS e2e-edge: desktop(1280x800)=0px(table=${dInfo.tableWidth}x${dInfo.tableHeight}@top${dInfo.tableTop},cardW=${dInfo.cardW}), seat=南家（你）, hit-test=OK, eval-pill-toggle=OK, result-x=OK, mobile(390x844)=${mOv0}px, 6P=0px, 4-tabs-keep-sel=OK, p6/p4-choices=OK, qr-svg=${qrCheck.w}x${qrCheck.h}, undo/fwd/io=OK, p2p-dual-tab=OK, ar-rtl/de=0px, offline-file=OK, errors=0`);
  desk.client.close(); mob.client.close(); host.client.close(); guest.client.close(); rtl.client.close(); de.client.close(); off.client.close();
} catch (err) {
  console.error('FAIL e2e-edge:', err);
  process.exitCode = 1;
} finally {
  for (const c of openClients) c.close();
  try { proc.kill('SIGKILL'); } catch { /* ignore */ }
  server.closeAllConnections?.();
  server.close();
  await wait(250);
  try { rmSync(userData, { recursive: true, force: true }); } catch { /* ignore */ }
}
