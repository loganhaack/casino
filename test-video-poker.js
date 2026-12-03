#!/usr/bin/env node
/*
 * Video poker checks (video-poker-core.js + tables.js):
 *   A. cat5() against a plain, independent evaluator on all 2,598,960 hands,
 *      plus the textbook category counts.
 *   B. Rules: paytable expansion, betError, checkRules refusing bad tables.
 *   C. deal/draw/settle: draw order, uniform cards, chip math.
 *   D. Best hold two ways: brute force over every draw (holdEVs, the page's
 *      hint) vs the enumerator's counting engine (bestHoldFast) on random hands.
 *   E. Perfect play simulated through the REAL deal/draw/settle: the return
 *      must be within 4 SE of the exact enumerated one, every machine.
 *   F. The page's own code (test-video-poker-page.js).
 *
 *   node test-video-poker.js [hands per machine, default 2000000]
 */
'use strict';
const crypto = require('crypto');
const VPOKER = require('./video-poker-core.js');
const TABLE_RULES = require('./tables.js');
const R = VPOKER.checkRules(TABLE_RULES.videoPoker);
const HANDS = +process.argv[2] || 2000000;

let checks = 0, fails = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; if (fails < 30) console.log('FAIL: ' + msg); } };
const { CAT } = VPOKER;

// ---------------------------------------------------------------- A
console.log('A. cat5 vs a plain evaluator, all hands');
function plainCat(h) {
  const ranks = h.map(c => c % 13).sort((a, b) => a - b), suits = h.map(c => Math.floor(c / 13));
  const flush = suits.every(s => s === suits[0]);
  const counts = {};
  for (const r of ranks) counts[r] = (counts[r] || 0) + 1;
  const groups = Object.entries(counts).map(([r, n]) => [+r, n]).sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const uniq = groups.length;
  const straight = uniq === 5 && (ranks[4] - ranks[0] === 4 || ranks.join() === '0,1,2,3,12');
  if (straight && flush) return ranks[0] === 8 ? CAT.ROYAL : CAT.STRAIGHT_FLUSH;
  if (groups[0][1] === 4) {
    const q = groups[0][0], k = groups[1][0];
    if (q === 12) return [0, 1, 2].includes(k) ? CAT.QUADS_ACES_KICK : CAT.QUADS_ACES;
    if (q <= 2) return [0, 1, 2, 12].includes(k) ? CAT.QUADS_LOW_KICK : CAT.QUADS_LOW;
    return CAT.QUADS_HIGH;
  }
  if (groups[0][1] === 3) return groups[1][1] === 2 ? CAT.FULL_HOUSE : CAT.TRIPS;
  if (flush) return CAT.FLUSH;
  if (straight) return CAT.STRAIGHT;
  if (groups[0][1] === 2) return groups[1][1] === 2 ? CAT.TWO_PAIR : (groups[0][0] >= 9 ? CAT.JACKS : CAT.NOTHING);
  return CAT.NOTHING;
}
{
  const n = new Array(VPOKER.NCAT).fill(0);
  let bad = 0;
  for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) for (let c = b + 1; c < 52; c++)
    for (let d = c + 1; d < 52; d++) for (let e = d + 1; e < 52; e++) {
      const h = [a, b, c, d, e], k = VPOKER.cat5(h);
      n[k]++;
      if (k !== plainCat(h)) { bad++; if (bad < 5) console.log('  differs: ' + h.map(VPOKER.cardName).join(' ')); }
      // order must not matter
      if (((a + b + e) & 63) === 0) ok(VPOKER.cat5([e, c, a, d, b]) === k, 'cat5 depends on order');
    }
  ok(bad === 0, `${bad} hands where cat5 and the plain evaluator differ`);
  const want = { ROYAL: 4, STRAIGHT_FLUSH: 36, QUADS_ACES_KICK: 12, QUADS_ACES: 36, QUADS_LOW_KICK: 36, QUADS_LOW: 108,
                 QUADS_HIGH: 432, FULL_HOUSE: 3744, FLUSH: 5108, STRAIGHT: 10200, TRIPS: 54912, TWO_PAIR: 123552,
                 JACKS: 337920, NOTHING: 2062860 };
  for (const [k, v] of Object.entries(want)) ok(n[CAT[k]] === v, `count of ${k}: ${n[CAT[k]]}, want ${v}`);
}

