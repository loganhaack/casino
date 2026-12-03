/*
 * Video poker: the ONE copy of the game's logic.
 *
 * Five-card draw against a paytable. One 52-card deck, shuffled fresh every
 * hand. Deal five; the player holds any of them; each card not held is
 * replaced from the same deck. The final hand pays by the machine's paytable
 * ("N for 1": the pay includes the bet; a losing hand returns nothing).
 *
 * The shuffle decides everything up front: deal() shuffles the deck and the
 * hand is its first five cards, the replacements the next five in order.
 * Nothing about the hold or the player changes which cards come.
 *
 * Machines (paytables) live in tables.js (TABLE_RULES.videoPoker). Their exact
 * returns under PERFECT play are computed by enumerate-video-poker.js from
 * every one of the 2,598,960 possible deals and every one of their 32 holds
 * (buildCounts() / bestHolds() below), checked against the textbook 9/6
 * Jacks or Better figure, and the displayed edges must match.
 *   node enumerate-video-poker.js && node test-video-poker.js
 *
 * Card = integer 0..51: rank = c % 13 (0 = Two .. 9 = Jack .. 12 = Ace),
 * suit = (c / 13) | 0. Same numbering as tcp-core.js and paigow-core.js.
 *
 * A classic script (not an ES module) so index.html still opens from file://.
 */
