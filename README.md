# Three Card Poker — verifiable build

A play-chip casino game that reports its own odds, computed from its own code.
The point is that nothing here asks you to trust it: the probability tables are
enumerated by brute force at runtime, and the payout logic is tested against
those tables.

This is the foundation for a multi-game casino. Three Card Poker, Blackjack and
Free Bet Blackjack are playable; slots come last.
Start here because Three Card Poker's entire game space is only 22,100 hands,
which means you can verify it exactly rather than estimate it.

## Files

| File | What it does |
|---|---|
| `index.html` | The game. Self-contained, no build step, no dependencies. Open it. |
| `enumerate.js` | Exact probability enumerator. Node, no dependencies. |
| `test-payouts.js` | Drives the real game code headlessly and verifies the chip math. |
| `blackjack-core.js` | All blackjack logic: totals, shoe, rounds, settlement, basic strategy. Loaded by the game and by Node. |
| `test-blackjack.js` | Hand totals vs exhaustive oracle, stacked-shoe engine scenarios, 200k-round fuzz vs an independent payout oracle. |
| `enumerate-blackjack.js` | Exact dealer outcome tables, cross-checked against Wizard of Odds. Writes `expected-blackjack.json`. |
| `economy.js` | Ranks, wheels, quests, events, shop. Grants chips only; never touches odds. |
| `HOSTING.md` | How to put the site online now, and what has to move server-side for shared accounts later. |
| `test-economy.js` | Wheel fairness, quests/events, ledger reconciliation, and the deal-is-indifferent-to-who-you-are test. |
| `test-blackjack-payouts.js` | Drives the real page code: chip accounting, house edge, live-dealer chi-square. |
| `expected.json` | Written by `enumerate.js`. Your chi-square reference. |
| `paigow-core.js` | Pai Gow Poker: joker deck, hand values, house way, settlement. Loaded by the game, the harnesses and the server. |
| `enumerate-paigow.js` | Every seven-card hand: 52-card textbook counts, then all 154,143,080 joker-deck hands for the exact side-bet edges. |
| `test-paigow.js` | Joker rules, evaluator cross-checks, house way on 1M hands, settlement, simulated ante edge, real page accounting. |
| `video-poker-core.js` | Video poker: hand categories, paytables, deal/draw/settle, and the exact best-hold math. Loaded by the game, the harnesses and the server. |
| `enumerate-video-poker.js` | Perfect-play returns from every one of the 2,598,960 deals and all 32 holds of each; checked against published figures. |
| `baccarat-core.js` | Baccarat (punto banco): the shoe, the drawing rules, settlement. Loaded by the game, the harnesses and the server. |
| `enumerate-baccarat.js` | Every card sequence of the 8-deck shoe through the game's own play() and settle(); checked against published figures. |
| `test-baccarat.js` | Tableau vs an independent chart, stacked shoes, settlement, 2M simulated hands vs exact, real page accounting. |
| `craps-core.js` | Craps: the dice, every bet on the layout, the roll that pays it. Loaded by the game, the harnesses and the server. |
| `enumerate-craps.js` | Every bet solved exactly through the game's own roll() (a Markov chain over table states, all 36 rolls); checked against published edges, odds checked edge-free. |
| `test-craps.js` | roll() vs an independent rule table, layout rules, dice chi-square, millions of simulated rolls vs exact, real page accounting. |
| `test-video-poker.js` | Evaluator vs a plain one on every hand, brute-force holds vs the enumerator, simulated perfect play, real page accounting. |

## Running it

```bash
# The game — just open the file, no server needed
open index.html          # macOS
start index.html         # Windows

# Exact math (~4 seconds)
node enumerate.js

# Verify the game implements that math (~6 minutes)
node test-payouts.js 200000

# Economy (~30 seconds)
node test-economy.js

# Blackjack
node test-blackjack.js           # ~6 seconds
node enumerate-blackjack.js      # <1 second
node test-blackjack-payouts.js   # ~3 minutes
```

