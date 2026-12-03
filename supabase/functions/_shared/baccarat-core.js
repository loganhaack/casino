/*
 * Baccarat (punto banco): the ONE copy of the game's logic.
 *
 * An 8-deck shoe, reshuffled for every hand (a continuous shuffler: each card
 * is drawn uniformly from the full shoe minus the cards already dealt this
 * hand). Player and Banker get two cards each (P, B, P, B); a hand's total is
 * its points mod 10 (A = 1, 2-9 face value, 10/J/Q/K = 0). A natural (8 or 9
 * on two cards) stands both hands; otherwise the Player draws on 0-5, and the
 * Banker draws by the fixed tableau in bankerDraws(). Nobody decides
 * anything after the bets are down.
 *
 * Bets: Player pays 1 to 1, Banker 19 to 20 (a 5% commission; banker bets come
 * in steps of 20 so every pay is whole chips), both push on a tie. Tie pays
 * 8 to 1. Player Pair / Banker Pair pay 11 to 1 when that hand's first two
 * cards are the same rank. Paytables in tables.js (TABLE_RULES.baccarat).
 *
 * enumerate-baccarat.js walks every card sequence through play() and settle()
 * below (exact, weighted by the shoe) and checks the published 8-deck edges.
 *   node enumerate-baccarat.js && node test-baccarat.js
 *
 * Card = integer 0..51: rank = c % 13 (0 = Two .. 8 = Ten .. 12 = Ace),
 * suit = (c / 13) | 0. Same numbering as the other games.
 *
 * A classic script (not an ES module) so index.html still opens from file://.
 */
