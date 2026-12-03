#!/usr/bin/env node
/*
 * Baccarat checks (baccarat-core.js + tables.js):
 *   A. Points, the Player rule, the Banker tableau against an independent
 *      written-out chart, play() on stacked shoes.
 *   B. Rules: betError, checkRules refusing fractional pays.
 *   C. The shoe: draws without replacement, uniform first card.
 *   D. settle(): chip math, pushes, pairs.
 *   E. Simulation through the real deal() + settle(): outcome frequencies and
 *      every bet's return within 4 SE of the exact enumeration.
 *   F. The page's own code (test-baccarat-page.js).
 *
 *   node test-baccarat.js [hands, default 2000000]
 */
'use strict';
const crypto = require('crypto');
const B = require('./baccarat-core.js');
const TABLE_RULES = require('./tables.js');
const R = B.checkRules(TABLE_RULES.baccarat);
const HANDS = +process.argv[2] || 2000000;

let checks = 0, fails = 0;
const ok = (c, m) => { checks++; if (!c) { fails++; if (fails < 30) console.log('FAIL: ' + m); } };
const card = (rank, suit = 0) => suit * 13 + rank;   // rank 0 = Two .. 8 = Ten .. 12 = Ace
const A = 12, TEN = 8, K = 11;

console.log('A. points, rules, play');
{
  ok(B.pointOf(card(A)) === 1 && B.pointOf(card(0)) === 2 && B.pointOf(card(7)) === 9 && B.pointOf(card(TEN)) === 0 && B.pointOf(card(K)) === 0, 'card points');
  ok(B.total([card(7), card(7)]) === 8, '9 + 9 = 8');
  // The Banker's chart, written out independently: row = banker total 0-7,
  // column = Player's third card 0-9; D draw, S stand. (No third card: draw on 0-5.)
  const CHART = ['DDDDDDDDDD', 'DDDDDDDDDD', 'DDDDDDDDDD', 'DDDDDDDDSD', 'SSDDDDDDSS', 'SSSSDDDDSS', 'SSSSSSDDSS', 'SSSSSSSSSS'];
  for (let b = 0; b <= 7; b++) for (let p3 = 0; p3 <= 9; p3++) ok(B.bankerDraws(b, p3) === (CHART[b][p3] === 'D'), `tableau b=${b} p3=${p3}`);
  for (let b = 0; b <= 7; b++) ok(B.bankerDraws(b, null) === (b <= 5), `banker after player stands, b=${b}`);
  for (let p = 0; p <= 9; p++) ok(B.playerDraws(p) === (p <= 5), 'player rule ' + p);
  const stack = (cards) => { let i = 0; return () => cards[i++]; };
  // P: 9+K = 9 natural; B: 3+4 = 7 -> stand, player wins
  let h = B.play(stack([card(7), card(1), card(K), card(2)]));
  ok(h.natural && h.player.length === 2 && h.banker.length === 2 && h.winner === 'player', 'natural stands both');
  // P: 2+3 = 5 draws a 4 -> 9; B: 5+K = 5, p3 = 4 -> draws a K -> 5. Player wins.
  h = B.play(stack([card(0), card(3), card(1), card(K), card(2), card(K)]));
  ok(h.player.length === 3 && h.banker.length === 3 && h.p === 9 && h.b === 5 && h.winner === 'player', 'banker 5 draws on a 4');
  // P: 3+3 = 6 stands; B: 2+3 = 5 draws (player stood) a 2 -> 7: banker wins.
  h = B.play(stack([card(1), card(0), card(1), card(1), card(0)]));
  ok(h.player.length === 2 && h.banker.length === 3 && h.b === 7 && h.winner === 'banker', 'banker draws on 5 when player stood');
  // P: A+A = 2 draws an 8 (rank 6); B: 3 + K = 3, p3 = 8 -> stand.
  h = B.play(stack([card(A), card(1), card(A), card(K), card(6)]));
  ok(h.banker.length === 2 && h.p === 0 && h.b === 3 && h.winner === 'banker', 'banker 3 stands on a player 8');
  // tie
  h = B.play(stack([card(5), card(5), card(K), card(K)]));
  ok(h.winner === 'tie' && h.p === 7 && h.b === 7, 'tie 7-7');
}

console.log('B. rules');
{
  ok(B.betError({ player: 10 }, R) === null && B.betError({ banker: 40, tie: 5, playerPair: 5 }, R) === null, 'legal bets');
  for (const b of [null, {}, { player: 0 }, { player: 5 }, { player: 12 }, { banker: 30 }, { banker: 10 }, { tie: 3 }, { player: 10, banker: 20 },
                   { player: -10 }, { player: 10.5 }, { playerPair: 7 }])
    ok(B.betError(b, R) !== null, 'refuses ' + JSON.stringify(b));
  const bad = JSON.parse(JSON.stringify(TABLE_RULES.baccarat));
  bad.bets.banker.step = 10;
  let threw = false; try { B.checkRules(bad); } catch (e) { threw = true; } ok(threw, 'banker 19:20 on steps of 10 refused (fractional)');
}

