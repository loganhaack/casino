/*
 * Craps checks:
 *   A. roll() against an independent rule table, every bet x every point x all 36 rolls
 *   B. layoutError(): contract bets, come bets, odds limits and steps, minimums, limits
 *   C. the dice: 3.6M rolls of CRAPS.dice() with the crypto RNG, chi-square on the 36 outcomes
 *   D. simulated play (several strategies, millions of rolls) vs the exact edges (4 SE)
 *   E. the real page (test-craps-page.js): chip accounting, page result == roll(), reloads
 *   node test-craps.js [rolls]
 */
'use strict';
const CRAPS = require('./craps-core.js');
const T = require('./tables.js');
const BJ = require('./blackjack-core.js');
const R = CRAPS.checkRules(T.craps);
const B = R.bets;

let failed = 0, checks = 0;
const ok = (c, m) => { checks++; if (!c) { failed++; if (failed < 30) console.log('  FAIL ' + m); } };
const head = (s) => console.log('\n' + s);
const ROLLS = parseInt(process.argv[2], 10) || 4000000;

/* ---------- A: an independent rule table ---------- */
head('[A] roll() vs an independent rule table: every bet, every point, all 36 rolls');
// What a single bet does on a roll: ['win', [n, d]] | ['lose'] | ['push'] | ['move', key] | ['stay']
function rule(k, point, a, b) {
  const t = a + b, pair = a === b, P = [4, 5, 6, 8, 9, 10];
  const TRUE = { 4: [2, 1], 10: [2, 1], 5: [3, 2], 9: [3, 2], 6: [6, 5], 8: [6, 5] };
  const LAYP = { 4: [1, 2], 10: [1, 2], 5: [2, 3], 9: [2, 3], 6: [5, 6], 8: [5, 6] };
  let m;
  switch (k) {
    case 'field': return [2, 3, 4, 9, 10, 11, 12].includes(t) ? ['win', t === 2 ? [2, 1] : t === 12 ? [3, 1] : [1, 1]] : ['lose'];
    case 'any7': return t === 7 ? ['win', [4, 1]] : ['lose'];
    case 'anyCraps': return [2, 3, 12].includes(t) ? ['win', [7, 1]] : ['lose'];
    case 'yo': return t === 11 ? ['win', [15, 1]] : ['lose'];
    case 'aces': return t === 2 ? ['win', [30, 1]] : ['lose'];
    case 'boxcars': return t === 12 ? ['win', [30, 1]] : ['lose'];
    case 'aceDeuce': return t === 3 ? ['win', [15, 1]] : ['lose'];
    case 'pass':
      if (point === null) return t === 7 || t === 11 ? ['win', [1, 1]] : [2, 3, 12].includes(t) ? ['lose'] : ['stay'];
      return t === point ? ['win', [1, 1]] : t === 7 ? ['lose'] : ['stay'];
    case 'dp':
      if (point === null) return t === 2 || t === 3 ? ['win', [1, 1]] : t === 12 ? ['push'] : t === 7 || t === 11 ? ['lose'] : ['stay'];
      return t === 7 ? ['win', [1, 1]] : t === point ? ['lose'] : ['stay'];
    case 'passOdds': return t === point ? ['win', TRUE[point]] : t === 7 ? ['lose'] : ['stay'];
    case 'dpOdds': return t === 7 ? ['win', LAYP[point]] : t === point ? ['lose'] : ['stay'];
    case 'come': return t === 7 || t === 11 ? ['win', [1, 1]] : [2, 3, 12].includes(t) ? ['lose'] : ['move', 'come' + t];
    case 'dc': return t === 2 || t === 3 ? ['win', [1, 1]] : t === 12 ? ['push'] : t === 7 || t === 11 ? ['lose'] : ['move', 'dc' + t];
  }
  if ((m = /^place(\d+)$/.exec(k))) { const n = +m[1]; return t === n ? ['win', n === 4 || n === 10 ? [9, 5] : n === 5 || n === 9 ? [7, 5] : [7, 6]] : t === 7 ? ['lose'] : ['stay']; }
  if ((m = /^hard(\d+)$/.exec(k))) { const n = +m[1]; return t === n && pair ? ['win', n === 6 || n === 8 ? [9, 1] : [7, 1]] : t === n || t === 7 ? ['lose'] : ['stay']; }
  if ((m = /^come(\d+)$/.exec(k))) { const n = +m[1]; return t === n ? ['win', [1, 1]] : t === 7 ? ['lose'] : ['stay']; }
  if ((m = /^comeOdds(\d+)$/.exec(k))) { const n = +m[1]; return t === n ? ['win', TRUE[n]] : t === 7 ? ['lose'] : ['stay']; }
  if ((m = /^dc(\d+)$/.exec(k))) { const n = +m[1]; return t === 7 ? ['win', [1, 1]] : t === n ? ['lose'] : ['stay']; }
  if ((m = /^dcOdds(\d+)$/.exec(k))) { const n = +m[1]; return t === 7 ? ['win', LAYP[n]] : t === n ? ['lose'] : ['stay']; }
  void P;
  throw new Error('no rule for ' + k);
}
{
  const STAKE = 60;   // a multiple of every step and pay denominator
  let n = 0, bad = 0;
  for (const k of CRAPS.BET_KEYS) for (const point of [null, 4, 5, 6, 8, 9, 10]) {
    if ((k === 'passOdds' || k === 'dpOdds' || k === 'come' || k === 'dc') && point === null) continue;
    for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) {
      const res = CRAPS.roll({ point, bets: { [k]: STAKE } }, [a, b], R);
      const exp = rule(k, point, a, b), r = res.results.find(x => x.key === k);
      let good;
      if (exp[0] === 'stay') good = !r && res.bets[k] === STAKE;
      else if (exp[0] === 'move') good = r && r.out === 'move' && r.to === exp[1] && res.bets[exp[1]] === STAKE && !res.bets[k] && res.returned === 0;
      else if (exp[0] === 'win') good = r && r.out === 'win' && r.ret === STAKE + STAKE * exp[1][0] / exp[1][1] && res.returned === r.ret && !res.bets[k];
      else if (exp[0] === 'push') good = r && r.out === 'push' && r.ret === STAKE && !res.bets[k];
      else good = r && r.out === 'lose' && r.ret === 0 && res.returned === 0 && !res.bets[k];
      // the point moves the same way whatever is bet
      const t = a + b, np = point === null ? (CRAPS.isPoint(t) ? t : null) : (t === point || t === 7 ? null : point);
      if (res.point !== np) good = false;
      n++;
      if (!good) { bad++; if (bad < 10) console.log(`  FAIL ${k} point ${point} roll ${a}+${b}: expected ${JSON.stringify(exp)}, got ${JSON.stringify(res.results)}`); }
    }
  }
  ok(bad === 0, `${n} single-bet cases`);
  console.log(`  ${n.toLocaleString()} single-bet cases: ${bad ? bad + ' wrong' : 'all match'}`);
  // a full layout: the results add up, nothing is settled twice, come "off and on" works
  let seed = 99;
  const rnd = (m) => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 8) % m;
  let combos = 0;
  for (let i = 0; i < 20000; i++) {
    const point = [null, 4, 5, 6, 8, 9, 10][rnd(7)], bets = {};
    for (const k of CRAPS.BET_KEYS) if (rnd(3) === 0) bets[k] = STAKE;
    if (point === null) { delete bets.passOdds; delete bets.dpOdds; delete bets.come; delete bets.dc; }
    const a = rnd(6) + 1, b = rnd(6) + 1;
    const res = CRAPS.roll({ point, bets }, [a, b], R);
    let ret = 0, stake = 0;
    for (const r of res.results) if (r.out !== 'move') { ret += r.ret; stake += r.amt; }
    const left = CRAPS.sum(res.bets), before = CRAPS.sum(bets);
    ok(ret === res.returned && stake === res.stake && left === before - stake, 'layout: totals add up');
    ok(new Set(res.results.map(r => r.key)).size === res.results.length, 'layout: no bet settled twice');
    // each bet behaves as it would alone, except a come bet moving onto a number its old come bet just left
    for (const k of Object.keys(bets)) {
      const alone = CRAPS.roll({ point, bets: { [k]: STAKE } }, [a, b], R).results.find(x => x.key === k);
      const here = res.results.find(x => x.key === k);
      ok(JSON.stringify(alone) === JSON.stringify(here), `layout: ${k} settles as it would alone`);
    }
    combos++;
  }
  console.log(`  ${combos.toLocaleString()} random full layouts: totals add up, every bet settles as it would alone`);
  const oo = CRAPS.roll({ point: 6, bets: { come: 10, come8: 25, comeOdds8: 50, dc8: 10 } }, [5, 3], R);
  ok(oo.bets.come8 === 10 && !oo.bets.comeOdds8 && !oo.bets.dc8 && oo.results.find(r => r.key === 'come8').out === 'win' &&
     oo.results.find(r => r.key === 'dc8').out === 'lose', 'off and on: the old Come 8 is paid, the new come bet moves to 8');
}

