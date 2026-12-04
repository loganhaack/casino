/*
 * Exact craps odds from the game's own roll(): every bet in tables.js is put
 * alone on an empty table and followed until it settles, as a Markov chain
 * over the table states roll() produces (point x layout), each roll one of
 * the 36 dice outcomes. The chain is solved exactly (Gaussian elimination
 * over the reachable states), so the edge is the game's, not a formula's.
 *
 * Checks: every bet's edge against the published value (a known fraction)
 * and against tables.js crapsEdge; every odds bet (take and lay, every
 * point, the line and come) returns exactly its stake (no edge); every pay
 * on a legal bet is whole chips (roll() throws otherwise).
 *   node enumerate-craps.js
 */
'use strict';
const CRAPS = require('./craps-core.js');
const T = require('./tables.js');
const R = CRAPS.checkRules(T.craps);

let failed = 0;
const check = (ok, msg) => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failed++; };

const keyOf = (s) => JSON.stringify([s.point, Object.keys(s.bets).sort().map(k => [k, s.bets[k]])]);

/** Expected chips returned by everything on the layout until it has all settled, from `start`. */
function solve(start) {
  const idx = new Map(), states = [], rows = [];
  const visit = (s) => {
    const k = keyOf(s);
    if (idx.has(k)) return idx.get(k);
    const i = states.length;
    idx.set(k, i); states.push(s);
    const row = { c: 0, next: [] };   // V_i = c + sum p V_j
    rows.push(row);
    for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) {
      const r = CRAPS.roll(s, [a, b], R);
      row.c += r.returned / 36;
      if (Object.keys(r.bets).length) row.next.push([{ point: r.point, bets: r.bets }, 1 / 36]);
    }
    row.next = row.next.map(([n, p]) => [visit(n), p]);
    return i;
  };
  visit(start);
  // (I - P) V = c
  const n = states.length, A = Array.from({ length: n }, (_, i) => {
    const r = new Array(n + 1).fill(0);
    r[i] = 1;
    for (const [j, p] of rows[i].next) r[j] -= p;
    r[n] = rows[i].c;
    return r;
  });
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    for (let r = 0; r < n; r++) {
      if (r === c || !A[r][c]) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
    }
  }
  return { v: A[0][n] / A[0][0], states: n };
}

// Published per-bet-made edges (Wizard of Odds and every craps text).
const PUBLISHED = {
  pass: 7 / 495, dp: 3 / 220, come: 7 / 495, dc: 3 / 220,
  place4: 1 / 15, place10: 1 / 15, place5: 1 / 25, place9: 1 / 25, place6: 1 / 66, place8: 1 / 66,
  hard4: 1 / 9, hard10: 1 / 9, hard6: 1 / 11, hard8: 1 / 11,
  field: 1 / 36, any7: 1 / 6, anyCraps: 1 / 9, yo: 1 / 9, aceDeuce: 1 / 9, aces: 5 / 36, boxcars: 5 / 36,
};

console.log('Craps: every bet solved exactly through roll()\n');
const edges = {};
for (const k of CRAPS.BASE_KEYS) {
  const L = R.bets[k];
  const stake = L.min * 6;   // a multiple of every step
  const point = k === 'come' || k === 'dc' ? 6 : null;   // come bets are made with a point on
  const { v, states } = solve({ point, bets: { [k]: stake } });
  const e = 1 - v / stake;
  edges[k] = e;
  const pub = PUBLISHED[k];
  check(Math.abs(e - pub) < 1e-12 && Math.abs(e - T.crapsEdge[k]) < 5e-8,
    `${L.name.padEnd(14)} edge ${(100 * e).toFixed(4).padStart(8)}%  published ${(100 * pub).toFixed(4)}%  tables.js ${(100 * T.crapsEdge[k]).toFixed(5)}%  (${states} states)`);
  if (point === null && (k === 'come' || k === 'dc')) throw new Error('unreachable');
}
// Come bets with the point off would be line bets; make sure the come result doesn't depend on which point is on.
for (const p of [4, 5, 8, 9, 10]) {
  const v = solve({ point: p, bets: { come: 30 } }).v, w = solve({ point: p, bets: { dc: 30 } }).v;
  if (Math.abs((1 - v / 30) - edges.come) > 1e-12 || Math.abs((1 - w / 30) - edges.dc) > 1e-12) check(false, `come edge depends on the point (${p})`);
}

console.log('\nOdds: true odds, no edge (every point, take and lay, line and come, at the maximum)\n');
for (const n of CRAPS.POINTS) {
  const line = 30;
  const take = R.oddsMax[n] * line, lay = Math.floor(R.layMax * line / CRAPS.stepFor(CRAPS.LAY[n])) * CRAPS.stepFor(CRAPS.LAY[n]);
  const cases = [
    ['Pass', { point: n, bets: { pass: line } }, { point: n, bets: { pass: line, passOdds: take } }, take],
    ["Don't Pass", { point: n, bets: { dp: line } }, { point: n, bets: { dp: line, dpOdds: lay } }, lay],
    ['Come', { point: null, bets: { ['come' + n]: line } }, { point: null, bets: { ['come' + n]: line, ['comeOdds' + n]: take } }, take],
    ["Don't Come", { point: null, bets: { ['dc' + n]: line } }, { point: null, bets: { ['dc' + n]: line, ['dcOdds' + n]: lay } }, lay],
  ];
  const out = [];
  let ok = true;
  for (const [name, a, b, odds] of cases) {
    const extra = solve(b).v - solve(a).v;
    if (Math.abs(extra - odds) > 1e-9) ok = false;
    if (CRAPS.layoutError(b, b.bets, R, null)) { ok = false; out.push(name + ' REFUSED'); }
    out.push(`${name} ${odds}`);
  }
  check(ok, `point ${String(n).padStart(2)}: odds return exactly their stake  (${out.join(', ')})`);
}

console.log('\nSuggested crapsEdge (paste into tables.js if a rule changed):');
console.log('  ' + Object.entries(edges).map(([k, e]) => `${k}: ${+e.toFixed(7)}`).join(', '));
console.log(failed ? `\nFAIL: ${failed} check(s) failed` : '\nPASS: every bet matches the published edge and tables.js; odds are free of edge');
if (failed) process.exitCode = 1;