## Verified numbers

`enumerate.js` brute-forces all 22,100 three-card hands, all 407,170,400
ante/play matchups, and all 20,358,520 six-card combinations. No sampling.

| Bet | House edge | Cross-check |
|---|---|---|
| Ante (per ante) | 3.3730% | Wizard of Odds: 3.37% |
| Ante (element of risk) | 2.0147% | Wizard of Odds: 2.01% |
| Pair Plus (1-3-6-30-40) | 7.2760% | |
| 6 Card Bonus (pay table 1) | 8.5614% | |

Three-of-a-kind count in the six-card enumeration comes out to 732,160, which
matches the published figure exactly.

`test-payouts.js` then plays 200k hands per scenario through the actual
`deal()` and `resolve()` functions and confirms the realized edge converges on
those numbers, that the bankroll moves by exactly the tracked net (no chip
leaks), and that correct Q-6-4 strategy genuinely beats never folding
(2.02% vs 4.06%).

## Pai Gow Poker: verified numbers

`enumerate-paigow.js` walks every seven-card hand. On a plain deck its counts
match the textbook seven-card table exactly (e.g. 4,324 royal flushes,
37,260 straight flushes, 224,848 quads of 133,784,560); then it walks all
154,143,080 hands of the joker deck.

| Bet | House edge | How |
|---|---|---|
| Ante (5% commission, house way vs house way) | 2.68% | 200M simulated rounds: 2.6848% +/- 0.0053% |
| Seven-Card Bonus | 7.2688% | exact |
| Pai Gow Hedge | 6.3842% | exact |

## Baccarat: verified numbers

`enumerate-baccarat.js` walks every card sequence an 8-deck shoe can deal
(1,659,001 distinct hands by rank) through `baccarat-core.js`'s own `play()`
and `settle()`, and matches the published figures to four decimals: Banker
wins 45.8597%, Player 44.6247%, Tie 9.5156%.

| Bet | Pays | House edge (exact) |
|---|---|---|
| Banker | 19 to 20 | 1.0579% |
| Player | 1 to 1 | 1.2351% |
| Tie | 8 to 1 | 14.3596% |
| Player Pair / Banker Pair | 11 to 1 | 10.3614% |

## Craps: verified numbers

`enumerate-craps.js` puts each bet alone on the table and follows it through
`craps-core.js`'s own `roll()`, over every table state it can reach and all 36
rolls, solving the chain exactly. Every edge matches the published one, and
every odds bet (take and lay, line and come, every point) returns exactly its
stake. Edges are per bet made (a push counts as a bet).

| Bet | Pays | House edge (exact) |
|---|---|---|
| Pass Line / Come | 1 to 1 | 1.4141% |
| Don't Pass / Don't Come | 1 to 1, 12 pushes | 1.3636% |
| Odds (3-4-5x take, 6x lay) | true odds | 0% |
| Place 6 / 8 | 7 to 6 | 1.5152% |
| Place 5 / 9 | 7 to 5 | 4.0000% |
| Place 4 / 10 | 9 to 5 | 6.6667% |
| Field (2 pays double, 12 triple) | 1 to 1 | 2.7778% |
| Hard 6 / 8 | 9 to 1 | 9.0909% |
| Hard 4 / 10 | 7 to 1 | 11.1111% |
| Any Craps, Yo, Ace-Deuce | 7, 15, 15 to 1 | 11.1111% |
| Aces, Boxcars | 30 to 1 | 13.8889% |
| Any Seven | 4 to 1 | 16.6667% |

## Video poker: verified numbers

`enumerate-video-poker.js` takes every one of the 2,598,960 possible deals,
every one of its 32 holds and every possible draw (counted by
inclusion-exclusion over all five-card hands, so it runs in about 25 seconds),
and plays each deal perfectly. As a check it reproduces the published 99.5439%
of full-pay 9/6 Jacks or Better (royal 1 in 40,391), then the machines here:

