/*
 * Table rules for blackjack, Free Bet and Three Card Poker: the ONE copy.
 *
 * Loaded by index.html (<script src>), by the Node test harnesses (require),
 * and (Stage 2) by the server that deals online games. Before this file the
 * rules lived inside index.html, which a server can't load; copying them
 * would recreate the eval3() drift problem (CLAUDE.md). So they live here.
 *
 * Keys are the engine's rule keys (blackjack-core.js, DEFAULT_RULES). Change
 * any of these and you must re-run
 *   node enumerate-blackjack.js && node test-blackjack-payouts.js
 * and update the matching house edge below with the new measured figure; the
 * payout harness fails if the displayed edge disagrees with what it measures.
 *
 * A classic script (not an ES module) so index.html still opens from file://.
 */
(function (root) {
  'use strict';

  const TABLE_RULES = {
    blackjack: {
      decks: 6, penetration: 0.75, hitSoft17: false, blackjackPays: [3, 2],
      insurance: true, doubleOn: 'any', doubleAfterSplit: true, maxHands: 4,
      resplitAces: false, hitSplitAces: false, betUnit: 2,
      // Side bets (pays N to 1). The exact house edge for these paytables is
      // enumerated in-page and by enumerate-blackjack.js; see the rules panel.
      perfectPairs:   { perfect: 25, colored: 12, mixed: 6 },                                   // Wizard Table A
      twentyOnePlus3: { suitedTrips: 100, straightFlush: 40, trips: 30, straight: 10, flush: 5 }, // Wizard Version 7
    },
    // Basic-strategy house edge per initial bet. Pooled over 150M simulated
    // rounds in five runs: ~0.43% (a published simulation gives 0.44%). The
    // payout harness fails if this drifts more than 4 SE from what it measures.
    bjHouseEdge: 0.0043,

    // Free Bet Blackjack: Wizard of Odds' standard rules (6 decks, H17, resplit
    // Aces, free doubles on hard 9-11 incl. after splits, free splits and
    // resplits except tens, dealer 22 pushes). Same re-measure rule as above.
    // Side bet: Pot of Gold only, as the owner's casino spreads it (one gold
    // coin per free double / free split; pays by coins).
    freeBet: {
      decks: 6, penetration: 0.75, hitSoft17: true, blackjackPays: [3, 2],
      insurance: true, doubleOn: 'any', doubleAfterSplit: true, maxHands: 4,
      resplitAces: true, hitSplitAces: false, betUnit: 2,
      push22: true, freeDoubles: true, freeSplits: true,
      potOfGold: { coins1: 3, coins2: 12, coins3: 30, coins4: 50, coins5: 100, coins6: 100, coins7: 100 },
    },
    // Pooled over 120M simulated rounds in two runs: ~1.04%. Wizard of Odds: 1.04%.
    fbHouseEdge: 0.0104,
    // Pot of Gold house edge with the Free Bet basic-strategy chart. It depends
    // on play (coins come from free doubles/splits), so it is measured, not
    // enumerated: 40M rounds in four runs, 6.81% +/- 0.05% (2026-11-17). The
    // payout harness fails if it drifts more than 4 SE from what it measures.
    fbPotOfGoldEdge: 0.0681,

    // Low-limit blackjack, the way the Strip deals it: 6:5 naturals, dealer
    // hits soft 17, continuous shuffler. A worse game on purpose; its edge is
    // shown at the table. 6:5 needs bets in 10s (betUnit) to pay whole chips
    // AND allow insurance (half the bet).
    blackjackLow: {
      decks: 6, penetration: 0.75, csm: true, hitSoft17: true, blackjackPays: [6, 5],
      insurance: true, doubleOn: 'any', doubleAfterSplit: true, maxHands: 4,
      resplitAces: false, hitSplitAces: false, betUnit: 10,
      perfectPairs:   { perfect: 25, colored: 12, mixed: 6 },
      twentyOnePlus3: { suitedTrips: 100, straightFlush: 40, trips: 30, straight: 10, flush: 5 },
    },
    // Basic strategy, 200M simulated rounds: 1.9613% +/- 0.0081% (2026-11-23).
    // 6:5 alone costs ~1.36 points; the shuffler (no cut-card effect) gives a little back.
    bjLowHouseEdge: 0.0196,

    // High-limit blackjack: double deck, dealer stands on soft 17, 3:2,
    // hand-shuffled with the cut card about two-thirds in. No side bets.
    blackjackHigh: {
      decks: 2, penetration: 0.65, hitSoft17: false, blackjackPays: [3, 2],
      insurance: true, doubleOn: 'any', doubleAfterSplit: true, maxHands: 4,
      resplitAces: false, hitSplitAces: false, betUnit: 2,
    },
    // Basic strategy (the 6-deck chart), 200M simulated rounds: 0.2540% +/- 0.0081% (2026-11-23).
    bjHighHouseEdge: 0.0025,

    // THE FLOOR: every table you can sit at and its limits. The same for
    // everyone (hard rule 2): your rank's limit still caps any bet (max: null
    // means "your rank's limit"), but which tables exist, their rules and
    // their minimums never depend on who you are. game: the family the
    // economy sees (quests and promos for 'bj' count at every blackjack table).
    floor: {
      bj:          { game: 'bj', room: 'Main floor', min: 10,  max: null, step: 10 },
      bjlo:        { game: 'bj', room: 'Low limit',  min: 10,  max: 500,  step: 10 },
      bjhi:        { game: 'bj', room: 'High limit', min: 100, max: null, step: 10 },
      fb:          { game: 'fb', room: 'Main floor', min: 10,  max: null, step: 10 },
      rl_american: { game: 'roulette', room: 'Main floor', min: 5 },     // a spin's total
      rl_european: { game: 'roulette', room: 'High limit', min: 25 },
    },

    // Three Card Poker paytables (pays N to 1), played by tcp-core.js.
    // Change any of these and re-run
    //   node enumerate.js && node test-payouts.js 200000
    // and update the edges below (and the expected edges in test-payouts.js).
    tcp: {
      // Pair Plus, the common 1-3-6-30-40 table.
      pairPlus: { pair: 1, flush: 3, straight: 6, trips: 30, straightFlush: 40 },
      // Ante Bonus: paid on the ante whether or not the dealer qualifies or wins.
      anteBonus: { straight: 1, trips: 4, straightFlush: 5 },
      // Six Card Bonus (Wizard of Odds pay table 1): best 5 of your 3 + the dealer's 3.
      // Three of a kind MUST pay: leaving it out swings the edge by ~25 points.
      sixCard: {
        trips: 7, straight: 10, flush: 15, fullHouse: 20,
        quads: 100, straightFlush: 200, royalFlush: 1000,
      },
      minBet: 5,
      betStep: 5,
    },
    // Exact, from enumerate.js (not simulated).
    tcpHouseEdge: { ante: 0.033730, pairPlus: 0.072760, sixCard: 0.085614 },

    // Pai Gow Poker (joker deck), played by paigow-core.js. Change any of these
    // and re-run
    //   node enumerate-paigow.js && node test-paigow.js
    // and update the edges below.
    paigow: {
      minBet: 20,
      anteStep: 20,        // winPays x anteStep must be whole chips
      winPays: [19, 20],   // a won ante pays 19 to 20 (the 5% commission)
      sideMin: 5,
      sideStep: 5,
      // Seven-Card Bonus: pays N to 1 on the best hand in the player's seven cards.
      bonusPays: { fiveAces: 400, royalFlush: 150, straightFlush: 50, quads: 30, fullHouse: 5, flush: 4, straight: 2, trips: 3 },
      // Pai Gow Hedge: pays N to 1 when the seven cards make no pair, straight
      // or flush, by the highest card (the lower, the bigger).
      hedgePays: { 9: 200, 10: 50, J: 20, Q: 10, K: 4, A: 2 },
    },
    // Exact, from enumerate-paigow.js.
    paigowBonusEdge: 0.0726881,
    paigowHedgeEdge: 0.0638416,
    // Ante, both sides playing the house way: 200M simulated rounds,
    // 2.6848% +/- 0.0053% (2026-12-02). Checked by test-paigow.js.
    paigowHouseEdge: 0.0268,

    // Video poker, played by video-poker-core.js. Pays are per coin, N for 1
    // (the pay includes the bet). A bet is 1-5 coins of one size; the royal
    // pays royalMax per coin at max coins. Change any of these and re-run
    //   node enumerate-video-poker.js && node test-video-poker.js
    // and update the edges below.
    videoPoker: {
      coinsMax: 5,
      denoms: [1, 5, 10, 25, 100, 250, 1000],   // coin sizes; your rank's table limit caps coins x size
      xpBase: 5,   // the "table minimum" XP is measured from (a max-coin hand of 1s), like a slot's smallest spin
      machines: {
        jacks: { name: 'Jacks or Better', short: '8/5 Jacks',
          pays: { royal: 250, royalMax: 800, straightFlush: 50, quads: 25, fullHouse: 8, flush: 5,
                  straight: 4, trips: 3, twoPair: 2, jacks: 1 } },
        bonus: { name: 'Bonus Poker', short: '7/5 Bonus',
          pays: { royal: 250, royalMax: 800, straightFlush: 50, quadsAces: 80, quadsLow: 40, quadsHigh: 25,
                  fullHouse: 7, flush: 5, straight: 4, trips: 3, twoPair: 2, jacks: 1 } },
        ddb: { name: 'Double Double Bonus', short: '9/5 Double Double',
          pays: { royal: 250, royalMax: 800, straightFlush: 50, quadsAcesKick: 400, quadsLowKick: 160,
                  quadsAces: 160, quadsLow: 80, quadsHigh: 50, fullHouse: 9, flush: 5,
                  straight: 4, trips: 3, twoPair: 1, jacks: 1 } },
      },
    },
    // Exact, perfect play, from enumerate-video-poker.js: [1-4 coins, max coins].
    // Max-coin returns match the published 97.2984% / 98.0147% / 97.8729%.
    videoPokerEdge: { jacks: [0.0393645, 0.0270157], bonus: [0.0322053, 0.0198531], ddb: [0.0335907, 0.0212706] },

    // Baccarat (punto banco), played by baccarat-core.js. pays: [to win, per] (19:20 = 0.95 to 1).
    // Change any of these and re-run
    //   node enumerate-baccarat.js && node test-baccarat.js
    // and update the edges below.
    baccarat: {
      decks: 8,
      bets: {
        player:     { name: 'Player',      min: 10, step: 5,  pays: [1, 1] },
        banker:     { name: 'Banker',      min: 20, step: 20, pays: [19, 20] },   // 5% commission, whole chips
        tie:        { name: 'Tie',         min: 5,  step: 5,  pays: [8, 1] },
        playerPair: { name: 'Player Pair', min: 5,  step: 5,  pays: [11, 1] },
        bankerPair: { name: 'Banker Pair', min: 5,  step: 5,  pays: [11, 1] },
      },
    },
    // Exact, from enumerate-baccarat.js (every card sequence of the 8-deck shoe).
    baccaratEdge: { player: 0.0123508, banker: 0.0105791, tie: 0.1435963, playerPair: 0.1036145, bankerPair: 0.1036145 },

    // Craps, played by craps-core.js. pays: [to win, per]. Odds pay true odds
    // (no edge): take up to oddsMax x the line bet (3-4-5x), lay up to layMax x.
    // Change any of these and re-run
    //   node enumerate-craps.js && node test-craps.js
    // and update the edges below.
    craps: {
      oddsMax: { 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3 },
      layMax: 6,
      bets: {
        pass:     { name: 'Pass Line',   min: 5, step: 5, pays: [1, 1] },
        dp:       { name: "Don't Pass",  min: 5, step: 5, pays: [1, 1] },
        come:     { name: 'Come',        min: 5, step: 5, pays: [1, 1] },
        dc:       { name: "Don't Come",  min: 5, step: 5, pays: [1, 1] },
        place4:   { name: 'Place 4',     min: 5, step: 5, pays: [9, 5] },
        place5:   { name: 'Place 5',     min: 5, step: 5, pays: [7, 5] },
        place6:   { name: 'Place 6',     min: 6, step: 6, pays: [7, 6] },
        place8:   { name: 'Place 8',     min: 6, step: 6, pays: [7, 6] },
        place9:   { name: 'Place 9',     min: 5, step: 5, pays: [7, 5] },
        place10:  { name: 'Place 10',    min: 5, step: 5, pays: [9, 5] },
        hard4:    { name: 'Hard 4',      min: 1, step: 1, pays: [7, 1] },
        hard6:    { name: 'Hard 6',      min: 1, step: 1, pays: [9, 1] },
        hard8:    { name: 'Hard 8',      min: 1, step: 1, pays: [9, 1] },
        hard10:   { name: 'Hard 10',     min: 1, step: 1, pays: [7, 1] },
        field:    { name: 'Field',       min: 5, step: 1, pays: [1, 1], pays2: [2, 1], pays12: [3, 1] },
        any7:     { name: 'Any Seven',   min: 1, step: 1, pays: [4, 1] },
        anyCraps: { name: 'Any Craps',   min: 1, step: 1, pays: [7, 1] },
        yo:       { name: 'Yo (11)',     min: 1, step: 1, pays: [15, 1] },
        aces:     { name: 'Aces (2)',    min: 1, step: 1, pays: [30, 1] },
        aceDeuce: { name: 'Ace-Deuce (3)', min: 1, step: 1, pays: [15, 1] },
        boxcars:  { name: 'Boxcars (12)', min: 1, step: 1, pays: [30, 1] },
      },
    },
    // Exact, per bet made (a push counts as a bet), from enumerate-craps.js.
    crapsEdge: {
      pass: 0.0141414, dp: 0.0136364, come: 0.0141414, dc: 0.0136364,
      place4: 0.0666667, place5: 0.04, place6: 0.0151515, place8: 0.0151515, place9: 0.04, place10: 0.0666667,
      hard4: 0.1111111, hard6: 0.0909091, hard8: 0.0909091, hard10: 0.1111111,
      field: 0.0277778, any7: 0.1666667, anyCraps: 0.1111111, yo: 0.1111111, aces: 0.1388889, aceDeuce: 0.1111111, boxcars: 0.1388889,
    },

    // Opening balance: offline (a new save) and online (a new server wallet).
    startingChips: 1000,
  };

  if (typeof module === 'object' && module.exports) module.exports = TABLE_RULES;
  else root.TABLE_RULES = TABLE_RULES;
})(typeof globalThis !== 'undefined' ? globalThis : this);
