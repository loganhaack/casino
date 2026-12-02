/*
 * Pai Gow Poker: evaluator, house way, settlement, and the measured edge.
 *
 *   node test-paigow.js [rounds]     (default 4,000,000 simulated rounds)
 *
 * A. Spot checks of hand order (five aces, wheel, joker rules, copies).
 * B. value5 (the hand comparer) agrees with categorize7 (validated exactly
 *    by enumerate-paigow.js against the textbook counts) on random hands,
 *    and the joker shortcut in value5 agrees with brute-force substitution.
 * C. The house way always yields a legal split and never needs its fallback.
 * D. settle(): chip accounting, commission, side bets, illegal splits refused.
 * E. Simulation, both sides playing the house way: the ante's house edge vs
 *    TABLE_RULES.paigowHouseEdge (fails beyond 4 standard errors), and both
 *    side bets vs their exact edges.
 * F. The real page code (index.html) playing offline: bankroll change equals
 *    the tracked net exactly (MISMATCH = chips created or destroyed).
 */
'use strict';
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const os = require('os');
const P = require('./paigow-core.js');
const TR = require('./tables.js');

// xorshift128+ (simulation only; anything with stakes uses crypto)
function rng(seed) {
  let a = seed >>> 0 || 1, b = (seed * 2654435761) >>> 0 || 2, c = 0x9e3779b9, d = 0x7f4a7c15;
  return (n) => {
    let t = b << 9, r = a * 5; r = ((r << 7) | (r >>> 25)) * 9;
    c ^= a; d ^= b; b ^= c; a ^= d; c ^= t; d = (d << 11) | (d >>> 21);
    return ((r >>> 0) % n);
  };
}

function simulate(rounds, seed) {
  const ri = rng(seed), rules = TR.paigow;
  let ante = 0, ante2 = 0, bonus = 0, bonus2 = 0, hedge = 0, hedge2 = 0, wins = 0, pushes = 0, fallbacks = 0;
  const bets = { ante: 20, bonus: 5, hedge: 5 };
  for (let i = 0; i < rounds; i++) {
    const h = P.dealHand(ri), info = {};
    const ps = P.houseWay(h.player, info);
    const r = P.settle(bets, ps, h.dealer, rules);
    if (info.fallback) fallbacks++;
    const a = (r.anteRet - 20) / 20, b = (r.bonusRet - 5) / 5, g = (r.hedgeRet - 5) / 5;
    ante += a; ante2 += a * a; bonus += b; bonus2 += b * b; hedge += g; hedge2 += g * g;
    if (r.outcome === 'win') wins++; else if (r.outcome === 'push') pushes++;
  }
  return { rounds, ante, ante2, bonus, bonus2, hedge, hedge2, wins, pushes, fallbacks };
}