| Machine | Return at 5 coins | At 1-4 coins | Published (5 coins) |
|---|---|---|---|
| Jacks or Better 8/5 | 97.2984% | 96.0635% | 97.2984% |
| Bonus Poker 7/5 | 98.0147% | 96.7795% | 98.0147% |
| Double Double Bonus 9/5 | 97.8729% | 96.6409% | 97.8729% |

"Perfect play" is the hold with the highest expected return; the page's
Best hold button computes it by brute force (every draw of every hold), and
`test-video-poker.js` checks that against the enumerator's counting method.

## Blackjack: verified numbers

**Blackjack:** 6 decks, dealer stands on soft 17, blackjack pays 3:2, dealer
peeks, double any two cards and after splits, split to 4 hands, split Aces get
one card and can't be resplit, insurance offered, no surrender, 75% penetration.

**Free Bet Blackjack** (Wizard of Odds standard rules): the same, except the
dealer hits soft 17, Aces may be resplit, doubles on hard 9-11 and splits of
every pair except tens are free, and a dealer 22 pushes every live hand.

**Low limit** (10 to 500): 6 decks, dealer hits soft 17, blackjack pays
**6:5**, continuous shuffler (every hand from a full, freshly shuffled shoe),
otherwise as Blackjack, side bets included. A worse game on purpose, the way
low-limit tables on the Strip are; the tile says so.