/* ---------- B: layoutError ---------- */
head('[B] layoutError: what may go on the table');
{
  const E = (state, want, limit) => CRAPS.layoutError(state, want, R, limit === undefined ? 5000 : limit);
  const off = { point: null, bets: {} }, on6 = { point: 6, bets: { pass: 10 } };
  const cases = [
    [off, { pass: 10 }, null, 'pass on the come-out'],
    [off, { pass: 7 }, 'steps', 'pass in steps of 5'],
    [off, { pass: 0 }, 'Place a bet.', 'an empty layout'],
    [off, { come: 10 }, 'Come bets are made', 'come on the come-out'],
    [off, { passOdds: 10 }, 'once a point', 'odds without a point'],
    [on6, { pass: 10, passOdds: 50 }, null, '5x odds on the 6'],
    [on6, { pass: 10, passOdds: 55 }, 'up to 50', '5.5x odds on the 6'],
    [on6, { pass: 10, passOdds: 12 }, 'steps of 5', 'odds on the 6 not a multiple of 5'],
    [on6, { pass: 0 }, 'stays until', 'taking the pass line down after the point'],
    [on6, { pass: 20 }, 'stays until', 'pressing the pass line after the point'],
    [on6, { pass: 10, come: 5 }, null, 'come with a point on'],
    [on6, { pass: 10, dp: 10 }, 'stays until', "adding Don't Pass after the point"],
    [{ point: 4, bets: { dp: 10 } }, { dp: 10, dpOdds: 60 }, null, 'lay 6x on the 4'],
    [{ point: 4, bets: { dp: 10 } }, { dp: 10, dpOdds: 62 }, 'up to 60', 'lay over 6x'],
    [{ point: 5, bets: { dp: 10 } }, { dp: 10, dpOdds: 31 }, 'steps of 3', 'lay on the 5 not a multiple of 3'],
    [{ point: null, bets: { come8: 10 } }, { come8: 10, comeOdds8: 50 }, null, 'odds on a come point with the point off'],
    [{ point: null, bets: { come8: 10 } }, {}, 'stays until', 'taking a come point down'],
    [{ point: null, bets: { come8: 10 } }, { comeOdds8: 50 }, 'stays until', 'odds without... the come bet gone'],
    [off, { comeOdds5: 10 }, 'need their line bet', 'odds on a come point that is not there'],
    [off, { place6: 12 }, null, 'place 6 for 12'],
    [off, { place6: 10 }, 'steps of 6', 'place 6 for 10'],
    [off, { place5: 5, place8: 6, hard8: 1, field: 5, yo: 1 }, null, 'a mixed layout'],
    [off, { field: 4 }, 'minimum', 'field under the minimum'],
    [off, { place4: 600 }, 'over_limit:500', 'over the table limit', 500],
    [off, { foo: 5 }, 'Unknown bet', 'an unknown bet'],
    [off, { pass: 5.5 }, 'whole chips', 'a fraction'],
    [off, { pass: -5 }, 'whole chips', 'a negative bet'],
  ];
  for (const [st, want, exp, name, limit] of cases) {
    const e = E(st, want, limit);
    ok(exp === null ? e === null : e && e.includes(exp), `${name}: ${e === null ? 'allowed' : JSON.stringify(e)}`);
  }
  console.log(`  ${cases.length} cases`);
  // odds limits are reachable with whole chips at every point and the minimum line bet
  for (const n of CRAPS.POINTS) {
    const line = B.pass.min;
    const take = R.oddsMax[n] * line;
    ok(!E({ point: n, bets: { pass: line } }, { pass: line, passOdds: take - take % CRAPS.stepFor(CRAPS.TAKE[n]) }), `max take odds on ${n} legal`);
  }
}

