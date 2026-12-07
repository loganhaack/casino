# CLAUDE.md

Context for Claude Code working in this repo.

## What this is

A play-chip casino game (no real money, ever) built so that its odds are
verifiable rather than trusted. Three Card Poker, Blackjack (with 21+3 and
Perfect Pairs side bets), Free Bet Blackjack (with Pot of Gold), Pai Gow Poker,
video poker (three machines), baccarat, craps, roulette, six slot machines, the
economy (`economy.js`) and Supabase accounts with server-side play are done.

The origin of the project: social casino apps are unregulated and have every
incentive to tune their RNG toward chip sales. The response is a game that
computes its own probability tables by brute force and tests its payout logic
against them. That property is the point of the project, not a nice-to-have.

## Commands

```bash
node enumerate.js              # exact TCP tables from tcp-core.js + tables.js, ~5s; fails if the displayed edges disagree
node test-payouts.js 200000    # drives the real game code, verifies chip math, ~6min
node test-blackjack.js         # blackjack totals + engine scenarios + fuzz, ~6s
node enumerate-blackjack.js    # exact dealer tables vs Wizard of Odds, <1s, writes expected-blackjack.json
node test-blackjack-payouts.js # real page code: chip accounting, house edge, dealer chi-square, ~3min
node test-economy.js           # wheels, quests, events, ledger, "deal is indifferent to who you are", ~30s
node enumerate-slots.js        # exact slot PAR sheets, every reel-stop combination (3.35 billion, multi-threaded), ~2min; fails if SLOTS.PAR drifts
node test-slots.js             # real page code: slot chip accounting, RTP within 4 SE, free spins + reload, ~3min
node test-roulette.js          # layout + exact odds, settle vs brute force, uniform pockets, page accounting, ~3min
node enumerate-paigow.js       # every 7-card hand (52-card textbook check, then 154M joker-deck hands), side-bet edges exact, ~10s
node test-paigow.js [rounds]   # joker rules, evaluator cross-checks, house way, settle, simulated ante edge, page accounting, ~2min
node enumerate-video-poker.js  # perfect-play return of every machine, all 2,598,960 deals x 32 holds, ~25s; fails if videoPokerEdge drifts
node enumerate-baccarat.js     # every card sequence of the 8-deck shoe through play()/settle(), published figures, ~4s; fails if baccaratEdge drifts
node test-baccarat.js [n]      # tableau vs an independent chart, settle, 2M simulated hands vs exact, page accounting, ~1.5min
node enumerate-craps.js        # every bet solved exactly through roll() (Markov chain, all 36 rolls), odds edge-free, ~1s; fails if crapsEdge drifts
node test-craps.js [rolls]     # roll() vs an independent rule table, layout rules, dice chi-square, 4M rolls/strategy vs exact, page accounting, ~4min
node test-video-poker.js [n]   # evaluator vs plain one, brute-force holds vs enumerator, simulated perfect play, page accounting, ~2.5min
node sync-shared.js            # copy blackjack-core/tcp-core/slots-core/jackpot/roulette-core/paigow-core/video-poker-core/baccarat-core/craps-core/tables/economy into supabase/functions/_shared/
node sync-shared.js --check    # fails if the server's copies drift from the root files
node test-server.js            # online table server vs in-memory commit_turn: ledger, no leaks, same game, ~30s
node test-online-page.js       # real page code playing online against the real server logic, ~10s
open index.html                # the game; no build step, no server, no deps
```

Run a game's scripts after any change to its logic or paytables (all three
blackjack scripts for blackjack). They are fast
enough that there is no excuse to skip them.

## Critical invariant

The enumerators must validate the exact code that deals the game. Each game's
logic lives in ONE classic-script file that the page (`<script src>`), the
enumerator, the harnesses and the server all load: `tcp-core.js` (`eval3()`,
`categorize6()`, deal, `settle()`), `blackjack-core.js` and `slots-core.js`
(reel strips, paytables, spin, pay) and `roulette-core.js` (every legal bet,
spin, settle). Table-game paytables live in `tables.js`. **Never copy any of it into `index.html` or `enumerate.js`.** A
copy that drifts means the enumerator is validating a different game than the
one being played, and the whole verification story is theater. (`eval3()`
used to be duplicated in both files and kept in sync by hand; it no longer is.)

## Hard rules

1. **No change to a paytable or game rule ships without re-running that
   game's scripts (see Commands).** Paste the new house edge in the commit message.
2. **Never tune odds based on player behavior, spend, or session history.** The
   entire premise of this project is that the deal is indifferent to who you
   are. Any "dynamic difficulty," comeback mechanic, or loss-streak
   compensation is a bug, not a feature, even if requested in the moment.

   How this applies to the economy (`economy.js`): economy GRANTS may depend
   on rank or on being broke (the Rescue Wheel is a rescue by definition),
   and events may add promo chips on top of a result. What may never vary by
   player is anything that decides a game: the shuffle, the cards, the rules,
   the paytables. The wheels' own odds are fixed and the same for everyone.
   `test-economy.js` enforces this: a broke Lv1 player and a rich Diamond
   during an event, same seed, same decisions, must get identical results.
3. **No real currency, no purchasable chips, no payment integration.** Chips
   are free and always will be. This is not a gambling product and must not
   grow into one. If paying for servers ever needs revenue, the ONLY allowed
   source is cosmetics: never chips, odds, boosts, extra spins, or anything
   that affects play. Even that is not to be built until the owner explicitly
   decides to. Don't add payment code, stubs, or "coming soon" hooks.
4. **Keep `index.html` dependency-free and openable from the filesystem.** No
   bundler, no npm install, no CDN scripts. If that ever has to change, it's a
   deliberate decision, not a side effect of adding a library.

## Architecture notes