**High limit** (100 to your rank's limit): 2 decks, dealer stands on soft 17,
3:2, hand-shuffled with the cut card at 65%. No side bets.

Bets are multiples of 10 so 3:2, 6:5 and insurance always pay whole chips.
Each table's minimum and maximum are in `tables.js` (`floor`), the same for
every player; your rank's limit still caps the maximum.

**Side bets** on both tables: Perfect Pairs (perfect 25, colored 12, mixed 6,
Wizard Table A) and 21+3 (suited trips 100, straight flush 40, trips 30,
straight 10, flush 5, Wizard Version 7). A-2-3 and Q-K-A are straights; K-A-2
isn't.

| Check | Result |
|---|---|
| Dealer final-outcome tables (exact enumeration) | 180/180 values match [Wizard of Odds](https://wizardofodds.com/games/blackjack/appendix/2a/) to 6 decimals |
| Live dealer vs exact (crypto shuffle + engine draw loop) | chi-square passes, 1 and 6 decks, S17 and H17 |
| Blackjack house edge, basic strategy | ~0.43% of initial bet (150M simulated rounds over five runs); published 0.44% |
| H17 instead of S17 | costs ~0.2pp (published ~0.22pp) |
| Low-limit house edge (6:5, H17, shuffler), basic strategy | 1.96% (200M rounds, ± 0.008%) |
| 6:5 instead of 3:2 on the same table | costs ~1.36pp (natural frequency x 0.3 units), checked every harness run |
| High-limit house edge (2 decks, S17, 65% cut card), basic strategy | 0.25% (200M rounds, ± 0.008%), with the 6-deck chart |
| Continuous shuffler deal | each card drawn uniformly from the cards not yet dealt (chi-square, 1st and 5th card) |
| Free Bet house edge, Free Bet strategy | ~1.04% (120M rounds over two runs); [Wizard of Odds](https://wizardofodds.com/games/free-bet-blackjack/): 1.04% |
| Free Bet, no resplitting Aces | +0.074pp (80M rounds); Wizard of Odds: +0.08pp |
| Free Bet played with the classic chart | ~2.2pp worse, so the Free Bet chart earns its keep |
| Side-bet combination counts (exact enumeration) | identical to Wizard of Odds' published counts: Perfect Pairs (8 decks), 21+3 (6 and 8 decks) |
| Side-bet house edges | match Wizard of Odds for 4 Perfect Pairs and 5 21+3 paytables across 1-8 decks; this game: Perfect Pairs 6.1093%, 21+3 4.6210% (6 decks) |
| Side bets dealt in play | category chi-square and realized return match the exact enumeration over 1M rounds per table |
| Chip accounting through the real page code | exact on every table, under basic strategy and random play with insurance and both side bets |

Wizard's 21+3 page labels two figures "7 decks: 6.29%" (Version 5) and "Six
decks: 3.70%" (Version 7). Wizard's own combination tables, which match ours
exactly, give those values at 8 decks, so the enumerator checks them as 8-deck
figures; see the comment in `enumerate-blackjack.js`.

The house edge is simulated, not enumerated: exact blackjack EV with splits is
a much larger computation than Three Card Poker's 22,100 hands. The dealer
tables everything rests on are exact.

## Admin console

<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>A</kbd>, passphrase in `RULES.adminPass`
(currently `felt` — change it).

- Set or add chips
- Enumerate all 22,100 hands in-page
- Chi-square your session against the exact distribution
- Monte Carlo 200k deals through the live shuffler
- Export the full hand log as CSV
- Reveal dealer hole cards

**This is obscurity, not security.** Anyone with devtools can call these
functions or edit `localStorage` directly. That's fine among friends. If chips
ever need to be tamper-proof, dealing has to move server-side.

## RNG

Fisher-Yates over `crypto.getRandomValues`, rejection-sampled to avoid modulo
bias. `Math.random` would almost certainly be fine, but when you're down nine
hands in a row you want to be able to rule it out instead of arguing about it.

## Economy

The rules are in `economy.js`. **None of it can change a game's odds.** The
economy only grants chips (or takes them for cosmetics), and the deal is
provably identical for every player: `test-economy.js` gives a broke level-1
player and a rich Diamond during an event the same seed and decisions, and
requires identical cards and results.

- **Ranks.** XP comes from playing: 10-20 per round, barely more for big bets,
  plus 100 per quest. Rank tracks time at the table, not bankroll, so a friend
  on 50 chips ranks up as fast as one on 50,000. Tiers (Bronze, Silver, Gold,
  Platinum, Diamond) raise your table limit (500 up to 250,000 per bet) and
  multiply wheel prizes, quest rewards and the vault cap (x1 up to x2.5,
  deliberately flat). Diamond takes about 66,000 XP, or 4,000+ rounds.
- **Bonus Wheel** every 6 hours (expected 80 chips at x1). **Rescue Wheel**
  whenever you have under 10 chips including your vault, as often as you need
  it, the same for everyone (expected 47.5, minimum 25: enough to keep
  playing, not enough to feel rich). Slices are drawn to scale, so the wheel
  you see is the real distribution, and both wheels are chi-square tested.
- **Vault: the reward for saving.** Chips in the vault can't be bet and earn
  1% a day, capped at 50 a day (x rank). Interest is paid on the lowest
  balance held all day, so parking chips overnight earns nothing.
- **Daily quests**, three a day, chosen by date and rank, so friends at a rank
  share them. 100 chips each (x rank) plus 100 XP.
- **Weekly events**, the same calendar for everyone: Quest Rush (Mon, quest
  chips x2), Double XP (Wed), Blackjack Bonanza (Fri 6pm-midnight, naturals pay
  a +20% promo, max 1,000: blackjack goes from -0.43% to about +0.52% while it
  runs, Free Bet to about -0.09%), Lucky Wheel (Sat, wheel twice as often at
  x2), Big Hand Sunday (Pair Plus trips/straight flush pay a +3x promo, max
  2,500: Pair Plus from -7.28% to about -5.92%). Promos are separate chips on
  top of the game result.
  The Rewards tab shows each one's exact effect on the affected bet.
- **Shop: cosmetics only** (felts, card backs, titles), 2,500 to 10,000,000.
  The chip sink: chips buy status, never odds.
- **Ledger.** Every chip has a source. The Rewards tab reconciles your balance
  to the chip: opening + game results + wheels + quests + promos + vault
  interest - shop.

**Sizing: deliberately tight.** An active Bronze player can pull in roughly
450-650 chips a day from the economy (2-4 wheel spins at an expected 80, three
quests at 100, up to 50 vault interest). Against 1,000 starting chips and shop
prices from 2,500 up, that makes a cosmetic something you save for, and a big
win at the tables actually matters. If it ever needs more generosity, add it
through saving (the vault), not handouts. Never through odds.

## Roadmap

- [x] Deck, shuffle, hand evaluation
- [x] Three Card Poker: Ante/Play, Pair Plus, 6 Card Bonus
- [x] Exact enumerator + payout test harness
- [x] Chip persistence, timed bonus, broke floor
- [x] Blackjack: engine, exact dealer tables, payout harness
- [x] Free Bet Blackjack: three rule keys on the same engine, own strategy chart
- [x] 21+3 and Perfect Pairs: exact enumeration, cross-checked combination counts
- [x] Economy: ranks, table limits, wheels, quests, events, cosmetics shop, ledger
- [x] Table feel: cards are dealt and turned over in sequence, and the result
      shows once they land; real chip stacks in a tray and on every bet, moving
      out at the deal and back (or to the dealer) at settlement. All display
      only: drawn from numbers the game already settled.
- [x] Home tab, notifications (bell + toasts), quests claimed by hand
- [x] Supabase: auth, server wallets + ledger, every game dealt on the server
- [x] Leaderboard (Players tab): net worth, this week's winnings, level,
      biggest win, all-time gains and losses, jackpots, all computed
      server-side from the ledger
- [x] Free Bet with the Pot of Gold side bet (house edge measured: 6.81%)
- [x] Roulette: American and European wheels, every bet on a real layout,
      exact odds, online and offline
- [x] Weekly tournaments: the same stack, limit and number of rounds for
      everyone, any game; real-chip prizes and trophies (online)
- [x] Daily challenge quest: one extra, much harder quest a day at 5x the reward
- [x] Profiles visible to friends: name, avatar, avatar frames (new shop
      cosmetic), title, felt and card back, on player cards. Cosmetic only.
- [x] Slots: six machines (classic 3-reel, 10-line low volatility, 20-line, 243-ways,
      5x4 1,024-ways with an expanding wild and climbing free spins, and a high-volatility
      6-reel 4,096-ways machine with expanding wilds and climbing free spins) with exact
      PAR sheets by complete enumeration (`enumerate-slots.js`), published
      reel strips, free spins, online and offline.
- [x] Linked progressive jackpots (Mini/Minor must-hit-by with published
      SHA-256 commitments, Major/Grand mystery), big-hit popups, sound.

### More slot machines (done)

Two new machines, original themes: **Midnight Diner** (5 reels, 10 lines, low
volatility: neon OPEN-sign wilds, coffee-cup free spins at x2; 93.92% RTP) and
**Starfall Observatory** (5x4, 1,024 ways: an expanding comet wild, star-chart
free spins that climb from x1 to x10; 94.42% RTP). Every machine now shows a
volatility rating (low / medium / high, from its exact standard deviation), and
both have banks on the map. Exact PAR sheets by complete enumeration, as before.

### Craps (done)

A full layout: Pass and Don't Pass, Come and Don't Come, odds (3-4-5x take,
6x lay), place bets, the field, hardways and the one-roll props. Chips stay on
the layout between rolls; winning bets go back up for the next roll and
anything that may come down can be taken down. Its own Craps pit on the map
(the slot floor now runs the whole right side, with room for more machines).
Online and offline; 30-minute star events.

### Baccarat (done)

Punto banco, 8-deck shoe reshuffled every hand, Player / Banker / Tie and
both pair bets, a bead-plate scoreboard. In the high limit salon on the map.
Online and offline; star events too.

### Video poker (done)

Three machines (8/5 Jacks or Better, 7/5 Bonus Poker, 9/5 Double Double Bonus),
1-5 coins, exact perfect-play returns, a Best hold hint, and a session panel
that grades every hold against perfect play. A bank on the slot floor of
the map. Online and offline; star events too.

### Star tournaments (done)

Short events, back to back on the casino clock, for every game and stake
level; you're entered by playing online. Stars scale with the win; when an
event ends a house-funded pot (1% of what was wagered in it) is split by
stars and paid automatically. Needs the migration
`supabase/migrations/20261202000001_stars.sql` (paste into the SQL Editor).

### Floor realism (next)

Making it feel like a real Strip casino floor. Done one at a time, in this
order (smallest and most self-contained first). None of it may touch a deal:
anything that changes a rule goes through `tables.js` and that game's scripts,
and anything else is presentation only.

- [x] **One chip palette, Vegas colors.** Every game, roulette included,
      draws chips from the same `CHIP_DENOMS` (white 1, red 5, green 25,
      black 100, purple 500, gold 1K). The tray is a real rack now: payouts
      land in the chips they were paid in, bets make change from bigger
      chips, and **Color up** trades it all for the fewest chips. Display
      only: the rack always adds up to the balance and nothing else reads it.
- [x] **Shuffle realism.** The shoe is drawn: discards fill toward a red cut
      card (`penetration: 0.75`), the cut card coming out is announced, and
      the next deal riffles (sound + animation), offline and online. The
      engine has a `csm` rule key (continuous shuffler: a full, freshly
      shuffled shoe every round). No table uses it yet; the CSM table comes
      with the next item, with its own measured edge.
- [x] **Tables with different limits and rules.** Several tables per game on
      the floor, each with its own minimum, maximum and rules, the way a real
      pit runs a low-limit 6:5 table next to a high-limit 3:2 one (and a
      single-zero roulette table at a higher minimum). Each is a rule set in
      `tables.js` with its own measured edge shown at the table. Your rank's
      limit still caps the bet; which tables exist and their rules are the
      same for everyone.
- [x] **Casino floor lobby and ambient sound.** Home is now a drawn map of
      the casino floor: the blackjack pit, the main floor (American roulette,
      Three Card Poker), a high limit salon (double-deck blackjack, European
      roulette), a bank of cabinets per slot machine, the cashier cage
      (Rewards) and the tournament room. Point at a spot (or tap it once) to see
      its stakes, rules and house edge, all read from the same rules and
      exact/measured figures the games use; click (or tap again) to sit down.
      Spots flag a hand in play or pending free spins. Phones get a taller
      layout. The game tabs stay as shortcuts. Quiet ambient sound per area:
      synthesized background chatter, distant chips and cards in the pit,
      chimes on the slot floor; off with the sound toggle, paused while the
      tab is hidden, started only after the first click.
- [ ] **Shared tables online.** Friends sit at the same blackjack shoe (and
      roulette wheel): one server-side shoe, several seats, each player's own
      hand and wallet, everyone sees the cards as they're dealt. Needs a
      table/seat schema (migration), turn order and timeouts, and a way for
      the page to hear about other players' actions (Supabase Realtime or
      polling over `fetch()`). Biggest item; same engine, same rules, and the
      deal is still indifferent to who is sitting there.

## Extending it

Every paytable and table rule is in `tables.js`. Change one, re-run the
game's scripts, and you'll see the new house edge before you ever deal a hand.

Three Card Poker's logic (`eval3()`, the six-card bonus evaluator, the deal
and settlement) lives only in `tcp-core.js`, and the page, `enumerate.js`,
the harness and the online server all load that one file. So the enumerator
verifies the code that actually deals, not a copy of it. Never copy it back
into `index.html`.