console.log('C. the shoe');
{
  const one = B.shoe(1, (n) => crypto.randomInt(n)), seen = new Set();
  for (let i = 0; i < 52; i++) seen.add(one());
  ok(seen.size === 52, 'a one-deck shoe deals 52 different cards');
  let threw = false; try { one(); } catch (e) { threw = true; } ok(threw, 'an empty shoe throws');
  const n = new Array(52).fill(0), N = 104000;
  for (let i = 0; i < N; i++) n[B.shoe(8, (k) => crypto.randomInt(k))()]++;
  const e = N / 52, x2 = n.reduce((s, o) => s + (o - e) ** 2 / e, 0);
  ok(x2 < 99.6, `first card not uniform: chi2 ${x2.toFixed(1)} (51 df)`);
}

console.log('D. settle');
{
  const hand = (p, b, extra) => Object.assign({ player: [card(0), card(1)], banker: [card(2), card(3)], p, b, natural: false,
    winner: p > b ? 'player' : b > p ? 'banker' : 'tie' }, extra || {});
  let s = B.settle({ banker: 100 }, hand(3, 7), R);
  ok(s.returned === 195 && s.net === 95, 'banker wins 19:20');
  s = B.settle({ banker: 100, player: 0 }, hand(7, 7), R);
  ok(s.returned === 100 && s.net === 0, 'banker pushes on a tie');
  s = B.settle({ player: 25, tie: 5 }, hand(7, 7), R);
  ok(s.returned === 25 + 45 && s.net === 40, 'tie pays 8:1, player pushes');
  s = B.settle({ player: 25 }, hand(3, 7), R);
  ok(s.returned === 0 && s.net === -25, 'player loses');
  s = B.settle({ player: 10, playerPair: 5, bankerPair: 5 }, hand(8, 2, { player: [card(4, 0), card(4, 2)] }), R);
  ok(s.playerPair && !s.bankerPair && s.ret.playerPair === 60 && s.ret.bankerPair === 0 && s.ret.player === 20 && s.net === 60 + 20 - 20, 'player pair 11:1');
}

console.log(`E. ${HANDS.toLocaleString()} simulated hands vs the exact enumeration`);
{
  const exact = { player: 0, banker: 0, tie: 0, pp: 0 };
  B.enumerate(R.decks, (h, p) => { exact[h.winner] += p; if (B.isPair(h.player)) exact.pp += p; });
  let x = (crypto.randomBytes(4).readUInt32LE(0) | 1) >>> 0;
  const rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
  const keys = B.BET_KEYS, sum = {}, sq = {}, cnt = { player: 0, banker: 0, tie: 0, pp: 0, bp: 0 };
  for (const k of keys) { sum[k] = 0; sq[k] = 0; }
  const unit = Object.fromEntries(keys.map(k => [k, R.bets[k].step * R.bets[k].pays[1]]));
  for (let i = 0; i < HANDS; i++) {
    const h = B.deal(R, rnd);
    cnt[h.winner]++;
    if (B.isPair(h.player)) cnt.pp++;
    if (B.isPair(h.banker)) cnt.bp++;
    for (const k of keys) {
      const v = B.settle({ [k]: unit[k] }, h, R).net / unit[k];
      sum[k] += v; sq[k] += v * v;
    }
  }
  const z = (obs, p) => (obs / HANDS - p) / Math.sqrt(p * (1 - p) / HANDS);
  for (const w of ['player', 'banker', 'tie']) ok(Math.abs(z(cnt[w], exact[w])) < 4, `${w} frequency z ${z(cnt[w], exact[w]).toFixed(2)}`);
  ok(Math.abs(z(cnt.pp, exact.pp)) < 4 && Math.abs(z(cnt.bp, exact.pp)) < 4, 'pair frequencies');
  for (const k of keys) {
    const m = sum[k] / HANDS, sd = Math.sqrt(sq[k] / HANDS - m * m), zz = (m + TABLE_RULES.baccaratEdge[k]) / (sd / Math.sqrt(HANDS));
    console.log(`   ${R.bets[k].name.padEnd(12)} return ${(100 * m).toFixed(3)}% (exact ${(-100 * TABLE_RULES.baccaratEdge[k]).toFixed(4)}%), z ${zz.toFixed(2)}`);
    ok(Math.abs(zz) < 4, `${k} return ${zz.toFixed(2)} SE from exact`);
  }
}

console.log('F. page code');
{
  const r = require('child_process').spawnSync(process.execPath, [require('path').join(__dirname, 'test-baccarat-page.js')], { encoding: 'utf8' });
  process.stdout.write(r.stdout.split('\n').map(l => l && '   ' + l).join('\n'));
  ok(r.status === 0, 'test-baccarat-page.js failed: ' + r.stderr.slice(0, 400));
}

console.log(`\n${fails ? 'FAIL' : 'PASS'}: ${checks} checks, ${fails} failed`);
process.exit(fails ? 1 : 0);