- **Straight beats flush** in Three Card Poker. Easy to get wrong.
- State persists to `localStorage` under `tcp.save.v1`. Bump the version string
  on any breaking shape change.

## Known gotchas

- The 6 Card Bonus paytable must include three of a kind at 7:1. Omitting it
  swings the house edge by ~25 percentage points. This bug has already been
  caught once by the enumerator.
- `test-payouts.js` checks that bankroll delta equals tracked net exactly. If
  that line ever says MISMATCH, chips are being created or destroyed somewhere
  in `resolve()`. Fix it before anything else.
- The admin console is obscurity, not security. Don't describe it as secure in
  comments or UI copy.

## Blackjack core

`blackjack-core.js` is the single source of truth for all blackjack logic:
hand totals, rules validation, shoe, round state machine, settlement, and basic
strategy. It is a classic script (not an ES module), so `index.html` loads it
with `<script src>` from `file://`, and Node `require`s it. **Do not copy its
logic into `index.html`.** That would recreate the `eval3()` drift problem,
which this file exists to avoid. The blackjack section of `index.html` only
moves chips and renders.

- **Chip flow.** `round.wagered` grows as the player bets, doubles, splits,
  and insures; the page deducts each increase from `S.chips` immediately.
  `round.returned` is paid once, from `settle()`, the only place payouts are
  computed. `test-blackjack-payouts.js` checks bankroll delta equals tracked
  net through the real page code. MISMATCH there means stop and fix it.
- **Rules** live in `tables.js` (`TABLE_RULES.blackjack`, `.freeBet`, and
  their house edges), the one copy shared by the page (`RULES.blackjack` etc.
  just point at it), the Node harnesses, and the Stage 2 server. Edit them
  there, never in `index.html`. Keys = `DEFAULT_RULES` in the core. `makeRules()` rejects any rule set that could
  ever owe a fractional chip. Both tables run on the same engine and the same
  page controller (`BJ_TABLES`, state in `S.bj` / `S.fb`). Variants are rule
  keys, never forks.
- **Free Bet** is three keys: `push22`, `freeDoubles`, `freeSplits`. Each hand
  carries `bet` (own chips, counted in `round.wagered`) and `free` (house
  chips, never counted). Win pays `bet + (bet + free)`; push returns `bet`;
  loss returns 0. Basic strategy has a separate Free Bet chart with
  real-hand and free-hand variants (a push is as bad as a loss on a free hand).
- **Displayed house edges** (`bjHouseEdge`, `fbHouseEdge` in `tables.js`) are checked by the payout
  harness, which fails if the page shows a number the simulation disagrees
  with. Change a rule, re-measure, update the number.
- `isNatural(cards, fromSplit)` and `dealerShouldHit(cards, rules)` throw if the
  split flag / `rules.hitSoft17` is missing. That is deliberate. Don't add defaults.
- **Pot of Gold** (`potOfGold`, Free Bet only, the owner's casino's rules;
  Free Bet has no other side bets): a coin per FREE double or FREE split, paid
  on coins at settle(). It depends on play, so it is NOT enumerable
  (`BJ.DEALT_SIDE_BETS` lists the ones that are); its edge is measured with
  basic strategy (`fbPotOfGoldEdge`, 6.81% over 40M rounds) and checked by
  test-blackjack-payouts.js section E.
- **Side bets** (`perfectPairs`, `twentyOnePlus3` paytables in the table's
  rules) are decided in `startRound()` from the first cards and paid in
  `settle()` with everything else. Their odds are enumerated exactly
  (`sideBetCounts()`), in-page and by `enumerate-blackjack.js`, which checks
  the counts against Wizard of Odds combination tables exactly. Stats keep
  `mainNet` separate so side bets don't distort the main game's return.
- In-progress rounds and shoes persist in `S.bj` / `S.bjlo` / `S.bjhi` / `S.fb`
  so a reload can't destroy a wager. That also means upcoming cards of a
  hand-shuffled shoe are readable in `localStorage`: the same
  obscurity-not-security caveat as the admin console. (A CSM shoe's next card
  isn't decided until it's drawn.)
- `csm: true` (continuous shuffler) deals every round from a fresh full
  shoe; `penetration` is then unused. The CSM shoe is lazy: `drawCard()`
  picks each card uniformly from those not yet dealt (Fisher-Yates one step
  at a time), so it costs ~6 draws a round, not 312. Every draw MUST go
  through `drawCard()`; never read `shoe.cards[pos]` directly.
