/*
 * Craps: the ONE copy of the game's logic.
 *
 * Two dice, each uniform 1-6; a roll is nothing else. The table has a point
 * (null on the come-out roll, else 4/5/6/8/9/10) and a layout: a flat map
 * { betKey: chips } of everything on the felt. roll() applies one roll to
 * the whole layout and is the only place craps pays.
 *
 * Bets (paytables and limits in tables.js, TABLE_RULES.craps):
 *   pass / dp       Pass Line / Don't Pass. Come-out: pass wins on 7-11 and
 *                   loses on 2-3-12; dp wins on 2-3, pushes on 12 (bar 12),
 *                   loses on 7-11. Any other total sets the point; then the
 *                   point before a 7 wins pass, a 7 first wins dp.
 *   come / dc       The same bets made while a point is on: the next roll is
 *                   their own come-out, and a point total moves them to
 *                   come<N> / dc<N> (an existing come<N> is settled first by
 *                   the same roll: "off and on").
 *   passOdds, dpOdds, comeOdds<N>, dcOdds<N>
 *                   Odds behind a line bet with a point: paid at true odds,
 *                   no house edge. Take up to oddsMax x the line bet; lay up
 *                   to layMax x. Settled with their line bet.
 *   place<N>        Wins if N rolls before a 7 (9:5 on 4/10, 7:5 on 5/9, 7:6 on 6/8).
 *   hard<N>         Wins if N rolls as a pair before a 7 or N the easy way.
 *   field, any7, anyCraps, yo, aces, aceDeuce, boxcars
 *                   One-roll bets.
 *
 * Every bet works on every roll (place bets, hardways and odds are never
 * "off"). A settled bet always comes off the layout and returns stake + win;
 * the page puts winning bets back up for you, as a dealer would.
 *
 * Contract bets can't be taken down or changed: pass / dp once a point is on,
 * come<N> / dc<N> ever. Odds, place, hardways and one-roll bets can.
 *
 * enumerate-craps.js solves each bet exactly (a Markov chain over the table
 * states roll() itself produces) and checks the published edges.
 *   node enumerate-craps.js && node test-craps.js
 *
 * A classic script (not an ES module) so index.html still opens from file://.
 */