(function (root) {
  'use strict';

  const RANK_NAME = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  /** Baccarat points of a card. */
  const pointOf = (c) => { const r = c % 13; return r === 12 ? 1 : r <= 7 ? r + 2 : 0; };
  const total = (cards) => cards.reduce((t, c) => t + pointOf(c), 0) % 10;

  /** Player's third-card rule: draw on 0-5. */
  const playerDraws = (p) => p <= 5;
  /** Banker's tableau. p3: the Player's third card's points, or null if the Player stood. */
  function bankerDraws(b, p3) {
    if (p3 === null) return b <= 5;
    if (b <= 2) return true;
    if (b === 3) return p3 !== 8;
    if (b === 4) return p3 >= 2 && p3 <= 7;
    if (b === 5) return p3 >= 4 && p3 <= 7;
    if (b === 6) return p3 === 6 || p3 === 7;
    return false;
  }

  /**
   * Play one hand. draw() returns the next card. Returns
   * { player: [cards], banker: [cards], p, b, natural, winner: 'player'|'banker'|'tie' }.
   */
  function play(draw) {
    const player = [draw()], banker = [draw()];
    player.push(draw()); banker.push(draw());
    let p = total(player), b = total(banker);
    const natural = p >= 8 || b >= 8;
    if (!natural) {
      let p3 = null;
      if (playerDraws(p)) { const c = draw(); player.push(c); p3 = pointOf(c); p = total(player); }
      if (bankerDraws(b, p3)) { banker.push(draw()); b = total(banker); }
    }
    return { player, banker, p, b, natural, winner: p > b ? 'player' : b > p ? 'banker' : 'tie' };
  }

  /** A fresh shoe of `decks` decks; draw() takes one card uniformly from what's left. */
  function shoe(decks, randInt) {
    const left = new Array(52).fill(decks);
    let n = 52 * decks;
    return () => {
      let r = randInt(n);
      for (let c = 0; c < 52; c++) { if (r < left[c]) { left[c]--; n--; return c; } r -= left[c]; }
      throw new Error('baccarat: empty shoe');
    };
  }

  /** Deal one hand from a freshly shuffled shoe. */
  function deal(rules, randInt) { return play(shoe(rules.decks, randInt)); }

  const BET_KEYS = ['player', 'banker', 'tie', 'playerPair', 'bankerPair'];
  const isPair = (cards) => cards[0] % 13 === cards[1] % 13;

  /** Why these bets can't be played (null: they can). */
  function betError(bets, rules) {
    if (!bets || typeof bets !== 'object') return 'No bets.';
    let any = false;
    for (const k of BET_KEYS) {
      const v = bets[k] || 0;
      if (!Number.isInteger(v) || v < 0) return 'Bets must be whole chips.';
      if (!v) continue;
      any = true;
      const L = rules.bets[k];
      if (v < L.min) return `The ${L.name} minimum is ${L.min}.`;
      if (v % L.step) return `${L.name} bets go in steps of ${L.step}.`;
    }
    if (!any) return 'Place a bet.';
    if (bets.player && bets.banker) return 'Bet Player or Banker, not both.';
    return null;
  }

  /** Throws unless every possible pay is whole chips. */
  function checkRules(rules) {
    if (!rules || !(rules.decks >= 1) || !rules.bets) throw new Error('baccarat: incomplete rules');
    for (const k of BET_KEYS) {
      const L = rules.bets[k];
      if (!L || !L.name || !(L.min >= 1) || !(L.step >= 1) || L.min % L.step) throw new Error('baccarat: bad limits for ' + k);
      const [num, den] = L.pays;
      if (!(num > 0 && den > 0) || (L.step * num) % den) throw new Error(`baccarat: ${k} pays ${num}:${den} on steps of ${L.step} isn't whole chips`);
    }
    return rules;
  }

  /** Pay a hand. The only place baccarat pays. Returns per-bet results and the totals. */
  function settle(bets, hand, rules) {
    const B = rules.bets, out = {};
    let stake = 0, returned = 0;
    const win = (k, amt) => { const [n, d] = B[k].pays; return amt + amt * n / d; };
    for (const k of BET_KEYS) {
      const amt = bets[k] || 0;
      if (!amt) continue;
      stake += amt;
      let ret = 0;
      if (k === 'player' || k === 'banker') ret = hand.winner === k ? win(k, amt) : hand.winner === 'tie' ? amt : 0;
      else if (k === 'tie') ret = hand.winner === 'tie' ? win(k, amt) : 0;
      else if (k === 'playerPair') ret = isPair(hand.player) ? win(k, amt) : 0;
      else ret = isPair(hand.banker) ? win(k, amt) : 0;
      out[k] = ret;
      returned += ret;
    }
    return { winner: hand.winner, p: hand.p, b: hand.b, natural: hand.natural,
             playerPair: isPair(hand.player), bankerPair: isPair(hand.banker),
             ret: out, stake, returned, net: returned - stake };
  }

  /** Economy facts about a settled hand (the page and the server both build them here). */
  function facts(res, minBet) {
    return { game: 'bc', wagered: res.stake, minBet, bcWin: res.net > 0, bcWinner: res.winner };
  }

  /**
   * Exact analysis: every card sequence play() can request, weighted by the
   * shoe without replacement, walking cards by rank (suits never matter).
   * visit(hand, prob) is called once per distinct hand. Uses play() itself:
   * a prefix of ranks is replayed, and when play() asks for one more card
   * than the prefix holds, every rank is tried in turn.
   */
  function enumerate(decks, visit) {
    const left = new Array(13).fill(4 * decks);
    const MORE = {};
    const prefix = [];
    function walk(prob, n) {
      let k = 0;
      let hand;
      try { hand = play(() => { if (k < prefix.length) return prefix[k++]; throw MORE; }); }
      catch (e) { if (e !== MORE) throw e; hand = null; }
      if (hand) { visit(hand, prob); return; }
      for (let r = 0; r < 13; r++) {
        if (!left[r]) continue;
        const p = prob * left[r] / n;
        left[r]--; prefix.push(r);       // card r of suit 0 stands for its rank
        walk(p, n - 1);
        prefix.pop(); left[r]++;
      }
    }
    walk(1, 52 * decks);
  }

  function cardName(c) { return RANK_NAME[c % 13] + ['♣', '♦', '♥', '♠'][(c / 13) | 0]; }

  const BACCARAT = {
    RANK_NAME, BET_KEYS, pointOf, total, playerDraws, bankerDraws, play, shoe, deal, isPair,
    betError, checkRules, settle, facts, enumerate, cardName,
  };

  if (typeof module === 'object' && module.exports) module.exports = BACCARAT;
  else root.BACCARAT = BACCARAT;
})(typeof globalThis !== 'undefined' ? globalThis : this);
