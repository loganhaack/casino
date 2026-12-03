#!/usr/bin/env node
/*
 * Exact video poker returns under perfect play: every one of the 2,598,960
 * deals, every one of its 32 holds, every draw (by inclusion-exclusion over
 * counting tables; see VPOKER.bestHolds in video-poker-core.js).
 *
 * 1. Textbook check: full-pay 9/6 Jacks or Better at max coins is 99.5439%
 *    (published in every video poker strategy reference). If the engine or
 *    cat5() is wrong, this fails first.
 * 2. Every machine in tables.js at 1-4 coins and at max coins. Fails if
 *    TABLE_RULES.videoPokerEdge disagrees (prints the numbers to paste).
 *
 *   node enumerate-video-poker.js
 */
'use strict';
const VPOKER = require('./video-poker-core.js');
const TABLE_RULES = require('./tables.js');

const R = VPOKER.checkRules(TABLE_RULES.videoPoker);
const t0 = Date.now();
const tables = VPOKER.buildCounts();
console.log(`counting tables: ${((Date.now() - t0) / 1000).toFixed(1)}s`);

let failed = 0;
const pct = (x) => (x * 100).toFixed(4) + '%';

// ---- 1. textbook
{
  const fullPay = { name: '9/6 Jacks', pays: { royal: 250, royalMax: 800, straightFlush: 50, quads: 25, fullHouse: 9,
    flush: 6, straight: 4, trips: 3, twoPair: 2, jacks: 1 } };
  const r = VPOKER.bestHolds(tables, VPOKER.payTable(fullPay, 5, 5));
  const ok = Math.abs(r.ret - 0.995439) < 0.0000005;
  console.log(`textbook 9/6 Jacks or Better, max coins: ${pct(r.ret)} (published 99.5439%) ${ok ? 'OK' : 'MISMATCH'}`);
  console.log(`  royal 1 in ${Math.round(1 / r.freq[VPOKER.CAT.ROYAL]).toLocaleString()} (published ~1 in 40,391)`);
  if (!ok) failed++;
}

// ---- 2. our machines (the standard tables also have published returns to match)
const PUBLISHED = { '8/5 Jacks': 0.972984, '7/5 Bonus': 0.980147, '9/5 Double Double': 0.978729 };
const out = {};
for (const [id, m] of Object.entries(R.machines)) {
  const res = [1, R.coinsMax].map(coins => VPOKER.bestHolds(tables, VPOKER.payTable(m, coins, R.coinsMax)));
  out[id] = res.map(r => +(1 - r.ret).toFixed(7));
  console.log(`\n${m.name} (${m.short}): return ${pct(res[0].ret)} at 1-4 coins, ${pct(res[1].ret)} at max coins`);
  const pub = PUBLISHED[m.short];
  if (pub) {
    const ok = Math.abs(res[1].ret - pub) < 0.0000005;
    console.log(`  published max-coin return ${pct(pub)} ${ok ? 'OK' : 'MISMATCH'}`);
    if (!ok) failed++;
  }
  const f = res[1].freq;
  for (let c = VPOKER.NCAT - 1; c >= 0; c--) {
    if (!f[c]) continue;
    console.log(`  ${VPOKER.CAT_NAME[c].padEnd(18)} ${(f[c] * 100).toFixed(5).padStart(9)}%  1 in ${(1 / f[c]).toFixed(1)}`);
  }
}

const want = TABLE_RULES.videoPokerEdge;
const same = want && Object.keys(out).every(id => want[id] && want[id].every((e, i) => Math.abs(e - out[id][i]) < 5e-7)) &&
  Object.keys(want).length === Object.keys(out).length;
console.log('\nvideoPokerEdge: ' + JSON.stringify(out));
if (!same) { console.log('MISMATCH: tables.js videoPokerEdge differs; paste the line above.'); failed++; }
console.log(`\n${failed ? 'FAIL' : 'PASS'} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
process.exit(failed ? 1 : 0);