// ---------------------------------------------------------------- B
console.log('B. rules');
{
  const j5 = VPOKER.payTable(R.machines.jacks, 5, 5), j1 = VPOKER.payTable(R.machines.jacks, 1, 5);
  ok(j5[CAT.ROYAL] === 800 && j1[CAT.ROYAL] === 250, 'royal pays 250, 800 at max coins');
  ok(j1[CAT.QUADS_ACES_KICK] === 25 && j1[CAT.QUADS_HIGH] === 25, 'plain quads fall back to quads');
  const d1 = VPOKER.payTable(R.machines.ddb, 1, 5);
  ok(d1[CAT.QUADS_ACES_KICK] === 400 && d1[CAT.QUADS_LOW_KICK] === 160 && d1[CAT.QUADS_ACES] === 160 && d1[CAT.QUADS_LOW] === 80, 'ddb kickers');
  const b1 = VPOKER.payTable(R.machines.bonus, 1, 5);
  ok(b1[CAT.QUADS_ACES_KICK] === 80 && b1[CAT.QUADS_LOW_KICK] === 40, 'bonus kicker hands fall back to their quads');
  ok(j1[CAT.NOTHING] === 0, 'nothing pays nothing');
  ok(VPOKER.betError({ machine: 'jacks', coins: 5, denom: 5 }, R) === null, 'legal bet');
  for (const b of [null, {}, { machine: 'x', coins: 1, denom: 1 }, { machine: 'jacks', coins: 0, denom: 1 },
                   { machine: 'jacks', coins: 6, denom: 1 }, { machine: 'jacks', coins: 1.5, denom: 1 },
                   { machine: 'jacks', coins: 1, denom: 3 }, { machine: 'jacks', coins: '1', denom: 1 }])
    ok(VPOKER.betError(b, R) !== null, 'refuses ' + JSON.stringify(b));
  const bad = JSON.parse(JSON.stringify(TABLE_RULES.videoPoker));
  bad.machines.jacks.pays.flush = 5.5;
  let threw = false; try { VPOKER.checkRules(bad); } catch (e) { threw = true; } ok(threw, 'fractional pay refused');
  ok(VPOKER.holdOf([true, false, true, false, true]) && !VPOKER.holdOf([1, 0, 0, 0, 0]) && !VPOKER.holdOf([true]), 'holdOf');
}

// ---------------------------------------------------------------- C
console.log('C. deal / draw / settle');
{
  const rnd = (n) => crypto.randomInt(n);
  const pos = Array.from({ length: 10 }, () => new Array(52).fill(0));
  const N = 104000;
  for (let i = 0; i < N; i++) {
    const { hand, draws } = VPOKER.deal(rnd);
    const all = hand.concat(draws);
    if (i < 2000) ok(new Set(all).size === 10 && all.every(c => Number.isInteger(c) && c >= 0 && c < 52), 'ten distinct cards');
    all.forEach((c, p) => pos[p][c]++);
  }
  // chi-square per position, 51 df: 99.99% point ~ 99.6
  for (let p = 0; p < 10; p++) {
    const e = N / 52;
    const x2 = pos[p].reduce((s, o) => s + (o - e) ** 2 / e, 0);
    ok(x2 < 99.6, `position ${p} not uniform: chi2 ${x2.toFixed(1)}`);
  }
  const hand = [0, 1, 2, 3, 4], draws = [10, 11, 12, 13, 14];
  ok(VPOKER.draw(hand, [true, false, true, false, false], draws).join() === '0,10,2,11,12', 'draw replaces left to right');
  ok(VPOKER.draw(hand, [true, true, true, true, true], draws).join() === '0,1,2,3,4', 'hold all');
  // royal at 5 coins of 25: 800 * 5 * 25
  const royal = [8, 9, 10, 11, 12];
  let s = VPOKER.settle({ machine: 'jacks', coins: 5, denom: 25 }, royal, R);
  ok(s.stake === 125 && s.returned === 100000 && s.net === 99875 && s.cat === CAT.ROYAL, 'royal max coins');
  s = VPOKER.settle({ machine: 'jacks', coins: 4, denom: 25 }, royal, R);
  ok(s.returned === 250 * 4 * 25, 'royal 4 coins');
  s = VPOKER.settle({ machine: 'ddb', coins: 2, denom: 5 }, [12, 25, 38, 51, 1], R);  // four aces, 3 kicker
  ok(s.cat === CAT.QUADS_ACES_KICK && s.returned === 400 * 2 * 5, 'ddb aces with kicker');
  s = VPOKER.settle({ machine: 'jacks', coins: 3, denom: 1 }, [0, 13, 5, 19, 30], R);  // pair of 2s
  ok(s.returned === 0 && s.net === -3, 'low pair loses');
}

