/*
 * Craps through the REAL page code (index.html, offline): bets placed with the
 * page's own click handler (crClick, add and remove, every kind of bet) and
 * now and then a raw layout that may be illegal; crRoll() rolls and pays.
 * Every roll must satisfy
 *   (bankroll change - ledger change) + layout change = the roll's net
 * (MISMATCH = chips leaked) with econReconcile() holding; the page's result
 * must equal CRAPS.roll on the dice it rolled; illegal layouts and over-limit
 * bets move nothing; take-downs return exactly what came down and leave the
 * contract bets; the table survives a reload. Run by test-craps.js (section
 * E), or alone:
 *   node test-craps-page.js [rolls]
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
  if (!html.includes('<script src="craps-core.js"></script>')) throw new Error('index.html does not load craps-core.js');
  const code = html.match(/<script>([\s\S]*?)<\/script>/)[1] +
    '\n;globalThis.__cr = { getS: () => S, crRoll, crClick, crTakeDown, econReconcile, showGame, save, setRemoving: (v) => { crRemoving = v; }, $ };';
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'index.html:script' });
  return sandbox.__cr;
}

function run(ok, rolls) {
  const C = require('./craps-core.js');
  const R = require('./tables.js').craps;
  const store = new Map();
  let H = loadPage(store), S = H.getS();
  const ledger = () => Object.entries(S.econ.ledger).reduce((a, [k, v]) => a + (k === 'opening' ? 0 : v), 0);
  H.showGame('cr');
  S.chips += 10000000; S.econ.ledger.opening += 10000000;
  S.econ.xp = 1e9;   // a high rank: limits out of the way (the limit is tested at the end)
  if (!H.econReconcile(S).ok) ok(false, 'reconcile before play');
  let seed = 4242;
  const rnd = (m) => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 8) % m;   // high bits: an LCG's low bits cycle
  const CHIPS = [1, 5, 5, 25, 100];
  const ODDS = ['passOdds', 'dpOdds', ...C.POINTS.map(n => 'comeOdds' + n), ...C.POINTS.map(n => 'dcOdds' + n)];
  let n = 0, mismatches = 0, refused = 0, downs = 0, clicks = 0, rawTried = 0;
  const seen = new Set();
  for (let i = 0; i < rolls; i++) {
    // build the next layout with the page's own clicks
    const k = rnd(4);
    for (let j = 0; j < k; j++) {
      const pool = rnd(3) ? (rnd(3) ? C.BASE_KEYS : ['pass', 'dp', 'come', 'dc']) : ODDS;
      H.setRemoving(rnd(5) === 0);
      S.cr.chip = CHIPS[rnd(CHIPS.length)];
      H.crClick(pool[rnd(pool.length)]);
      clicks++;
    }
    H.setRemoving(false);
    if (S.cr.point && rnd(3) === 0) { S.cr.chip = 5; if (S.cr.bets.dp) H.crClick('dpOdds'); if (S.cr.bets.pass) H.crClick('passOdds'); }   // odds behind the line
    // now and then a raw layout (possibly illegal): the roll must refuse it and move nothing
    let raw = false;
    if (rnd(25) === 0) {
      raw = true; rawTried++;
      const w = Object.assign({}, S.cr.bets);
      const key = C.BET_KEYS[rnd(C.BET_KEYS.length)];
      w[key] = [0, 1, 3, 7, 10, 12, 55, 600][rnd(8)];
      S.cr.want = w;
    }
    const c0 = S.chips, l0 = ledger(), in0 = C.sum(S.cr.bets), net0 = S.cr.stats.net, r0 = S.cr.stats.rolls;
    const bets0 = JSON.stringify(S.cr.bets), want = C.clean(S.cr.want), before = { point: S.cr.point, bets: S.cr.bets };
    const legal = C.layoutError({ point: S.cr.point, bets: S.cr.bets }, want, R, null) === null;
    H.crRoll();
    if (S.cr.stats.rolls === r0) {
      ok(raw || !legal || C.sum(want) === 0, `a legal layout was refused: ${JSON.stringify(want)} (${H.$('crMsg').textContent})`);
      ok(S.chips === c0 && JSON.stringify(S.cr.bets) === bets0, 'a refused roll moved nothing');
      refused++;
      if (raw || C.sum(want) === 0) S.cr.want = Object.assign({}, S.cr.bets, S.cr.point === null ? { [rnd(2) ? 'pass' : 'dp']: 10 } : {});
      continue;
    }
    // a raw layout is tidied by the page first (contract bets as they are, stray odds dropped); whatever it rolls must be legal
    ok(C.layoutError(before, S.cr.last.bets, R, null) === null, 'an illegal layout was rolled: ' + JSON.stringify(S.cr.last.bets));
    if (!raw) ok(legal, 'the page rolled a layout the core calls illegal: ' + JSON.stringify(want));
    const L = S.cr.last;
    const again = C.roll({ point: L.pointBefore, bets: L.bets }, L.dice, R);
    ok(again.returned === L.returned && again.net === L.net && again.point === S.cr.point &&
       JSON.stringify(again.bets) === JSON.stringify(S.cr.bets), 'the page paid what CRAPS.roll pays for those dice');
    if (!raw) ok(JSON.stringify(L.bets) === JSON.stringify(want), 'the page rolled the layout that was built');
    for (const r of L.results) seen.add(r.key + ':' + r.out);
    const net = S.cr.stats.net - net0;
    ok(net === L.net, 'stats net = the roll net');
    if ((S.chips - c0) - (ledger() - l0) + (C.sum(S.cr.bets) - in0) !== net) mismatches++;
    if (!H.econReconcile(S).ok) { ok(false, 'econReconcile broke'); break; }
    // the next layout: what's on the table plus winners back up
    for (const k2 of Object.keys(S.cr.bets)) ok(S.cr.want[k2] === S.cr.bets[k2] || C.isOdds(k2) || !/^(come|dc)\d/.test(k2), 'contract bets stay in the next layout');
    if (rnd(40) === 0) {   // take everything down that can come down
      const c1 = S.chips, keepSum = Object.entries(S.cr.bets).filter(([k2]) => /^(come|dc)\d/.test(k2) || ((k2 === 'pass' || k2 === 'dp') && S.cr.point !== null)).reduce((a, [, v]) => a + v, 0);
      const in1 = C.sum(S.cr.bets);
      H.crTakeDown();
      ok(C.sum(S.cr.bets) === keepSum && S.chips - c1 === in1 - keepSum, 'take down: exactly the removable chips come back');
      ok(H.econReconcile(S).ok, 'econReconcile after a take-down');
      downs++;
    }
    if (i % 997 === 5) {   // reload: the table, the layout being built and the stats survive
      const t0 = JSON.stringify([S.cr.point, S.cr.bets, S.cr.stats.rolls, S.chips]);
      H.save(); H = loadPage(store); S = H.getS(); H.showGame('cr');
      ok(JSON.stringify([S.cr.point, S.cr.bets, S.cr.stats.rolls, S.chips]) === t0, 'a reload keeps the table');
      ok(H.econReconcile(S).ok, 'econReconcile after a reload');
    }
    n++;
  }
  ok(mismatches === 0, `(bankroll - ledger) + layout change == roll net on ${n.toLocaleString()} rolls (MISMATCH ${mismatches})`);
  ok(n > rolls * 0.5 && refused > 0 && downs > 0, `rolled ${n}, refused ${refused} (raw layouts tried ${rawTried}), ${downs} take-downs, ${clicks} clicks`);
  // every way a bet can end showed up
  const want = ['pass:win', 'pass:lose', 'dp:win', 'dp:lose', 'dp:push', 'come:move', 'dc:move', 'passOdds:win', 'passOdds:lose',
    'dpOdds:win', 'place6:win', 'place6:lose', 'hard8:win', 'hard8:lose', 'field:win', 'field:lose', 'any7:win', 'yo:win'];
  const missing = want.filter(x => !seen.has(x));
  ok(missing.length === 0, 'outcomes never seen: ' + missing.join(', '));
  // contract bets refuse clicks
  S.cr.point = 6; S.cr.bets = { pass: 10 }; S.cr.want = { pass: 10 };
  S.econ.ledger.opening -= 10; S.chips -= 0;   // (the pass bet above is test scaffolding: keep the identity honest)
  H.setRemoving(true); H.crClick('pass'); H.setRemoving(false);
  ok(S.cr.want.pass === 10, 'the pass line can\'t come down after the point');
  H.crClick('come');
  ok(S.cr.want.come > 0, 'a come bet can go up with the point on');
  S.cr.chip = 5000; H.crClick('passOdds');
  ok(S.cr.want.passOdds === 50, `odds stop at the maximum (5x on the 6): ${S.cr.want.passOdds}`);
  // over the table limit: Lv 1 is 500 a bet
  S.cr.point = null; S.cr.bets = {}; S.cr.want = { place6: 600 };
  S.econ.xp = 0;
  const c0 = S.chips, r0 = S.cr.stats.rolls;
  H.crRoll();
  ok(S.chips === c0 && S.cr.stats.rolls === r0, 'over the table limit: refused, no chips move');
  S.cr.want = {}; S.cr.chip = 1000; H.crClick('place6');
  ok(!S.cr.want.place6, 'a click over the table limit adds nothing');
  const st = S.cr.stats;
  console.log(`  ${n.toLocaleString()} page rolls (${clicks.toLocaleString()} clicks, ${downs} take-downs, ${refused} refused): ` +
    `sevens ${(100 * st.totals[7] / st.rolls).toFixed(2)}%, points ${st.points}, made ${st.made}, seven-outs ${st.sevenOuts}, net ${st.net}`);
}

module.exports = { run: (ok) => run(ok, 30000) };

if (require.main === module) {
  let failed = 0, checks = 0;
  run((c, m) => { checks++; if (!c) { failed++; if (failed < 20) console.log('  FAIL ' + m); } }, parseInt(process.argv[2], 10) || 30000);
  console.log(`${failed ? 'FAIL' : 'PASS'}: ${checks} checks, ${failed} failed`);
  if (failed) process.exitCode = 1;
}
