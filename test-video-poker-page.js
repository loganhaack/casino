/*
 * Video poker through the REAL page code (index.html, offline): deals with
 * vpDeal(), holds (random holds, or perfect play's on some hands), draws with
 * vpDraw(), across every machine, coin count and coin size, and checks on
 * every hand that
 *   bankroll change - ledger change = the hand's net (MISMATCH = chips leaked)
 * and that econReconcile() holds; also that a reload mid-hand keeps the hand
 * and its stake. Run by test-video-poker.js (section F), or alone:
 *   node test-video-poker-page.js [hands]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadPage(store) {
  const makeEl = (id) => ({
    id, textContent: '', innerHTML: '', className: '', value: '', checked: false, disabled: false, hidden: false, style: {}, dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    appendChild() {}, addEventListener() {}, querySelector() { return null; }, setAttribute() {},
    set onclick(fn) { this._onclick = fn; }, get onclick() { return this._onclick; },
  });
  const els = new Map();
  const getEl = (id) => { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id); };
  const sandbox = {
    console, crypto: globalThis.crypto, performance: globalThis.performance,
    Blob: class {}, URL: { createObjectURL: () => '', revokeObjectURL: () => {} }, confirm: () => false,
    setTimeout: () => {}, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) },
    document: { getElementById: getEl, querySelectorAll: () => [], createElement: () => makeEl('tmp'), addEventListener: () => {} },
    BJ: require('./blackjack-core.js'), ECON: require('./economy.js'), TABLE_RULES: require('./tables.js'),
    TCP: require('./tcp-core.js'), SLOTS: require('./slots-core.js'), SLOT_ART: require('./slots-art.js'),
    ROULETTE: require('./roulette-core.js'), PAIGOW: require('./paigow-core.js'), VPOKER: require('./video-poker-core.js'), BACCARAT: require('./baccarat-core.js'), CRAPS: require('./craps-core.js'),
  };
  sandbox.globalThis = sandbox;
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  if (!html.includes('<script src="video-poker-core.js"></script>')) throw new Error('index.html does not load video-poker-core.js');
  const code = html.match(/<script>([\s\S]*?)<\/script>/)[1] +
    '\n;globalThis.__vp = { getS: () => S, vpDeal, vpDraw, vpBest, econReconcile, setHeld: (h) => { vpHeld = h; }, getHeld: () => vpHeld, showGame, save };';
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'index.html:script' });
  return sandbox.__vp;
}

function run(ok, hands) {
  const V = require('./video-poker-core.js');
  const R = require('./tables.js').videoPoker;
  const store = new Map();
  let H = loadPage(store), S = H.getS();
  const ledger = () => Object.entries(S.econ.ledger).reduce((a, [k, v]) => a + (k === 'opening' ? 0 : v), 0);
  H.showGame('vp');
  // A big bankroll, booked as opening balance so the ledger identity still holds.
  S.chips += 10000000; S.econ.ledger.opening += 10000000;
  if (!H.econReconcile(S).ok) ok(false, 'reconcile before play');
  let seed = 4242;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  const ids = Object.keys(R.machines);
  let n = 0, mismatches = 0, hint = 0;
  const cats = new Array(V.NCAT).fill(0);
  for (let i = 0; i < hands; i++) {
    S.vp.machine = ids[Math.floor(rnd() * ids.length)];
    S.vp.coins = 1 + Math.floor(rnd() * R.coinsMax);
    S.vp.denom = R.denoms[Math.floor(rnd() * 3)];
    const c0 = S.chips, l0 = ledger(), net0 = S.vp.stats.net;
    H.vpDeal();
    let r = S.vp.round;
    if (!r) { ok(false, 'page refused to deal'); break; }
    ok(S.chips === c0 - r.stake && r.stake === S.vp.coins * S.vp.denom, 'the stake leaves the bankroll at the deal');
    if (i % 97 === 5) {   // reload mid-hand: the hand and its stake survive
      H.save();
      H = loadPage(store); S = H.getS(); H.showGame('vp');
      ok(S.vp.round && S.vp.round.hand.join() === r.hand.join() && S.chips === c0 - r.stake, 'a reload keeps the hand and the stake');
      r = S.vp.round;
    }
    if (i % 200 === 0) { H.vpBest(); hint++; }        // perfect play's hold, from the page's hint
    else H.setHeld([0, 1, 2, 3, 4].map(() => rnd() < 0.4));
    const held = H.getHeld().slice();
    const expectFinal = V.draw(r.hand, held, r.draws);
    const expect = V.settle(r.bet, expectFinal, R);
    H.vpDraw();
    ok(!S.vp.round, 'the hand settled');
    const net = S.vp.stats.net - net0;
    ok(net === expect.net, 'the page paid what VPOKER.settle pays for that hold');
    if (S.chips - c0 - (ledger() - l0) !== net) mismatches++;
    if (!H.econReconcile(S).ok) { ok(false, 'econReconcile broke'); break; }
    cats[expect.cat]++;
    n++;
  }
  ok(mismatches === 0, `bankroll change - ledger change == hand net on ${n.toLocaleString()} hands (MISMATCH ${mismatches})`);
  ok(n === hands, `played ${n} of ${hands} hands`);
  // A hand over the table limit is refused, and nothing moves.
  S.vp.coins = R.coinsMax; S.vp.denom = R.denoms[R.denoms.length - 1];
  const c0 = S.chips;
  S.econ.xp = 0;   // Lv 1: the lowest limit
  H.vpDeal();
  ok(!S.vp.round && S.chips === c0, 'over the table limit: refused, no chips move');
  const st = S.vp.stats;
  console.log(`  ${n.toLocaleString()} page hands (${hint} on the hint's hold): net ${st.net}, wagered ${st.wagered}`);
}

module.exports = { run: (ok) => run(ok, 20000) };

if (require.main === module) {
  let failed = 0, checks = 0;
  run((c, m) => { checks++; if (!c) { failed++; if (failed < 20) console.log('  FAIL ' + m); } }, parseInt(process.argv[2], 10) || 20000);
  console.log(`${failed ? 'FAIL' : 'PASS'}: ${checks} checks, ${failed} failed`);
  if (failed) process.exitCode = 1;
}