// ---------------------------------------------------------------- D, E need the counting tables
console.log('   building counting tables...');
const tables = VPOKER.buildCounts();

console.log('D. best hold: brute force vs counting engine');
{
  const rnd = (n) => crypto.randomInt(n);
  for (const [id, m] of Object.entries(R.machines)) {
    const t = VPOKER.payTable(m, 5, 5), vals = VPOKER.holdValues(tables, t);
    for (let i = 0; i < 12; i++) {
      const { hand } = VPOKER.deal(rnd);
      const brute = VPOKER.holdEVs(hand, t), fast = VPOKER.bestHoldFast(tables, vals, t, hand);
      const bmax = Math.max(...brute.ev);
      ok(Math.abs(bmax - fast.ev) < 1e-9, `${id} ${hand.map(VPOKER.cardName).join(' ')}: brute ${bmax} vs fast ${fast.ev}`);
      let mask = 0; fast.held.forEach((h, k) => { if (h) mask |= 1 << k; });
      ok(Math.abs(brute.ev[mask] - bmax) < 1e-9, `${id}: fast hold isn't a best hold`);
      ok(Math.abs(brute.ev[brute.best] - bmax) < 1e-12, `${id}: holdEVs.best isn't the max`);
    }
  }
  // spot: a dealt royal is held; four to a royal beats a made flush (8/5 Jacks)
  const t = VPOKER.payTable(R.machines.jacks, 5, 5);
  ok(VPOKER.holdEVs([8, 9, 10, 11, 12], t).best === 31, 'hold a dealt royal');
  ok(VPOKER.holdEVs([9, 10, 11, 12, 2], t).best === 0b01111, 'four to a royal over a flush');
}

console.log(`E. perfect play, ${HANDS.toLocaleString()} hands per machine, max coins`);
{
  // xorshift for speed; the deal code is the real one
  let x = (crypto.randomBytes(4).readUInt32LE(0) | 1) >>> 0;
  const rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
  for (const [id, m] of Object.entries(R.machines)) {
    const t = VPOKER.payTable(m, 5, 5), vals = VPOKER.holdValues(tables, t);
    const bet = { machine: id, coins: 5, denom: 1 };
    let sum = 0, sq = 0;
    for (let i = 0; i < HANDS; i++) {
      const { hand, draws } = VPOKER.deal(rnd);
      const { held } = VPOKER.bestHoldFast(tables, vals, t, hand);
      const r = VPOKER.settle(bet, VPOKER.draw(hand, held, draws), R);
      const v = r.returned / r.stake;
      sum += v; sq += v * v;
    }
    const mean = sum / HANDS, sd = Math.sqrt(sq / HANDS - mean * mean), se = sd / Math.sqrt(HANDS);
    const exact = 1 - TABLE_RULES.videoPokerEdge[id][1];
    const z = (mean - exact) / se;
    console.log(`   ${m.name}: ${(mean * 100).toFixed(3)}% (exact ${(exact * 100).toFixed(4)}%), z ${z.toFixed(2)}`);
    ok(Math.abs(z) < 4, `${id}: simulated return ${mean} is ${z.toFixed(2)} SE from exact ${exact}`);
  }
}

// ---------------------------------------------------------------- F
console.log('F. page code');
{
  const r = require('child_process').spawnSync(process.execPath, [require('path').join(__dirname, 'test-video-poker-page.js')], { encoding: 'utf8' });
  process.stdout.write(r.stdout.split('\n').map(l => l && '   ' + l).join('\n'));
  ok(r.status === 0, 'test-video-poker-page.js failed: ' + r.stderr.slice(0, 400));
}

console.log(`\n${fails ? 'FAIL' : 'PASS'}: ${checks} checks, ${fails} failed`);
process.exit(fails ? 1 : 0);