- **The floor** (`TABLE_RULES.floor` in `tables.js`): every table's `min`,
  `max` (null = the player's rank limit) and `step`, plus `game`, the family
  the economy sees (`bj`, `bjlo`, `bjhi` all report `game: 'bj'` to
  `ECON.bjFacts`, so quests and promos count them all). Blackjack tables:
  `bj` main floor, `bjlo` low limit (6:5, H17, CSM, 10-500), `bjhi` high
  limit (2 decks, S17, min 100, no side bets), `fb`. Roulette minimums per
  wheel (`rl_american` 5, `rl_european` 25), passed to
  `ROULETTE.betError/facts`. Page: `FLOOR`, `tableMax(id)`, `BJ_IDS`;
  server: `tableLimit(a, t)`. Limits are the same for everyone (hard rule 2).
  A new blackjack table: rules + measured edge in `tables.js`, a floor entry,
  then `BJ_TABLES` / `BJ_IDS` (page) and `TABLES` (logic.js); the harnesses
  iterate over every table.
- Not supported (absent on purpose, not half-built): surrender, no-peek/ENHC.

## Economy

`economy.js` (classic script, `ECON`) holds every economy rule: ranks/XP,
tiers (table limit + reward multiplier), the bet ladder, both wheels, the
weekly event calendar, daily quests, and the cosmetics shop.

- **Account actions** (ACCOUNT ACTIONS in `economy.js`): every change the
  economy makes (`grant`, `afterRound`, `claimQuest`, `ensureQuests`,
  `accrueVault`, `spin`, `moveVault`, `buy`, `equip`) is a plain function on
  an account `{ chips, econ, rows }`. The page runs them offline on
  `PLAYER` (an adapter over `S.chips` / `S.econ`); the server runs the SAME
  functions online on the wallet (with `rows` collecting ledger rows). They
  return events; the page's `econAnnounce()` turns events into messages and
  notifications. Don't add economy logic to the page or to `logic.js`: add it
  here, so online and offline can't drift.
- **Ledger.** Every chip that moves outside a game goes through `econGrant()`
  (`ECON.grant`) into `S.econ.ledger`. `econReconcile()` checks
  `chips = opening + game nets + ledger - chips in play` exactly; the Rewards
  tab shows it, and `test-economy.js` asserts it after every step of a long
  simulated session with reloads mid-hand. Never write `S.chips +=` anywhere
  else. The only other writers are game settlement and placing bets.
- **Hooks are read-only.** `econAfterRound(facts)` runs after a game has
  settled and receives facts about the result. It must never be called
  before settlement or be given anything that can change it.
- **Casino clock.** Every calendar rule (events, quest day, shop week, vault
  day) runs on ONE fixed timezone, US Eastern (`ECON.CLOCK_ZONE`), via
  `ECON.wall()` / `ECON.atWall()`. Never read local Date getters
  (getDay/getHours/getDate...) for an economy rule: the page, the server (UTC)
  and every device must agree, and a player must not be able to move into an
  event by changing their clock. `test-economy.js` runs the calendar under
  several TZ settings and requires identical answers.
- **Events** follow the casino clock, so every friend shares them. Promo events pay separate `promo` ledger chips; the Rewards tab
  shows each promo's exact effect on the affected bet's return.
- **Quests** are seeded by date + tier (`dailyQuests`), deterministic, so
  friends at a rank share them. The seeded PRNG there is for quest selection
  only. Anything with stakes uses crypto.
- **Quest claiming.** Completing a quest fixes its `reward` (so a Quest Rush
  completion stays doubled) but pays nothing; `econClaimQuest(i, day)` pays it
  once through `econGrant('quests')`. Unclaimed rewards are paid at day
  rollover in `econEnsureQuests`, never lost. Old saves' done quests load as
  `claimed: true` (they were paid under the old rule).
- **Notifications** (`S.econ.notes`, bell + toasts) and the **Home** tab are
  UI only. They announce what the economy did or offers; nothing reads them to
  decide a game or a grant. Claim buttons call `econClaimQuest`, which
  re-checks everything itself. De-dupe keys live in `S.econ.seen`.
- **Wheels** draw slices at angles proportional to their weights. Keep it
  that way: the picture is the odds.
- **Game harnesses** (`test-payouts.js`, `test-blackjack-payouts.js`) check
  `bankroll change - ledger change = game net`, because quests and promos can
  legitimately pay out during a run.
- **Vault** (`ECON.VAULT`): saved chips can't be bet and earn 1%/day, capped
  at 50 x tier mult per day, paid only on the lowest balance held all day (no
  deposit-at-midnight trick). Interest is a `ledger.interest` grant credited
  INTO the vault, so the identity is `chips + vault = ...`. Vault chips count
  toward the Rescue Wheel's "broke" test.
- **Tuning direction** (owner's call): the economy should feel fairly hard.
  If it needs more generosity, add it through saving (vault), not handouts.
  Owner's update (2026-11-18): growing past the opening 1,000 felt too hard
  against the house edge, so they asked for two more earned sources: the
  daily challenge quest and weekly tournament prizes. Both are earned
  (a hard target; a finish in a tournament), never handed out for losing.
- **Daily challenge** (`ECON.CHALLENGES`): a fourth quest each day, much
  harder, paying `CHALLENGE_MULT` (5x) chips and `CHALLENGE_XP_MULT` (3x) XP.
  Own seed (`dailyChallenge`), so the normal three didn't change. Price any
  quest with `questReward(tier, date, q)`: without `q` a challenge is
  priced as a normal quest. Lists dealt before it existed get today's
  challenge appended by `ensureQuests`.
- A Three Card Poker hand awaiting play/fold is persisted in `S.tcpRound`
  (previously a reload there destroyed the stake).

## Accounts (Supabase, Stage 2)

- Project `kavaswxswtkvguzdljyi`. The page holds the **publishable** key
  (public by design). Never put a secret / service_role key in the page, the
  repo, or a chat; it bypasses RLS.
- The page talks to Supabase with plain `fetch()` (ACCOUNTS section), no
  library, to keep hard rule 4. Magic-link sign-in; the session lives in
  `localStorage` under `casino.auth.v1`.
- Schema is in `supabase/migrations/`, applied by pasting into the dashboard
  SQL Editor. Every table gets RLS on, `revoke all` from `anon`/`authenticated`,
  then explicit column grants and policies. Verify from outside with the
  publishable key that anonymous reads/writes get `42501`.
- Edge Functions load `supabase/functions/_shared/` copies of
  `blackjack-core.js`, `tcp-core.js`, `slots-core.js`, `jackpot.js`, `roulette-core.js`, `paigow-core.js`, `video-poker-core.js`, `baccarat-core.js`, `craps-core.js`, `tables.js` and `economy.js`. Those are byte-identical
  copies made by `sync-shared.js`; never edit them. Edit the root file, re-sync,
  and run `--check` before any deploy (the eval3() drift rule, server edition).
- **Online server** is the `play` Edge Function. `logic.js` is all of its
  logic (plain JS, runs the shared files, tested by `test-server.js`);
  `index.ts` only verifies the sign-in and talks to Postgres. The player is
  sent their round with the hole card hidden until it's over, and never the
  shoe. Each table has a `seq`; requests carry the seq they clicked on, so a
  double click can't bet twice. Deploy:
  `npx supabase functions deploy play --project-ref kavaswxswtkvguzdljyi --use-api --no-verify-jwt`
  (the function checks the token itself). Run `test-server.js` first.
- **Page online mode** (ONLINE PLAY section of `index.html`): signed in,
  `TS()`, `bankroll()` and `ACCT()` / `E()` point at `ON` (the server's
  views and wallet) instead of `S`, so the same renderers draw both modes.
  Online, the page never moves a chip or runs an economy action itself:
  game clicks go through `onSend`, economy clicks (claim, spin, vault, buy,
  equip) through `onEcon`; the server runs the action and returns the new
  wallet plus events, which the page announces. `bjSettle()` and
  `tcpSettled()` only record display stats online. Don't write `S.chips` /
  `S.econ` in an online path. Three Card Poker clicks go through
  `onTcpSend`; `TCPS()` is its bets/stats/history for the current mode, and
  the dealer's three cards are null in the page until the hand is over. An
  Online/Offline button under the chips switches. Display stats/bets persist
  under `casino.online.v1`.
- Online: every game (Blackjack, Free Bet, Three Card Poker, Pai Gow, video poker, baccarat, craps, slots, roulette), weekly tournaments, XP (incl.
  Double XP), quests + claiming, event promos, both wheels, vault + interest,
  shop + equip. Every server request first catches the day up
  (`ensureQuests`, `accrueVault`).
- Balances, the ledger and dealing moved server-side together: a balance
  column the browser can write is a balance anyone can edit.

## Slots

`slots-core.js` (classic script, `SLOTS`) holds every machine as data (reel
strips, paytables, lines, feature) plus the spin (`play()`) and the pay
(`payOf()` / `wins()`). `slots-art.js` is presentation only: inline-SVG
symbols drawn via one hidden sprite, plus one themed scene per machine
(`SLOT_ART.scene(id)`, no filters) behind the arched marquee and on its
lobby tile. The cabinet (`.sl-stage`: wall glow, floor shadow, arched marquee of fixed
shape 400:118 so the art crops the same everywhere, glass sheen, button
panel, coin tray) is CSS only. Keep scene detail at the edges, clear of
the title (the owner found art under the words looked off). A new machine needs a
scene, or its topper is just its `--marq` gradient.

- **A spin is one stop per reel, uniform over that reel's virtual stops**
  (classic reels carry per-stop weights: the real "virtual reel"). Nothing
  else decides it: no near-miss logic, no "due" wins, nothing about the
  player. The anticipation slow-down in the page is drawn from the
  already-decided result; it never changes one.
- **`SLOTS.PAR`** (RTP, hit frequency, feature chance, base-game SD) is what
  the page shows. `enumerate-slots.js` walks every stop combination through
  `payOf()` and fails if PAR disagrees. Change a strip, pay or feature: run it,
  copy its `suggestedPar` into PAR, run `test-slots.js`. Target RTP band is
  roughly 92-96%, like real casinos; current: Gilded Sevens 93.04%, Sunken
  Galleon 94.96%, Lantern Festival 94.65%, Obsidian Forge 94.47%, Midnight
  Diner 93.92%, Starfall Observatory 94.42%.
- **Volatility** shown on every machine is `slotVolatility()` in the page:
  from `PAR.sd` (< 2.5 low, < 8 medium, else high), same cutoffs for all.
- Owner's queue item "more slots" (2026-12-03): **Midnight Diner** (5x3, 10
  lines, low volatility, free spins x2) and **Starfall Observatory** (5x4 =
  1,024 ways, the first 5x4: `checkMachine` allows ways shapes 5x3, 5x4,
  6x4; the page adds `sl-k-r4` for 4-row reels; expanding comet wild on
  reels 2-4, climbing free spins x1 to x10). Strips were generated once by a
  seeded shuffle and are now literal data, like the others.
- **Obsidian Forge** (the owner asked for a high-volatility machine, an
  extra reel or two): 6x4 ways (4,096), stacked symbols, an EXPANDING wild
  (`expanding: true`: a hammer anywhere on its reel makes every row of that
  reel wild; a scatter there still counts) and a CLIMBING free-spin
  multiplier (`free.climb` / `maxMult`; starts at `free.mult`; a spin pays
  at the mult it started with, then +climb if it won). Free spins by
  scatter count (`free.awards`). Base SD 13.3 vs 1.5-4.3 for the others.
  A climbing feature can't use the fixed-mult formula: the enumerator
  computes it exactly from the walked joint distribution of (won?, spins
  awarded) over states (spins left, mult); that requires every
  spin-awarding window to also pay (scatter pays), or the climb is
  unbounded; it checks this. `test-slots.js`'s simulated RTP is the
  independent check on that calculation.
- The enumerator splits machines over 300M combinations across worker
  threads by reel 1's stop; every combination is still walked once.
- `payOf()` must stay allocation-free (the enumerator calls it ~3.35 billion times);
  `wins()` must always sum to it (`test-slots.js` checks).
- Free-spin state lives with the machine (`S.slots.m[id].free` offline, the
  `slot_<id>` table state online) so a reload can't lose a feature, and you
  can't switch machines mid-feature. Free spins don't award XP (nothing wagered).
- Table limit applies to the total cost of a spin. Every pay is a whole number
  of chips by construction (`checkMachine()` rejects anything else).
- Machines are original designs in real genres (stepper, 20-line, 243-ways, 4,096-ways).
  Don't rename them after, or restyle them as, real branded games.

## Linked jackpots (online only)

`jackpot.js` (classic script, `JACKPOT`) holds the rules; the server runs
them, the page only shows meters. One pool, shared by every machine and
every online player (`jackpot_pool`, one row; `jackpot_hits`; migration
`20261116000001_jackpots.sql`). Until that migration is applied, the
function runs slots without jackpots (`store.pool()` returns null).

- Every paid spin contributes 1.00% of its bet in total (`rate` per tier, in
  1/10,000ths). Free spins contribute nothing and can't win one.
- Mini/Minor are must-hit-by: the drop point is drawn uniformly between the
  meter and the cap at each reset, kept server-side only, and committed by
  SHA-256 (published) then revealed on the hit. Never send `hp`/`salt` of
  a live tier to a player. Major/Grand hit with chance cost / oddsPerChip.
- Meters are integer units (1 chip = 10,000). Audit identity per tier:
  `meter = seeded + contributed - paid` (`JACKPOT.auditError`).
- Jackpot RNG is a separate stream from the reels, so a spin's stops never
  depend on the pool. Jackpot wins are `payout` ledger rows, ref `jp:<tier>:<n>`.
- Pool writes go through `commit_spin()` (pool under its own version, then
  `commit_turn()` unchanged, one transaction); a racing spin gets 40001 and
  the turn retries. Recent hits go to players by display name only, with
  `mine` set for their own; never a user id.
- Owner's decision (2026-11-16): jackpots are a pay that grows over time for
  everyone, which hard rule 2 allows; odds never vary by player.

## Sound and celebrations

`sound.js` (`SFX`) synthesizes every sound with Web Audio; quiet, toggle in
the header, preference in `casino.sound.v1`. The page calls `sfx(name, ms)`,
which is a no-op without audio (Node harnesses). `bigHit()` is the
full-screen popup (jackpots, slot wins of 25x+, table wins of 15x+). With
`ramp` (owner's request) the amount counts up slowly from zero and the title
steps Big -> Huge -> Mega -> Epic as it passes each multiple of the bet
(`BH_LADDER`), so the size is a surprise until it stops; a click skips, a
second collects. Both are
presentation only and run after a result is settled; nothing reads them.
`SFX.ambient(area)` (`floor` / `pit` / `slots`, or null) is the
background: now and then the games' own chip click, card snap and floor
chime, quieter and a room away. It plays on the Home floor map only (owner's
call, 2026-12-04): `showGame()` passes `floor` there and null everywhere
else, so a table or machine sounds like just that game. The owner found
both a synthesized murmur ("wind") and synthesized chatter bad and asked for
reliable sounds instead of guesses: don't add synthesized voices or noise beds. It starts only after the first click or key,
stops with the toggle, pauses while the tab is hidden; its Math.random() only
times decoration.

**Recorded sounds** (`casino-sounds.js`, generated by `node make-sounds.js
<folder>` from Kenney's "Casino Audio", CC0): real card slides, card
placing, shuffle, chip lay/stack/handle/clack, base64-embedded so file://
still works. A page that loads it after `sound.js` gets them through
`SFX.addSamples`; `play(name, ms, { pan, vol })` picks a random take, and
names without recordings (or a browser that can't decode Ogg) use the
synthesized sound (`FALLBACK` maps the recording-only names). The page
loads it when you sit down in 3D, and recordings play only while
`SFX.useSamples(true)` (the 3D table, while open): the 2D casino sounds as
before. The 3D table's `room`
ambience (other tables, recorded, quiet, panned) has its own toggle there;
the 2D rule above (floor sound on Home only) still stands.

The **lobby** (Home tab) is a drawn floor map (owner's request): an SVG plan
with the blackjack pit, main floor, high limit salon, slot banks, the cage
(Rewards) and the tournament room. `LOBBY` holds each spot's stakes, rules and
edge, read from `tables.js`, `SLOTS.PAR` and `ROULETTE`, never typed in;
`FL_LAYOUT` places them (`wide` and a `tall` phone layout, so a new table
needs a position in both). Hover / first tap shows the details panel; click /
second tap calls `lobbyGo()`. Map CSS uses the `fl-` prefix (`lb-` is the
leaderboard's).

**Table dressing** (vector-art overhaul, owner's queue item 4; reference
screenshots of a mobile app, inspiration only): every `.felt` is a padded
leather rail with a wood trim and a fine grain (static CSS paint, no
animation); bet spots are printed outlines. The head of each card table and
the craps table (`.ft`, `ftRender()` from `showGame`) is the dealer's chip
tray, the table name and main rule in an arc, and a Min/Max plaque, all read
from `tables.js` / the floor limits (`FT_INFO`), never typed in. Display
only; redrawn only when its HTML changes. Cards (`cardEl`) carry the index
in both corners (`.r`, `.r2` upside down), a centre pip (`.s`, `.ace`) or a
framed court panel; backs paint `--back-paint`, built from the shop's
`--back-a/b`. Chips: edge spots, a dashed inlay ring and gloss (`.chip::before`).
Tab icons are one SVG sprite at the top of `<body>` (`gi-<game>`); the map's
details panel reuses them (`flIcon`). Felt colours stay a shop cosmetic
(`--felt`); baccarat and craps set their own via `--felt` on their felt.

## 3D table

`table3d.js` (`T3D`, owner's request, 2026-12-06): the blackjack tables in 3D,
a seated view, to give the feeling of being in a casino
(the owner's vision: everything together, the chip heights, the dealer, the
cards, the sound, selective bright lights). Desktop first; phones keep the
2D page (a phone 3D view would be seated only: pick a game on the map, pick
a table, sit; no walking).

- three.js is approved by the owner (hard rule 4's deliberate decision) as a
  LOCAL file: `vendor/three.min.js`, r159, the last release shipped as a
  classic script, so the page still opens from file://. No CDN, no modules.
- **A renderer only** (roadmap item 1, done). "Sit down in 3D" (`#bj3d`,
  hidden on phones) or `index.html?3d` calls `bj3dEnter()`, which loads
  `vendor/three.min.js`, `casino-sounds.js` and `table3d.js` on demand
  and opens `T3D` over the page (z-index 70: toasts and `bigHit` show
  above it). The page's 3D TABLE section gives it `BJ3D_HOST`: the table
  (rules, floor limits), `state()` (`TS().round || TS().last`, and `id`
  = rounds + live, so a new deal is a new id and its settlement isn't),
  `deal(amount)` -> `bjDeal()`, `act(a)` -> `bjAct()` (online: the
  server), the rack. Every chip moves in the page's controller, exactly as
  in 2D; `bjRender()` calls `T3D.update()`, which animates whatever is new
  (deal, cards, split, double, insurance, hole card turned, settle, sweep).
  Online the hole card is null until the hand is over: drawn face down,
  given its face by `reveal()` at the end. `bjSettle`'s win sound and big
  win popup wait for the 3D result (`T3D.afterSettle`). Never add game
  logic to table3d.js.
- Side bets (item 2, done): spots from `sideSpots(rules)` (the felt prints
  them; `target` is where chip clicks go: click a spot or the "Chips go on"
  buttons). Chips on spots wait in `pend` (spot -> chips) until Deal;
  `host.deal(main, side)` sets `TS().bet` / `TS().side` and calls
  `bjDeal()` (restored if refused), so 2D and 3D share the bets and Rebet.
  Pairs / 21+3 are shown settled right after the deal (`settleDealtSides`;
  the money still moves at `settle()`), Pot of Gold at the end. Free Bet's
  house chips (`h.free`) are a gold FREE button (`lammer`), Pot of Gold
  coins are `coin()`; both go back to the tray, never to your stacks.
  "In 3D" on the floor map panel (`data-flgo3d`) sits you down.
- Your chips are the casino's rack (`RACK[rackMode()]`, the 2D tray's):
  clicking a chip button takes THAT chip from a local copy (change from a
  bigger one only when you have none); at Deal the copy becomes the rack
  (`host.setRack`), restored if the deal is refused. Stacks carry
  `userData.chips`; during a settlement the drawn rack stays as it was
  until the sweep brings your chips back (`frozen`).
- Checks: a headless Chrome run through the real page (offline, every
  table: bankroll delta = stats net, rack = bankroll, drawn cards = the
  round, econReconcile ok) and online against `PLAY.handle` + the test
  server's `memStore` served over http (wallet delta = ledger, hole card
  never known early). `T3D._test` exposes tween stepping and the drawn
  state for those runs only.
- Owner feedback (2026-12-06): Deal must never be mysteriously off. An
  off-step bet says what to add (`betError`); Deal with an empty spot
  repeats the last bet; clicks during the pause after a hand end the pause
  and run (`whenFree` queue). "Lean in" (V / mouse wheel) blends the camera
  to an overhead view of your cards (`VIEWS`).
- Dealer test (2026-12-06): dealer hands were built and the owner found
  them "freaky", so there is NO visible dealer: cards slide from the shoe
  and turn as they land, chips glide. Don't bring back hands or a dealer
  figure unless the owner asks.
- Screenshots: headless Chrome draws few frames with software GL, so a shot
  script calls `T3D._test.step(performance.now() + 1e7)` on an interval.

## Pai Gow Poker

`paigow-core.js` (`PAIGOW`): the 53-card joker deck, hand values (`value5`
high, `value2` low, one scale), the seven-card category for the side bets
(`categorize7`, allocation-free), the dealer's HOUSE WAY (`houseWay`), deal,
`betError`, `settle()`. Rules + paytables in `tables.js` (`TABLE_RULES.paigow`).
Owner asked for it (2026-12-02) from a mobile app's rules; the side bets are in
that spirit but with our own names and paytables, not the app's.

- Joker: completes a straight / flush / straight flush / royal, else an ace;
  always an ace in the low hand. Five aces top; A-2-3-4-5 second-highest
  straight. Copies go to the dealer. Ante wins pay 19 to 20 (`winPays`), so
  `anteStep` 20 keeps every payout whole (`checkRules` enforces it).
- The house way is written out in the core and shown word for word in the
  page's rules panel. Keep them in sync; `test-paigow.js` checks spot cases and
  that 1M random hands never hit the fallback.
- Edges: side bets exact (`paigowBonusEdge` 7.2688%, `paigowHedgeEdge`
  6.3842%, enumerate-paigow.js fails if they drift); the ante is measured
  (2.68%, house way vs house way, 200M rounds; test-paigow.js checks 4 SE).
- Page: `PGS()` (offline `S.pg`, online `G().pg`), `pgDeal()` / `pgSet()`
  (animation gate only in the click handlers), `pgLow` is UI only. Online
  table `pg`: deal, then act `{ high, low }`; the server checks they are
  exactly the dealt cards and a legal split; dealer cards null until settled.

## Baccarat

`baccarat-core.js` (`BACCARAT`): `pointOf`, `playerDraws`, `bankerDraws`
(the tableau), `play(draw)`, `shoe(decks, randInt)` (a fresh shoe per hand:
each card uniform over what's left, like the CSM), `deal`, `betError`,
`settle()` (the only pay), `enumerate(decks, visit)` (exact: replays
`play()` on rank prefixes, extending by every rank when it asks for one
more card). Rules in `tables.js` (`TABLE_RULES.baccarat`), edges in
`baccaratEdge`.

- Owner approved baccarat (2026-12-02). Standard punto banco: Banker pays
  19:20 in steps of 20 (whole chips; `checkRules` refuses a step that
  isn't), Tie 8:1, pairs 11:1. Player and Banker can't both be bet.
  The enumerator matches the published 8-deck probabilities and edges.
- No decisions, so online is ONE request (`deal`, table `bc`) that deals
  and settles, like roulette; nothing is hidden. The table keeps `road`
  (last 72 results: winner letter + 'p'/'b' for pairs) for the bead-plate
  scoreboard. The page says it's history, not a prediction.
- Page: `BCS()`, `bcDeal()` (animation gate in the click handler),
  `bcSettled()` deals the cards out P, B, P, B, then third cards. No round
  is ever open, so nothing is "in play".

## Craps

`craps-core.js` (`CRAPS`): `roll(state, dice, rules)` applies one roll to the
whole table (`{ point, bets }`, bets a flat map of keys: `pass`, `dp`, `come`,
`dc`, `come<N>`/`dc<N>` once traveled, `passOdds`/`dpOdds`/`comeOdds<N>`/
`dcOdds<N>`, `place<N>`, `hard<N>`, `field` and the one-roll props) and is the
only pay; `layoutError()` says what may go on the table next; `dice()` is two
uniform dice and nothing else. Rules in `tables.js` (`TABLE_RULES.craps`),
edges in `crapsEdge`.

- Owner approved craps (2026-12-02). Every bet works on every roll (nothing
  is "off"); odds 3-4-5x take, 6x lay, in steps that keep pays whole
  (`stepFor`). Contract bets (pass/dp with a point on, come/dc points) can't
  change; everything else can come down. A settled bet always comes off and
  returns stake + win; the PAGE puts winners back up in the next layout
  (`CRAPS.standing`), as a dealer would. A come bet rolling its own number
  settles the old one first (off and on).
- `enumerate-craps.js` solves each bet exactly from `roll()` (Markov chain
  over the table states it reaches) and checks published edges + edge-free odds.
- Chips: the layout ON the table is in play (`chipsInPlay`, server
  `inPlay`); `want` (the layout being built) is UI only, like roulette's
  bets, until the roll. Online table `cr`: `deal { bets }` = the whole
  layout wanted, then one roll; `act { bets }` = set it without rolling
  (take-downs). The server books each STACK under its own ledger ref
  (`ts.cr.refs`, never sent): more chips are a bet row, chips coming down
  a payout row, on that ref, so a bet's life nets out in one ref however
  many rolls it stays up. `after(turn, facts, returned)` passes the roll's
  return explicitly for stars, since rows aren't on `turn.ref`.
- Page: `CRS()`, `crClick()` (rounds a chip to the bet's steps, caps odds),
  `crRoll()` / `crTakeDown()` (animation gate in the click handlers),
  `crSettled()`. Facts (XP, quests, stars) only for rolls that settled
  something (`CRAPS.facts` returns null otherwise).

## Video poker

`video-poker-core.js` (`VPOKER`): `cat5()` (allocation-free, finest-grain
categories incl. DDB kicker quads; a machine's paytable falls back
kicker -> rank -> `quads`), `payTable()`, `deal()` (shuffle; the hand is the
first five cards, the replacements the next five in order), `draw()`,
`settle()`, plus the exact math: `buildCounts()` / `bestHolds()` (counting
tables + inclusion-exclusion via a superset Moebius transform over a hand's
32 subsets) and `holdEVs()` (brute force; the page's Best hold and the
test's independent check). Machines + paytables in `tables.js`
(`TABLE_RULES.videoPoker`), edges in `videoPokerEdge` ([1-4 coins, 5 coins]).

- Owner asked for video poker (2026-12-02). Standard Vegas tables: 8/5 JoB
  97.2984%, 7/5 Bonus 98.0147%, 9/5 DDB 97.8729% at max coins (perfect play).
  The enumerator matches those published numbers AND full-pay 9/6 JoB's
  99.5439% exactly; it fails on any drift. Royal pays `royalMax` (800/coin)
  at max coins only, so the edge depends on coins.
- Bet = coins (1-5) x coin size (`denoms`); the rank's table limit caps the
  total. Online table `vp`: deal `{ bet: { machine, coins, denom } }`, then
  act `{ held: [5 booleans] }`. The five replacement cards stay in the
  server's table state and are stripped from every view (`vpRoundView`);
  offline they sit in `S.vp.round` (the shoe caveat).
- Page: `VPS()`, `vpDeal()` / `vpDraw()` (animation gate in the click
  handlers), `vpHeld` UI only. After each hand `vpGrade()` runs `holdEVs`
  (~0.1s) once the cards land, for the "given up to other holds" stat:
  display only. `blankVp()` reads `TABLE_RULES` directly because
  `blankState()` runs before `VP_RULES` exists.
- No video poker quests: adding quests reshuffles everyone's daily picks.

## Roulette

`roulette-core.js` (`ROULETTE`): American (0/00) and European (0) wheels.
Every legal bet is generated from the layout geometry (straight, split,
street, corner, six line, zero-area splits/trios, American basket, European
first four, all outside bets), so the page draws its chip spot and the server
can refuse anything that isn't a real bet. A spin is one uniform pocket;
`settle()` is the only payout. Exact edges by construction: (N+1)k/pockets.
Online tables `rl_american` / `rl_european`. Bets on the layout leave the
bankroll only when the spin is sent (nothing is "in play" between spins).
Table limit is per bet; table minimum a spin is per wheel (`floor`: 5
American, 25 European).

## Players: leaderboard and profiles (online)

- The `leaderboard` op returns every online player as a public card: display
  name, avatar, level/tier, title, equipped cosmetics, worth (chips + vault),
  this week's game net (bet + payout rows since Monday 00:00 ET,
  `ECON.weekStart`), all-time gains / losses / net (gross sums of winning
  and losing rounds, rounds grouped by ref), best single round (bet +
  payout grouped by ref; a jackpot is its own ref) and jackpots. Computed
  by the SQL function `leaderboard()` (migration
  `20261117000002_leaderboard_alltime.sql`, which replaces v1
  `20261117000001_leaderboard.sql`) from tables
  only the server writes. Never a user id; `mine` marks the caller.
  Without the migration the board is null and the page says so.
- Grants (wheels, quests, promos, interest) and the shop are not "winnings":
  the weekly board counts game results only.
- Avatar frames are a shop cosmetic kind (`frame`, style solid/glow/spin),
  drawn by `avatarHTML()`. Same rules as every cosmetic: flat prices for
  everyone, nothing that affects play. New cosmetic kinds go in
  `blankEcon().equipped`; `normalizeEcon` (and the page's load) backfill
  them and their free default into old accounts.

## Star tournaments (online only)

Rules in `economy.js` (`ECON.STARS`, `starEvent`, `starsFor`, `recordStars`,
`starPrize`, `payStars`); the server runs them (`logic.js`: `after()` records,
`settleStars()` pays, op `stars` shows); migration
`20261202000001_stars.sql` (the `stars` ledger kind, `star_standings(text[])`).
Owner's request (2026-12-02), modeled loosely on a mobile app's; original rules.

- Back-to-back events on the casino clock, one per game family and stake
  level (by the round's wager: 1+, 100+, 1,000+). Slots/roulette/video poker/craps 30 min, card
  tables 60. Entry is automatic: every online round counts at settlement.
- Stars scale with the win (owner's choice): 0-3 by payout / wager against
  per-game `tiers`. Pot = `rate` (1%) of the event's wagers, added by the
  house; each player gets floor(pot x stars / all stars), paid as a `stars`
  ledger grant on their first request after `end + graceMs`. A promo on top
  of results (hard rule 2 allows it): games and odds untouched.
- Entries live in the wallet's `econ.stars` (saved with the wallet in the
  same commit; the SQL function reads them across wallets; names only, never
  ids). Tournament rounds and free spins (wager 0) don't count. Without the
  migration, entries wait unpaid and are paid once it's applied.
- Page: `starsRender()` (Tournament tab), `starBar()` (game screens), event
  types `stars` / `starsPaid` in `econAnnounce`. Display only.

## Weekly tournaments (online only)

Rules in `economy.js` (`ECON.TOURNEY`, `tourneyWeek/Bounds/Standings/Prize`);
the server runs them (`logic.js` TOURNAMENTS); migration
`20261118000001_tournaments.sql` (the `tournament` ledger kind, the
`tournament_standings()` function, trophies on the leaderboard).

- One a week on the casino clock (Monday 00:00 ET to Monday 00:00 ET).
  Everyone gets the same stack, the same per-bet limit (whatever their rank)
  and the same number of rounds, at any game. Play every round to place;
  biggest stack wins; ties share a place.
- An entry is ONE table state, `tn_<YYYYMMDD>`, holding the stack, the
  rounds and its own copy of every table. Tournament chips are not chips:
  they never touch the wallet or the ledger (`test-server.js` checks the
  wallet and ledger are byte-identical after tournament play). The games
  are the same functions, run on a bankroll `{ tourney: true }`:
  `limitOf()` gives the tournament limit and `after()` counts the round
  instead of awarding XP/quests/promos. No jackpots.
- A round open when the week ends may finish within `graceMs`; after
  `closes` the standings can't change, and only then is `tnClaim` allowed
  (once: `paid` is written into the entry). Prizes are a `tournament`
  ledger grant; top three also get `econ.trophies`, shown on profile cards.
  The `tourney` op lists `unclaimed` prizes from the last 8 closed weeks
  (not just last week: the owner once couldn't find a way to claim), shown
  as a Claim banner on the Tournament tab and on Home. Claiming needs Online
  mode; the page says so instead of doing nothing.
- Page: tournament mode swaps `G()` (online table states) to `ON.tn.g` and
  `bankroll()` to the entry's stack; `onCall()` adds `tourney: week` to
  every deal/act. Toggling is refused while a request or animation is busy,
  so a reply can't land in the other mode's tables.
- Hard rule 2 applies unchanged: same deal for everyone; `test-server.js`
  plays a Lv1 and a Diamond entry on one seed and requires identical rounds.

## Next up

Floor realism (owner's request, 2026-11-23), one item at a time, in the
README order: one chip palette with Vegas colors + color up (done: the
display-only `RACK` in `index.html`, `casino.rack.v1`, whose sum `rackSync()`
forces to the balance on every render; never read it for anything but the
tray); shuffle realism (done: `bjRenderShoe()` draws pos/cut, riffle on a
new shoe; `csm` rule key in the core, `newShoe()` sets cut 0 so every deal
reshuffles; the server view sends `csm`); several tables
per game with their own limits and rules (done: see "The floor" under Blackjack core); a casino floor lobby with ambient
sound (done: the Home tab, see Sound and celebrations); shared online tables (next). Full notes in the README roadmap. Dealer tipping
was considered and dropped by the owner.

Owner's queue (2026-12-02): Pai Gow (done), star tournaments (done), video poker (done), baccarat (done), craps (done), more slot machines (done), a vector-art
visual overhaul, then shared tables.
Owner's direction (2026-12-06): the 3D casino (see "3D table" and the
README's "The 3D casino" list, in order). Items 1 (real chips, the page's
controller driving a renderer) and 2 (side bets, Free Bet house chips,
sit from the map) are done; next, item 3: roulette in 3D.
Shared tables come later, designed for the 3D seats.
Friend lists: still undecided.

Edge checks in both payout harnesses fail only beyond 4 standard errors
(about 1 run in 16,000 for a correct game). If one fails, re-run once; if it
fails again, it's real. Never widen a tolerance to make a failure go away.

See README.md for the full roadmap and the economy design notes.
