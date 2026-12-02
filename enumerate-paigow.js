/*
 * Exact odds for Pai Gow Poker's side bets, by brute force.
 *
 * Walks EVERY seven-card hand through PAIGOW.categorize7() (the function the
 * page and the server settle with):
 *   1. all C(52,7) = 133,784,560 hands of a plain deck, which must match the
 *      textbook seven-card counts exactly (validates the evaluator);
 *   2. all C(53,7) = 154,143,080 hands of the joker deck, which price the
 *      Seven-Card Bonus and the Pai Gow Hedge exactly.
 * Fails if the edges shown in tables.js (TABLE_RULES.paigowBonusEdge /
 * paigowHedgeEdge) disagree with the exact ones. Split across worker threads
 * by the first card; every hand is still walked once.
 *
 *   node enumerate-paigow.js
 */
'use strict';
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const os = require('os');
const P = require('./paigow-core.js');

function walk(deckSize, first) {
  // counts by category; for no-pair hands also by top rank
  const cat = new Array(11).fill(0), top = new Array(13).fill(0);
  const h = new Int32Array(7);
  const n = deckSize;
  h[0] = first;
  for (let b = first + 1; b < n; b++) { h[1] = b;
  for (let c = b + 1; c < n; c++) { h[2] = c;
  for (let d = c + 1; d < n; d++) { h[3] = d;
  for (let e = d + 1; e < n; e++) { h[4] = e;
  for (let f = e + 1; f < n; f++) { h[5] = f;
  for (let g = f + 1; g < n; g++) { h[6] = g;
    const k = P.categorize7(h);
    cat[k]++;
    if (k === 0) top[P.topRank(h)]++;
  } } } } } }
  return { cat, top };
}

if (!isMainThread) {
  const out = [];
  for (const first of workerData.firsts) out.push(walk(workerData.deck, first));
  parentPort.postMessage(out);
} else {
  const TR = require('./tables.js');
  const rules = P.checkRules(TR.paigow);

  const run = (deck) => new Promise((resolve, reject) => {
    const threads = Math.max(1, Math.min(os.cpus().length, 16));
    const buckets = Array.from({ length: threads }, () => []);
    // first card i has C(deck-1-i, 6) hands: deal them out heaviest first, round-robin
    for (let i = 0; i <= deck - 7; i++) buckets[i % threads].push(i);
    const cat = new Array(11).fill(0), top = new Array(13).fill(0);
    let left = threads;
    for (const firsts of buckets) {
      const w = new Worker(__filename, { workerData: { deck, firsts } });
      w.on('message', (res) => {
        for (const r of res) { r.cat.forEach((v, i) => { cat[i] += v; }); r.top.forEach((v, i) => { top[i] += v; }); }
        if (--left === 0) resolve({ cat, top });
      });
      w.on('error', reject);
    }
  });

  const C = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return Math.round(r); };
  let failed = 0;
  const check = (ok, msg) => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) failed++; };

  (async () => {
    const t0 = Date.now();
    console.log('\nplain 52-card deck: every seven-card hand vs the textbook counts');
    const plain = await run(52);
    // Best five of seven, standard deck (e.g. Wizard of Odds, "7-card stud probabilities").
    const TEXTBOOK = { 9: 4324, 8: 37260, 7: 224848, 6: 3473184, 5: 4047644, 4: 6180020,
                       3: 6461620, 2: 31433400, 1: 58627800, 0: 23294460 };
    for (const [k, v] of Object.entries(TEXTBOOK)) check(plain.cat[k] === v, `${P.CAT_NAME[k].padEnd(16)} ${plain.cat[k].toLocaleString().padStart(12)}  textbook ${v.toLocaleString()}`);
    check(plain.cat.reduce((a, b) => a + b, 0) === C(52, 7), `total ${C(52, 7).toLocaleString()}`);

    console.log('\njoker deck (53 cards): every seven-card hand');
    const jk = await run(53);
    const total = C(53, 7);
    check(jk.cat.reduce((a, b) => a + b, 0) === total, `total ${total.toLocaleString()}`);
    for (let k = 10; k >= 0; k--) console.log(`       ${P.CAT_NAME[k].padEnd(16)} ${jk.cat[k].toLocaleString().padStart(12)}  ${(100 * jk.cat[k] / total).toFixed(5)}%`);
    console.log('       no-pair hands by top card:');
    for (let r = 12; r >= 0; r--) if (jk.top[r]) console.log(`         ${P.RANK_NAME[r].padStart(2)}-high ${jk.top[r].toLocaleString().padStart(12)}  ${(100 * jk.top[r] / total).toFixed(5)}%`);

    // Exact returns: sum over outcomes of probability x (pay), minus 1 for losing.
    const bonusRet = jk.cat.reduce((acc, n, k) => {
      const pay = rules.bonusPays[P.CAT_KEY[k]] || 0;
      return acc + n * (pay ? pay + 1 : 0);
    }, 0) / total - 1;
    const hedgeRet = jk.top.reduce((acc, n, r) => {
      const pay = rules.hedgePays[P.RANK_NAME[r]] || 0;
      return acc + n * (pay ? pay + 1 : 0);
    }, 0) / total - 1;
    console.log(`\n  Seven-Card Bonus house edge ${(-100 * bonusRet).toFixed(4)}%   (shown ${(100 * TR.paigowBonusEdge).toFixed(4)}%)`);
    console.log(`  Pai Gow Hedge    house edge ${(-100 * hedgeRet).toFixed(4)}%   (shown ${(100 * TR.paigowHedgeEdge).toFixed(4)}%)`);
    check(Math.abs(-bonusRet - TR.paigowBonusEdge) < 5e-7, 'displayed Seven-Card Bonus edge is exact');
    check(Math.abs(-hedgeRet - TR.paigowHedgeEdge) < 5e-7, 'displayed Pai Gow Hedge edge is exact');
    console.log(`\n${failed ? 'FAIL' : 'PASS'} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    if (failed) process.exitCode = 1;
  })();
}
