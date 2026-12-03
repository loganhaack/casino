#!/usr/bin/env node
/*
 * Exact baccarat odds: every card sequence the game can deal from the shoe,
 * walked through baccarat-core.js's own play() and settle() (BACCARAT.enumerate),
 * weighted by the shoe without replacement.
 *
 * 1. Textbook check: the published 8-deck probabilities (banker 45.8597%,
 *    player 44.6247%, tie 9.5156%) and edges (banker 1.0579%, player
 *    1.2351%, tie at 8:1 14.3596%, pairs at 11:1 10.3614%).
 * 2. Fails if TABLE_RULES.baccaratEdge disagrees (prints the line to paste).
 *
 *   node enumerate-baccarat.js
 */
'use strict';
const BACCARAT = require('./baccarat-core.js');
const TABLE_RULES = require('./tables.js');

const R = BACCARAT.checkRules(TABLE_RULES.baccarat);
const t0 = Date.now();
const unit = {};
for (const k of BACCARAT.BET_KEYS) unit[k] = R.bets[k].step * R.bets[k].pays[1];   // a bet that pays whole chips
let pw = 0, bw = 0, tie = 0, nat = 0, hands = 0, mass = 0;
const ev = Object.fromEntries(BACCARAT.BET_KEYS.map(k => [k, 0]));
const cardsDist = {};
BACCARAT.enumerate(R.decks, (hand, prob) => {
  hands++; mass += prob;
  if (hand.winner === 'player') pw += prob; else if (hand.winner === 'banker') bw += prob; else tie += prob;
  if (hand.natural) nat += prob;
  const key = hand.player.length + hand.banker.length;
  cardsDist[key] = (cardsDist[key] || 0) + prob;
  for (const k of BACCARAT.BET_KEYS) {
    const res = BACCARAT.settle({ [k]: unit[k] }, hand, R);
    ev[k] += prob * res.net / unit[k];
  }
});

let failed = 0;
const pct = (x, d = 4) => (100 * x).toFixed(d) + '%';
const check = (name, got, want) => {
  const ok = Math.abs(got - want) < 5e-7;
  console.log(`  ${name.padEnd(26)} ${pct(got)}  (published ${pct(want)}) ${ok ? 'OK' : 'MISMATCH'}`);
  if (!ok) failed++;
};
console.log(`${hands.toLocaleString()} distinct hands (by rank), probability mass ${mass.toFixed(12)}, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
if (Math.abs(mass - 1) > 1e-9) { console.log('MISMATCH: probabilities don\'t sum to 1'); failed++; }
console.log(`naturals ${pct(nat)}; cards dealt: ${Object.entries(cardsDist).map(([k, v]) => `${k} ${pct(v, 2)}`).join(', ')}`);
if (R.decks === 8) {
  console.log('8-deck textbook values:');
  check('Banker wins', bw, 0.458597);
  check('Player wins', pw, 0.446247);
  check('Tie', tie, 0.095156);
  if (R.bets.banker.pays.join() === '19,20') check('Banker edge', -ev.banker, 0.010579);
  if (R.bets.player.pays.join() === '1,1') check('Player edge', -ev.player, 0.012351);
  if (R.bets.tie.pays.join() === '8,1') check('Tie edge', -ev.tie, 0.143596);
  if (R.bets.playerPair.pays.join() === '11,1') check('Player Pair edge', -ev.playerPair, 0.103614);
  if (R.bets.bankerPair.pays.join() === '11,1') check('Banker Pair edge', -ev.bankerPair, 0.103614);
}
const out = Object.fromEntries(BACCARAT.BET_KEYS.map(k => [k, +(-ev[k]).toFixed(7)]));
console.log('\nbaccaratEdge: ' + JSON.stringify(out));
const want = TABLE_RULES.baccaratEdge;
if (!want || BACCARAT.BET_KEYS.some(k => Math.abs(want[k] - out[k]) > 5e-7)) { console.log('MISMATCH: tables.js baccaratEdge differs; paste the line above.'); failed++; }
console.log(`\n${failed ? 'FAIL' : 'PASS'} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
process.exit(failed ? 1 : 0);
