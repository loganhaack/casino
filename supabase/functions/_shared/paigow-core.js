/*
 * Pai Gow Poker: the ONE copy of the game's logic.
 *
 * A 53-card deck (52 + one joker). Player and dealer each get seven cards and
 * split them into a five-card HIGH hand and a two-card LOW hand; the high hand
 * must outrank the low hand. Each hand is compared with the dealer's: win both
 * and the ante wins (less a 5% commission), win one and it pushes, lose both
 * and it loses. Identical hands ("copies") go to the dealer.
 *
 * The joker ("the bug") completes a straight, flush, straight flush or royal
 * flush; otherwise it counts as an ace. In the low hand it is always an ace.
 * Five aces (four aces + joker) is the top hand. A-2-3-4-5 is the second-
 * highest straight (just below A-K-Q-J-10), as in most casinos.
 *
 * The dealer sets the hand by a fixed HOUSE WAY (houseWay(), written out
 * below and shown in the page's rules panel). Players set their own hand, or
 * take the house way with one click.
 *
 * Loaded by index.html (<script src>), by enumerate-paigow.js and the
 * harnesses (require), and by the play server (supabase/functions/_shared/,
 * copied by sync-shared.js). Paytables live in tables.js (TABLE_RULES.paigow).
 * Change either file and re-run
 *   node enumerate-paigow.js && node test-paigow.js
 *
 * Card = integer 0..52. 0..51: rank = c % 13 (0 = Two .. 12 = Ace), suit =
 * (c / 13) | 0. 52 = the joker.
 *
 * A classic script (not an ES module) so index.html still opens from file://.
 */
