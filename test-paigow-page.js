/*
 * Pai Gow Poker through the REAL page code (index.html, offline): deals with
 * pgDeal(), sets the hand with pgSet() (house way, or a random
 * legal arrangement), and checks every hand that
 *   bankroll change - ledger change = the hand's net (MISMATCH = chips leaked)
 * and that econReconcile() holds. Run by test-paigow.js (section F), or alone:
 *   node test-paigow-page.js [hands]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadPage() {
  const makeEl = (id) => ({
    id, textContent: '', innerHTML: '', className: '', value: '', checked: false, disabled: false, hidden: false, style: {}, dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    appendChild() {}, addEventListener() {}, querySelector() { return null; }, setAttribute() {},
    set onclick(fn) { this._onclick = fn; }, get onclick() { return this._onclick; },
  });
  const els = new Map(), store = new Map();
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
  if (!html.includes('<script src="paigow-core.js"></script>')) throw new Error('index.html does not load paigow-core.js');
  const code = html.match(/<script>([\s\S]*?)<\/script>/)[1] +
    '\n;globalThis.__pg = { getS: () => S, pgDeal, pgSet, econReconcile, setLow: (l) => { pgLow = l; }, showGame };';
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'index.html:script' });
  return sandbox.__pg;
}

function run(ok, hands) {
  const P = require('./paigow-core.js');
  const H = loadPage(), S = H.getS();
  const ledger = () => Object.entries(S.econ.ledger).reduce((a, [k, v]) => a + (k === 'opening' ? 0 : v), 0);
  H.showGame('pg');
  // A big bankroll, booked as opening balance so the ledger identity still holds.
  S.chips += 10000000; S.econ.ledger.opening += 10000000;
  if (!H.econReconcile(S).ok) ok(false, 'reconcile before play');
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  let n = 0, mismatches = 0;
  for (let i = 0; i < hands; i++) {
    S.pg.bets = { ante: 20 * (1 + Math.floor(rnd() * 5)), bonus: rnd() < 0.5 ? 0 : 5 * (1 + Math.floor(rnd() * 3)), hedge: rnd() < 0.5 ? 0 : 5 };
    const c0 = S.chips, l0 = ledger(), net0 = S.pg.stats.net;
    H.pgDeal();
    const r = S.pg.round;
    if (!r) { ok(false, 'page refused to deal: ' + (S.chips < 200 ? 'broke' : 'unknown')); break; }
    ok(S.chips === c0 - r.stake, 'the stake leaves the bankroll at the deal');
    if (rnd() < 0.3) {   // some other legal arrangement
      const legal = P.splits(r.player).filter(s => s.ok);
      H.setLow(legal[Math.floor(rnd() * legal.length)].low.slice());
    }
    H.pgSet();
    ok(!S.pg.round, 'the hand settled');
    const net = S.pg.stats.net - net0;
    if (S.chips - c0 - (ledger() - l0) !== net) mismatches++;
    if (!H.econReconcile(S).ok) { ok(false, 'econReconcile broke'); break; }
    n++;
  }
  ok(mismatches === 0, `bankroll change - ledger change == hand net on ${n.toLocaleString()} hands (MISMATCH ${mismatches})`);
  ok(n === hands, `played ${n} of ${hands} hands`);
  const st = S.pg.stats;
  console.log(`  ${n.toLocaleString()} page hands: net ${st.net}, wins ${st.wins}, pushes ${st.pushes}, losses ${st.losses}`);
}

module.exports = { run: (ok) => run(ok, 20000) };

if (require.main === module) {
  let failed = 0, checks = 0;
  run((c, m) => { checks++; if (!c) { failed++; console.log('  FAIL ' + m); } }, parseInt(process.argv[2], 10) || 20000);
  console.log(`${failed ? 'FAIL' : 'PASS'}: ${checks} checks, ${failed} failed`);
  if (failed) process.exitCode = 1;
}