(function (root) {
  'use strict';

  const POINTS = [4, 5, 6, 8, 9, 10];
  const isPoint = (t) => POINTS.includes(t);
  const ONE_ROLL = ['field', 'any7', 'anyCraps', 'yo', 'aces', 'aceDeuce', 'boxcars'];
  const HARD = [4, 6, 8, 10];
  /** Bets a player places by name (tables.js has their limits and pays). */
  const BASE_KEYS = ['pass', 'dp', 'come', 'dc', ...POINTS.map(n => 'place' + n), ...HARD.map(n => 'hard' + n), ...ONE_ROLL];
  /** Every key a layout can hold. */
  const BET_KEYS = [...BASE_KEYS, 'passOdds', 'dpOdds',
    ...POINTS.map(n => 'come' + n), ...POINTS.map(n => 'comeOdds' + n),
    ...POINTS.map(n => 'dc' + n), ...POINTS.map(n => 'dcOdds' + n)];
  const KEY_SET = new Set(BET_KEYS);

  /** What a key is: { kind, n } (n: the number it's on, when it has one). */
  function kindOf(k) {
    let m;
    if ((m = /^(comeOdds|dcOdds|come|dc|place|hard)(\d+)$/.exec(k))) return { kind: m[1], n: +m[2] };
    return { kind: k, n: null };
  }
  const isOdds = (k) => /Odds/.test(k);
  /** Smallest step that keeps n:d pays whole. */
  const stepFor = ([n, d]) => { const g = (a, b) => (b ? g(b, a % b) : a); return d / g(n, d); };
  /** True odds of making N before 7 (take), and the lay (the inverse). */
  const TAKE = { 4: [2, 1], 5: [3, 2], 6: [6, 5], 8: [6, 5], 9: [3, 2], 10: [2, 1] };
  const LAY = { 4: [1, 2], 5: [2, 3], 6: [5, 6], 8: [5, 6], 9: [2, 3], 10: [1, 2] };

  /** The base key and the number an odds key sits behind, given the table's point. */
  function oddsBase(k, point) {
    if (k === 'passOdds') return { base: 'pass', n: point, pays: TAKE[point] };
    if (k === 'dpOdds') return { base: 'dp', n: point, pays: LAY[point] };
    const { kind, n } = kindOf(k);
    return kind === 'comeOdds' ? { base: 'come' + n, n, pays: TAKE[n] } : { base: 'dc' + n, n, pays: LAY[n] };
  }

  /** Pays [to win, per] of a non-odds key on total t (field depends on the total). */
  function paysOf(k, rules, t) {
    const { kind, n } = kindOf(k);
    const B = rules.bets;
    if (kind === 'come' && n) return B.come.pays;
    if (kind === 'dc' && n) return B.dc.pays;
    if (k === 'field') return t === 2 ? B.field.pays2 : t === 12 ? B.field.pays12 : B.field.pays;
    return B[k].pays;
  }

  /** Two dice. */
  function dice(randInt) { return [randInt(6) + 1, randInt(6) + 1]; }

  const sum = (b) => Object.values(b).reduce((a, x) => a + x, 0);
  const clean = (b) => { const o = {}; for (const k of BET_KEYS) if (b[k]) o[k] = b[k]; return o; };

  /**
   * Apply one roll to the table. state = { point, bets }. Returns
   *   { dice, total, hard, point (after), bets (after), results, stake, returned, net }
   * results: one per bet the roll touched: { key, amt, out: 'win'|'lose'|'push'|'move', ret, to }.
   * stake: chips of the bets that settled (win, lose or push); returned: what they paid back.
   */
  function roll(state, d, rules) {
    const [a, b] = d, t = a + b, pair = a === b;
    const bets = Object.assign({}, state.bets);
    let point = state.point;
    const results = [];
    let stake = 0, returned = 0;
    const settle = (k, out, pays) => {
      const amt = bets[k];
      if (!amt) return;
      let ret = 0;
      if (out === 'win') {
        const win = amt * pays[0] / pays[1];
        if (!Number.isInteger(win)) throw new Error(`craps: ${k} ${amt} at ${pays.join(':')} isn't whole chips`);
        ret = amt + win;
      } else if (out === 'push') ret = amt;
      results.push({ key: k, amt, out, ret });
      stake += amt; returned += ret;
      delete bets[k];
    };
    const move = (from, to) => {
      if (!bets[from]) return;
      if (bets[to]) throw new Error('craps: ' + to + ' was not settled before the move');
      results.push({ key: from, amt: bets[from], out: 'move', ret: 0, to });
      bets[to] = bets[from]; delete bets[from];
    };

    // one-roll bets
    const field = [2, 3, 4, 9, 10, 11, 12].includes(t);
    settle('field', field ? 'win' : 'lose', paysOf('field', rules, t));
    settle('any7', t === 7 ? 'win' : 'lose', rules.bets.any7.pays);
    settle('anyCraps', t === 2 || t === 3 || t === 12 ? 'win' : 'lose', rules.bets.anyCraps.pays);
    settle('yo', t === 11 ? 'win' : 'lose', rules.bets.yo.pays);
    settle('aces', t === 2 ? 'win' : 'lose', rules.bets.aces.pays);
    settle('aceDeuce', t === 3 ? 'win' : 'lose', rules.bets.aceDeuce.pays);
    settle('boxcars', t === 12 ? 'win' : 'lose', rules.bets.boxcars.pays);
    // hardways
    for (const n of HARD) {
      const k = 'hard' + n;
      if (t === n && pair) settle(k, 'win', rules.bets[k].pays);
      else if (t === n || t === 7) settle(k, 'lose');
    }
    // place bets
    for (const n of POINTS) {
      const k = 'place' + n;
      if (t === n) settle(k, 'win', rules.bets[k].pays);
      else if (t === 7) settle(k, 'lose');
    }
    // come bets on their numbers, with their odds
    for (const n of POINTS) {
      if (t === n) {
        settle('come' + n, 'win', rules.bets.come.pays); settle('comeOdds' + n, 'win', TAKE[n]);
        settle('dc' + n, 'lose'); settle('dcOdds' + n, 'lose');
      } else if (t === 7) {
        settle('come' + n, 'lose'); settle('comeOdds' + n, 'lose');
        settle('dc' + n, 'win', rules.bets.dc.pays); settle('dcOdds' + n, 'win', LAY[n]);
      }
    }
    // come / don't come in the come box: this roll is their come-out
    if (t === 7 || t === 11) { settle('come', 'win', rules.bets.come.pays); settle('dc', 'lose'); }
    else if (t === 2 || t === 3) { settle('come', 'lose'); settle('dc', 'win', rules.bets.dc.pays); }
    else if (t === 12) { settle('come', 'lose'); settle('dc', 'push'); }
    else { move('come', 'come' + t); move('dc', 'dc' + t); }
    // the line
    if (point === null) {
      if (t === 7 || t === 11) { settle('pass', 'win', rules.bets.pass.pays); settle('dp', 'lose'); }
      else if (t === 2 || t === 3) { settle('pass', 'lose'); settle('dp', 'win', rules.bets.dp.pays); }
      else if (t === 12) { settle('pass', 'lose'); settle('dp', 'push'); }
      else point = t;
    } else if (t === point) {
      settle('pass', 'win', rules.bets.pass.pays); settle('passOdds', 'win', TAKE[point]);
      settle('dp', 'lose'); settle('dpOdds', 'lose');
      point = null;
    } else if (t === 7) {
      settle('pass', 'lose'); settle('passOdds', 'lose');
      settle('dp', 'win', rules.bets.dp.pays); settle('dpOdds', 'win', LAY[point]);
      point = null;
    }
    return { dice: [a, b], total: t, hard: pair, point, bets: bets, results, stake, returned, net: returned - stake };
  }

  /**
   * Why `want` can't be the layout for the next roll, given the table `state`
   * (null: it can). limit: the player's per-bet limit (line, place, hardway and
   * one-roll bets; odds are capped by their line bet instead).
   */
  function layoutError(state, want, rules, limit) {
    if (!want || typeof want !== 'object' || Array.isArray(want)) return 'Bad layout.';
    const cur = state.bets, point = state.point;
    for (const k of Object.keys(want)) {
      if (!KEY_SET.has(k)) return 'Unknown bet.';
      const v = want[k];
      if (!Number.isInteger(v) || v < 0) return 'Bets must be whole chips.';
    }
    const w = (k) => want[k] || 0, c = (k) => cur[k] || 0;
    for (const k of BET_KEYS) {
      const v = w(k), { kind, n } = kindOf(k);
      // contract bets
      if ((kind === 'come' || kind === 'dc') && n) { if (v !== c(k)) return 'A come bet on a number stays until it wins or loses.'; continue; }
      if ((k === 'pass' || k === 'dp') && point !== null && v !== c(k)) return `The ${rules.bets[k].name} bet stays until the point is decided.`;
      if (!v) continue;
      if ((k === 'come' || k === 'dc') && point === null) return 'Come bets are made once a point is on (on the come-out, bet the line).';
      if (isOdds(k)) {
        if ((k === 'passOdds' || k === 'dpOdds') && point === null) return 'Odds go behind a line bet once a point is on.';
        const o = oddsBase(k, point), base = w(o.base);
        if (!base) return 'Odds need their line bet.';
        const max = (k === 'passOdds' || kind === 'comeOdds') ? rules.oddsMax[o.n] * base : rules.layMax * base;
        if (v > max) return `Odds on the ${o.n} go up to ${max.toLocaleString('en-US')} behind that bet.`;
        const st = stepFor(o.pays);
        if (v % st) return `Odds on the ${o.n} go in steps of ${st} (true odds ${o.pays[0]}:${o.pays[1]}).`;
        continue;
      }
      const L = rules.bets[k];
      if (v < L.min) return `The ${L.name} minimum is ${L.min}.`;
      if (v % L.step) return `${L.name} bets go in steps of ${L.step}.`;
      if (limit != null && v > limit) return `over_limit:${limit}`;
    }
    if (!sum(clean(want))) return 'Place a bet.';
    return null;
  }

  /** Chips moving from the bankroll for `want` (negative: chips coming back from bets taken down). */
  function layoutCost(state, want) { return sum(clean(want)) - sum(state.bets); }

  /** Throws unless the rules are complete and every possible pay is whole chips. */
  function checkRules(rules) {
    if (!rules || !rules.bets || !rules.oddsMax || !(rules.layMax >= 1)) throw new Error('craps: incomplete rules');
    for (const k of BASE_KEYS) {
      const L = rules.bets[k];
      if (!L || !L.name || !(L.min >= 1) || !(L.step >= 1) || L.min % L.step) throw new Error('craps: bad limits for ' + k);
      for (const p of k === 'field' ? [L.pays, L.pays2, L.pays12] : [L.pays]) {
        if (!p || !(p[0] > 0 && p[1] > 0) || L.step % stepFor(p)) throw new Error(`craps: ${k} pays ${p} on steps of ${L.step} isn't whole chips`);
      }
    }
    for (const n of POINTS) if (!(rules.oddsMax[n] >= 1)) throw new Error('craps: oddsMax for ' + n);
    return rules;
  }

  /** Economy facts about a roll that settled something (null if nothing settled). */
  function facts(res, minBet) {
    if (!res.stake) return null;
    return { game: 'cr', wagered: res.stake, minBet, crWin: res.net > 0, crTotal: res.total };
  }

  /** The keys a layout re-places after a roll: bets that won or pushed and can be bet again (not odds, not come points). */
  function standing(res) {
    return res.results.filter(r => (r.out === 'win' || r.out === 'push') && BASE_KEYS.includes(r.key)).map(r => r.key);
  }

  const KEY_NAME = (k, rules) => {
    const { kind, n } = kindOf(k);
    if (kind === 'come' && n) return 'Come ' + n;
    if (kind === 'dc' && n) return "Don't Come " + n;
    if (kind === 'comeOdds') return 'Odds on Come ' + n;
    if (kind === 'dcOdds') return "Odds on Don't Come " + n;
    if (k === 'passOdds') return 'Pass odds';
    if (k === 'dpOdds') return "Don't Pass odds";
    return rules.bets[k].name;
  };

  const CRAPS = {
    POINTS, HARD, ONE_ROLL, BASE_KEYS, BET_KEYS, TAKE, LAY, isPoint, kindOf, isOdds, oddsBase, stepFor, paysOf,
    dice, roll, layoutError, layoutCost, checkRules, facts, standing, KEY_NAME, clean, sum,
  };

  if (typeof module === 'object' && module.exports) module.exports = CRAPS;
  else root.CRAPS = CRAPS;
})(typeof globalThis !== 'undefined' ? globalThis : this);