(function (root) {
  'use strict';

  const JOKER = 52;
  const DECK_SIZE = 53;
  /** Rank for pairs and high cards: the joker counts as an ace there. */
  const rankOf = c => (c === JOKER ? 12 : c % 13);
  const suitOf = c => (c === JOKER ? -1 : (c / 13) | 0);

  const CAT = { HIGH: 0, PAIR: 1, TWO_PAIR: 2, TRIPS: 3, STRAIGHT: 4, FLUSH: 5,
                FULL_HOUSE: 6, QUADS: 7, STRAIGHT_FLUSH: 8, ROYAL: 9, FIVE_ACES: 10 };
  const CAT_NAME = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush',
                    'Full house', 'Four of a kind', 'Straight flush', 'Royal flush', 'Five aces'];
  /** Bonus paytable keys by category (null: the bonus doesn't pay). */
  const CAT_KEY = [null, null, null, 'trips', 'straight', 'flush', 'fullHouse', 'quads',
                   'straightFlush', 'royalFlush', 'fiveAces'];
  const RANK_NAME = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

  /* -------------------------------------------------------- straights -- */

  // Straight windows by strength: A-K-Q-J-10, then the wheel A-2-3-4-5, then
  // K-high down to 6-high. Score: A-high 26, wheel 25, else 2 * high + 2.
  const WINDOWS = [];
  WINDOWS.push({ mask: 0b1111100000000, score: 26 });                  // T J Q K A
  WINDOWS.push({ mask: (1 << 12) | 0b1111, score: 25 });               // A 2 3 4 5
  for (let hi = 11; hi >= 4; hi--) WINDOWS.push({ mask: 0b11111 << (hi - 4), score: 2 * hi + 2 });
  const popcount = (x) => { let n = 0; while (x) { x &= x - 1; n++; } return n; };

  /** Best straight score in a 13-bit rank mask, with `wild` jokers to fill gaps; -1 if none. */
  function straightScore(mask, wild) {
    for (const w of WINDOWS) if (5 - popcount(mask & w.mask) <= wild) return w.score;
    return -1;
  }

  /* --------------------------------------------- five-card high hands -- */

  const B = 15;   // tiebreak base (ranks 0..12, straight scores up to 26 go in their own field)
  const CATV = 1e8;

  // Scratch rank counts (allocation-free: the harness evaluates millions of hands).
  const _r5 = new Int32Array(13);

  /** Tiebreak + shape from rank counts: ranks grouped by count (desc), then rank (desc). */
  function shape(rc) {
    let tie = 0, top = 0, second = 0, groups = 0;
    for (let n = 5; n >= 1; n--) for (let r = 12; r >= 0; r--) {
      if (rc[r] !== n) continue;
      for (let k = 0; k < n; k++) tie = tie * B + r;
      if (groups === 0) top = n; else if (groups === 1) second = n;
      groups++;
    }
    return { tie, top, second };
  }
  function byShape(sh, flush, st) {
    if (sh.top === 4) return CAT.QUADS * CATV + sh.tie;
    if (sh.top === 3 && sh.second === 2) return CAT.FULL_HOUSE * CATV + sh.tie;
    if (flush) return CAT.FLUSH * CATV + sh.tie;
    if (st >= 0) return CAT.STRAIGHT * CATV + st;
    if (sh.top === 3) return CAT.TRIPS * CATV + sh.tie;
    if (sh.top === 2 && sh.second === 2) return CAT.TWO_PAIR * CATV + sh.tie;
    if (sh.top === 2) return CAT.PAIR * CATV + sh.tie;
    return CAT.HIGH * CATV + sh.tie;
  }

  /** Value of five natural cards (no joker): larger is stronger. */
  function value5n(cards) {
    const rc = _r5.fill(0);
    let mask = 0, flush = true;
    const s0 = suitOf(cards[0]);
    for (let i = 0; i < 5; i++) { const c = cards[i], r = c % 13; rc[r]++; mask |= 1 << r; if (suitOf(c) !== s0) flush = false; }
    const st = popcount(mask) === 5 ? straightScore(mask, 0) : -1;
    if (st >= 0 && flush) return (st === 26 ? CAT.ROYAL : CAT.STRAIGHT_FLUSH) * CATV + st;
    return byShape(shape(rc), flush, st);
  }

  /**
   * Value of a five-card high hand (may hold the joker). The joker may become
   * any missing card only to complete a straight, flush, straight flush or
   * royal flush; otherwise it is an ace (four aces + joker = five aces).
   * Worked out directly (no trial substitutions) so it stays fast.
   */
  function value5(cards) {
    let j = -1;
    for (let i = 0; i < 5; i++) if (cards[i] === JOKER) j = i;
    if (j < 0) return value5n(cards);
    const rc = _r5.fill(0);
    let mask = 0, same = true, s0 = -2;
    for (let i = 0; i < 5; i++) {
      if (i === j) continue;
      const c = cards[i], r = c % 13, su = (c / 13) | 0;
      rc[r]++; mask |= 1 << r;
      if (s0 === -2) s0 = su; else if (su !== s0) same = false;
    }
    if (rc[12] === 4) return CAT.FIVE_ACES * CATV;
    const distinct = popcount(mask) === 4;
    if (same && distinct) {
      const sf = straightScore(mask, 1);
      if (sf >= 0) return (sf === 26 ? CAT.ROYAL : CAT.STRAIGHT_FLUSH) * CATV + sf;
    }
    // As an ace (no flush from the joker this way).
    rc[12]++;
    let best = byShape(shape(rc), false, -1);
    rc[12]--;
    if (same) {   // a flush: the joker is the highest rank the suit is missing
      let miss = 12; while ((mask >> miss) & 1) miss--;
      rc[miss]++;
      const v = CAT.FLUSH * CATV + shape(rc).tie;
      rc[miss]--;
      if (v > best) best = v;
    }
    if (distinct) {
      const st = straightScore(mask, 1);
      if (st >= 0 && CAT.STRAIGHT * CATV + st > best) best = CAT.STRAIGHT * CATV + st;
    }
    return best;
  }

  /** Value of a two-card low hand on the SAME scale as value5 (the joker is an ace). */
  function value2(cards) {
    const a = rankOf(cards[0]), b = rankOf(cards[1]);
    if (a === b) return CAT.PAIR * CATV + a * B * B * B;
    const hi = Math.max(a, b), lo = Math.min(a, b);
    return CAT.HIGH * CATV + hi * B * B * B * B + lo * B * B * B;
  }

  const catOf = (v) => Math.floor(v / CATV);

  /** Is this a legal split? Five high cards, two low, and the high hand outranks the low. */
  function validSplit(high, low) {
    return high.length === 5 && low.length === 2 && value5(high) >= value2(low);
  }
  /**
   * The low hand compared as two cards. value2 is on value5's scale only for
   * the validity rule; between two low hands, compare value2 directly (same
   * shape, so it orders them correctly).
   */

  /* ------------------------------------------------ the seven-card hand -- */

  // Scratch buffers: the enumerator calls categorize7 ~154 million times.
  const _rc = new Int32Array(13), _sm = new Int32Array(4), _sc = new Int32Array(4);

  /**
   * Category (CAT) of the best five-card hand in seven cards, joker rules
   * applied. Used by the side bets, which pay on the player's seven cards
   * whatever the split. Allocation-free.
   */
  function categorize7(cards) {
    const rc = _rc.fill(0), sm = _sm.fill(0), sc = _sc.fill(0);
    let mask = 0, joker = 0;
    for (let i = 0; i < 7; i++) {
      const c = cards[i];
      if (c === JOKER) { joker = 1; continue; }
      const r = c % 13, s = (c / 13) | 0;
      rc[r]++; sm[s] |= 1 << r; sc[s]++; mask |= 1 << r;
    }
    if (joker && rc[12] === 4) return CAT.FIVE_ACES;
    let sf = -1;
    for (let s = 0; s < 4; s++) {
      if (sc[s] + joker >= 5) { const v = straightScore(sm[s], joker); if (v > sf) sf = v; }
    }
    if (sf === 26) return CAT.ROYAL;
    if (sf >= 0) return CAT.STRAIGHT_FLUSH;
    // For pairs and better the joker is an ace.
    let quads = 0, trips = 0, pairs = 0;
    for (let r = 0; r < 13; r++) {
      const n = rc[r] + (r === 12 ? joker : 0);
      if (n >= 4) quads++; else if (n === 3) trips++; else if (n === 2) pairs++;
    }
    if (quads) return CAT.QUADS;
    if (trips >= 2 || (trips && pairs)) return CAT.FULL_HOUSE;
    for (let s = 0; s < 4; s++) if (sc[s] + joker >= 5) return CAT.FLUSH;
    if (straightScore(mask, joker) >= 0) return CAT.STRAIGHT;
    if (trips) return CAT.TRIPS;
    if (pairs >= 2) return CAT.TWO_PAIR;
    if (pairs) return CAT.PAIR;
    return CAT.HIGH;
  }

  /** Highest rank in seven cards (the joker is an ace). For the no-pair side bet. */
  function topRank(cards) {
    let t = -1;
    for (let i = 0; i < 7; i++) { const r = rankOf(cards[i]); if (r > t) t = r; }
    return t;
  }

  /* ----------------------------------------------------------- splits -- */

  const PAIRS = [];
  for (let i = 0; i < 7; i++) for (let j = i + 1; j < 7; j++) PAIRS.push([i, j]);

  /**
   * Every way to split seven cards: 21 of them, as { high, low, hv, lv, ok }
   * with each hand's value and whether the split is legal (high outranks low).
   */
  function splits(cards) {
    return PAIRS.map(([i, j]) => {
      const high = [], low = [cards[i], cards[j]];
      for (let k = 0; k < 7; k++) if (k !== i && k !== j) high.push(cards[k]);
      const hv = value5(high), lv = value2(low);
      return { high, low, hv, lv, ok: hv >= lv };
    });
  }
  /** The legal split with the best low hand (then the best high hand) among those `keep` allows. */
  function bestLow(cards, keep, table) {
    let best = null;
    for (const s of table || splits(cards)) {
      if (!s.ok || (keep && !keep(s))) continue;
      if (!best || s.lv > best.lv || (s.lv === best.lv && s.hv > best.hv)) best = s;
    }
    return best;
  }

  /* -------------------------------------------------------- house way -- */

  /*
   * The dealer's HOUSE WAY: a fixed set of rules, the same for every hand and
   * every player (shown word for word in the page's rules panel):
   *
   *   No pair      Highest card in the high hand, next two in the low.
   *                (With a straight or flush: play it, best low hand left.)
   *   One pair     Pair in the high hand, next two highest cards in the low.
   *                (With a straight or flush: play it, best low hand left.)
   *   Two pair     Split them (higher pair high, lower pair low), unless the
   *                higher pair is 10s or lower and there is a single ace:
   *                then both pairs high, the ace and next card low.
   *   Three pair   Highest pair in the low hand.
   *   Three of a kind   Keep it high, two highest others low; three aces:
   *                a pair of aces high, an ace and the next card low.
   *                (With a straight or flush: play it, best low hand left.)
   *   Two threes of a kind   A pair from the higher one in the low hand.
   *   Full house   Split: three of a kind high, the (highest) pair low.
   *   Four of a kind   2s-6s: keep together. 7s-10s: keep together if a pair
   *                or a single ace can go low, else split into two pairs.
   *                Js-Ks: keep together if a pair can go low, else split.
   *                Aces: split, unless a pair of 7s or better can go low.
   *   Five aces    Keep them high.
   *
   * The joker counts as an ace for these rules unless it is completing a
   * straight or flush. If a rule ever produced an illegal split (it can't;
   * the harness checks millions of hands), the best legal low hand is used.
   */
  function houseWay(cards, info) {
    const cnt = new Array(13).fill(0);
    for (const c of cards) cnt[rankOf(c)]++;
    const ranksWith = (n) => { const o = []; for (let r = 12; r >= 0; r--) if (cnt[r] === n) o.push(r); return o; };
    const quads = ranksWith(4), trips = ranksWith(3), pairs = ranksWith(2);
    const nOf = (hand, r) => hand.reduce((n, c) => n + (rankOf(c) === r ? 1 : 0), 0);
    // Constraints on a split, each "the best legal low hand such that ...":
    const allHigh = (...rs) => (sp) => rs.every(r => nOf(sp.high, r) === cnt[r]);
    const lowPair = (r) => (sp) => nOf(sp.low, r) === 2;
    const sfHigh = (sp) => { const c = catOf(sp.hv); return c === CAT.STRAIGHT || c === CAT.FLUSH || c === CAT.STRAIGHT_FLUSH || c === CAT.ROYAL; };
    const table = splits(cards);
    const pick = (keep) => bestLow(cards, keep, table);

    let s = null;
    if (cnt[12] === 5) s = pick(allHigh(12));                                  // five aces
    else if (quads.length) {
      const q = quads[0];
      let other = -1;                                                         // highest other pair (or trips)
      for (let r = 12; r >= 0; r--) if (r !== q && cnt[r] >= 2) { other = r; break; }
      const singleAce = q !== 12 && cnt[12] === 1;
      const together = q <= 4 ? true
        : q <= 8 ? (other >= 0 || singleAce)
        : q <= 11 ? other >= 0
        : other >= 5;
      s = together ? pick(allHigh(q)) : pick(lowPair(q));
    }
    else if (trips.length >= 2) s = pick(lowPair(trips[0]));
    else if (trips.length && pairs.length) s = pick(lowPair(pairs[0]));        // full house: split
    else if (pairs.length >= 3) s = pick(lowPair(pairs[0]));
    else if (pairs.length === 2) {
      const [hp, lp] = pairs;
      s = hp <= 8 && cnt[12] === 1 ? pick(allHigh(hp, lp)) : pick(lowPair(lp));
    }
    else if (trips.length) {
      if (trips[0] === 12) s = pick((sp) => nOf(sp.low, 12) === 1 && nOf(sp.high, 12) === 2);
      else s = pick(sfHigh) || pick(allHigh(trips[0]));
    }
    else if (pairs.length === 1) s = pick(sfHigh) || pick(allHigh(pairs[0]));
    else {
      let top = 12; while (!cnt[top]) top--;
      s = pick(sfHigh) || pick(allHigh(top));
    }
    if (!s) { if (info) info.fallback = true; s = bestLow(cards, null, table); }
    return { high: s.high, low: s.low };
  }

  /* ------------------------------------------------------------- deal -- */

  /** A fresh 53-card deck (with the joker), Fisher-Yates shuffled with randInt(n) in [0, n). */
  function shuffledDeck(randInt) {
    const d = new Array(DECK_SIZE);
    for (let i = 0; i < DECK_SIZE; i++) d[i] = i;
    for (let i = DECK_SIZE - 1; i > 0; i--) {
      const j = randInt(i + 1);
      const t = d[i]; d[i] = d[j]; d[j] = t;
    }
    return d;
  }
  /** One hand from a fresh deck: { player: [7], dealer: [7] }. */
  function dealHand(randInt) {
    const d = shuffledDeck(randInt);
    return { player: d.slice(0, 7), dealer: d.slice(7, 14) };
  }

  /* ------------------------------------------------------------- bets -- */

  const BET_KEYS = ['ante', 'bonus', 'hedge'];

  /**
   * Is this a bet the table takes? The ante is required and a multiple of
   * rules.anteStep (so the commission is always whole chips); side bets are
   * 0 or a multiple of rules.sideStep. Returns a message, or null if fine.
   */
  function betError(bets, rules) {
    if (!bets || typeof bets !== 'object') return 'Bad bets.';
    for (const k of BET_KEYS) if (!Number.isInteger(bets[k]) || bets[k] < 0) return 'Bets must be whole chips.';
    if (bets.ante < rules.minBet || bets.ante % rules.anteStep !== 0) {
      return `The ante is a multiple of ${rules.anteStep}, at least ${rules.minBet}.`;
    }
    for (const k of ['bonus', 'hedge']) {
      if (bets[k] > 0 && (bets[k] < rules.sideMin || bets[k] % rules.sideStep !== 0)) {
        return `Side bets are 0 or a multiple of ${rules.sideStep}, at least ${rules.sideMin}.`;
      }
    }
    return null;
  }

  /** Throws unless a rules object can never owe a fractional chip. */
  function checkRules(rules) {
    const [n, d] = rules.winPays;
    if (!(Number.isInteger(n) && Number.isInteger(d) && d > 0)) throw new Error('paigow: winPays must be integers');
    if ((rules.anteStep * n) % d !== 0) throw new Error('paigow: anteStep * winPays must be whole chips');
    for (const t of [rules.bonusPays, rules.hedgePays]) for (const v of Object.values(t)) {
      if (!Number.isInteger(v) || v < 0) throw new Error('paigow: side bet pays must be whole numbers');
    }
    return rules;
  }

  /* ----------------------------------------------------------- settle -- */

  /** Does a set of card ids equal the seven dealt? (The player's split must use exactly their cards.) */
  function sameCards(a, b) {
    if (a.length !== b.length) return false;
    const x = a.slice().sort((p, q) => p - q), y = b.slice().sort((p, q) => p - q);
    return x.every((v, i) => v === y[i]);
  }

  /**
   * Settle one hand. The only place Pai Gow payouts are computed, offline and
   * online alike.
   *   bets   { ante, bonus, hedge }
   *   player { high: [5], low: [2] }, a legal split of the player's seven cards
   *   dealer [7] (the dealer's cards, set here by the house way)
   * Returns stake, returned (everything handed back), net, and the detail.
   */
  function settle(bets, player, dealerCards, rules) {
    if (!validSplit(player.high, player.low)) throw new Error('paigow: the high hand must outrank the low hand');
    const seven = player.high.concat(player.low);
    const d = houseWay(dealerCards);
    const pH = value5(player.high), pL = value2(player.low), dH = value5(d.high), dL = value2(d.low);
    const winH = pH > dH, winL = pL > dL;   // a copy goes to the dealer
    const outcome = winH && winL ? 'win' : !winH && !winL ? 'lose' : 'push';
    const a = bets.ante, [n, dd] = rules.winPays;
    const anteRet = outcome === 'win' ? a + a * n / dd : outcome === 'push' ? a : 0;

    const cat = categorize7(seven);
    const bonusPay = bets.bonus > 0 ? (rules.bonusPays[CAT_KEY[cat]] || 0) : 0;
    const bonusRet = bonusPay ? bets.bonus + bets.bonus * bonusPay : 0;
    const top = topRank(seven);
    const hedgePay = bets.hedge > 0 && cat === CAT.HIGH ? (rules.hedgePays[RANK_NAME[top]] || 0) : 0;
    const hedgeRet = hedgePay ? bets.hedge + bets.hedge * hedgePay : 0;

    const stake = bets.ante + bets.bonus + bets.hedge;
    const returned = anteRet + bonusRet + hedgeRet;
    return {
      dealer: d, outcome, winHigh: winH, winLow: winL,
      pHighCat: catOf(pH), dHighCat: catOf(dH),
      cat, catName: CAT_NAME[cat], top,
      stake, returned, net: returned - stake,
      anteRet, bonusPay, bonusRet, hedgePay, hedgeRet,
    };
  }

  /** Economy facts about a settled hand (the page and the server both build them here). */
  function facts(res, bets, minBet) {
    return { game: 'pg', wagered: res.stake, minBet, pgWin: res.outcome === 'win',
             pgBonusHit: res.bonusPay > 0, pgCat: res.cat };
  }

  /** A card's short name, e.g. "10♥" or "JOKER". */
  function cardName(c) {
    if (c === JOKER) return 'Joker';
    return RANK_NAME[c % 13] + ['♣', '♦', '♥', '♠'][(c / 13) | 0];
  }

  const PAIGOW = {
    JOKER, DECK_SIZE, CAT, CAT_NAME, CAT_KEY, RANK_NAME, rankOf, suitOf,
    straightScore, value5, value5n, value2, catOf, validSplit, categorize7, topRank,
    splits, bestLow, houseWay, shuffledDeck, dealHand, BET_KEYS, betError, checkRules,
    sameCards, settle, facts, cardName,
  };

  if (typeof module === 'object' && module.exports) module.exports = PAIGOW;
  else root.PAIGOW = PAIGOW;
})(typeof globalThis !== 'undefined' ? globalThis : this);