(function (root) {
  'use strict';

  const RANK_NAME = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

  // Final-hand categories, finest grain. A machine's paytable gives every one
  // a pay; plain machines just pay the same for all four-of-a-kind kinds.
  const CAT = {
    NOTHING: 0, JACKS: 1, TWO_PAIR: 2, TRIPS: 3, STRAIGHT: 4, FLUSH: 5, FULL_HOUSE: 6,
    QUADS_HIGH: 7,       // four 5s through four kings
    QUADS_LOW: 8,        // four 2s, 3s or 4s
    QUADS_ACES: 9,       // four aces
    QUADS_LOW_KICK: 10,  // four 2s/3s/4s with an A, 2, 3 or 4 as the fifth card
    QUADS_ACES_KICK: 11, // four aces with a 2, 3 or 4 as the fifth card
    STRAIGHT_FLUSH: 12, ROYAL: 13,
  };
  const NCAT = 14;
  const CAT_NAME = ['Nothing', 'Jacks or better', 'Two pair', 'Three of a kind', 'Straight', 'Flush',
    'Full house', 'Four 5s-Ks', 'Four 2s-4s', 'Four aces', 'Four 2s-4s + A-4', 'Four aces + 2-4',
    'Straight flush', 'Royal flush'];
  // Paytable key for each category, and what it falls back to when a machine
  // doesn't list it (a Jacks or Better machine lists only `quads`).
  const CAT_KEY = ['nothing', 'jacks', 'twoPair', 'trips', 'straight', 'flush', 'fullHouse',
    'quadsHigh', 'quadsLow', 'quadsAces', 'quadsLowKick', 'quadsAcesKick', 'straightFlush', 'royal'];
  const FALLBACK = { quadsHigh: 'quads', quadsLow: 'quads', quadsAces: 'quads',
                     quadsLowKick: 'quadsLow', quadsAcesKick: 'quadsAces' };

  /* -------------------------------------------------------- evaluation -- */

  const cnt = new Uint8Array(13);
  const ROYAL_MASK = 0b1111100000000;
  const WHEEL_MASK = (1 << 12) | 0b1111;

  /** Category of a five-card hand (array-like of 5 cards). Allocation-free. */
  function cat5(h) {
    let mask = 0, flush = true;
    const s0 = (h[0] / 13) | 0;
    for (let i = 0; i < 5; i++) {
      const r = h[i] % 13;
      cnt[r]++;
      mask |= 1 << r;
      if (((h[i] / 13) | 0) !== s0) flush = false;
    }
    let distinct = 0;
    for (let m = mask; m; m &= m - 1) distinct++;
    let res;
    if (distinct === 5) {
      const low = mask & -mask;
      const straight = mask / low === 31 || mask === WHEEL_MASK;
      if (straight && flush) res = mask === ROYAL_MASK ? CAT.ROYAL : CAT.STRAIGHT_FLUSH;
      else if (flush) res = CAT.FLUSH;
      else if (straight) res = CAT.STRAIGHT;
      else res = CAT.NOTHING;
    } else if (distinct === 4) {
      let pr = 0;
      for (let i = 0; i < 5; i++) if (cnt[h[i] % 13] === 2) { pr = h[i] % 13; break; }
      res = pr >= 9 ? CAT.JACKS : CAT.NOTHING;
    } else if (distinct === 3) {
      res = CAT.TWO_PAIR;
      for (let i = 0; i < 5; i++) if (cnt[h[i] % 13] === 3) { res = CAT.TRIPS; break; }
    } else {
      let q = -1, k = -1;
      for (let i = 0; i < 5; i++) {
        const r = h[i] % 13;
        if (cnt[r] === 4) q = r; else if (cnt[r] === 1) k = r;
      }
      if (q < 0) res = CAT.FULL_HOUSE;
      else if (q === 12) res = k <= 2 ? CAT.QUADS_ACES_KICK : CAT.QUADS_ACES;
      else if (q <= 2) res = (k === 12 || k <= 2) ? CAT.QUADS_LOW_KICK : CAT.QUADS_LOW;
      else res = CAT.QUADS_HIGH;
    }
    for (let i = 0; i < 5; i++) cnt[h[i] % 13] = 0;
    return res;
  }

  /* ---------------------------------------------------------- machines -- */

  /** One machine's pays per coin, by category, for a bet of `coins` (the royal pays more at max coins). */
  function payTable(machine, coins, coinsMax) {
    const p = machine.pays, out = new Array(NCAT);
    for (let c = 0; c < NCAT; c++) {
      let key = CAT_KEY[c];
      while (p[key] === undefined && FALLBACK[key]) key = FALLBACK[key];
      out[c] = p[key] || 0;
    }
    if (coins === coinsMax && p.royalMax) out[CAT.ROYAL] = p.royalMax;
    return out;
  }

  /** Throws unless the rules are complete and every pay is a whole number of coins. */
  function checkRules(rules) {
    if (!rules || !rules.machines || !Array.isArray(rules.denoms) || !(rules.coinsMax >= 1)) throw new Error('videoPoker: incomplete rules');
    for (const d of rules.denoms) if (!Number.isInteger(d) || d < 1) throw new Error('videoPoker: bad denomination ' + d);
    if (!(rules.xpBase >= 1)) throw new Error('videoPoker: xpBase (the XP table minimum) must be 1 or more');
    for (const [id, m] of Object.entries(rules.machines)) {
      if (!m.name) throw new Error(`videoPoker ${id}: no name`);
      for (const coins of [1, rules.coinsMax]) {
        const t = payTable(m, coins, rules.coinsMax);
        for (const v of t) if (!Number.isInteger(v) || v < 0) throw new Error(`videoPoker ${id}: pays must be whole coins`);
        if (!(t[CAT.ROYAL] > 0) || !(t[CAT.JACKS] > 0)) throw new Error(`videoPoker ${id}: incomplete paytable`);
      }
    }
    return rules;
  }

  /** Why this bet can't be played (null: it can). bet = { machine, coins, denom }. */
  function betError(bet, rules) {
    if (!bet || typeof bet !== 'object') return 'No bet.';
    if (!rules.machines[bet.machine]) return 'Unknown machine.';
    if (!Number.isInteger(bet.coins) || bet.coins < 1 || bet.coins > rules.coinsMax) return `Bet 1 to ${rules.coinsMax} coins.`;
    if (!rules.denoms.includes(bet.denom)) return 'Unknown coin size.';
    return null;
  }

  /* -------------------------------------------------------------- deal -- */

  /** A shuffled deck's first ten cards: the hand, then the replacements in order. */
  function deal(randInt) {
    const d = [];
    for (let i = 0; i < 52; i++) d.push(i);
    for (let i = 0; i < 10; i++) {
      const j = i + randInt(52 - i);
      const t = d[i]; d[i] = d[j]; d[j] = t;
    }
    return { hand: d.slice(0, 5), draws: d.slice(5, 10) };
  }

  /** Normalize a hold to five booleans; null if it isn't one. */
  function holdOf(held) {
    if (!Array.isArray(held) || held.length !== 5) return null;
    if (!held.every(x => x === true || x === false)) return null;
    return held.slice();
  }

  /** The final hand: every card not held replaced, left to right, by the next replacement. */
  function draw(hand, held, draws) {
    let k = 0;
    return hand.map((c, i) => (held[i] ? c : draws[k++]));
  }

  /** Pay a final hand. Returns the round's result; the only place video poker pays. */
  function settle(bet, final, rules) {
    const m = rules.machines[bet.machine];
    const table = payTable(m, bet.coins, rules.coinsMax);
    const cat = cat5(final);
    const stake = bet.coins * bet.denom;
    const coinsWon = table[cat] * bet.coins;
    const returned = coinsWon * bet.denom;
    return { cat, catName: CAT_NAME[cat], payPerCoin: table[cat], coinsWon, stake, returned, net: returned - stake };
  }

  /** Economy facts about a settled hand (the page and the server both build them here). */
  function facts(res, minBet) {
    return { game: 'vp', wagered: res.stake, minBet, vpCat: res.cat, vpWin: res.returned > 0 };
  }

  /* ---------------------------------------- best hold, by brute force -- */

  // Used by the page's "best hold" hint and as the independent cross-check of
  // the enumerator in test-video-poker.js: every draw of every hold, counted.
  const hb = new Int32Array(5);
  /**
   * Expected return (per coin) of all 32 holds of `hand` for one pay table.
   * Returns { ev: Float64Array(32), best } where bit i of a hold = hold card i.
   * On a tie the lowest mask wins; any tie-break gives the same return.
   */
  function holdEVs(hand, table) {
    const rest = [];
    for (let c = 0; c < 52; c++) if (!hand.includes(c)) rest.push(c);
    const ev = new Float64Array(32);
    for (let mask = 0; mask < 32; mask++) {
      let k = 0;
      for (let i = 0; i < 5; i++) if (mask & (1 << i)) hb[k++] = hand[i];
      const need = 5 - k;
      let sum = 0, n = 0;
      // every `need`-subset of rest, in order
      const idx = [];
      for (let i = 0; i < need; i++) idx.push(i);
      for (;;) {
        for (let i = 0; i < need; i++) hb[k + i] = rest[idx[i]];
        sum += table[cat5(hb)];
        n++;
        let i = need - 1;
        while (i >= 0 && idx[i] === 47 - need + i) i--;
        if (i < 0) break;
        idx[i]++;
        for (let j = i + 1; j < need; j++) idx[j] = idx[j - 1] + 1;
      }
      ev[mask] = sum / n;
    }
    let best = 0;
    for (let mask = 1; mask < 32; mask++) if (ev[mask] > ev[best] + 1e-12) best = mask;
    return { ev, best };
  }

  /* ------------------------------ exact return of perfect play (all deals) -- */

  // C[n][k], small.
  const C = [];
  for (let n = 0; n <= 52; n++) { C.push(new Float64Array(6)); for (let k = 0; k <= 5; k++) C[n][k] = k === 0 ? 1 : n === 0 ? 0 : C[n - 1][k - 1] + C[n - 1][k]; }

  /**
   * Counting tables for exact analysis. For every set X of 0..4 cards,
   * counts[|X|][colex(X) * NCAT + cat] = how many five-card hands contain X
   * and are of category cat. Built from all 2,598,960 hands, by cat5().
   * Also handCat[colex(hand)] = the category of each hand.
   */
  function buildCounts() {
    const counts = [];
    for (let k = 0; k <= 4; k++) counts.push(new Int32Array(C[52][k] * NCAT));
    const handCat = new Uint8Array(C[52][5]);
    const h = new Int32Array(5), sub = new Int32Array(32);
    for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) for (let c = b + 1; c < 52; c++)
      for (let d = c + 1; d < 52; d++) for (let e = d + 1; e < 52; e++) {
        h[0] = a; h[1] = b; h[2] = c; h[3] = d; h[4] = e;
        const cat = cat5(h);
        subsetIndexes(h, sub);
        handCat[sub[31]] = cat;
        for (let m = 0; m < 31; m++) counts[BITS[m]][sub[m] * NCAT + cat]++;
      }
    return { counts, handCat };
  }

  const BITS = new Uint8Array(32);
  for (let m = 0; m < 32; m++) { let n = 0; for (let x = m; x; x &= x - 1) n++; BITS[m] = n; }

  /** Colex index of every subset of the sorted hand h (bit i = h[i]). */
  function subsetIndexes(h, out) {
    for (let m = 0; m < 32; m++) {
      let idx = 0, j = 0;
      for (let i = 0; i < 5; i++) if (m & (1 << i)) { j++; idx += C[h[i]][j]; }
      out[m] = idx;
    }
  }

  /**
   * Perfect play over every possible deal, for one pay table (per coin).
   * Returns { ret: expected return per coin, freq: Float64Array(NCAT)
   * probability of each final category }.
   *
   * For a dealt hand and a hold H, the final hands are H plus cards from the
   * 47 not dealt. Hands containing H and none of the discards D number
   *   sum over S in D of (-1)^|S| * N(H u S)        (inclusion-exclusion)
   * so a superset Moebius transform over the hand's 32 subsets gives all 32
   * holds at once from the counting tables.
   */
  function bestHolds(tables, table) {
    const { counts, handCat } = tables;
    // value of each subset-count row under this pay table
    const vals = counts.map(arr => {
      const v = new Float64Array(arr.length / NCAT);
      for (let i = 0; i < v.length; i++) { let s = 0; for (let c = 0; c < NCAT; c++) s += arr[i * NCAT + c] * table[c]; v[i] = s; }
      return v;
    });
    const h = new Int32Array(5), sub = new Int32Array(32), v = new Float64Array(32);
    const freq = new Float64Array(NCAT);
    let total = 0, hands = 0;
    for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) for (let c = b + 1; c < 52; c++)
      for (let d = c + 1; d < 52; d++) for (let e = d + 1; e < 52; e++) {
        h[0] = a; h[1] = b; h[2] = c; h[3] = d; h[4] = e;
        subsetIndexes(h, sub);
        for (let m = 0; m < 31; m++) v[m] = vals[BITS[m]][sub[m]];
        v[31] = table[handCat[sub[31]]];
        mobius(v);
        let best = 31, bestEv = v[31];
        for (let m = 0; m < 31; m++) {
          const ev = v[m] / C[47][5 - BITS[m]];
          if (ev > bestEv + 1e-12) { bestEv = ev; best = m; }
        }
        total += bestEv;
        hands++;
        addFreq(counts, handCat, sub, best, freq);
      }
    for (let c = 0; c < NCAT; c++) freq[c] /= hands;
    return { ret: total / hands, freq, hands };
  }

  /** v[H] <- sum over T containing H of (-1)^|T \ H| v[T]. */
  function mobius(v) {
    for (let i = 0; i < 5; i++) {
      const bit = 1 << i;
      for (let m = 0; m < 32; m++) if (!(m & bit)) v[m] -= v[m | bit];
    }
  }

  const fr = new Float64Array(NCAT);
  /** Add the category distribution of hold `best` (a probability, summing to 1) to freq. */
  function addFreq(counts, handCat, sub, best, freq) {
    fr.fill(0);
    const D = 31 & ~best;
    // subsets S of D
    for (let S = D; ; S = (S - 1) & D) {
      const T = best | S, sign = (BITS[S] & 1) ? -1 : 1;
      if (T === 31) fr[handCat[sub[31]]] += sign;
      else { const row = counts[BITS[T]], base = sub[T] * NCAT; for (let c = 0; c < NCAT; c++) fr[c] += sign * row[base + c]; }
      if (S === 0) break;
    }
    const n = C[47][5 - BITS[best]];
    for (let c = 0; c < NCAT; c++) freq[c] += fr[c] / n;
  }

  /**
   * The best hold for one hand from prebuilt tables (fast; used by the test's
   * perfect-play simulation). hand: 5 cards in any order. Returns a held[] array.
   */
  function bestHoldFast(tables, vals, table, hand) {
    const order = [0, 1, 2, 3, 4].sort((i, j) => hand[i] - hand[j]);
    const h = order.map(i => hand[i]);
    const sub = new Int32Array(32), v = new Float64Array(32);
    subsetIndexes(h, sub);
    for (let m = 0; m < 31; m++) v[m] = vals[BITS[m]][sub[m]];
    v[31] = table[tables.handCat[sub[31]]];
    mobius(v);
    let best = 31, bestEv = v[31];
    for (let m = 0; m < 31; m++) {
      const ev = v[m] / C[47][5 - BITS[m]];
      if (ev > bestEv + 1e-12) { bestEv = ev; best = m; }
    }
    const held = [false, false, false, false, false];
    for (let i = 0; i < 5; i++) if (best & (1 << i)) held[order[i]] = true;
    return { held, ev: bestEv };
  }
  /** Subset-value rows for bestHoldFast(). */
  function holdValues(tables, table) {
    return tables.counts.map(arr => {
      const v = new Float64Array(arr.length / NCAT);
      for (let i = 0; i < v.length; i++) { let s = 0; for (let c = 0; c < NCAT; c++) s += arr[i * NCAT + c] * table[c]; v[i] = s; }
      return v;
    });
  }

  /** A card's short name, e.g. "10♥". */
  function cardName(c) { return RANK_NAME[c % 13] + ['♣', '♦', '♥', '♠'][(c / 13) | 0]; }

  const VPOKER = {
    RANK_NAME, CAT, NCAT, CAT_NAME, CAT_KEY, cat5, payTable, checkRules, betError,
    deal, holdOf, draw, settle, facts, holdEVs, buildCounts, bestHolds, bestHoldFast, holdValues,
    cardName,
  };

  if (typeof module === 'object' && module.exports) module.exports = VPOKER;
  else root.VPOKER = VPOKER;
})(typeof globalThis !== 'undefined' ? globalThis : this);
