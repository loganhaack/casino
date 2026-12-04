/*
 * Baccarat through the REAL page code (index.html, offline): random legal
 * bets, bcDeal() deals and settles, and every hand must satisfy
 *   bankroll change - ledger change = the hand's net (MISMATCH = chips leaked)
 * with econReconcile() holding; the page's net must equal BACCARAT.settle on
 * the cards it dealt; illegal bets and over-limit bets move nothing; the
 * scoreboard follows the results and survives a reload. Run by
 * test-baccarat.js (section F), or alone:
 *   node test-baccarat-page.js [hands]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadPage(store) {
  const makeEl = (id) => ({
    id, textContent: '', innerHTML: '', className: '', value: '', checked: false, disabled: false, hidden: false, style: {}, dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    appendChild() {}, addEventListener() {}, querySelector() { return null; },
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
    ROULETTE: require('./roulette-core.js'), PAIGOW: require('./paigow-core.js'), VPOKER: require('./video-poker-core.js'),
    BACCARAT: require('./baccarat-core.js'), CRAPS: require('./craps-core.js'),
  };
  sandbox.globalThis = sandbox;
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  if (!html.includes('<script src="baccarat-core.js"></script>')) throw new Error('index.html does not load baccarat-core.js');
  const code = html.match(/<script>([\s\S]*?)<\/script>/)[1] +
    '\n;globalThis.__bc = { getS: () => S, bcDeal, econReconcile, showGame, save };';
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'index.html:script' });
  return sandbox.__bc;
}

function run(ok, hands) {
  const B = require('./baccarat-core.js');
  const R = require('./tables.js').baccarat;
  const store = new Map();
  let H = loadPage(store), S = H.getS();
  const ledger = () => Object.entries(S.econ.ledger).reduce((a, [k, v]) => a + (k === 'opening' ? 0 : v), 0);
  H.showGame('bc');
  S.chips += 10000000; S.econ.ledger.opening += 10000000;
  if (!H.econReconcile(S).ok) ok(false, 'reconcile before play');
  let seed = 777;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  const pick = (k) => R.bets[k].min + R.bets[k].step * Math.floor(rnd() * 4);
  let n = 0, mismatches = 0, refused = 0;
  for (let i = 0; i < hands; i++) {
    const bets = { player: 0, banker: 0, tie: 0, playerPair: 0, bankerPair: 0 };
    bets[rnd() < 0.5 ? 'player' : 'banker'] = rnd() < 0.85 ? 1 : 0;
    for (const k of ['tie', 'playerPair', 'bankerPair']) if (rnd() < 0.3) bets[k] = 1;
    for (const k of Object.keys(bets)) if (bets[k]) bets[k] = pick(k);
    const legal = B.betError(bets, R) === null;
    S.bc.bets = bets;
    const c0 = S.chips, l0 = ledger(), net0 = S.bc.stats.net, h0 = S.bc.history.length;
    H.bcDeal();
    if (!legal) { ok(S.chips === c0 && S.bc.history.length === h0, 'an illegal bet moved nothing'); refused++; continue; }
    const last = S.bc.history[S.bc.history.length - 1];
    ok(last && S.bc.history.length === h0 + 1 || S.bc.history.length === 2000, 'a hand was dealt');
    const net = S.bc.stats.net - net0;
    const hand = { player: last.player.split(',').map(Number), banker: last.banker.split(',').map(Number) };
    hand.p = B.total(hand.player); hand.b = B.total(hand.banker);
    hand.winner = hand.p > hand.b ? 'player' : hand.b > hand.p ? 'banker' : 'tie';
    ok(hand.p === last.p && hand.b === last.b, 'totals match the cards');
    ok(B.settle(bets, hand, R).net === net, 'the page paid what BACCARAT.settle pays for those cards');
    const road = S.bc.road[S.bc.road.length - 1];
    ok(road && road[0] === hand.winner[0], 'the scoreboard shows the result');
    if (S.chips - c0 - (ledger() - l0) !== net) mismatches++;
    if (!H.econReconcile(S).ok) { ok(false, 'econReconcile broke'); break; }
    if (i % 997 === 3) {   // reload: scoreboard and stats survive
      const road0 = JSON.stringify(S.bc.road), hands0 = S.bc.stats.hands;
      H.save(); H = loadPage(store); S = H.getS(); H.showGame('bc');
      ok(JSON.stringify(S.bc.road) === road0 && S.bc.stats.hands === hands0, 'a reload keeps the scoreboard and stats');
    }
    n++;
  }
  ok(mismatches === 0, `bankroll change - ledger change == hand net on ${n.toLocaleString()} hands (MISMATCH ${mismatches})`);
  ok(refused > 0 && n > hands * 0.5, `played ${n} hands, ${refused} illegal bet sets refused`);
  // over the table limit: Lv 1 is 500 a bet
  S.econ.xp = 0; S.bc.bets = { player: 600, banker: 0, tie: 0, playerPair: 0, bankerPair: 0 };
  const c0 = S.chips, h0 = S.bc.stats.hands;
  H.bcDeal();
  ok(S.chips === c0 && S.bc.stats.hands === h0, 'over the table limit: refused, no chips move');
  const st = S.bc.stats;
  console.log(`  ${n.toLocaleString()} page hands: Banker ${st.banker}, Player ${st.player}, Tie ${st.tie}, net ${st.net}`);
}

module.exports = { run: (ok) => run(ok, 20000) };

if (require.main === module) {
  let failed = 0, checks = 0;
  run((c, m) => { checks++; if (!c) { failed++; if (failed < 20) console.log('  FAIL ' + m); } }, parseInt(process.argv[2], 10) || 20000);
  console.log(`${failed ? 'FAIL' : 'PASS'}: ${checks} checks, ${failed} failed`);
  if (failed) process.exitCode = 1;
}