if (!isMainThread) {
  parentPort.postMessage(simulate(workerData.rounds, workerData.seed));
} else {
  let failed = 0, checks = 0;
  const ok = (c, msg) => { checks++; if (!c) { failed++; console.log('  FAIL ' + msg); } };
  const report = (name, f0) => console.log(`  ${failed === f0 ? 'ok  ' : 'FAIL'} ${name}`);
  const C = (t) => t.split(' ').map(x => {
    if (x === 'JK') return 52;
    const r = '23456789TJQKA'.indexOf(x[0]), su = 'cdhs'.indexOf(x[1]);
    return su * 13 + r;
  });
  const v5 = (t) => P.value5(C(t)), cat5 = (t) => P.catOf(v5(t));
  const t0 = Date.now();

  console.log('\nA. hand order');
  { const f = failed;
    ok(cat5('JK Ah Ad Ac As') === P.CAT.FIVE_ACES && v5('JK Ah Ad Ac As') > v5('Ac Kc Qc Jc Tc'), 'five aces beat a royal flush');
    ok(cat5('JK Kc Qc Jc Tc') === P.CAT.ROYAL && v5('JK Kc Qc Jc Tc') === v5('Ah Kh Qh Jh Th'), 'joker royal = natural royal (a copy)');
    ok(v5('Ac 2d 3h 4s 5c') < v5('Ac Kd Qh Js Tc') && v5('Ac 2d 3h 4s 5c') > v5('Kc Qd Jh Ts 9c'), 'A-2-3-4-5 is the second-highest straight');
    ok(cat5('JK 2c 3d 4h 5s') === P.CAT.STRAIGHT && v5('JK 2c 3d 4h 5s') === v5('Ac 2d 3h 4s 5c'), 'joker fills the wheel as the ace (the best straight it can make)');
    ok(cat5('JK 3c 4s 5d 6h') === P.CAT.STRAIGHT && v5('JK 3c 4s 5d 6h') === v5('7c 3c 4s 5d 6h'), 'joker fills a straight at the top');
    ok(cat5('JK 2c 5c 8c Qc') === P.CAT.FLUSH && v5('JK 2c 5c 8c Qc') === v5('Ac 2c 5c 8c Qc'), 'joker completes a flush as its highest missing card');
    ok(v5('JK Kc Kd 5h 3s') === v5('Ac Kc Kd 5h 3s'), 'joker is an ace in a pair hand (kings with an ace kicker)');
    ok(cat5('JK Kc Kd 5h 3s') === P.CAT.PAIR, 'joker does not pair with kings');
    ok(cat5('JK Ac Kd 5h 3s') === P.CAT.PAIR && v5('JK Ac Kd 5h 3s') === v5('Ad Ac Kd 5h 3s'), 'joker + ace = a pair of aces');
    ok(P.value2(C('JK 9c')) === P.value2(C('Ad 9c')), 'joker is an ace in the low hand');
    ok(P.value2(C('2c 2d')) > P.value2(C('Ac Kd')), 'a low pair beats any two unpaired cards');
    ok(!P.validSplit(C('Kc Qd 9h 5s 3c'), C('Ad 2h')) && P.validSplit(C('Ac Qd 9h 5s 3c'), C('Ad 2h')), 'high must outrank low');
    ok(P.validSplit(C('Ac Kd 9h 5s 3c'), C('Ah Kc')) && !P.validSplit(C('Kc Qd 9h 5s 3c'), C('2h 2d')), 'equal top cards: five beat two; a low pair needs a high pair');
    report('order and joker rules', f);
  }

  console.log('\nB. evaluator cross-checks');
  { const f = failed, ri = rng(7), H = 300000;
    let bad = 0;
    for (let i = 0; i < H; i++) {
      const d = P.shuffledDeck(ri), seven = d.slice(0, 7);
      let best = -1;
      for (const s of P.splits(seven)) { const c = P.catOf(s.hv); if (c > best) best = c; }
      if (best !== P.categorize7(seven)) { bad++; if (bad < 4) console.log('    ', seven.map(P.cardName).join(' '), best, P.categorize7(seven)); }
    }
    ok(bad === 0, `best of 21 by value5 == categorize7 on ${H.toLocaleString()} random hands (${bad} disagree)`);
    // the joker shortcut vs trying every substitute
    let bad2 = 0, n2 = 0;
    for (let i = 0; i < 200000; i++) {
      const d = P.shuffledDeck(ri).filter(c => c !== P.JOKER), four = d.slice(0, 4), hand = [...four, P.JOKER];
      let ace = -1;   // the joker as an ace of no suit: try each ace not in hand, but never let it make a flush
      for (let s = 0; s < 4; s++) {
        const a = s * 13 + 12; if (four.includes(a)) continue;
        let v = P.value5n([...four, a]);
        if (P.catOf(v) === P.CAT.FLUSH || P.catOf(v) === P.CAT.STRAIGHT_FLUSH || P.catOf(v) === P.CAT.ROYAL) continue;
        ace = Math.max(ace, v);
      }
      if (four.filter(c => c % 13 === 12).length === 4) ace = P.CAT.FIVE_ACES * 1e8;
      let best = ace;
      if (best < P.CAT.FIVE_ACES * 1e8) for (let c = 0; c < 52; c++) {
        if (four.includes(c)) continue;
        const v = P.value5n([...four, c]), k = P.catOf(v);
        if ((k === P.CAT.STRAIGHT || k === P.CAT.FLUSH || k === P.CAT.STRAIGHT_FLUSH || k === P.CAT.ROYAL) && v > best) best = v;
      }
      if (ace < 0) continue;   // every ace in hand already: no suitless ace to try (covered by five aces)
      n2++;
      if (best !== P.value5(hand)) { bad2++; if (bad2 < 4) console.log('    ', hand.map(P.cardName).join(' '), best, P.value5(hand)); }
    }
    ok(bad2 === 0, `joker shortcut == brute-force substitution on ${n2.toLocaleString()} hands (${bad2} disagree)`);
    report('value5 agrees with categorize7 and with brute force', f);
  }

  console.log('\nC. house way');
  { const f = failed, ri = rng(11), H = 1000000;
    let fb = 0, illegal = 0, wrongCards = 0;
    for (let i = 0; i < H; i++) {
      const seven = P.shuffledDeck(ri).slice(0, 7), info = {};
      const s = P.houseWay(seven, info);
      if (info.fallback) fb++;
      if (!P.validSplit(s.high, s.low)) illegal++;
      if (!P.sameCards(s.high.concat(s.low), seven)) wrongCards++;
    }
    ok(illegal === 0 && wrongCards === 0, `legal splits of exactly the dealt cards on ${H.toLocaleString()} hands`);
    ok(fb === 0, `the rules never needed the fallback (${fb})`);
    const hw = (t) => { const s = P.houseWay(C(t)); return s.low.map(c => P.RANK_NAME[P.rankOf(c)]).sort().join(''); };
    ok(hw('Ac Kd 9h 7s 5c 3d 2h') === '9K', 'no pair: ace high, K-9 low');
    ok(hw('Ac Ad 9h 7s 5c 3d 2h') === '79', 'one pair: pair high, next two low');
    ok(hw('9c 9d 4h 4s Ac 3d 2h') === '3A', 'two pair (9s and 4s) with a single ace: kept together, ace low');
    ok(hw('Kc Kd 4h 4s Ac 3d 2h') === '44', 'two pair (kings): split');
    ok(hw('Ac Ad Ah 7s 5c 3d 2h') === '7A', 'three aces: pair high, ace + next low');
    ok(hw('Qc Qd Qh Qs Ac 3d 2h') === 'QQ', 'four queens, no pair to play low: split');
    ok(hw('5c 5d 5h 5s Kc Qd 2h') === 'KQ', 'four 5s: kept together');
    ok(hw('Tc 9c 8c 7c 2c Kd Kh') === 'KK', 'flush and a pair: flush high, pair low');
    ok(hw('7c 7d 7h Kc Kd 4s 2h') === 'KK', 'full house: split, pair low');
    report('house way', f);
  }

  console.log('\nD. settlement');
  { const f = failed, ri = rng(13), rules = P.checkRules(TR.paigow);
    for (let i = 0; i < 50000; i++) {
      const h = P.dealHand(ri), ps = P.houseWay(h.player);
      const bets = { ante: 20 * (1 + ri(5)), bonus: ri(2) * 5 * (1 + ri(3)), hedge: ri(2) * 5 * (1 + ri(3)) };
      const r = P.settle(bets, ps, h.dealer, rules);
      const wantAnte = r.outcome === 'win' ? bets.ante + bets.ante * 19 / 20 : r.outcome === 'push' ? bets.ante : 0;
      ok(r.anteRet === wantAnte && Number.isInteger(r.anteRet), 'ante: win pays 19 to 20, push returns it, loss 0');
      ok(r.stake === bets.ante + bets.bonus + bets.hedge && r.returned === r.anteRet + r.bonusRet + r.hedgeRet && r.net === r.returned - r.stake, 'stake / returned / net add up');
      ok(Number.isInteger(r.returned), 'whole chips');
      ok((r.outcome === 'win') === (r.winHigh && r.winLow) && (r.outcome === 'lose') === (!r.winHigh && !r.winLow), 'win both / lose both / push');
    }
    const h = { high: C('Kc Qd 9h 5s 3c'), low: C('Ad 2h') };
    let threw = false; try { P.settle({ ante: 20, bonus: 0, hedge: 0 }, h, C('2c 3c 4d 6h 8s Td Qs'), rules); } catch (e) { threw = true; }
    ok(threw, 'an illegal player split is refused');
    // a copy goes to the dealer: identical hands both ways = the player loses both
    { const d7 = C('Ac Kc Qd 9h 7s 4c 2d'), p7 = C('Ad Kd Qh 9s 7c 4d 2h');
      const r = P.settle({ ante: 20, bonus: 0, hedge: 0 }, P.houseWay(p7), d7, rules);
      ok(r.outcome === 'lose' && !r.winHigh && !r.winLow, 'copies go to the dealer'); }
    ok(P.betError({ ante: 20, bonus: 0, hedge: 0 }, rules) === null && P.betError({ ante: 30, bonus: 0, hedge: 0 }, rules) && P.betError({ ante: 0, bonus: 5, hedge: 0 }, rules) && P.betError({ ante: 20, bonus: 3, hedge: 0 }, rules), 'bet rules');
    let badRules = false; try { P.checkRules(Object.assign({}, rules, { anteStep: 10 })); } catch (e) { badRules = true; }
    ok(badRules, 'a rule set that could owe a fractional chip is rejected');
    report('settle()', f);
  }

  console.log('\nE. simulation (house way vs house way)');
  const ROUNDS = parseInt(process.argv[2], 10) || 4000000;
  const threads = Math.max(1, Math.min(os.cpus().length, 16));
  const per = Math.ceil(ROUNDS / threads);
  let left = threads;
  const tot = { rounds: 0, ante: 0, ante2: 0, bonus: 0, bonus2: 0, hedge: 0, hedge2: 0, wins: 0, pushes: 0, fallbacks: 0 };
  const seedBase = require('crypto').randomInt(1, 2 ** 31);
  for (let t = 0; t < threads; t++) {
    const w = new Worker(__filename, { workerData: { rounds: per, seed: seedBase + t * 7919 } });
    w.on('message', (r) => {
      for (const k of Object.keys(tot)) tot[k] += r[k];
      if (--left) return;
      const f = failed, n = tot.rounds;
      const line = (name, sum, sum2, exact, label) => {
        const mean = sum / n, sd = Math.sqrt(Math.max(0, sum2 / n - mean * mean)), se = sd / Math.sqrt(n);
        const z = exact == null ? 0 : (mean + exact) / se;
        console.log(`  ${name.padEnd(18)} return ${(100 * mean).toFixed(4)}% +/- ${(100 * se).toFixed(4)}%  vs ${label} ${exact == null ? 'n/a' : (-100 * exact).toFixed(4) + '%'}  (${z.toFixed(2)} SE)`);
        if (exact != null) ok(Math.abs(z) < 4, `${name} within 4 SE of the ${label} edge`);
      };
      console.log(`  ${n.toLocaleString()} rounds: wins ${(100 * tot.wins / n).toFixed(2)}%, pushes ${(100 * tot.pushes / n).toFixed(2)}%, losses ${(100 * (n - tot.wins - tot.pushes) / n).toFixed(2)}%`);
      line('Ante', tot.ante, tot.ante2, TR.paigowHouseEdge || null, 'displayed');
      line('Seven-Card Bonus', tot.bonus, tot.bonus2, TR.paigowBonusEdge, 'exact');
      line('Pai Gow Hedge', tot.hedge, tot.hedge2, TR.paigowHedgeEdge, 'exact');
      ok(tot.fallbacks === 0, 'no house-way fallbacks in the simulation');
      if (!TR.paigowHouseEdge) { console.log('  (no displayed ante edge yet: set TABLE_RULES.paigowHouseEdge from the line above)'); failed++; }
      report('simulated edges', f);
      pageSection();
    });
  }

  function pageSection() {
    let f = failed;
    console.log('\nF. page code');
    try { require('./test-paigow-page.js').run(ok); } catch (e) {
      if (e.code === 'MODULE_NOT_FOUND') console.log('  (page harness not built yet)'); else { console.log('  ' + e.stack); failed++; }
    }
    if (failed !== f) report('page accounting', f);
    console.log(`\n${failed ? 'FAIL' : 'PASS'}: ${checks.toLocaleString()} checks, ${failed} failed (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    if (failed) process.exitCode = 1;
  }
}