/* ---------- C: the dice ---------- */
head('[C] the dice: 3,600,000 rolls, chi-square over the 36 outcomes');
{
  const N = 3600000, c = new Array(36).fill(0);
  for (let i = 0; i < N; i++) { const [a, b] = CRAPS.dice(BJ.cryptoRandInt); c[(a - 1) * 6 + b - 1]++; }
  const e = N / 36, chi = c.reduce((s, x) => s + (x - e) ** 2 / e, 0);
  // df 35: p < 0.0001 beyond ~ 74.0
  ok(chi < 74, `chi-square ${chi.toFixed(1)} (df 35)`);
  console.log(`  chi-square ${chi.toFixed(1)}, df 35 (fails above 74.0, p < 0.0001)`);
}

/* ---------- D: simulated play ---------- */
head(`[D] simulated play: ${ROLLS.toLocaleString()} rolls a strategy, measured edge vs exact (4 SE)`);
{
  const exactOf = (g) => (g === 'odds' ? 0 : T.crapsEdge[g]);
  const group = (k) => (CRAPS.isOdds(k) ? 'odds' : /^come\d/.test(k) ? 'come' : /^dc\d/.test(k) ? 'dc' : k);
  // each strategy: the layout it wants for the next roll, given the table
  const STRATS = {
    'Pass + max odds, two come bets with odds': (st) => {
      const w = Object.assign({}, st.bets);
      if (st.point === null) w.pass = 10;
      else {
        w.passOdds = R.oddsMax[st.point] * w.pass;
        const comes = CRAPS.POINTS.filter(n => w['come' + n]);
        for (const n of comes) w['comeOdds' + n] = R.oddsMax[n] * w['come' + n];
        if (comes.length < 2) w.come = 10;
      }
      return w;
    },
    "Don't Pass + lay odds, a don't come": (st) => {
      const w = Object.assign({}, st.bets);
      if (st.point === null) w.dp = 30;
      else {
        w.dpOdds = 6 * w.dp - (6 * w.dp) % CRAPS.stepFor(CRAPS.LAY[st.point]);
        if (!CRAPS.POINTS.some(n => w['dc' + n])) w.dc = 30;
        for (const n of CRAPS.POINTS) if (w['dc' + n]) w['dcOdds' + n] = 6 * w['dc' + n] - (6 * w['dc' + n]) % CRAPS.stepFor(CRAPS.LAY[n]);
      }
      return w;
    },
    'Place everything, hardways': (st) => Object.assign({}, st.bets, { place4: 5, place5: 5, place6: 6, place8: 6, place9: 5, place10: 5, hard4: 1, hard6: 1, hard8: 1, hard10: 1 }),
    'One-roll bets': (st) => Object.assign({}, st.bets, { field: 5, any7: 1, anyCraps: 1, yo: 1, aces: 1, aceDeuce: 1, boxcars: 1 }),
  };
  for (const [name, strat] of Object.entries(STRATS)) {
    let st = { point: null, bets: {} };
    const by = {};   // group -> sums over settled bets: n, net, stake, net^2, net*stake, stake^2
    for (let i = 0; i < ROLLS; i++) {
      const want = CRAPS.clean(strat(st));
      const e = CRAPS.layoutError(st, want, R, null);
      if (e) { ok(false, `${name}: strategy made an illegal layout: ${e}`); break; }
      const res = CRAPS.roll({ point: st.point, bets: want }, CRAPS.dice(BJ.cryptoRandInt), R);
      for (const r of res.results) {
        if (r.out === 'move') continue;
        const g = group(r.key), x = by[g] || (by[g] = { n: 0, net: 0, stake: 0, nn: 0, ns: 0, ss: 0 });
        const net = r.ret - r.amt;
        x.n++; x.net += net; x.stake += r.amt; x.nn += net * net; x.ns += net * r.amt; x.ss += r.amt * r.amt;
      }
      st = { point: res.point, bets: res.bets };
    }
    console.log(`  ${name}`);
    for (const [g, x] of Object.entries(by)) {
      // edge = -sum(net) / sum(stake); its SE by the ratio estimator: sqrt(sum (net_i + edge * stake_i)^2) / sum(stake)
      const edge = -x.net / x.stake, exact = exactOf(g);
      const se = Math.sqrt(Math.max(0, x.nn + 2 * edge * x.ns + edge * edge * x.ss)) / x.stake;
      const z = (edge - exact) / se;
      ok(Math.abs(z) < 4, `${name} / ${g}: measured ${(100 * edge).toFixed(3)}% vs exact ${(100 * exact).toFixed(3)}% (z ${z.toFixed(2)})`);
      console.log(`    ${g.padEnd(10)} ${x.n.toLocaleString().padStart(10)} bets  edge ${(100 * edge).toFixed(3).padStart(7)}% ± ${(100 * se).toFixed(3)}%  exact ${(100 * exact).toFixed(3)}%  ${Math.abs(z) < 4 ? 'PASS' : 'FAIL'}`);
    }
  }
}

/* ---------- E: the page ---------- */
head('[E] the real page: chip accounting, page result == CRAPS.roll, take-downs, reloads');
require('./test-craps-page.js').run(ok);

console.log(`\n${failed ? 'FAIL' : 'PASS'}: ${checks.toLocaleString()} checks, ${failed} failed`);
if (failed) process.exitCode = 1;
