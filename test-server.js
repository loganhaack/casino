#!/usr/bin/env node
/*
 * Tests for the online table server (supabase/functions/play/logic.js),
 * run in Node against an in-memory store that enforces the same rules as
 * commit_turn() in supabase/migrations/20261115000001_wallets.sql.
 *
 *   node test-server.js [rounds]     # default 20000 fuzzed rounds, ~10s
 *
 * Checks:
 *   - _shared/ copies match the root files (sync-shared.js --check)
 *   - wallet opens once at the starting balance
 *   - every bet is validated (min, unit, rank limit, bankroll, side bets)
 *   - stale seq (double click / second tab) is refused: one click, one bet
 *   - a version conflict retries and still applies exactly once
 *   - fuzz: random legal play on both tables; after every request
 *     chips == sum of ledger, and chips + chips in play == opening + game net
 *   - nothing sent to the player ever contains the shoe or, before the round
 *     is over, the dealer's hole card
 *   - same game as the page: with the same RNG and decisions, the server's
 *     rounds are identical to driving blackjack-core.js directly
 *   - hard rule 2: a Lv1 player and a Diamond player, same seed, same
 *     decisions, get identical cards and results
 */
'use strict';
const { execFileSync } = require('child_process');
const path = require('path');
const BJ = require('./blackjack-core.js');
const TABLE_RULES = require('./tables.js');
const PLAY = require('./supabase/functions/play/logic.js');
const TCP = require('./tcp-core.js');
const PAIGOW = require('./paigow-core.js');
const VPOKER = require('./video-poker-core.js');
const BACCARAT = require('./baccarat-core.js');
const CRAPS = require('./craps-core.js');
const SLOTS = require('./slots-core.js');
const JACKPOT = require('./jackpot.js');
const ROULETTE = require('./roulette-core.js');

const ROUNDS = parseInt(process.argv[2], 10) || 20000;
let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; return; }
  fail++; console.log('  FAIL ' + msg);
}
function section(name) { console.log('\n' + name); }
function report(name, before) { console.log(`  ${fail === before ? 'ok  ' : 'FAIL'} ${name}`); }

/* ---- seeded RNG so failures reproduce ---- */
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seededInt = (seed) => { const r = mulberry32(seed); return (n) => Math.floor(r() * n); };

/* ---- in-memory store with commit_turn()'s rules ---- */
const SIGN = {
  opening: ['chips', 1], bet: ['chips', -1], payout: ['chips', 1],
  bonusWheel: ['chips', 1], rescueWheel: ['chips', 1], quests: ['chips', 1], promo: ['chips', 1],
  shop: ['chips', -1], interest: ['vault', 1], vault: [null, 0], tournament: ['chips', 1], stars: ['chips', 1],
};
const clone = (x) => JSON.parse(JSON.stringify(x));   // what jsonb does to it
/**
 * In-memory store with commit_turn()'s rules. opts.jackpot: also the shared
 * jackpot pool with commit_spin()'s rules (its own version; -1 = create).
 */
function memStore(opts) {
  const wallets = new Map(), tables = new Map(), ledger = [];
  const jp = { state: null, version: -1, hits: [] };
  const profiles = new Map();   // user -> { display_name, avatar }
  const s = {
    wallets, tables, ledger, jp, profiles,
    beforeCommit: null,                       // test hook: simulate a racing writer
    async wallet(u) { return wallets.has(u) ? clone(wallets.get(u)) : null; },
    async openWallet(u, opening) {
      if (!wallets.has(u)) {
        wallets.set(u, { chips: opening, vault: 0, econ: {}, version: 0 });
        ledger.push({ user: u, account: 'chips', amount: opening, kind: 'opening', at: s.now() });
      }
      return clone(wallets.get(u));
    },
    async table(u, t) { const k = u + '/' + t; return tables.has(k) ? clone(tables.get(k)) : null; },
    async commit(u, version, c) {
      if (s.beforeCommit) { const f = s.beforeCommit; s.beforeCommit = null; await f(); }
      const w = wallets.get(u);
      if (w.version !== version) { const e = new Error('stale'); e.code = '40001'; throw e; }
      if (c.pool) {
        if (!(opts && opts.jackpot)) throw new Error('no jackpot table');
        if (c.pool.version !== jp.version) { const e = new Error('stale pool'); e.code = '40001'; throw e; }
      }
      let dc = 0, dv = 0, xfer = 0;
      for (const r of c.ledger) {
        const rule = SIGN[r.kind];
        if (!rule || r.kind === 'opening') throw new Error('bad kind ' + r.kind);
        if (!Number.isInteger(r.amount) || r.amount === 0) throw new Error('bad amount ' + r.amount);
        if (rule[0] && (r.account !== rule[0] || Math.sign(r.amount) !== rule[1])) throw new Error('sign rule: ' + JSON.stringify(r));
        if (r.account === 'chips') dc += r.amount; else dv += r.amount;
        if (r.kind === 'vault') xfer += r.amount;
      }
      if (xfer !== 0) throw new Error('vault transfer does not net to zero');
      if (c.chips - w.chips !== dc || c.vault - w.vault !== dv) {
        throw new Error(`23514 balances moved ${c.chips - w.chips}/${c.vault - w.vault}, ledger ${dc}/${dv}`);
      }
      if (c.chips < 0 || c.vault < 0) throw new Error('23514 negative balance');
      for (const r of c.ledger) ledger.push({ user: u, at: s.now(), ...clone(r) });
      wallets.set(u, { chips: c.chips, vault: c.vault, econ: clone(c.econ), version: version + 1 });
      if (c.tableId) {
        const k = u + '/' + c.tableId;
        if (c.tableState == null) tables.delete(k); else tables.set(k, clone(c.tableState));
      }
      if (c.pool) { jp.state = clone(c.pool.state); jp.version = jp.version + 1; }
      for (const h of c.hits || []) jp.hits.push({ at: new Date().toISOString(), user_id: u, tier: h.tier, amount: h.amount, table_id: h.table_id, name: 'Player ' + u.slice(0, 4), reveal: h.reveal });
    },
    ledgerSum(u, account = 'chips') {
      return ledger.filter(r => r.user === u && r.account === account).reduce((a, r) => a + r.amount, 0);
    },
  };
  s.now = () => new Date().toISOString();   // tests may move the store's clock
  // leaderboard(): the leaderboard SQL function's rules, over this store.
  s.leaderboard = async (since) => {
    const out = [];
    for (const [u, w] of wallets) {
      const p = profiles.get(u);
      if (!p) continue;
      const mine = ledger.filter(r => r.user === u && (r.kind === 'bet' || r.kind === 'payout'));
      const byRef = new Map();
      for (const r of mine) if (r.ref) byRef.set(r.ref, (byRef.get(r.ref) || 0) + r.amount);
      const hits = jp.hits.filter(h => h.user_id === u);
      out.push({ user_id: u, display_name: p.display_name, avatar: p.avatar,
        econ: { xp: w.econ.xp, equipped: w.econ.equipped, trophies: w.econ.trophies }, worth: w.chips + w.vault,
        week_net: mine.filter(r => r.at >= since).reduce((a, r) => a + r.amount, 0),
        best_win: Math.max(0, ...byRef.values()), jp_total: hits.reduce((a, h) => a + h.amount, 0), jp_count: hits.length,
        gross_won: [...byRef.values()].filter(v => v > 0).reduce((a, v) => a + v, 0),
        gross_lost: -[...byRef.values()].filter(v => v < 0).reduce((a, v) => a + v, 0),
        all_net: [...byRef.values()].reduce((a, v) => a + v, 0),
        joined: '2026-11-15T00:00:00Z' });
    }
    return out;
  };
  // tournament_standings(): every entered entry in one week's table, players with a profile only.
  s.tourney = async (tableId) => {
    if (!/^tn_\d{8}$/.test(tableId)) return [];
    const out = [];
    for (const [k, v] of tables) {
      const [u, t] = k.split('/');
      const p = profiles.get(u);
      if (t !== tableId || !p || !v.entered) continue;
      out.push({ user_id: u, display_name: p.display_name, avatar: p.avatar, chips: v.chips, rounds: v.rounds, paid: v.paid || null });
    }
    return out;
  };
  // star_standings(): every player's entry (from wallet econ.stars) in the given events, players with a profile only.
  s.stars = async (events) => {
    const out = [];
    for (const [u, w] of wallets) {
      const p = profiles.get(u), st = (w.econ && w.econ.stars) || {};
      if (!p) continue;
      for (const id of events) if (st[id] && /^st_[a-z]+_\d_\d{12}$/.test(id)) {
        out.push({ event: id, user_id: u, display_name: p.display_name, avatar: p.avatar, stars: st[id].stars, wagered: st[id].wagered, rounds: st[id].rounds });
      }
    }
    return out;
  };
  if (opts && opts.jackpot) {
    s.pool = async () => ({ state: jp.state ? clone(jp.state) : null, version: jp.version });
    s.recentHits = async (n) => clone(jp.hits.slice(-n).reverse());
  }
  return s;
}

/* ---- view checks: no shoe, no hole card ---- */
function checkView(res, label) {
  const json = JSON.stringify(res);
  ok(!/"cards":\[[0-9,]{40,}/.test(json), label + ': a long card list (the shoe?) was sent');
  ok(!/"pos"/.test(json), label + ': shoe position object was sent');
  const views = res.tables ? Object.values(res.tables) : res.view ? [res.view] : [];
  for (const v of views) {
    if (v.round && v.round.hand) {        // video poker: the replacement cards never leave the server before the draw
      ok(!('draws' in v.round) && v.round.hand.length === 5, label + ': video poker replacement cards sent');
    } else if (v.round && v.round.bets) { // Three Card Poker / Pai Gow: no dealer card shows before the hand ends
      ok([3, 7].includes(v.round.dealer.length) && v.round.dealer.every(c => c === null), label + ': TCP / Pai Gow dealer card visible mid-hand');
    } else if (v.round && v.round.phase !== 'done') {
      ok(v.round.dealer.length === 2 && v.round.dealer[1] === null, label + ': hole card visible mid-round');
    }
    if (v.round) ok(!('rules' in v.round), label + ': rules blob sent');
  }
}

/* ---- a page-like policy: basic strategy, sometimes something random ---- */
function choose(view, rnd) {
  const r = view.round, legal = view.legal;
  const acts = Object.keys(legal).filter(a => legal[a]);
  if (rnd() < 0.25) return acts[Math.floor(rnd() * acts.length)];
  if (r.phase === 'insurance') return 'decline';
  return acts.includes('stand') ? (rnd() < 0.5 ? 'hit' : 'stand') : acts[0];
}

async function main() {
  const t0 = Date.now();

  section('shared code');
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'sync-shared.js'), '--check'], { stdio: 'pipe' });
    console.log('  ok   _shared/ is byte-identical to the root files');
    pass++;
  } catch (e) {
    fail++;
    console.log('  FAIL _shared/ drifted from the root files. Run: node sync-shared.js\n' + e.stdout);
  }

  section('wallet');
  {
    const f = fail, st = memStore();
    const a = await PLAY.handle(st, 'u1', { op: 'state' });
    const b = await PLAY.handle(st, 'u1', { op: 'state' });
    ok(a.ok && a.wallet.chips === TABLE_RULES.startingChips, 'opens at startingChips');
    ok(b.wallet.chips === TABLE_RULES.startingChips && st.ledger.length === 1, 'opens once');
    ok(a.wallet.rank.level === 1 && a.wallet.rank.maxBet === 500, 'new player is Lv1 Bronze, limit 500');
    ok(a.tables.bj.seq === 0 && a.tables.fb.seq === 0 && a.tables.bj.round === null, 'empty tables');
    checkView(a, 'state');
    report('opens once at ' + TABLE_RULES.startingChips + ', Lv1, empty tables', f);
  }

  section('bet validation');
  {
    const f = fail, st = memStore();
    await PLAY.handle(st, 'u', { op: 'state' });
    const tryDeal = (o) => PLAY.handle(st, 'u', { op: 'deal', table: 'bj', seq: 0, bet: 10, ...o });
    const cases = [
      [{ bet: 8 }, 'bad_bet'], [{ bet: 11 }, 'bad_bet'], [{ bet: 10.5 }, 'bad_bet'], [{ bet: '10' }, 'bad_bet'],
      [{ bet: 502 }, 'over_limit'], [{ side: { perfectPairs: 600 } }, 'over_limit'],
      [{ side: { perfectPairs: -5 } }, 'bad_request'], [{ side: { perfectPairs: 2.5 } }, 'bad_request'],
      [{ side: { jackpot: 5 } }, 'bad_request'], [{ side: [5] }, 'bad_request'],
      [{ seq: 3 }, 'stale'], [{ table: 'slots' }, 'bad_request'],
    ];
    for (const [o, code] of cases) {
      const r = await tryDeal(o);
      ok(!r.ok && r.error === code, `deal ${JSON.stringify(o)} should be ${code}, got ${r.error}`);
    }
    ok(!(await PLAY.handle(st, 'u', { op: 'nope' })).ok, 'unknown op refused');
    ok(!(await PLAY.handle(st, 'u', { op: 'act', table: 'bj', seq: 0, action: 'hit' })).ok, 'act with no round refused');
    ok(st.ledger.length === 1 && st.wallets.get('u').chips === 1000, 'refused requests wrote nothing');
    // Bankroll: 1000 chips, can't bet 500 + 500 + 2 side.
    const r = await tryDeal({ bet: 500, side: { perfectPairs: 500, twentyOnePlus3: 2 } });
    ok(!r.ok && r.error === 'not_enough_chips', 'over bankroll refused');
    report('min, unit, limit, side bets, bankroll, stale seq, unknown table/op', f);
  }

  section('one click, one bet');
  {
    const f = fail, st = memStore();
    await PLAY.handle(st, 'u', { op: 'state' });
    const a = await PLAY.handle(st, 'u', { op: 'deal', table: 'bj', seq: 0, bet: 10 });
    const b = await PLAY.handle(st, 'u', { op: 'deal', table: 'bj', seq: 0, bet: 10 });   // double click
    ok(a.ok && !b.ok && b.error === 'stale', 'second deal with same seq refused');
    ok(st.ledger.filter(r => r.kind === 'bet').length === 1, 'exactly one bet row');
    ok(b.view && b.view.seq === a.view.seq, 'refusal carries the current view');

    // A racing writer bumps the wallet version between load and commit: retry, apply once.
    const st2 = memStore();
    await PLAY.handle(st2, 'u', { op: 'state' });
    st2.beforeCommit = async () => { st2.wallets.get('u').version++; };
    const c = await PLAY.handle(st2, 'u', { op: 'deal', table: 'fb', seq: 0, bet: 20 });
    ok(c.ok && st2.ledger.filter(r => r.kind === 'bet').length === 1, 'version conflict retried, applied once');
    ok(st2.ledgerSum('u') === st2.wallets.get('u').chips, 'ledger identity after retry');
    report('double click refused; version conflict retries once', f);
  }

  section('the floor: each table enforces its own limits (tables.js floor)');
  {
    const f = fail, st = memStore(), ECON = require('./economy.js');
    await PLAY.handle(st, 'u', { op: 'state' });
    const w = st.wallets.get('u');
    w.chips = 100000;
    let r = await PLAY.handle(st, 'u', { op: 'deal', table: 'bjhi', seq: 0, bet: 50 });
    ok(!r.ok && r.error === 'bad_bet', 'high limit refuses a bet under its 100 minimum');
    r = await PLAY.handle(st, 'u', { op: 'deal', table: 'bjlo', seq: 0, bet: 15 });
    ok(!r.ok && r.error === 'bad_bet', 'low limit (6:5) refuses a bet that is not a multiple of 10');
    // A Gold player (rank limit 10,000) still can't bet past the low-limit table's 500.
    w.econ.xp = Array.from({ length: 9 }, (_, i) => ECON.xpToNext(i + 1)).reduce((x, y) => x + y, 0);   // exactly Lv10
    ok(ECON.levelFromXp(w.econ.xp).level === 10, 'set up a Gold (Lv10) player');
    r = await PLAY.handle(st, 'u', { op: 'deal', table: 'bjlo', seq: 0, bet: 510 });
    ok(!r.ok && r.error === 'over_limit' && /maximum is 500/.test(r.message), 'low limit caps at 500 whatever your rank');
    r = await PLAY.handle(st, 'u', { op: 'deal', table: 'bjhi', seq: 0, bet: 1000 });
    ok(r.ok, 'high limit takes 1,000 from a Gold player');
    ok(r.view && r.view.shoe && r.view.shoe.decks === 2 && r.view.shoe.csm === false, 'high limit is a hand-shuffled double deck');
    r = await PLAY.handle(st, 'u', { op: 'deal', table: 'bjlo', seq: 0, bet: 500 });
    ok(r.ok && r.view.shoe.csm === true, 'low limit deals from a continuous shuffler');
    ok(!('cards' in r.view.shoe), 'the shoe view has no cards in it');
    r = await PLAY.handle(st, 'u', { op: 'deal', table: 'rl_european', seq: 0, bets: { 'straight:17': 10 } });
    ok(!r.ok && r.error === 'bad_bet' && /25/.test(r.message), 'European wheel refuses a 10-chip spin (25 minimum)');
    r = await PLAY.handle(st, 'u', { op: 'deal', table: 'rl_american', seq: 0, bets: { 'straight:17': 10 } });
    ok(r.ok, 'American wheel takes a 10-chip spin (5 minimum)');
    report('high-limit minimum, low-limit step and 500 max, per-wheel roulette minimums', f);
  }

  section(`fuzz: ${ROUNDS} rounds across both tables`);
  {
    const f = fail, st = memStore(), rnd = mulberry32(12345), randInt = seededInt(777);
    const opening = TABLE_RULES.startingChips;
    let net = 0, requests = 0, rounds = 0, seenInsurance = 0, seenSplit = 0, seenFree = 0, seenSide = 0;
    let s = await PLAY.handle(st, 'p', { op: 'state' });
    const seq = { bj: 0, fb: 0 };
    while (rounds < ROUNDS) {
      const t = rnd() < 0.5 ? 'bj' : 'fb';
      // Keep the bankroll alive without a wheel: the test tops up through a quests grant.
      const w = st.wallets.get('p');
      if (w.chips < 600) {
        await st.commit('p', w.version, { chips: w.chips + 5000, vault: 0, econ: w.econ,
          ledger: [{ account: 'chips', amount: 5000, kind: 'quests' }], tableId: null });
        net -= 0;   // grants aren't game net; tracked via ledger below
      }
      const limit = s.wallet.rank.maxBet;
      const bet = Math.min(limit, 2 * (5 + Math.floor(rnd() * 40)));
      // Each table's own side bets: Perfect Pairs / 21+3 at Blackjack, Pot of Gold at Free Bet.
      const side = t === 'fb' ? (rnd() < 0.4 ? { potOfGold: 2 * Math.floor(rnd() * 10) } : {})
        : rnd() < 0.3 ? { perfectPairs: 2 * Math.floor(rnd() * 10) } : rnd() < 0.3 ? { twentyOnePlus3: 5 } : {};
      let r = await PLAY.handle(st, 'p', { op: 'deal', table: t, seq: seq[t], bet, side }, { randInt });
      requests++;
      if (!r.ok) { ok(false, 'deal refused: ' + r.message); break; }
      checkView(r, 'deal');
      seq[t] = r.view.seq;
      if (Object.keys(side).length && Object.values(side).some(v => v > 0)) seenSide++;
      while (r.view.round) {
        if (r.view.round.phase === 'insurance') seenInsurance++;
        if (r.view.free && (r.view.free.double || r.view.free.split)) seenFree++;
        const a = choose(r.view, rnd);
        if (a === 'split') seenSplit++;
        r = await PLAY.handle(st, 'p', { op: 'act', table: t, seq: seq[t], action: a }, { randInt });
        requests++;
        if (!r.ok) { ok(false, 'act refused: ' + r.message); break; }
        checkView(r, 'act');
        seq[t] = r.view.seq;
        // Mid-round: chips + in play == ledger (in play is a debit already in the ledger)
        ok(st.wallets.get('p').chips === st.ledgerSum('p'), 'ledger identity mid-round');
      }
      const last = r.view.last;
      ok(last && last.phase === 'done' && last.dealer.every(c => c !== null), 'finished round fully revealed');
      net += last.net;
      rounds++;
      s = r;
      const wc = st.wallets.get('p').chips;
      ok(wc === st.ledgerSum('p'), 'chips == sum(ledger)');
      const grants = st.ledger.filter(x => x.user === 'p' && x.account === 'chips' && !['opening', 'bet', 'payout'].includes(x.kind)).reduce((a, x) => a + x.amount, 0);   // quests, promos, top-ups
      ok(wc === opening + grants + net, `chips ${wc} == opening + grants + game net ${opening + grants + net}`);
      if (fail - f > 20) break;
    }
    const games = st.ledger.filter(x => x.user === 'p' && (x.kind === 'bet' || x.kind === 'payout')).reduce((a, x) => a + x.amount, 0);
    ok(games === net, 'bet + payout rows == sum of round nets');
    ok(seenInsurance > 0 && seenSplit > 0 && seenFree > 0 && seenSide > 0, 'fuzz reached insurance, splits, free offers, side bets');
    const xp = st.wallets.get('p').econ.xp;
    ok(xp >= 10 * rounds, 'XP awarded every round');
    report(`${rounds} rounds, ${requests} requests: ledger identity every request, no shoe/hole card ever sent (XP ${xp}, Lv${s.wallet.rank.level})`, f);
  }

  section('economy online (same ACCOUNT ACTIONS as the page, on a test clock)');
  {
    const f = fail;
    const ECON = require('./economy.js');
    const TUE = ECON.atWall(2026, 10, 17, 12), WED = ECON.atWall(2026, 10, 18, 12);
    const FRI_EVE = ECON.atWall(2026, 10, 20, 19), SAT = ECON.atWall(2026, 10, 21, 12);
    const clockAt = (d) => { const c = { t: d.getTime() }; c.now = () => new Date(c.t); return c; };
    const identity = (st, u = 'u') => {
      const w = st.wallets.get(u);
      return w.chips === st.ledgerSum(u, 'chips') && w.vault === st.ledgerSum(u, 'vault');
    };
    const call = (st, c, req, ri) => PLAY.handle(st, 'u', req, { now: c.now, randInt: ri });

    // XP: same seed, same decisions; Wednesday (Double XP) earns exactly twice Tuesday's.
    const xpOn = async (day) => {
      const st = memStore(), c = clockAt(day), ri = seededInt(8);
      await call(st, c, { op: 'state' });
      let seq = 0;
      for (let i = 0; i < 20; i++) {
        let r = await call(st, c, { op: 'deal', table: 'bj', seq, bet: 10 }, ri);
        seq = r.view.seq;
        while (r.view.round) { r = await call(st, c, { op: 'act', table: 'bj', seq, action: r.view.legal.stand ? 'stand' : 'decline' }, ri); seq = r.view.seq; }
      }
      return st.wallets.get('u').econ.xp;
    };
    const xpTue = await xpOn(TUE), xpWed = await xpOn(WED);
    ok(xpTue > 0 && xpWed === 2 * xpTue, `Double XP Wednesday: ${xpWed} should be 2 x ${xpTue}`);

    // Quests: dealt on first request, completed by play, claimed once, through the ledger.
    let st = memStore(), c = clockAt(TUE);
    let s = await call(st, c, { op: 'state' });
    const qs = s.wallet.econ.quests;
    ok(qs.day === ECON.dayKey(TUE) && qs.list.length > 0, 'state deals today\'s quests (casino-clock day)');
    ok(JSON.stringify(qs.list) === JSON.stringify(ECON.dailyQuests(ECON.dayKey(TUE), 0)), 'same quests the page would deal at this rank');
    const ri = seededInt(77);
    let seq = 0, done = null;
    for (let i = 0; i < 400 && !done; i++) {
      let r = await call(st, c, { op: 'deal', table: i % 2 ? 'fb' : 'bj', seq: st.tables.get('u/' + (i % 2 ? 'fb' : 'bj'))?.seq || 0, bet: 20, side: i % 2 ? { potOfGold: 2 } : { perfectPairs: 2 } }, ri);
      const tb = r.table;
      while (r.view.round) {
        const full = st.tables.get('u/' + tb).round;
        r = await call(st, c, { op: 'act', table: tb, seq: r.view.seq, action: BJ.basicStrategy(full, r.wallet.chips) }, ri);
      }
      done = r.events.find(e => e.type === 'questDone');
      const w = st.wallets.get('u');
      if (w.chips < 300) await st.commit('u', w.version, { chips: w.chips + 1000, vault: w.vault, econ: w.econ, ledger: [{ account: 'chips', amount: 1000, kind: 'promo' }] });
    }
    ok(!!done, 'a quest completed through online play (event sent)');
    if (done) {
      const q0 = st.ledgerSum('u');
      let r = await call(st, c, { op: 'claim', i: done.i, day: done.day });
      ok(r.ok && r.reward.chips > 0 && st.ledgerSum('u') - q0 === r.reward.chips, 'claim pays the reward through a quests row');
      ok(st.ledger[st.ledger.length - 1].kind === 'quests', '...recorded as kind quests');
      r = await call(st, c, { op: 'claim', i: done.i, day: done.day });
      ok(!r.ok && r.error === 'nothing_to_claim', 'claiming twice is refused');
      r = await call(st, c, { op: 'claim', i: 'x', day: 5 });
      ok(!r.ok && r.error === 'bad_request', 'malformed claim refused');
    }
    ok(identity(st), 'ledger identity after quests');

    // Day rollover pays finished-but-unclaimed quests, exactly once.
    {
      const w = st.wallets.get('u');
      const e = JSON.parse(JSON.stringify(w.econ));
      const open = e.quests.list.find(q => !q.done);
      if (open) { open.done = true; open.progress = open.target; open.claimed = false; open.reward = { chips: 123, xp: 5 }; }
      await st.commit('u', w.version, { chips: w.chips, vault: w.vault, econ: e, ledger: [] });
      c.t = WED.getTime();
      const before = st.ledgerSum('u');
      const r = await call(st, c, { op: 'state' });
      ok(r.events.some(x => x.type === 'questsPaid' && x.chips === 123) && st.ledgerSum('u') - before === 123, 'rollover pays unclaimed quests');
      ok(r.wallet.econ.quests.day === ECON.dayKey(WED), 'rollover deals the new day\'s quests');
      const again = await call(st, c, { op: 'state' });
      ok(st.ledgerSum('u') - before === 123 && again.events.length === 0, 'and only once');
    }

    // Bonus Wheel: free spin, then a cooldown; Lucky Wheel Saturday doubles the prize and halves the wait.
    {
      st = memStore(); c = clockAt(TUE);
      let r = await call(st, c, { op: 'spin', wheel: 'bonus' });
      ok(r.ok && r.spin.mult === 1 && st.ledger[st.ledger.length - 1].kind === 'bonusWheel', 'bonus spin pays through a bonusWheel row');
      r = await call(st, c, { op: 'spin', wheel: 'bonus' });
      ok(!r.ok && r.error === 'not_ready' && /recharges in/.test(r.message), 'second spin refused until it recharges');
      c.t += ECON.WHEELS.bonus.cooldownMs;
      ok((await call(st, c, { op: 'spin', wheel: 'bonus' })).ok, 'free again after the cooldown');
      ok(!(await call(st, c, { op: 'spin', wheel: 'jackpot' })).ok, 'unknown wheel refused');
      const sat = memStore(), cs = clockAt(SAT);
      r = await call(sat, cs, { op: 'spin', wheel: 'bonus' });
      ok(r.ok && r.spin.mult === 2 && r.spin.chips === 2 * ECON.WHEELS.bonus.slices[r.spin.idx].chips, 'Lucky Wheel Saturday pays double');
      cs.t += ECON.WHEELS.bonus.cooldownMs / 2;
      ok((await call(sat, cs, { op: 'spin', wheel: 'bonus' })).ok, '...and recharges in half the time');
      ok(identity(st) && identity(sat), 'ledger identity after spins');
    }

    // Vault: transfers net to zero; interest is credited into the vault; overdraws refused.
    {
      st = memStore(); c = clockAt(TUE);
      await call(st, c, { op: 'state' });
      let r = await call(st, c, { op: 'vault', amount: 600 });
      ok(r.ok && r.wallet.chips === 400 && r.wallet.vault === 600 && st.wallets.get('u').vault === 600, 'deposit 600');
      ok(!(await call(st, c, { op: 'vault', amount: 401 })).ok, 'deposit more than on hand refused');
      ok(!(await call(st, c, { op: 'vault', amount: -601 })).ok, 'withdraw more than saved refused');
      ok(!(await call(st, c, { op: 'vault', amount: 2.5 })).ok, 'fractional amount refused');
      c.t += 2 * 86400000;   // two days later
      r = await call(st, c, { op: 'state' });
      const interest = r.events.find(e => e.type === 'interest');
      ok(interest && interest.chips > 0 && st.wallets.get('u').vault === 600 + interest.chips, 'interest credited into the vault');
      ok(st.ledger[st.ledger.length - 1].kind === 'interest' && st.ledger[st.ledger.length - 1].account === 'vault', '...as a vault interest row');
      r = await call(st, c, { op: 'vault', amount: -100 });
      ok(r.ok && r.wallet.chips === 500, 'withdraw 100');
      ok(identity(st), 'ledger identity for chips AND vault');
      // The vault counts against "broke": 0 on hand but chips saved = no rescue.
      const w = st.wallets.get('u');
      await st.commit('u', w.version, { chips: 0, vault: w.vault, econ: w.econ, ledger: [{ account: 'chips', amount: -w.chips, kind: 'shop' }] });
      r = await call(st, c, { op: 'rescue' });
      ok(!r.ok && r.error === 'not_broke', 'no rescue while chips sit in the vault');
    }

    // Shop: today's price through a shop row, owned, equipped; no double buy; can't equip what you don't own.
    {
      st = memStore(); c = clockAt(TUE);
      // Something on sale today that a 51,000-chip test bankroll can afford.
      const cyc0 = ECON.shopCycle(TUE);
      const pick = [cyc0.deal, ...cyc0.spotlight, ...ECON.SHOP.map(x => x.id)]
        .find(id => { const p = ECON.shopPrice(id, TUE); return p && p.price > 0 && p.price <= 50000 && !['felt-green', 'back-blue', 'title-none'].includes(id); });
      const cyc = { deal: pick }, price = ECON.shopPrice(pick, TUE).price;
      await st.openWallet('u', 1000);
      const w = st.wallets.get('u');
      await st.commit('u', 0, { chips: w.chips + 50000, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: 50000, kind: 'promo' }] });
      let r = await call(st, c, { op: 'buy', id: cyc.deal });
      ok(r.ok && r.wallet.econ.owned.includes(cyc.deal) && r.wallet.econ.equipped[ECON.SHOP_BY_ID[cyc.deal].kind] === cyc.deal, 'buy the deal of the day: owned and equipped');
      ok(st.ledger[st.ledger.length - 1].kind === 'shop' && st.ledger[st.ledger.length - 1].amount === -price, `charged the sale price ${price}`);
      ok(!(await call(st, c, { op: 'buy', id: cyc.deal })).ok, 'buying it again refused');
      ok(!(await call(st, c, { op: 'buy', id: 'no-such-item' })).ok, 'unknown item refused');
      ok((await call(st, c, { op: 'equip', id: 'felt-green' })).ok, 'equip something owned');
      ok(!(await call(st, c, { op: 'equip', id: ECON.SHOP.find(x => x.price > 0 && x.id !== cyc.deal).id })).ok, 'equip something not owned refused');
      ok(identity(st), 'ledger identity after shopping');
    }

    // Promo: Blackjack Bonanza (Friday 6pm ET) pays 20% of the main bet on a natural, as a promo row.
    {
      st = memStore(); c = clockAt(FRI_EVE);
      await call(st, c, { op: 'state' });
      // Stack the shoe: player Ace, dealer 2, player King, dealer 3 (cards as ints: rank 12 = Ace).
      st.tables.set('u/bj', { shoe: { decks: 6, cards: [12, 0, 11, 1, 5, 6, 7, 8], pos: 0, cut: 1e9, stacked: false }, round: null, last: null, n: 0, seq: 0 });
      const r = await call(st, c, { op: 'deal', table: 'bj', seq: 0, bet: 100 });
      const promo = r.events.find(e => e.type === 'promo');
      ok(r.view.last && r.view.last.hands[0].outcome === 'blackjack', 'stacked natural');
      ok(promo && promo.amount === 20 && st.ledger.some(x => x.kind === 'promo' && x.amount === 20), 'Bonanza promo +20 on a 100 natural, via a promo row');
      ok(r.view.last.net === 150, 'the round itself still pays exactly 3:2 (promo is separate)');
      ok(identity(st), 'ledger identity after promo');
    }
    report('Double XP, quests + claim + rollover, Bonus Wheel + Lucky Saturday, vault + interest, shop, Bonanza promo', f);
  }

  section('rescue wheel');
  {
    const f = fail;
    const ECON = require('./economy.js');
    const wheel = ECON.WHEELS.rescue;
    /** A store whose player has `chips` on hand (spent through a shop row). */
    async function brokeStore(chips, xp = 0) {
      const st = memStore();
      await PLAY.handle(st, 'u', { op: 'state' });
      await st.commit('u', st.wallets.get('u').version, { chips, vault: 0, econ: Object.assign(st.wallets.get('u').econ, { xp }), ledger: [{ account: 'chips', amount: chips - 1000, kind: 'shop' }] });
      return st;
    }
    let st = await brokeStore(10);
    let r = await PLAY.handle(st, 'u', { op: 'rescue' });
    ok(!r.ok && r.error === 'not_broke', 'refused at exactly availableBelow (10)');

    st = await brokeStore(9);
    // A round in progress (chips in play) blocks it, even when the wallet is low.
    const st2 = memStore();
    await PLAY.handle(st2, 'u', { op: 'state' });
    await st2.commit('u', st2.wallets.get('u').version, { chips: 18, vault: 0, econ: st2.wallets.get('u').econ, ledger: [{ account: 'chips', amount: -982, kind: 'shop' }] });
    let seq = 0, inPlay = false;
    for (let i = 0; i < 100 && !inPlay; i++) {
      const d = await PLAY.handle(st2, 'u', { op: 'deal', table: 'bj', seq, bet: 10 });
      if (!d.ok) break;
      seq = d.view.seq;
      if (d.view.round) inPlay = true;
    }
    if (inPlay && st2.wallets.get('u').chips < 10) {
      r = await PLAY.handle(st2, 'u', { op: 'rescue' });
      ok(!r.ok && r.error === 'round_in_progress', 'refused with a round in progress');
    } else ok(false, 'could not set up a low wallet with a round in progress');

    r = await PLAY.handle(st, 'u', { op: 'rescue' });
    ok(r.ok && wheel.slices.some(s => s.chips === r.spin.chips) && r.wallet.chips === 9 + r.spin.chips, 'granted when under 10');
    const row = st.ledger[st.ledger.length - 1];
    ok(row.kind === 'rescueWheel' && row.amount === r.spin.chips, 'paid through a rescueWheel ledger row');
    ok(st.wallets.get('u').chips === st.ledgerSum('u'), 'ledger identity after rescue');
    const again = await PLAY.handle(st, 'u', { op: 'rescue' });
    ok(!again.ok && again.error === 'not_broke', 'no second spin once rescued');

    // Odds: the server's spins follow the published weights (crypto RNG, 20k spins).
    const counts = wheel.slices.map(() => 0), N = 20000, total = ECON.wheelTotal(wheel);
    const rich = await brokeStore(0, 500000), poor = await brokeStore(0, 0);
    for (let i = 0; i < N; i++) {
      const s = await PLAY.handle(rich, 'u', { op: 'rescue' });
      counts[s.spin.idx]++;
      const w = rich.wallets.get('u');   // spend it back to 0 to spin again
      await rich.commit('u', w.version, { chips: 0, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: -w.chips, kind: 'shop' }] });
    }
    let chi = 0;
    wheel.slices.forEach((s, i) => { const e = N * s.weight / total; chi += (counts[i] - e) ** 2 / e; });
    // 4 degrees of freedom: P(chi2 > 23.5) is about 1 in 10,000.
    ok(chi < 23.5, `rescue spin frequencies off the published weights: chi2 ${chi.toFixed(1)}`);

    // Hard rule 2: same seed, Diamond vs Lv1, identical prize sequence.
    const seqOf = async (store) => {
      const ri = seededInt(31), out = [];
      for (let i = 0; i < 200; i++) {
        const s = await PLAY.handle(store, 'u', { op: 'rescue' }, { randInt: ri });
        out.push(s.spin.chips);
        const w = store.wallets.get('u');
        await store.commit('u', w.version, { chips: 0, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: -w.chips, kind: 'shop' }] });
      }
      return out.join(',');
    };
    ok(await seqOf(await brokeStore(0, 500000)) === await seqOf(poor), 'rescue prizes differ by rank');
    report(`refused unless broke with nothing in play; pays via ledger; ${N} spins match the weights (chi2 ${chi.toFixed(1)}, 4 df); rank-blind`, f);
  }

  section('same game as the page');
  {
    const f = fail;
    for (const t of ['bj', 'fb']) {
      // Server path
      const st = memStore();
      await PLAY.handle(st, 'u', { op: 'state' });
      const rndA = mulberry32(99), riA = seededInt(4242);
      const serverRounds = [];
      let seq = 0;
      for (let i = 0; i < 300; i++) {
        let r = await PLAY.handle(st, 'u', { op: 'deal', table: t, seq, bet: 10 }, { randInt: riA });
        seq = r.view.seq;
        while (r.view.round) {
          const full = st.tables.get('u/' + t).round;   // server-side truth, to pick the same strategy move
          const a = r.view.round.phase === 'insurance' ? 'decline' : BJ.basicStrategy(full, st.wallets.get('u').chips);
          r = await PLAY.handle(st, 'u', { op: 'act', table: t, seq, action: a }, { randInt: riA });
          seq = r.view.seq;
        }
        serverRounds.push(r.view.last);
        const w = st.wallets.get('u');
        if (w.chips < 600) await st.commit('u', w.version, { chips: w.chips + 1000, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: 1000, kind: 'quests' }] });
      }
      // Direct engine path, the way the page drives it
      const rules = PLAY.TABLES[t], riB = seededInt(4242);
      let shoe = null, same = true;
      for (let i = 0; i < 300 && same; i++) {
        if (!shoe || BJ.needsShuffle(shoe)) shoe = BJ.newShoe(rules, riB);
        const round = BJ.startRound(shoe, 10, rules, { randInt: riB, side: {} });
        while (round.phase !== 'done') {
          const a = round.phase === 'insurance' ? 'decline' : BJ.basicStrategy(round, Infinity);
          BJ.act(round, shoe, a, Infinity, { randInt: riB });
        }
        const s = serverRounds[i];
        same = JSON.stringify(s.dealer) === JSON.stringify(round.dealer) &&
               JSON.stringify(s.hands.map(h => h.cards)) === JSON.stringify(round.hands.map(h => h.cards)) &&
               s.net === round.net;
        if (!same) console.log(`  round ${i}: server ${JSON.stringify(s.dealer)} net ${s.net}, engine ${JSON.stringify(round.dealer)} net ${round.net}`);
      }
      ok(same, t + ': server rounds identical to the engine driven directly');
    }
    report('300 rounds per table: identical cards and nets to driving blackjack-core.js directly', f);
  }

  section('three card poker');
  {
    const f = fail, st = memStore();
    await PLAY.handle(st, 'u', { op: 'state' });
    const deal = (bets, o) => PLAY.handle(st, 'u', Object.assign({ op: 'deal', table: 'tcp', seq: 0, bets }, o || {}));
    const cases = [
      [{ ante: 3 }, 'bad_bet'], [{ ante: 7 }, 'bad_bet'], [{ ante: -5 }, 'bad_bet'], [{ ante: 5.5 }, 'bad_bet'],
      [{ ante: '5' }, 'bad_bet'], [{}, 'bad_bet'], [{ ante: 0, pp: 0, scb: 0 }, 'bad_bet'],
      [{ ante: 5, jackpot: 5 }, 'bad_request'], [[5], 'bad_request'], [null, 'bad_request'],
      [{ ante: 505 }, 'over_limit'], [{ pp: 505 }, 'over_limit'],
      [{ ante: 500, pp: 500, scb: 5 }, 'not_enough_chips'],
    ];
    for (const [b, code] of cases) {
      const r = await deal(b);
      ok(!r.ok && r.error === code, `tcp deal ${JSON.stringify(b)} should be ${code}, got ${r.error}`);
    }
    ok((await deal({ ante: 5 }, { seq: 2 })).error === 'stale', 'stale seq refused');
    ok((await PLAY.handle(st, 'u', { op: 'act', table: 'tcp', seq: 0, action: 'play' })).error === 'no_round', 'act with no hand refused');
    ok(st.ledger.length === 1 && st.wallets.get('u').chips === 1000, 'refused requests wrote nothing');

    // Can't make the Play bet without the chips for it; folding is always allowed.
    let r = await deal({ ante: 400, pp: 400 });
    ok(r.ok && r.view.round && r.view.legal.play === false && r.view.legal.fold === true, 'play not offered with 200 chips vs a 400 ante');
    checkView(r, 'tcp deal');
    const st0 = await PLAY.handle(st, 'u', { op: 'state' });
    checkView(st0, 'state mid-hand');
    ok(st0.tables.tcp.round && st0.tables.tcp.round.dealer.every(c => c === null), 'state hides the dealer mid-hand');
    ok((await PLAY.handle(st, 'u', { op: 'act', table: 'tcp', seq: r.view.seq, action: 'hit' })).error === 'bad_request', 'blackjack action refused');
    const p = await PLAY.handle(st, 'u', { op: 'act', table: 'tcp', seq: r.view.seq, action: 'play' });
    ok(!p.ok && p.error === 'not_enough_chips', 'play without the chips refused');
    const d2 = await PLAY.handle(st, 'u', { op: 'deal', table: 'tcp', seq: r.view.seq, bets: { ante: 5 } });
    ok(!d2.ok && d2.error === 'round_in_progress', 'second deal mid-hand refused');
    const fo = await PLAY.handle(st, 'u', { op: 'act', table: 'tcp', seq: r.view.seq, action: 'fold' });
    ok(fo.ok && !fo.view.round && fo.view.last.result.outcome === 'fold' && fo.view.last.dealer.every(c => c !== null), 'fold settles and reveals');
    ok(st.wallets.get('u').chips === st.ledgerSum('u'), 'ledger identity after fold');

    // Side bets only: settles on the deal, no decision.
    r = await PLAY.handle(st, 'u', { op: 'deal', table: 'tcp', seq: fo.view.seq, bets: { pp: 5, scb: 5 } });
    ok(r.ok && !r.view.round && r.view.last.phase === 'done' && r.view.last.result.outcome === 'n/a', 'side bets only settle at once');

    // Chips in a TCP hand count against "broke" for the Rescue Wheel.
    const w = st.wallets.get('u');
    await st.commit('u', w.version, { chips: 55, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: 55 - w.chips, kind: 'shop' }] });   // 5 left on hand after a 50 ante
    r = await PLAY.handle(st, 'u', { op: 'deal', table: 'tcp', seq: r.view.seq, bets: { ante: 50 } });
    const sp = await PLAY.handle(st, 'u', { op: 'spin', wheel: 'rescue' });
    ok(r.ok && !sp.ok && sp.error === 'round_in_progress', 'rescue refused with chips in a TCP hand');
    report('validation, play needs chips, fold, side-bets-only, hidden dealer, chips in play count as not broke', f);
  }
  {
    const f = fail, st = memStore(), rnd = mulberry32(2024), randInt = seededInt(31337);
    const N = Math.max(2000, ROUNDS >> 1);
    let seq = 0, net = 0, folds = 0, plays = 0, sideOnly = 0, s = await PLAY.handle(st, 'p', { op: 'state' });
    for (let i = 0; i < N; i++) {
      const w = st.wallets.get('p');
      if (w.chips < 600) await st.commit('p', w.version, { chips: w.chips + 5000, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: 5000, kind: 'quests' }] });
      const pick = () => (rnd() < 0.3 ? 0 : 5 * (1 + Math.floor(rnd() * 10)));
      const bets = { ante: pick(), pp: pick(), scb: pick() };
      if (!bets.ante && !bets.pp && !bets.scb) bets.ante = 10;
      let r = await PLAY.handle(st, 'p', { op: 'deal', table: 'tcp', seq, bets }, { randInt });
      if (!r.ok) { ok(false, 'tcp deal refused: ' + r.message); break; }
      checkView(r, 'tcp deal');
      seq = r.view.seq;
      if (r.view.round) {
        ok(st.wallets.get('p').chips === st.ledgerSum('p'), 'ledger identity mid-hand');
        const full = st.tables.get('p/tcp').round;    // server truth, only to pick a sensible move
        const play = rnd() < 0.15 ? rnd() < 0.5 : TCP.eval3(...full.player).value >= TCP.Q64;
        if (play) plays++; else folds++;
        r = await PLAY.handle(st, 'p', { op: 'act', table: 'tcp', seq, action: play ? 'play' : 'fold' }, { randInt });
        if (!r.ok) { ok(false, 'tcp act refused: ' + r.message); break; }
        checkView(r, 'tcp act');
        seq = r.view.seq;
      } else sideOnly++;
      const last = r.view.last;
      ok(last && last.dealer.every(c => c !== null), 'finished hand fully revealed');
      // The server's result is exactly TCP.settle() on the revealed cards.
      const again = TCP.settle(last.bets, last.player, last.dealer, last.raised, TABLE_RULES.tcp);
      ok(JSON.stringify(again) === JSON.stringify(last.result), 'server result == TCP.settle on the same cards');
      net += last.result.net;
      const wc = st.wallets.get('p').chips;
      ok(wc === st.ledgerSum('p'), 'chips == sum(ledger)');
      const grants = st.ledger.filter(x => x.user === 'p' && x.account === 'chips' && !['opening', 'bet', 'payout'].includes(x.kind)).reduce((a, x) => a + x.amount, 0);
      ok(wc === TABLE_RULES.startingChips + grants + net, 'chips == opening + grants + game net');
      s = r;
      if (fail - f > 20) break;
    }
    const games = st.ledger.filter(x => x.user === 'p' && x.table_id === 'tcp' && (x.kind === 'bet' || x.kind === 'payout')).reduce((a, x) => a + x.amount, 0);
    ok(games === net, 'tcp bet + payout rows == sum of hand nets');
    ok(folds > 0 && plays > 0 && sideOnly > 0, 'fuzz reached plays, folds and side-bets-only hands');
    report(`fuzz: ${N} hands, ledger identity every request, result == TCP.settle, dealer never sent early (XP ${st.wallets.get('p').econ.xp})`, f);
  }
  {
    // Same game as the page: the page deals with TCP.dealHand(randInt) and settles with TCP.settle.
    const f = fail;
    async function serverHands(xp, chips) {
      const st = memStore();
      await PLAY.handle(st, 'u', { op: 'state' });
      const w = st.wallets.get('u');
      await st.commit('u', w.version, { chips, vault: 0, econ: Object.assign(w.econ, { xp }), ledger: chips !== w.chips ? [{ account: 'chips', amount: chips - w.chips, kind: 'quests' }] : [] });
      const ri = seededInt(8080), out = [];
      let seq = 0;
      for (let i = 0; i < 300; i++) {
        let r = await PLAY.handle(st, 'u', { op: 'deal', table: 'tcp', seq, bets: { ante: 10, pp: 5, scb: 5 } }, { randInt: ri });
        seq = r.view.seq;
        r = await PLAY.handle(st, 'u', { op: 'act', table: 'tcp', seq, action: i % 3 ? 'play' : 'fold' }, { randInt: ri });
        seq = r.view.seq;
        out.push(JSON.stringify([r.view.last.player, r.view.last.dealer, r.view.last.result.net]));
        const w2 = st.wallets.get('u');
        if (w2.chips < 200) await st.commit('u', w2.version, { chips: w2.chips + 1000, vault: 0, econ: w2.econ, ledger: [{ account: 'chips', amount: 1000, kind: 'quests' }] });
      }
      return out;
    }
    const ri = seededInt(8080), direct = [];
    for (let i = 0; i < 300; i++) {
      const { player, dealer } = TCP.dealHand(ri);
      direct.push(JSON.stringify([player, dealer, TCP.settle({ ante: 10, pp: 5, scb: 5 }, player, dealer, !!(i % 3), TABLE_RULES.tcp).net]));
    }
    const lv1 = await serverHands(0, 1000), diamond = await serverHands(500000, 200000);
    ok(lv1.every((x, i) => x === direct[i]), 'server hands identical to TCP.dealHand + TCP.settle driven directly');
    ok(lv1.every((x, i) => x === diamond[i]), 'Lv1 with 1,000 and Diamond with 200,000 got different hands');
    report('300 hands: same cards and nets as the page\'s code path; Lv1 vs Diamond identical (hard rule 2)', f);
  }


  section('pai gow');
  {
    const f = fail, st = memStore();
    await PLAY.handle(st, 'u', { op: 'state' });
    const deal = (bets, o) => PLAY.handle(st, 'u', Object.assign({ op: 'deal', table: 'pg', seq: 0, bets }, o || {}));
    const cases = [
      [{ ante: 10 }, 'bad_bet'], [{ ante: 30 }, 'bad_bet'], [{ ante: 0, bonus: 5 }, 'bad_bet'], [{ ante: 20, bonus: 3 }, 'bad_bet'],
      [{ ante: '20' }, 'bad_bet'], [{ ante: 20, pp: 5 }, 'bad_request'], [[20], 'bad_request'], [null, 'bad_request'],
      [{ ante: 520 }, 'over_limit'], [{ ante: 500, bonus: 500, hedge: 5 }, 'not_enough_chips'],
    ];
    for (const [b, code] of cases) {
      const r = await deal(b);
      ok(!r.ok && r.error === code, `pg deal ${JSON.stringify(b)} should be ${code}, got ${r.error}`);
    }
    ok((await PLAY.handle(st, 'u', { op: 'act', table: 'pg', seq: 0, high: [0, 1, 2, 3, 4], low: [5, 6] })).error === 'no_round', 'act with no hand refused');
    ok(st.ledger.length === 1 && st.wallets.get('u').chips === 1000, 'refused requests wrote nothing');
    let r = await deal({ ante: 100, bonus: 10, hedge: 5 });
    ok(r.ok && r.view.round && r.view.round.player.length === 7, 'deal shows seven cards');
    checkView(r, 'pg deal');
    const st0 = await PLAY.handle(st, 'u', { op: 'state' });
    checkView(st0, 'state mid-hand');
    ok(st0.tables.pg.round.dealer.every(c => c === null), 'state hides the dealer mid-hand');
    ok(st.wallets.get('u').chips === 1000 - 115 && st.wallets.get('u').chips === st.ledgerSum('u'), 'stake taken at the deal');
    const mine = r.view.round.player, seq = r.view.seq;
    const act = (high, low) => PLAY.handle(st, 'u', { op: 'act', table: 'pg', seq, high, low });
    const other = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 52].find(c => !mine.includes(c));
    ok((await act(mine.slice(0, 5), [mine[5], other])).error === 'bad_request', 'a card that isn\'t yours is refused');
    ok((await act(mine.slice(0, 4), mine.slice(4))).error === 'bad_request', 'a four-card high hand is refused');
    ok((await act(mine.slice(0, 5), [mine[5], mine[5]])).error === 'bad_request', 'a duplicated card is refused');
    const foul = PAIGOW.splits(mine).find(sp => !sp.ok);
    if (foul) ok((await act(foul.high, foul.low)).error === 'foul', 'a fouled hand (low outranks high) is refused');
    const d2 = await deal({ ante: 20 }, { seq });
    ok(!d2.ok && d2.error === 'round_in_progress', 'second deal mid-hand refused');
    const hw = PAIGOW.houseWay(mine);
    const done = await act(hw.high, hw.low);
    ok(done.ok && !done.view.round && done.view.last.dealer.every(c => c !== null), 'a legal split settles and reveals the dealer');
    ok(st.wallets.get('u').chips === st.ledgerSum('u'), 'ledger identity after settling');
    report('validation, hidden dealer, only your cards, fouls refused', f);
  }
  {
    const f = fail, st = memStore(), rnd = mulberry32(77), randInt = seededInt(4242);
    const N = Math.max(1500, ROUNDS >> 1);
    let seq = 0, net = 0;
    await PLAY.handle(st, 'p', { op: 'state' });
    for (let i = 0; i < N; i++) {
      const w = st.wallets.get('p');
      if (w.chips < 600) await st.commit('p', w.version, { chips: w.chips + 5000, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: 5000, kind: 'quests' }] });
      const bets = { ante: 20 * (1 + Math.floor(rnd() * 10)), bonus: rnd() < 0.5 ? 0 : 5 * (1 + Math.floor(rnd() * 4)), hedge: rnd() < 0.5 ? 0 : 5 };
      let r = await PLAY.handle(st, 'p', { op: 'deal', table: 'pg', seq, bets }, { randInt });
      if (!r.ok) { ok(false, 'pg deal refused: ' + r.message); break; }
      checkView(r, 'pg deal');
      seq = r.view.seq;
      // the player's own choice: usually the house way, sometimes any other legal split
      const cards = r.view.round.player, legal = PAIGOW.splits(cards).filter(sp => sp.ok);
      const sp = rnd() < 0.7 ? PAIGOW.houseWay(cards) : legal[Math.floor(rnd() * legal.length)];
      r = await PLAY.handle(st, 'p', { op: 'act', table: 'pg', seq, high: sp.high, low: sp.low }, { randInt });
      if (!r.ok) { ok(false, 'pg act refused: ' + r.message); break; }
      checkView(r, 'pg act');
      seq = r.view.seq;
      const last = r.view.last;
      const again = PAIGOW.settle(last.bets, last.split, last.dealer, TABLE_RULES.paigow);
      ok(JSON.stringify(again) === JSON.stringify(last.result), 'server result == PAIGOW.settle on the same cards');
      net += last.result.net;
      const wc = st.wallets.get('p').chips;
      ok(wc === st.ledgerSum('p'), 'chips == sum(ledger)');
      const grants = st.ledger.filter(x => x.user === 'p' && x.account === 'chips' && !['opening', 'bet', 'payout'].includes(x.kind)).reduce((a, x) => a + x.amount, 0);
      ok(wc === TABLE_RULES.startingChips + grants + net, 'chips == opening + grants + game net');
      if (fail - f > 20) break;
    }
    const games = st.ledger.filter(x => x.user === 'p' && x.table_id === 'pg' && (x.kind === 'bet' || x.kind === 'payout')).reduce((a, x) => a + x.amount, 0);
    ok(games === net, 'pg bet + payout rows == sum of hand nets');
    report(`fuzz: ${N} hands, ledger identity every request, result == PAIGOW.settle, dealer never sent early`, f);
  }
  {
    // Same game as the page; and the deal is indifferent to who you are (hard rule 2).
    const f = fail;
    async function serverHands(xp, chips) {
      const st = memStore();
      await PLAY.handle(st, 'u', { op: 'state' });
      const w = st.wallets.get('u');
      await st.commit('u', w.version, { chips, vault: 0, econ: Object.assign(w.econ, { xp }), ledger: chips !== w.chips ? [{ account: 'chips', amount: chips - w.chips, kind: 'quests' }] : [] });
      const ri = seededInt(9090), out = [];
      let seq = 0;
      for (let i = 0; i < 200; i++) {
        let r = await PLAY.handle(st, 'u', { op: 'deal', table: 'pg', seq, bets: { ante: 20, bonus: 5, hedge: 5 } }, { randInt: ri });
        seq = r.view.seq;
        const sp = PAIGOW.houseWay(r.view.round.player);
        r = await PLAY.handle(st, 'u', { op: 'act', table: 'pg', seq, high: sp.high, low: sp.low }, { randInt: ri });
        seq = r.view.seq;
        out.push(JSON.stringify([r.view.last.player, r.view.last.dealer, r.view.last.result.net]));
        const w2 = st.wallets.get('u');
        if (w2.chips < 200) await st.commit('u', w2.version, { chips: w2.chips + 1000, vault: 0, econ: w2.econ, ledger: [{ account: 'chips', amount: 1000, kind: 'quests' }] });
      }
      return out;
    }
    const ri = seededInt(9090), direct = [];
    for (let i = 0; i < 200; i++) {
      const { player, dealer } = PAIGOW.dealHand(ri);
      direct.push(JSON.stringify([player, dealer, PAIGOW.settle({ ante: 20, bonus: 5, hedge: 5 }, PAIGOW.houseWay(player), dealer, TABLE_RULES.paigow).net]));
    }
    const lv1 = await serverHands(0, 1000), diamond = await serverHands(500000, 200000);
    ok(lv1.every((x, i) => x === direct[i]), 'server hands identical to PAIGOW.dealHand + settle driven directly');
    ok(lv1.every((x, i) => x === diamond[i]), 'Lv1 with 1,000 and Diamond with 200,000 got different hands');
    report('200 hands: same cards and nets as the page\'s code path; Lv1 vs Diamond identical (hard rule 2)', f);
  }

  section('baccarat');
  {
    const f = fail, st = memStore();
    await PLAY.handle(st, 'u', { op: 'state' });
    const deal = (bets, o) => PLAY.handle(st, 'u', Object.assign({ op: 'deal', table: 'bc', seq: 0, bets }, o || {}));
    const cases = [
      [{ player: 5 }, 'bad_bet'], [{ banker: 30 }, 'bad_bet'], [{ player: 10, banker: 20 }, 'bad_bet'], [{}, 'bad_bet'],
      [{ tie: 3 }, 'bad_bet'], [{ player: '10' }, 'bad_bet'], [{ player: 10, side: 5 }, 'bad_request'], [[10], 'bad_request'], [null, 'bad_request'],
      [{ player: 600 }, 'over_limit'], [{ player: 500, tie: 500, playerPair: 100 }, 'not_enough_chips'],
    ];
    for (const [b, code] of cases) {
      const r = await deal(b);
      ok(!r.ok && r.error === code, `bc deal ${JSON.stringify(b)} should be ${code}, got ${r.error}`);
    }
    ok((await PLAY.handle(st, 'u', { op: 'act', table: 'bc', seq: 0 })).error === 'bad_request', 'no act at baccarat');
    ok(st.ledger.length === 1 && st.wallets.get('u').chips === 1000, 'refused requests wrote nothing');
    const r = await deal({ banker: 100, tie: 10 });
    ok(r.ok && r.view.last && r.view.road.length === 1 && r.view.last.player.length >= 2, 'one request deals and settles a hand');
    ok(st.wallets.get('u').chips === 1000 + r.view.last.result.net && st.wallets.get('u').chips === st.ledgerSum('u'), 'paid through the ledger');
    ok((await deal({ banker: 100 })).error === 'stale', 'a stale seq is refused');
    report('validation, one side only, table limit, one request per hand', f);
  }
  {
    const f = fail, st = memStore(), rnd = mulberry32(41), randInt = seededInt(6161);
    const N = Math.max(3000, ROUNDS), R = TABLE_RULES.baccarat;
    let seq = 0, net = 0;
    await PLAY.handle(st, 'p', { op: 'state' });
    for (let i = 0; i < N; i++) {
      const w = st.wallets.get('p');
      if (w.chips < 600) await st.commit('p', w.version, { chips: w.chips + 5000, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: 5000, kind: 'quests' }] });
      const bets = {};
      bets[rnd() < 0.5 ? 'player' : 'banker'] = rnd() < 0.5 ? 20 : 100;
      if (rnd() < 0.3) bets.tie = 5;
      if (rnd() < 0.2) bets.playerPair = 5;
      if (rnd() < 0.2) bets.bankerPair = 10;
      const r = await PLAY.handle(st, 'p', { op: 'deal', table: 'bc', seq, bets }, { randInt });
      if (!r.ok) { ok(false, 'bc deal refused: ' + r.message); break; }
      seq = r.view.seq;
      const L = r.view.last, hand = { player: L.player, banker: L.banker, p: BACCARAT.total(L.player), b: BACCARAT.total(L.banker) };
      hand.winner = hand.p > hand.b ? 'player' : hand.b > hand.p ? 'banker' : 'tie';
      const again = BACCARAT.settle(L.bets, Object.assign(hand, { natural: L.result.natural }), R);
      ok(JSON.stringify(again) === JSON.stringify(L.result), 'server result == BACCARAT.settle on the same cards');
      net += L.result.net;
      const wc = st.wallets.get('p').chips;
      ok(wc === st.ledgerSum('p'), 'chips == sum(ledger)');
      const grants = st.ledger.filter(x => x.user === 'p' && x.account === 'chips' && !['opening', 'bet', 'payout'].includes(x.kind)).reduce((a, x) => a + x.amount, 0);
      ok(wc === TABLE_RULES.startingChips + grants + net, 'chips == opening + grants + game net');
      if (fail - f > 20) break;
    }
    const games = st.ledger.filter(x => x.user === 'p' && x.table_id === 'bc' && (x.kind === 'bet' || x.kind === 'payout')).reduce((a, x) => a + x.amount, 0);
    ok(games === net, 'bc bet + payout rows == sum of hand nets');
    report(`fuzz: ${N} hands, ledger identity every request, result == BACCARAT.settle`, f);
  }
  {
    const f = fail, R = TABLE_RULES.baccarat;
    async function serverHands(xp, chips) {
      const st = memStore();
      await PLAY.handle(st, 'u', { op: 'state' });
      const w = st.wallets.get('u');
      await st.commit('u', w.version, { chips, vault: 0, econ: Object.assign(w.econ, { xp }), ledger: chips !== w.chips ? [{ account: 'chips', amount: chips - w.chips, kind: 'quests' }] : [] });
      const ri = seededInt(8181), out = [];
      let seq = 0;
      for (let i = 0; i < 300; i++) {
        const r = await PLAY.handle(st, 'u', { op: 'deal', table: 'bc', seq, bets: { banker: 20, playerPair: 5 } }, { randInt: ri });
        seq = r.view.seq;
        out.push(JSON.stringify([r.view.last.player, r.view.last.banker, r.view.last.result.net]));
        const w2 = st.wallets.get('u');
        if (w2.chips < 200) await st.commit('u', w2.version, { chips: w2.chips + 1000, vault: 0, econ: w2.econ, ledger: [{ account: 'chips', amount: 1000, kind: 'quests' }] });
      }
      return out;
    }
    const ri = seededInt(8181), direct = [];
    for (let i = 0; i < 300; i++) {
      const h = BACCARAT.deal(R, ri);
      direct.push(JSON.stringify([h.player, h.banker, BACCARAT.settle({ banker: 20, playerPair: 5 }, h, R).net]));
    }
    const lv1 = await serverHands(0, 1000), diamond = await serverHands(500000, 200000);
    ok(lv1.every((x, i) => x === direct[i]), 'server hands identical to BACCARAT.deal + settle driven directly');
    ok(lv1.every((x, i) => x === diamond[i]), 'Lv1 with 1,000 and Diamond with 200,000 got different hands');
    report('300 hands: same cards and nets as the page\'s code path; Lv1 vs Diamond identical (hard rule 2)', f);
  }

  section('craps');
  {
    const f = fail, st = memStore();
    await PLAY.handle(st, 'u', { op: 'state' });
    const roll = (bets, o) => PLAY.handle(st, 'u', Object.assign({ op: 'deal', table: 'cr', seq: 0, bets }, o || {}));
    const cases = [
      [{ pass: 7 }, 'bad_bet'], [{}, 'bad_bet'], [{ come: 5 }, 'bad_bet'], [{ passOdds: 10 }, 'bad_bet'], [{ place6: 10 }, 'bad_bet'],
      [{ foo: 5 }, 'bad_bet'], [{ pass: '10' }, 'bad_bet'], [{ come6: 10 }, 'bad_bet'], [[10], 'bad_request'], [null, 'bad_request'],
      [{ place6: 600 }, 'over_limit'], [{ pass: 500, place4: 500, field: 5 }, 'not_enough_chips'],
    ];
    for (const [b, code] of cases) {
      const r = await roll(b);
      ok(!r.ok && r.error === code, `cr roll ${JSON.stringify(b)} should be ${code}, got ${r.error}`);
    }
    ok(st.ledger.length === 1 && st.wallets.get('u').chips === 1000, 'refused requests wrote nothing');
    const r = await roll({ pass: 10, field: 5 });
    ok(r.ok && r.view.last && r.view.last.dice.length === 2 && r.view.recent.length === 1, 'one request rolls the dice');
    const L = r.view.last;
    ok(st.wallets.get('u').chips === 1000 - 15 + L.returned && st.wallets.get('u').chips === st.ledgerSum('u'), 'paid through the ledger');
    ok(!('refs' in r.view) && !JSON.stringify(r.view).includes('cr:'), 'ledger refs stay server-side');
    ok((await roll({ pass: 10 })).error === 'stale', 'a stale seq is refused');
    report('validation, table limit, chips, one request a roll', f);
  }
  {
    // take-downs: act sets the layout without rolling; chips come back on the stack's own ref
    const f = fail, st = memStore(), ri = seededInt(77);
    await PLAY.handle(st, 'u', { op: 'state' });
    let seq = 0, r, guard = 0;
    do {   // roll until a point is on, with a place bet and a hardway up
      const v = r ? r.view : { point: null, bets: {} };
      const want = Object.assign({}, v.bets, v.point === null ? { pass: 10 } : {}, { place8: 12, hard10: 2 });
      r = await PLAY.handle(st, 'u', { op: 'deal', table: 'cr', seq, bets: want }, { randInt: ri });
      seq = r.view.seq;
    } while (r.ok && (r.view.point === null || !r.view.bets.pass || !r.view.bets.place8) && guard++ < 200);
    ok(r.ok && r.view.point && r.view.bets.pass === 10 && r.view.bets.place8 === 12, 'a point on, a pass bet and a place bet up');
    const w0 = st.wallets.get('u').chips, keep = { pass: 10 };
    let bad = await PLAY.handle(st, 'u', { op: 'act', table: 'cr', seq, bets: {} });
    ok(!bad.ok && bad.error === 'bad_bet', 'the pass line can\'t come down with a point on');
    const t = await PLAY.handle(st, 'u', { op: 'act', table: 'cr', seq, bets: keep });
    const back = (r.view.bets.place8 || 0) + (r.view.bets.hard10 || 0);
    ok(t.ok && JSON.stringify(t.view.bets) === JSON.stringify(keep) && st.wallets.get('u').chips === w0 + back, 'take down: the place bet and hardway come back');
    ok(t.view.point === r.view.point && t.view.rounds === r.view.rounds, 'a take-down rolls nothing');
    const refs = new Map();
    for (const x of st.ledger.filter(x => x.user === 'u' && x.table_id === 'cr')) refs.set(x.ref, (refs.get(x.ref) || 0) + x.amount);
    const tbl = st.tables.get('u/cr').cr;
    ok(Object.keys(tbl.refs).length === 1 && refs.get(tbl.refs.pass) === -10, 'the pass bet still owns its ref; nothing else is open');
    bad = await PLAY.handle(st, 'u', { op: 'act', table: 'cr', seq: t.view.seq, bets: { pass: 10, passOdds: 31 } });
    ok(!bad.ok && bad.error === 'bad_bet', 'odds must be in their steps and under the maximum (31 is neither on any point)');
    report('take-downs: only what may come down, on its own ref, nothing rolled', f);
  }
  {
    const f = fail, st = memStore(), rnd = mulberry32(43), randInt = seededInt(6262);
    const N = Math.max(4000, ROUNDS), R = TABLE_RULES.craps;
    let seq = 0, net = 0, view = { point: null, bets: {} }, downs = 0;
    await PLAY.handle(st, 'p', { op: 'state' });
    for (let i = 0; i < N; i++) {
      const w = st.wallets.get('p');
      if (w.chips < 800) await st.commit('p', w.version, { chips: w.chips + 5000, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: 5000, kind: 'quests' }] });
      // a legal layout from the table: line or come, odds, a few others
      const want = Object.assign({}, view.bets);
      if (view.point === null) { if (rnd() < 0.7) want[rnd() < 0.7 ? 'pass' : 'dp'] = 10; }
      else {
        if (want.pass && rnd() < 0.6) want.passOdds = R.oddsMax[view.point] * want.pass;
        if (want.dp && rnd() < 0.6) want.dpOdds = 60 - 60 % CRAPS.stepFor(CRAPS.LAY[view.point]);
        if (rnd() < 0.4) want[rnd() < 0.7 ? 'come' : 'dc'] = 5;
      }
      for (const n of CRAPS.POINTS) if (want['come' + n] && rnd() < 0.5) want['comeOdds' + n] = 10 - 10 % CRAPS.stepFor(CRAPS.TAKE[n]);
      for (const k of ['place6', 'place5', 'hard8', 'field', 'yo', 'any7']) if (rnd() < 0.15) want[k] = R.bets[k].min * (1 + Math.floor(rnd() * 3));
      for (const k of Object.keys(want)) if (!/^(come|dc)\d/.test(k) && !((k === 'pass' || k === 'dp') && view.point) && rnd() < 0.05) delete want[k];
      for (const k of Object.keys(want)) if (CRAPS.isOdds(k)) { const o = CRAPS.oddsBase(k, view.point); if (!o.n || !want[o.base]) delete want[k]; }
      if (!CRAPS.sum(CRAPS.clean(want))) want.field = 5;
      if (rnd() < 0.03) {   // a take-down instead of a roll
        const keep = {};
        for (const k of Object.keys(view.bets)) if (/^(come|dc)\d/.test(k) || ((k === 'pass' || k === 'dp') && view.point)) keep[k] = view.bets[k];
        const c0 = st.wallets.get('p').chips;
        const r = await PLAY.handle(st, 'p', { op: 'act', table: 'cr', seq, bets: keep });
        if (!r.ok) { ok(false, 'cr take-down refused: ' + r.message); break; }
        ok(st.wallets.get('p').chips === c0 + CRAPS.sum(view.bets) - CRAPS.sum(keep), 'take-down returns exactly what came down');
        seq = r.view.seq; view = r.view; downs++;
        continue;
      }
      const before = { point: view.point, bets: view.bets };
      const r = await PLAY.handle(st, 'p', { op: 'deal', table: 'cr', seq, bets: want }, { randInt });
      if (!r.ok) { ok(false, `cr roll refused: ${r.message} ${JSON.stringify(want)} on ${JSON.stringify(before)}`); break; }
      checkView(r, 'craps');
      seq = r.view.seq; view = r.view;
      const L = r.view.last;
      const again = CRAPS.roll({ point: before.point, bets: CRAPS.clean(want) }, L.dice, R);
      ok(JSON.stringify(again.results) === JSON.stringify(L.results) && again.point === view.point &&
         JSON.stringify(again.bets) === JSON.stringify(view.bets) && again.net === L.net, 'server result == CRAPS.roll on the same dice');
      net += L.net;
      const wc = st.wallets.get('p').chips;
      ok(wc === st.ledgerSum('p'), 'chips == sum(ledger)');
      const grants = st.ledger.filter(x => x.user === 'p' && x.account === 'chips' && !['opening', 'bet', 'payout'].includes(x.kind)).reduce((a, x) => a + x.amount, 0);
      ok(wc + CRAPS.sum(view.bets) === TABLE_RULES.startingChips + grants + net, 'chips + layout == opening + grants + game net');
      if (fail - f > 20) break;
    }
    // every stack's rows: settled stacks net to their bets' results; open stacks hold exactly what's on the table
    const tbl = st.tables.get('p/cr').cr, rows = new Map();
    for (const x of st.ledger.filter(x => x.user === 'p' && x.table_id === 'cr')) rows.set(x.ref, (rows.get(x.ref) || 0) + x.amount);
    ok(Object.entries(tbl.refs).every(([k, ref]) => rows.get(ref) <= -tbl.bets[k] || /^(come|dc)\d/.test(k)), 'an open stack has at least its chips down');
    const games = [...rows.values()].reduce((a, x) => a + x, 0);
    ok(games + CRAPS.sum(view.bets) === net, 'cr bet + payout rows + layout == sum of roll nets');
    ok(new Set(Object.values(tbl.refs)).size === Object.keys(tbl.refs).length, 'every stack on the table has its own ref');
    report(`fuzz: ${N} requests (${downs} take-downs), ledger identity every request, result == CRAPS.roll`, f);
  }
  {
    const f = fail, R = TABLE_RULES.craps;
    const next = (v) => Object.assign({}, v.bets, v.point === null ? { pass: 5 } : {}, { field: 5 });
    async function serverRolls(xp, chips) {
      const st = memStore();
      await PLAY.handle(st, 'u', { op: 'state' });
      const w = st.wallets.get('u');
      await st.commit('u', w.version, { chips, vault: 0, econ: Object.assign(w.econ, { xp }), ledger: chips !== w.chips ? [{ account: 'chips', amount: chips - w.chips, kind: 'quests' }] : [] });
      const ri = seededInt(9191), out = [];
      let seq = 0, v = { point: null, bets: {} };
      for (let i = 0; i < 300; i++) {
        const r = await PLAY.handle(st, 'u', { op: 'deal', table: 'cr', seq, bets: next(v) }, { randInt: ri });
        seq = r.view.seq; v = r.view;
        out.push(JSON.stringify([r.view.last.dice, r.view.last.net]));
        const w2 = st.wallets.get('u');
        if (w2.chips < 200) await st.commit('u', w2.version, { chips: w2.chips + 1000, vault: 0, econ: w2.econ, ledger: [{ account: 'chips', amount: 1000, kind: 'quests' }] });
      }
      return out;
    }
    const ri = seededInt(9191), direct = [];
    let s = { point: null, bets: {} };
    for (let i = 0; i < 300; i++) {
      const res = CRAPS.roll({ point: s.point, bets: next(s) }, CRAPS.dice(ri), R);
      direct.push(JSON.stringify([res.dice, res.net]));
      s = { point: res.point, bets: res.bets };
    }
    const lv1 = await serverRolls(0, 1000), diamond = await serverRolls(500000, 200000);
    ok(lv1.every((x, i) => x === direct[i]), 'server rolls identical to CRAPS.dice + roll driven directly');
    ok(lv1.every((x, i) => x === diamond[i]), 'Lv1 with 1,000 and Diamond with 200,000 got different rolls');
    report('300 rolls: same dice and nets as the page\'s code path; Lv1 vs Diamond identical (hard rule 2)', f);
  }

  section('video poker');
  {
    const f = fail, st = memStore();
    await PLAY.handle(st, 'u', { op: 'state' });
    const deal = (bet, o) => PLAY.handle(st, 'u', Object.assign({ op: 'deal', table: 'vp', seq: 0, bet }, o || {}));
    const cases = [
      [{ machine: 'jacks', coins: 0, denom: 1 }, 'bad_bet'], [{ machine: 'jacks', coins: 6, denom: 1 }, 'bad_bet'],
      [{ machine: 'jacks', coins: 2.5, denom: 1 }, 'bad_bet'], [{ machine: 'jacks', coins: 1, denom: 2 }, 'bad_bet'],
      [{ machine: 'nope', coins: 1, denom: 1 }, 'bad_bet'], [{ machine: 'jacks', coins: '5', denom: 1 }, 'bad_bet'],
      [[1], 'bad_request'], [null, 'bad_request'],
      [{ machine: 'ddb', coins: 5, denom: 250 }, 'over_limit'],   // 1,250 > Bronze's 500
    ];
    for (const [b, code] of cases) {
      const r = await deal(b);
      ok(!r.ok && r.error === code, `vp deal ${JSON.stringify(b)} should be ${code}, got ${r.error}`);
    }
    ok((await PLAY.handle(st, 'u', { op: 'act', table: 'vp', seq: 0, held: [true, true, true, true, true] })).error === 'no_round', 'draw with no hand refused');
    ok(st.ledger.length === 1 && st.wallets.get('u').chips === 1000, 'refused requests wrote nothing');
    let r = await deal({ machine: 'bonus', coins: 5, denom: 25 });
    ok(r.ok && r.view.round && r.view.round.hand.length === 5 && !('draws' in r.view.round), 'deal shows five cards, never the replacements');
    checkView(r, 'vp deal');
    const st0 = await PLAY.handle(st, 'u', { op: 'state' });
    checkView(st0, 'state mid-hand');
    ok(!JSON.stringify(st0).includes('"draws"'), 'state never carries the replacement cards');
    ok(st.wallets.get('u').chips === 1000 - 125 && st.wallets.get('u').chips === st.ledgerSum('u'), 'stake taken at the deal');
    const seq = r.view.seq;
    for (const bad of [[true, true], [1, 0, 0, 0, 0], 'all', null, [true, true, true, true, true, true]]) {
      ok((await PLAY.handle(st, 'u', { op: 'act', table: 'vp', seq, held: bad })).error === 'bad_request', 'bad hold refused: ' + JSON.stringify(bad));
    }
    ok((await deal({ machine: 'jacks', coins: 1, denom: 1 }, { seq })).error === 'round_in_progress', 'second deal mid-hand refused');
    const hand = r.view.round.hand;
    const done = await PLAY.handle(st, 'u', { op: 'act', table: 'vp', seq, held: [true, false, true, false, false] });
    ok(done.ok && !done.view.round && done.view.last.final.length === 5, 'the draw settles');
    ok(done.view.last.final[0] === hand[0] && done.view.last.final[2] === hand[2], 'held cards stay');
    ok(st.wallets.get('u').chips === st.ledgerSum('u'), 'ledger identity after the draw');
    report('validation, replacements never sent, holds checked, table limit', f);
  }
  {
    const f = fail, st = memStore(), rnd = mulberry32(31), randInt = seededInt(5151);
    const N = Math.max(3000, ROUNDS);
    const R = TABLE_RULES.videoPoker, ids = Object.keys(R.machines);
    let seq = 0, net = 0;
    await PLAY.handle(st, 'p', { op: 'state' });
    for (let i = 0; i < N; i++) {
      const w = st.wallets.get('p');
      if (w.chips < 600) await st.commit('p', w.version, { chips: w.chips + 5000, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: 5000, kind: 'quests' }] });
      const bet = { machine: ids[Math.floor(rnd() * ids.length)], coins: 1 + Math.floor(rnd() * 5), denom: R.denoms[Math.floor(rnd() * 4)] };
      let r = await PLAY.handle(st, 'p', { op: 'deal', table: 'vp', seq, bet }, { randInt });
      if (!r.ok) { ok(false, 'vp deal refused: ' + r.message); break; }
      checkView(r, 'vp deal');
      seq = r.view.seq;
      const held = [0, 1, 2, 3, 4].map(() => rnd() < 0.4);
      r = await PLAY.handle(st, 'p', { op: 'act', table: 'vp', seq, held }, { randInt });
      if (!r.ok) { ok(false, 'vp act refused: ' + r.message); break; }
      checkView(r, 'vp act');
      seq = r.view.seq;
      const last = r.view.last;
      ok(JSON.stringify(last.held) === JSON.stringify(held) && last.final.every((c, k) => !held[k] || c === last.hand[k]), 'the server kept the held cards');
      const again = VPOKER.settle(last.bet, last.final, R);
      ok(JSON.stringify(again) === JSON.stringify(last.result), 'server result == VPOKER.settle on the same cards');
      net += last.result.net;
      const wc = st.wallets.get('p').chips;
      ok(wc === st.ledgerSum('p'), 'chips == sum(ledger)');
      const grants = st.ledger.filter(x => x.user === 'p' && x.account === 'chips' && !['opening', 'bet', 'payout'].includes(x.kind)).reduce((a, x) => a + x.amount, 0);
      ok(wc === TABLE_RULES.startingChips + grants + net, 'chips == opening + grants + game net');
      if (fail - f > 20) break;
    }
    const games = st.ledger.filter(x => x.user === 'p' && x.table_id === 'vp' && (x.kind === 'bet' || x.kind === 'payout')).reduce((a, x) => a + x.amount, 0);
    ok(games === net, 'vp bet + payout rows == sum of hand nets');
    report(`fuzz: ${N} hands, ledger identity every request, result == VPOKER.settle, replacements never sent`, f);
  }
  {
    // Same game as the page; and the deal is indifferent to who you are (hard rule 2).
    const f = fail, R = TABLE_RULES.videoPoker;
    const holdOf = (i) => [0, 1, 2, 3, 4].map(k => ((i * 7 + k * 3) % 5) < 2);
    async function serverHands(xp, chips) {
      const st = memStore();
      await PLAY.handle(st, 'u', { op: 'state' });
      const w = st.wallets.get('u');
      await st.commit('u', w.version, { chips, vault: 0, econ: Object.assign(w.econ, { xp }), ledger: chips !== w.chips ? [{ account: 'chips', amount: chips - w.chips, kind: 'quests' }] : [] });
      const ri = seededInt(7171), out = [];
      let seq = 0;
      for (let i = 0; i < 300; i++) {
        let r = await PLAY.handle(st, 'u', { op: 'deal', table: 'vp', seq, bet: { machine: 'ddb', coins: 5, denom: 5 } }, { randInt: ri });
        seq = r.view.seq;
        r = await PLAY.handle(st, 'u', { op: 'act', table: 'vp', seq, held: holdOf(i) }, { randInt: ri });
        seq = r.view.seq;
        out.push(JSON.stringify([r.view.last.hand, r.view.last.final, r.view.last.result.net]));
        const w2 = st.wallets.get('u');
        if (w2.chips < 200) await st.commit('u', w2.version, { chips: w2.chips + 1000, vault: 0, econ: w2.econ, ledger: [{ account: 'chips', amount: 1000, kind: 'quests' }] });
      }
      return out;
    }
    const ri = seededInt(7171), direct = [];
    for (let i = 0; i < 300; i++) {
      const { hand, draws } = VPOKER.deal(ri);
      const final = VPOKER.draw(hand, holdOf(i), draws);
      direct.push(JSON.stringify([hand, final, VPOKER.settle({ machine: 'ddb', coins: 5, denom: 5 }, final, R).net]));
    }
    const lv1 = await serverHands(0, 1000), diamond = await serverHands(500000, 200000);
    ok(lv1.every((x, i) => x === direct[i]), 'server hands identical to VPOKER.deal + draw + settle driven directly');
    ok(lv1.every((x, i) => x === diamond[i]), 'Lv1 with 1,000 and Diamond with 200,000 got different hands');
    report('300 hands: same cards and nets as the page\'s code path; Lv1 vs Diamond identical (hard rule 2)', f);
  }

  section('slots');
  {
    const f = fail, st = memStore();
    await PLAY.handle(st, 'u', { op: 'state' });
    const spin = (t, o) => PLAY.handle(st, 'u', Object.assign({ op: 'deal', table: t, seq: 0, level: 5 }, o || {}));
    const cases = [
      ['slot_gilded', { level: 7 }, 'bad_bet'], ['slot_gilded', { level: 0 }, 'bad_bet'], ['slot_gilded', { level: '5' }, 'bad_bet'],
      ['slot_galleon', { level: 1.5 }, 'bad_bet'], ['slot_galleon', { level: 26 }, 'over_limit'],   // 26 x 20 lines = 520 > 500
      ['slot_lantern', { level: 21 }, 'over_limit'], ['slot_nope', {}, 'bad_request'],
      ['slot_gilded', { op: 'act', action: 'hit' }, 'bad_request'], ['slot_gilded', { seq: 4 }, 'stale'],
    ];
    for (const [t, o, code] of cases) {
      const r = await spin(t, o);
      ok(!r.ok && r.error === code, `${t} ${JSON.stringify(o)} should be ${code}, got ${r.error}`);
    }
    ok(st.ledger.length === 1 && st.wallets.get('u').chips === 1000, 'refused spins wrote nothing');
    const s0 = await PLAY.handle(st, 'u', { op: 'state' });
    ok(SLOTS.MACHINE_IDS.every(id => s0.tables['slot_' + id] && s0.tables['slot_' + id].seq === 0), 'state lists every machine');
    report('bad levels, table limit per spin, unknown machine, no actions, stale seq', f);
  }
  {
    const f = fail, st = memStore(), randInt = seededInt(9001);
    await PLAY.handle(st, 'p', { op: 'state' });
    const N = Math.max(3000, ROUNDS >> 1);
    let net = 0, freeSeen = 0, paid = 0;
    const seq = {};
    for (const id of SLOTS.MACHINE_IDS) seq[id] = 0;
    for (let i = 0; i < N; i++) {
      const id = SLOTS.MACHINE_IDS[i % SLOTS.MACHINE_IDS.length], t = 'slot_' + id, m = SLOTS.MACHINES[id];
      const w = st.wallets.get('p');
      if (w.chips < 600) await st.commit('p', w.version, { chips: w.chips + 5000, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: 5000, kind: 'quests' }] });
      const wasFree = (st.tables.get('p/' + t) || {}).free;
      const level = m.kind === 'classic' ? 5 * (1 + (i % 4)) : 1 + (i % 3);
      const r = await PLAY.handle(st, 'p', { op: 'deal', table: t, seq: seq[id], level }, { randInt });
      if (!r.ok) { ok(false, 'spin refused: ' + r.message); break; }
      seq[id] = r.view.seq;
      const res = r.view.last;
      if (wasFree) { freeSeen++; ok(res.cost === 0 && res.mult === (m.free.climb ? wasFree.mult : m.free.mult), 'free spin charged or lost its multiplier'); }
      else { paid++; ok(res.cost === SLOTS.totalBet(m, level), 'paid spin cost'); }
      ok(res.win === SLOTS.payOf(m, Int8Array.from(res.grid)) * (wasFree ? wasFree.level : level) * res.mult, 'server win == payOf x bet x mult');
      net += res.win - res.cost;
      const wc = st.wallets.get('p').chips;
      ok(wc === st.ledgerSum('p'), 'chips == sum(ledger)');
      const grants = st.ledger.filter(x => x.user === 'p' && x.account === 'chips' && !['opening', 'bet', 'payout'].includes(x.kind)).reduce((a, x) => a + x.amount, 0);
      ok(wc === TABLE_RULES.startingChips + grants + net, 'chips == opening + grants + game net');
      if (fail - f > 20) break;
    }
    ok(freeSeen > 0, 'fuzz reached free spins');
    report(`fuzz: ${N} spins (${freeSeen} free) over ${SLOTS.MACHINE_IDS.length} machines: ledger identity every spin, free spins free, win == payOf`, f);
  }
  {
    // Same game as the page (SLOTS.play with the same RNG), and hard rule 2.
    const f = fail;
    async function serverSpins(xp, chips) {
      const st = memStore();
      await PLAY.handle(st, 'u', { op: 'state' });
      const w = st.wallets.get('u');
      await st.commit('u', w.version, { chips, vault: 0, econ: Object.assign(w.econ, { xp }), ledger: chips !== w.chips ? [{ account: 'chips', amount: chips - w.chips, kind: 'quests' }] : [] });
      const ri = seededInt(777), out = [];
      for (const id of SLOTS.MACHINE_IDS) {
        let seq = 0;
        const level = SLOTS.MACHINES[id].kind === 'classic' ? 5 : 1;
        for (let i = 0; i < 300 || (st.tables.get('u/slot_' + id) || {}).free; i++) {
          const r = await PLAY.handle(st, 'u', { op: 'deal', table: 'slot_' + id, seq, level }, { randInt: ri });
          seq = r.view.seq;
          out.push(r.view.last.stops.join(',') + ':' + r.view.last.win);
          const w2 = st.wallets.get('u');
          if (w2.chips < 200) await st.commit('u', w2.version, { chips: w2.chips + 1000, vault: 0, econ: w2.econ, ledger: [{ account: 'chips', amount: 1000, kind: 'quests' }] });
        }
      }
      return out;
    }
    const ri = seededInt(777), direct = [];
    for (const id of SLOTS.MACHINE_IDS) {
      const m = SLOTS.MACHINES[id], level = m.kind === 'classic' ? 5 : 1;
      let free = null;
      for (let i = 0; i < 300 || free; i++) { const r = SLOTS.play(m, level, free, ri); free = r.free; direct.push(r.stops.join(',') + ':' + r.win); }
    }
    const lv1 = await serverSpins(0, 1000), diamond = await serverSpins(500000, 200000);
    ok(lv1.length === direct.length && lv1.every((x, i) => x === direct[i]), 'server spins identical to SLOTS.play driven directly');
    ok(lv1.length === diamond.length && lv1.every((x, i) => x === diamond[i]), 'Lv1 with 1,000 and Diamond with 200,000 got different spins');
    report('same stops and wins as SLOTS.play (the page\'s code path); Lv1 vs Diamond identical (hard rule 2)', f);
  }

  section('linked jackpots');
  {
    // Rules first, on the pool alone, with a test config whose odds are high
    // enough to measure: same code (JACKPOT.play), different numbers.
    const f = fail, ri = seededInt(55);
    const cfg = [
      { id: 'mini',  name: 'Mini',  seed: 50,   rate: 20, mustHitBy: 120 },
      { id: 'minor', name: 'Minor', seed: 100,  rate: 20, mustHitBy: 400 },
      { id: 'major', name: 'Major', seed: 500,  rate: 30, oddsPerChip: 5000 },
      { id: 'grand', name: 'Grand', seed: 2000, rate: 30, oddsPerChip: 50000 },
    ];
    const pool = await JACKPOT.blankPool(ri, cfg);
    const N = 200000, cost = 10;
    const hits = { mini: 0, minor: 0, major: 0, grand: 0 };
    let paid = 0, contrib = 0, revealsOk = true, overCap = false, earlyOrLate = false;
    for (let i = 0; i < N; i++) {
      const before = { mini: pool.tiers.mini.commit, minor: pool.tiers.minor.commit };
      const hpBefore = { mini: pool.tiers.mini.hp, minor: pool.tiers.minor.hp };
      const meterBefore = { mini: pool.tiers.mini.meter, minor: pool.tiers.minor.meter };
      const hs = await JACKPOT.play(pool, cost, ri, cfg);
      contrib += cost * 100;
      for (const h of hs) {
        hits[h.tier]++; paid += h.amount;
        const t = cfg.find(x => x.id === h.tier);
        if (t.mustHitBy) {
          if (h.amount > t.mustHitBy) overCap = true;
          if (h.reveal.commit !== before[h.tier] || !(await JACKPOT.verifyReveal(h.tier, h.reveal)) || h.reveal.hp !== hpBefore[h.tier]) revealsOk = false;
          // it hit on the spin that carried the meter to the committed point, not before
          if (!(meterBefore[h.tier] < h.reveal.hp && meterBefore[h.tier] + cost * t.rate >= h.reveal.hp)) earlyOrLate = true;
        }
      }
      if (i % 5000 === 0) ok(!JACKPOT.auditError(pool, cfg), 'pool audit: ' + JACKPOT.auditError(pool, cfg));
    }
    ok(!JACKPOT.auditError(pool, cfg), 'pool audit at the end');
    ok(revealsOk, 'a must-hit-by hit did not match the commitment published before it');
    ok(!overCap, 'a must-hit-by jackpot paid more than its cap');
    ok(!earlyOrLate, 'a must-hit-by jackpot hit before or after its drop point');
    for (const t of cfg.filter(x => x.oddsPerChip)) {
      const p = cost / t.oddsPerChip, e = N * p, sd = Math.sqrt(N * p * (1 - p));
      ok(Math.abs(hits[t.id] - e) < 4 * sd, `${t.id}: ${hits[t.id]} hits vs ${e} expected (${((hits[t.id] - e) / sd).toFixed(2)} SD)`);
    }
    // must-hit-by: the drop point is uniform on (start, cap], so the mean rise between hits is about (cap - seed) / 2
    for (const t of cfg.filter(x => x.mustHitBy)) {
      const meanRise = (N * cost * t.rate / JACKPOT.U) / hits[t.id];
      ok(Math.abs(meanRise - (t.mustHitBy - t.seed) / 2) < 0.06 * (t.mustHitBy - t.seed), `${t.id}: mean rise ${meanRise.toFixed(1)} vs ~${(t.mustHitBy - t.seed) / 2}`);
    }
    const free = await JACKPOT.play(pool, 0, ri, cfg);
    ok(free.length === 0, 'a free spin (cost 0) contributed or hit');
    report(`${N.toLocaleString()} spins on a fast test pool: meter = seeded + contributed - paid; must-hit-by never over cap, hits exactly at the committed point (${hits.mini + hits.minor} reveals verified); mystery tiers hit at cost/odds (${hits.major} Major, ${hits.grand} Grand)`, f);
  }
  {
    // Through the server: two players share one pool; payouts are ledgered; nothing leaks.
    const f = fail, st = memStore({ jackpot: true }), ri = seededInt(4), jri = seededInt(5);
    for (const u of ['a', 'b']) await PLAY.handle(st, u, { op: 'state' });
    const p0 = await PLAY.handle(st, 'a', { op: 'pool' });
    ok(p0.ok && p0.jackpot && p0.jackpot.tiers.length === 4 && p0.jackpot.tiers.every(t => t.commit == null), 'before the first spin: seeds, no commitment yet');
    const seq = { a: 0, b: 0 };
    let jpTotal = 0, jpHits = 0, leak = false;
    for (let i = 0; i < 6000; i++) {
      const u = i % 2 ? 'b' : 'a';
      const w = st.wallets.get(u);
      if (w.chips < 2000) await st.commit(u, w.version, { chips: w.chips + 20000, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: 20000, kind: 'quests' }] });
      // A racing writer bumps the pool between this player's read and commit, now and then.
      if (i % 97 === 0) st.beforeCommit = async () => { st.jp.version++; };
      const r = await PLAY.handle(st, u, { op: 'deal', table: 'slot_galleon', seq: seq[u], level: 25 }, { randInt: ri, jpRandInt: jri });
      if (!r.ok) { ok(false, 'spin refused: ' + r.message); break; }
      seq[u] = r.view.seq;
      for (const h of r.view.last.jackpots) { jpTotal += h.amount; jpHits++; }
      if (/"hp"|"salt"/.test(JSON.stringify(r.jackpot))) leak = true;
      ok(st.wallets.get(u).chips === st.ledgerSum(u), 'chips == ledger with jackpot payouts');
    }
    ok(!leak, 'a response carried a live drop point or salt');
    ok(!JACKPOT.auditError(st.jp.state), 'live pool audit: ' + JACKPOT.auditError(st.jp.state));
    const jpRows = st.ledger.filter(x => x.kind === 'payout' && /^jp:/.test(x.ref || '')).reduce((a, x) => a + x.amount, 0);
    ok(jpRows === jpTotal && jpHits > 0, `jackpot payout rows ${jpRows} == jackpots shown ${jpTotal} (${jpHits} hits)`);
    const paidUnits = Object.values(st.jp.state.tiers).reduce((a, t) => a + t.paid, 0);
    ok(paidUnits === jpTotal * JACKPOT.U, 'pool paid == jackpots credited to players');
    ok(st.jp.hits.length === jpHits, 'every hit recorded');
    const r = await PLAY.handle(st, 'a', { op: 'state' });
    ok(r.jackpot && r.jpHits.length === Math.min(12, jpHits), 'state carries the meters and recent hits');
    const fr = await PLAY.handle(st, 'a', { op: 'pool' });
    ok(fr.jackpot.tiers.find(t => t.id === 'mini').commit === st.jp.state.tiers.mini.commit, 'the published commitment is the live one');
    report(`2 players, 6000 spins on one pool with racing writers: ${jpHits} jackpots (${jpTotal.toLocaleString()} chips) ledgered exactly; no drop point ever sent`, f);
  }
  {
    // Free spins don't contribute; the jackpot's own RNG never changes the reels; hard rule 2.
    const f = fail;
    async function run(xp, chips, withPool) {
      const st = memStore({ jackpot: withPool });
      await PLAY.handle(st, 'u', { op: 'state' });
      const w = st.wallets.get('u');
      await st.commit('u', w.version, { chips, vault: 0, econ: Object.assign(w.econ, { xp }), ledger: chips !== w.chips ? [{ account: 'chips', amount: chips - w.chips, kind: 'quests' }] : [] });
      const ri = seededInt(31), jri = seededInt(32), out = [];
      let seq = 0, freeContrib = false;
      for (let i = 0; i < 1500; i++) {
        const before = st.jp.state ? Object.values(st.jp.state.tiers).reduce((a, t) => a + t.contributed, 0) : 0;
        const wasFree = !!(st.tables.get('u/slot_lantern') || {}).free;
        const r = await PLAY.handle(st, 'u', { op: 'deal', table: 'slot_lantern', seq, level: 2 }, { randInt: ri, jpRandInt: jri });
        seq = r.view.seq;
        const after = st.jp.state ? Object.values(st.jp.state.tiers).reduce((a, t) => a + t.contributed, 0) : 0;
        if (wasFree && after !== before) freeContrib = true;
        out.push(r.view.last.stops.join(',') + ':' + r.view.last.win + ':' + r.view.last.jackpotWin);
        const w2 = st.wallets.get('u');
        if (w2.chips < 500) await st.commit('u', w2.version, { chips: w2.chips + 5000, vault: 0, econ: w2.econ, ledger: [{ account: 'chips', amount: 5000, kind: 'quests' }] });
      }
      return { out, freeContrib };
    }
    const a = await run(0, 1000, true), b = await run(500000, 200000, true), c = await run(0, 1000, false);
    ok(!a.freeContrib, 'a free spin contributed to the pool');
    ok(a.out.every((x, i) => x === b.out[i]), 'Lv1 with 1,000 and Diamond with 200,000 got different spins or jackpots');
    ok(a.out.every((x, i) => x.split(':').slice(0, 2).join(':') === c.out[i].split(':').slice(0, 2).join(':')), 'the jackpot changed the reels');
    report('free spins contribute nothing; reels identical with or without the pool; Lv1 vs Diamond identical incl. jackpots (hard rule 2)', f);
  }

  section('roulette');
  {
    const f = fail, st = memStore();
    await PLAY.handle(st, 'u', { op: 'state' });
    const RED = 'red:' + [...ROULETTE.RED].sort((a, b) => a - b).join('-');
    const spin = (t, bets, o) => PLAY.handle(st, 'u', Object.assign({ op: 'deal', table: t, seq: 0, bets }, o || {}));
    const cases = [
      ['rl_american', {}, 'bad_bet'], ['rl_american', { 'straight:17': 2 }, 'bad_bet'], ['rl_american', { 'straight:17': 2.5 }, 'bad_bet'],
      ['rl_american', { 'straight:99': 5 }, 'bad_request'], ['rl_european', { 'straight:00': 5 }, 'bad_request'],
      ['rl_american', [5], 'bad_request'], ['rl_american', { 'straight:17': 501 }, 'over_limit'],
      ['rl_american', { 'straight:17': 500, [RED]: 500, 'straight:1': 5 }, 'not_enough_chips'],
      ['rl_vegas', { 'straight:17': 5 }, 'bad_request'],
    ];
    for (const [t, b, code] of cases) {
      const r = await spin(t, b);
      ok(!r.ok && r.error === code, `${t} ${JSON.stringify(b)} should be ${code}, got ${r.error}`);
    }
    ok((await spin('rl_american', { 'straight:17': 5 }, { seq: 3 })).error === 'stale', 'stale seq refused');
    ok((await PLAY.handle(st, 'u', { op: 'act', table: 'rl_american', seq: 0, action: 'hit' })).error === 'bad_request', 'no actions on a wheel');
    ok(st.ledger.length === 1 && st.wallets.get('u').chips === 1000, 'refused spins wrote nothing');
    report('validation: real bets only, minimum, whole chips, limit per bet, bankroll, wheel-specific (no 00 on European), stale', f);
  }
  {
    const f = fail, st = memStore(), ri = seededInt(808);
    await PLAY.handle(st, 'p', { op: 'state' });
    const seq = { rl_american: 0, rl_european: 0 };
    let net = 0;
    for (let i = 0; i < 4000; i++) {
      const t = i % 2 ? 'rl_european' : 'rl_american', w = ROULETTE.WHEELS[PLAY.RL_TABLES[t]];
      const wl = st.wallets.get('p');
      if (wl.chips < 600) await st.commit('p', wl.version, { chips: wl.chips + 5000, vault: 0, econ: wl.econ, ledger: [{ account: 'chips', amount: 5000, kind: 'quests' }] });
      const bets = {};
      for (let j = 0; j < 1 + ri(3); j++) { const b = w.bets[ri(w.bets.length)]; bets[b.id] = (bets[b.id] || 0) + 5 * (1 + ri(4)); }
      // Each wheel's own minimum a spin (tables.js floor: 5 American, 25 European).
      const short = TABLE_RULES.floor[t].min - Object.values(bets).reduce((x, y) => x + y, 0);
      if (short > 0) { const b = w.bets[ri(w.bets.length)]; bets[b.id] = (bets[b.id] || 0) + short; }
      const r = await PLAY.handle(st, 'p', { op: 'deal', table: t, seq: seq[t], bets }, { randInt: ri });
      if (!r.ok) { ok(false, 'spin refused: ' + r.message); break; }
      seq[t] = r.view.seq;
      const res = r.view.last;
      const again = ROULETTE.settle(w, bets, res.pocket);
      ok(JSON.stringify(again) === JSON.stringify(res), 'server result == ROULETTE.settle on its pocket');
      ok(r.view.recent[0] === res.pocket && r.view.recent.length <= 20, 'recent numbers board');
      net += res.net;
      const wc = st.wallets.get('p').chips;
      ok(wc === st.ledgerSum('p'), 'chips == ledger');
      if (fail - f > 20) break;
    }
    const games = st.ledger.filter(x => x.user === 'p' && /^rl_/.test(x.table_id || '') && (x.kind === 'bet' || x.kind === 'payout')).reduce((a, x) => a + x.amount, 0);
    ok(games === net, 'roulette bet + payout rows == sum of spin nets');
    report('fuzz: 4000 spins on both wheels, ledger identity every spin, result == ROULETTE.settle', f);
  }
  {
    const f = fail;
    async function run(xp, chips) {
      const st = memStore();
      await PLAY.handle(st, 'u', { op: 'state' });
      const w = st.wallets.get('u');
      await st.commit('u', w.version, { chips, vault: 0, econ: Object.assign(w.econ, { xp }), ledger: chips !== w.chips ? [{ account: 'chips', amount: chips - w.chips, kind: 'quests' }] : [] });
      const ri = seededInt(4040), out = [];
      let seq = 0;
      for (let i = 0; i < 300; i++) {
        const r = await PLAY.handle(st, 'u', { op: 'deal', table: 'rl_american', seq, bets: { 'straight:17': 5 } }, { randInt: ri });
        seq = r.view.seq; out.push(r.view.last.pocket);
      }
      return out;
    }
    const ri = seededInt(4040), direct = Array.from({ length: 300 }, () => ROULETTE.spin(ROULETTE.WHEELS.american, ri));
    const a = await run(0, 5000), b = await run(500000, 200000);
    ok(a.every((x, i) => x === direct[i]), 'server pockets == ROULETTE.spin driven directly');
    ok(a.every((x, i) => x === b[i]), 'Lv1 and Diamond got different pockets');
    report('same pockets as ROULETTE.spin (the page\'s path); Lv1 vs Diamond identical (hard rule 2)', f);
  }

  section('weekly tournaments');
  {
    const ECON = require('./economy.js'), TN = ECON.TOURNEY;
    const WED = new Date('2026-11-18T17:00:00Z'), WEEK = ECON.tourneyWeek(WED), B = ECON.tourneyBounds(WEEK);
    const at = (d) => ({ now: () => d });
    // one blackjack round, standing on everything; returns the last response
    async function bjRound(st, u, clockAt, bet, ri, table = 'bj') {
      const e0 = (await PLAY.handle(st, u, { op: 'state' }, at(clockAt))).tourney;
      let r = await PLAY.handle(st, u, { op: 'deal', table, seq: e0.tables[table].seq, bet, side: {}, tourney: WEEK }, { now: () => clockAt, randInt: ri });
      while (r.ok && r.view.round) {
        const a = r.view.legal.stand ? 'stand' : 'decline';
        r = await PLAY.handle(st, u, { op: 'act', table, seq: r.view.seq, action: a, tourney: WEEK }, { now: () => clockAt, randInt: ri });
      }
      return r;
    }
    {
      const f = fail, st = memStore({ jackpot: true }), ri = seededInt(91);
      st.profiles.set('u', { display_name: 'Alex', avatar: 'fox' });
      const s0 = await PLAY.handle(st, 'u', { op: 'state' }, at(WED));
      ok(s0.tourney && s0.tourney.week === WEEK && s0.tourney.chips === TN.stack && !s0.tourney.entered, 'state shows an unentered entry at the full stack');
      const w0 = clone(st.wallets.get('u')), rows0 = st.ledger.length;
      const bad = async (b, code, label) => { const r = await PLAY.handle(st, 'u', Object.assign({ op: 'deal', seq: 0 }, b), { now: () => WED, randInt: ri }); ok(!r.ok && r.error === code, label + ': ' + r.error); };
      await bad({ table: 'bj', bet: 10, tourney: 'next' }, 'bad_request', 'bad week');
      await bad({ table: 'bj', bet: 10, tourney: ECON.tourneyWeek(new Date(B.end.getTime() + 3600e3)) }, 'tourney_closed', 'next week not started');
      await bad({ table: 'bj', bet: 10, tourney: ECON.tourneyWeek(new Date(B.start.getTime() - 3600e3)) }, 'tourney_closed', 'last week over');
      await bad({ table: 'bj', bet: TN.maxBet + 10, tourney: WEEK }, 'over_limit', 'over the tournament limit');
      // a Bronze player (limit 500) may bet the tournament's 1,000
      let r = await bjRound(st, 'u', WED, 1000, ri);
      ok(r.ok && r.tourney.rounds === 1 && r.tourney.entered, 'Bronze plays at the tournament limit; one round counted');
      ok(r.tourney.chips === TN.stack + r.view.last.net, 'stack moved by exactly the round net');
      // every game, on the stack
      let e = r.tourney;
      r = await PLAY.handle(st, 'u', { op: 'deal', table: 'tcp', seq: e.tables.tcp.seq, bets: { ante: 50, pp: 10, scb: 0 }, tourney: WEEK }, { now: () => WED, randInt: ri });
      if (r.ok && r.view.round) r = await PLAY.handle(st, 'u', { op: 'act', table: 'tcp', seq: r.view.seq, action: 'play', tourney: WEEK }, { now: () => WED, randInt: ri });
      ok(r.ok && r.tourney.rounds === 2 && r.tourney.chips === e.chips + r.view.last.result.net, 'Three Card Poker on the stack');
      e = r.tourney;
      r = await PLAY.handle(st, 'u', { op: 'deal', table: 'rl_european', seq: 0, bets: { 'straight:17': 100 }, tourney: WEEK }, { now: () => WED, randInt: ri });
      ok(r.ok && r.tourney.rounds === 3 && r.tourney.chips === e.chips + r.view.last.net, 'roulette on the stack');
      e = r.tourney;
      const pool0 = JSON.stringify(st.jp);
      r = await PLAY.handle(st, 'u', { op: 'deal', table: 'slot_galleon', seq: 0, level: 5, tourney: WEEK }, { now: () => WED, randInt: ri });
      ok(r.ok && r.tourney.chips === e.chips - r.view.last.cost + r.view.last.win, 'slots on the stack');
      ok(JSON.stringify(st.jp) === pool0 && !('jackpot' in r) && r.view.last.jackpots.length === 0, 'tournament spins never touch the jackpot pool');
      e = r.tourney;
      r = await PLAY.handle(st, 'u', { op: 'deal', table: 'cr', seq: 0, bets: { pass: 10, field: 5 }, tourney: WEEK }, { now: () => WED, randInt: ri });
      ok(r.ok && r.tourney.chips === e.chips - 15 + r.view.last.returned && r.tourney.rounds === e.rounds + 1, 'craps on the stack');
      const w1 = st.wallets.get('u');
      ok(w1.chips === w0.chips && w1.vault === w0.vault && (w1.econ.xp || 0) === (w0.econ.xp || 0), 'wallet chips, vault and XP untouched by tournament play');
      ok(st.ledger.length === rows0, 'no ledger rows from tournament play');
      ok((await PLAY.handle(st, 'u', { op: 'state' }, at(WED))).tables.bj.rounds === 0, 'the real blackjack table never moved');
      const qs = w1.econ.quests.list;
      ok(qs.every(q => q.progress === 0), 'no quest progress from tournament rounds');
      // play out to the round limit
      let guard = 0;
      while (st.tables.get('u/' + ECON.tourneyTable(WEEK)).rounds < TN.rounds && guard++ < 400) {
        const ent = st.tables.get('u/' + ECON.tourneyTable(WEEK));
        const bet = Math.min(100, ent.chips - (ent.chips % 5));
        if (bet < 5) break;
        r = await bjRound(st, 'u', WED, Math.max(5, bet), ri);
        if (!r.ok) { ok(false, 'refused mid-tournament: ' + r.message); break; }
      }
      const ent = st.tables.get('u/' + ECON.tourneyTable(WEEK));
      ok(ent.rounds === TN.rounds, 'played exactly ' + TN.rounds + ' rounds (got ' + ent.rounds + ')');
      r = await PLAY.handle(st, 'u', { op: 'deal', table: 'rl_european', seq: ent.tables.rl_european.seq, bets: { 'straight:17': 5 }, tourney: WEEK }, { now: () => WED, randInt: ri });
      ok(!r.ok && r.error === 'tourney_done' && r.tourney && r.tourney.finished, 'no more rounds once all are played');
      ok(st.wallets.get('u').chips === w0.chips, 'wallet still untouched');
      report('validation, every game on the stack, tournament limit for everyone, no XP/quests/jackpots, wallet and ledger untouched, round limit', f);
    }
    {
      // the week's end: no new rounds; an open round may finish within the grace; then closed
      const f = fail, st = memStore(), ri = seededInt(5);
      const late = new Date(B.end.getTime() - 1000), grace = new Date(B.end.getTime() + 60e3), closed = new Date(B.closes.getTime() + 1);
      await PLAY.handle(st, 'u', { op: 'state' }, at(late));
      let r = { ok: true, view: { round: null } }, seq = 0, tries = 0;
      // find a deal that leaves a round open (no natural)
      while (tries++ < 20) {
        r = await PLAY.handle(st, 'u', { op: 'deal', table: 'bj', seq, bet: 10, side: {}, tourney: WEEK }, { now: () => late, randInt: ri });
        seq = r.view.seq;
        if (r.view.round) break;
      }
      ok(r.ok && r.view.round, 'a round is open at the buzzer');
      const a = r.view.legal.stand ? 'stand' : 'decline';
      const nx = ECON.tourneyWeek(grace);
      ok((await PLAY.handle(st, 'u', { op: 'deal', table: 'rl_european', seq: 0, bets: { red: 5 }, tourney: WEEK }, { now: () => grace })).error === 'tourney_closed', 'no new rounds after the week ends');
      let r2 = await PLAY.handle(st, 'u', { op: 'act', table: 'bj', seq, action: a, tourney: WEEK }, { now: () => grace, randInt: ri });
      while (r2.ok && r2.view.round) r2 = await PLAY.handle(st, 'u', { op: 'act', table: 'bj', seq: r2.view.seq, action: r2.view.legal.stand ? 'stand' : 'decline', tourney: WEEK }, { now: () => grace, randInt: ri });
      ok(r2.ok && !r2.view.round, 'the open round finishes in the grace period');
      ok(nx !== WEEK && (await PLAY.handle(st, 'u', { op: 'state' }, at(grace))).tourney.week === nx, 'state moves on to the new week');
      // a round left open past the close is stuck in last week, and can't be played
      const st2 = memStore();
      await PLAY.handle(st2, 'u', { op: 'state' }, at(late));
      let r3, s3 = 0;
      for (let i = 0; i < 20; i++) { r3 = await PLAY.handle(st2, 'u', { op: 'deal', table: 'bj', seq: s3, bet: 10, side: {}, tourney: WEEK }, { now: () => late, randInt: ri }); s3 = r3.view.seq; if (r3.view.round) break; }
      const r4 = await PLAY.handle(st2, 'u', { op: 'act', table: 'bj', seq: s3, action: 'stand', tourney: WEEK }, { now: () => closed, randInt: ri });
      ok(!r4.ok && r4.error === 'tourney_closed', 'closed: nothing more can be played');
      report('week end: no new rounds; open rounds finish within the grace; closed after', f);
    }
    {
      // standings and prizes
      const f = fail, st = memStore();
      const names = { a: 'Ann', b: 'Bo', c: 'Cy', d: 'Di', e: 'Ed' };
      for (const [u, n] of Object.entries(names)) { st.profiles.set(u, { display_name: n, avatar: 'fox' }); await PLAY.handle(st, u, { op: 'state' }, at(WED)); }
      // finished entries with set stacks (as if played): b ties c for 2nd, d unfinished with the biggest stack
      const entry = (chips, rounds) => ({ week: WEEK, chips, rounds, entered: WED.getTime(), paid: null, tables: {} });
      const set = (u, e2) => st.tables.set(u + '/' + ECON.tourneyTable(WEEK), e2);
      set('a', entry(25000, TN.rounds)); set('b', entry(14000, TN.rounds)); set('c', entry(14000, TN.rounds));
      set('d', entry(90000, 60)); set('e', entry(0, TN.rounds));
      let b = await PLAY.handle(st, 'a', { op: 'tourney' }, at(WED));
      const P = Object.fromEntries(b.tourney.current.players.map(p => [p.name, p]));
      ok(P.Ann.place === 1 && P.Bo.place === 2 && P.Cy.place === 2 && P.Ed.place === 4 && P.Di.place === null, 'places: 1, 2, 2 (tie), 4; unfinished unplaced');
      ok(P.Ann.prize === TN.prizes[0] && P.Bo.prize === TN.prizes[1] && P.Cy.prize === TN.prizes[1] && P.Ed.prize === TN.placePrize && P.Di.prize === 0, 'prizes by place');
      ok(P.Ann.mine && !P.Bo.mine && !b.tourney.current.final && b.tourney.current.finishers === 4, 'mine flag; not final mid-week; 4 finishers');
      ok(!/"user_id"|"a"\s*:|"[abcde]"/.test(JSON.stringify(b.tourney.current.players)), 'no user ids in the standings');
      ok((await PLAY.handle(st, 'a', { op: 'tnClaim', week: WEEK }, at(WED))).error === 'not_final', 'no claim before the week closes');
      const after = new Date(B.closes.getTime() + 3600e3);
      // Unclaimed prizes are listed for every recent closed week, not only last week's standings.
      const unc = async (u, when) => (await PLAY.handle(st, u, { op: 'tourney' }, at(when))).tourney.unclaimed;
      ok((await unc('a', WED)).length === 0, 'nothing unclaimed while the week is open');
      const twoLater = new Date(after.getTime() + 14 * 86400000);
      for (const when of [after, twoLater]) {
        const ua = await unc('a', when);
        ok(ua.length === 1 && ua[0].week === WEEK && ua[0].place === 1 && ua[0].prize === TN.prizes[0], `a's prize listed as unclaimed (${when === after ? 'next week' : 'two weeks on'})`);
      }
      ok((await unc('d', after)).length === 0, 'an unfinished entry has nothing to claim');
      const before = Object.fromEntries(Object.keys(names).map(u => [u, st.wallets.get(u).chips]));
      for (const u of ['a', 'b', 'c', 'e']) {
        const r = await PLAY.handle(st, u, { op: 'tnClaim', week: WEEK }, at(after));
        const want = { a: TN.prizes[0], b: TN.prizes[1], c: TN.prizes[1], e: TN.placePrize }[u];
        ok(r.ok && r.prize.prize === want && st.wallets.get(u).chips === before[u] + want, `${names[u]} paid ${want}`);
        const row = st.ledger[st.ledger.length - 1];
        ok(row.kind === 'tournament' && row.amount === want && row.user === u, 'paid through a tournament ledger row');
        ok(st.wallets.get(u).chips === st.ledgerSum(u), 'chips == ledger');
      }
      ok((await PLAY.handle(st, 'a', { op: 'tnClaim', week: WEEK }, at(after))).error === 'nothing_to_claim', 'paid once');
      ok((await unc('a', twoLater)).length === 0, 'a claimed prize is no longer listed');
      ok((await PLAY.handle(st, 'd', { op: 'tnClaim', week: WEEK }, at(after))).error === 'nothing_to_claim', 'unfinished: nothing');
      ok(st.wallets.get('d').chips === before.d, 'unfinished entry paid nothing');
      const tro = (u) => st.wallets.get(u).econ.trophies;
      ok(tro('a').length === 1 && tro('a')[0].place === 1 && tro('b')[0].place === 2 && tro('e').length === 0, 'trophies for the top three places only');
      const lb = await PLAY.handle(st, 'a', { op: 'leaderboard' });
      const L = Object.fromEntries(lb.board.players.map(p => [p.name, p]));
      ok(JSON.stringify(L.Ann.trophies) === '[1,0,0]' && JSON.stringify(L.Cy.trophies) === '[0,1,0]', 'trophies on the profile cards');
      b = await PLAY.handle(st, 'a', { op: 'tourney' }, at(after));
      ok(b.tourney.last && b.tourney.last.week === WEEK && b.tourney.last.final && b.tourney.last.players.find(p => p.name === 'Ann').paid, 'last week final, paid shown');
      ok((await PLAY.handle({ wallet: async () => null }, 'x', { op: 'tourney' }, at(WED))).tourney === null, 'no standings function: tourney is null');
      report('standings: ties share a place, unfinished unplaced; prizes once, after the close, through the ledger; trophies', f);
    }
    {
      // hard rule 2, tournament edition: Lv1 and Diamond, same seed, same decisions -> same entry
      const f = fail;
      async function run(xp) {
        const st = memStore();
        await PLAY.handle(st, 'u', { op: 'state' }, at(WED));
        const w = st.wallets.get('u');
        await st.commit('u', w.version, { chips: w.chips, vault: 0, econ: Object.assign(w.econ, { xp }), ledger: [] });
        const ri = seededInt(77), out = [];
        for (let i = 0; i < 60; i++) { const r = await bjRound(st, 'u', WED, 50, ri); out.push(JSON.stringify([r.view.last.dealer, r.view.last.net, r.tourney.chips])); }
        return out;
      }
      const a = await run(0), b = await run(500000);
      ok(a.every((x, i) => x === b[i]), 'Lv1 and Diamond got different tournament rounds');
      report('tournament: Lv1 vs Diamond identical (same limit, same deal)', f);
    }
  }

  section('star tournaments');
  {
    const f = fail, st = memStore();
    const ECON = require('./economy.js'), at = (d) => ({ now: () => d });
    const T0 = new Date('2026-12-09T20:05:00Z');              // 15:05 Eastern: inside the 15:00-15:30 slots/roulette event
    const ev = ECON.starEvent('roulette', 10, T0);
    ok(ev && ev.id === 'st_roulette_1_202612091500' && ev.end - ev.start === 30 * 60000, 'event id and length on the casino clock');
    ok(ECON.starEvent('roulette', 100, T0).level === 2 && ECON.starEvent('roulette', 1000, T0).level === 3 && ECON.starEvent('pg', 20, T0).id === 'st_pg_1_202612091500', 'levels by wager; hourly tables');
    ok(ECON.starsFor('slots', 10, 49) === 0 && ECON.starsFor('slots', 10, 50) === 1 && ECON.starsFor('slots', 10, 200) === 2 && ECON.starsFor('slots', 10, 1000) === 3, 'stars scale with the win');
    for (const [u, n] of [['a', 'Ann'], ['b', 'Bo'], ['c', 'Cy']]) { st.profiles.set(u, { display_name: n, avatar: 'fox' }); await PLAY.handle(st, u, { op: 'state' }, at(T0)); }
    const ri = seededInt(555), wagered = { a: 0, b: 0 };
    for (const u of ['a', 'b']) {
      let seq = 0;
      for (let i = 0; i < 250; i++) {
        const w = st.wallets.get(u);
        if (w.chips < 200) await st.commit(u, w.version, { chips: w.chips + 1000, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: 1000, kind: 'quests' }] });
        const r = await PLAY.handle(st, u, { op: 'deal', table: 'rl_american', seq, bets: { 'straight:17': 10 } }, { now: () => T0, randInt: ri });
        if (!r.ok) { ok(false, 'spin refused: ' + r.message); break; }
        seq = r.view.seq; wagered[u] += 10;
      }
    }
    const ea = st.wallets.get('a').econ.stars[ev.id], eb = st.wallets.get('b').econ.stars[ev.id];
    ok(ea && eb && ea.wagered === wagered.a && eb.wagered === wagered.b && ea.rounds === 250 && !ea.paid, 'every round counted for the event');
    ok(!st.wallets.get('c').econ.stars[ev.id], 'a player who didn\'t play there has no entry');
    // Live view: names only, no ids; my projected share.
    const view = await PLAY.handle(st, 'a', { op: 'stars' }, at(T0));
    const live = view.stars.events.find(e => e.id === ev.id);
    ok(live && live.players === 2 && live.pool === Math.floor((wagered.a + wagered.b) / 100) && live.mine.stars === ea.stars, 'live view: players, pot, my stars');
    ok(!/"user_id"|"[abc]"/.test(JSON.stringify(view.stars)), 'no user ids in the star standings');
    ok(view.stars.events.length >= ECON.STARS.GAME_IDS.length * ECON.STARS.levels.length, 'every game and level has a live event');
    // Not paid before the event ends (plus grace); paid once after.
    const mid = new Date(ev.end + 30000);
    await PLAY.handle(st, 'a', { op: 'state' }, at(mid));
    ok(!st.wallets.get('a').econ.stars[ev.id].paid, 'not paid inside the grace period');
    const after = new Date(ev.end + ECON.STARS.graceMs + 1000);
    const pool = Math.floor((wagered.a + wagered.b) / 100), total = ea.stars + eb.stars;
    const before = { a: st.wallets.get('a').chips, b: st.wallets.get('b').chips };
    const ra = await PLAY.handle(st, 'a', { op: 'state' }, at(after));
    const rb = await PLAY.handle(st, 'b', { op: 'state' }, at(after));
    const wantA = total ? Math.floor(pool * ea.stars / total) : 0, wantB = total ? Math.floor(pool * eb.stars / total) : 0;
    ok(st.wallets.get('a').chips - before.a === wantA && st.wallets.get('b').chips - before.b === wantB, `prizes are the pot split by stars (${wantA} + ${wantB} of ${pool}, stars ${ea.stars}/${eb.stars})`);
    ok(wantA + wantB <= pool, 'prizes never exceed the pot');
    ok(st.wallets.get('a').econ.stars[ev.id].paid && (ra.events || []).some(e => e.type === 'starsPaid'), 'paid, and announced');
    const rowsA = st.ledger.filter(r => r.user === 'a' && r.kind === 'stars');
    ok(rowsA.length === (wantA ? 1 : 0) && rowsA.reduce((n, r) => n + r.amount, 0) === wantA, 'a stars ledger row');
    await PLAY.handle(st, 'a', { op: 'state' }, at(new Date(after.getTime() + 3600e3)));
    ok(st.ledger.filter(r => r.user === 'a' && r.kind === 'stars').length === rowsA.length, 'paid once');
    for (const u of ['a', 'b']) ok(st.wallets.get(u).chips === st.ledgerSum(u), u + ': chips == ledger');
    // Without the migration, entries wait (unpaid) and are paid once it exists.
    const st2 = memStore(), keep = st2.stars;
    st2.stars = undefined;
    st2.profiles.set('z', { display_name: 'Zed', avatar: 'owl' });
    await PLAY.handle(st2, 'z', { op: 'state' }, at(T0));
    await PLAY.handle(st2, 'z', { op: 'deal', table: 'rl_american', seq: 0, bets: { 'straight:17': 10 } }, { now: () => T0, randInt: seededInt(1) });
    await PLAY.handle(st2, 'z', { op: 'state' }, at(after));
    ok(!st2.wallets.get('z').econ.stars[ev.id].paid, 'no star_standings yet: entry kept, not paid');
    st2.stars = keep;
    await PLAY.handle(st2, 'z', { op: 'state' }, at(after));
    ok(!!st2.wallets.get('z').econ.stars[ev.id].paid && st2.wallets.get('z').chips === st2.ledgerSum('z'), 'paid once the migration exists');
    // Tournament rounds don't count (tournament chips aren't chips).
    const st3 = memStore();
    await PLAY.handle(st3, 'u', { op: 'state' }, at(T0));
    const wk = ECON.tourneyWeek(T0);
    await PLAY.handle(st3, 'u', { op: 'deal', table: 'rl_american', seq: 0, bets: { 'straight:17': 10 }, tourney: wk }, { now: () => T0, randInt: seededInt(2) });
    ok(Object.keys(st3.wallets.get('u').econ.stars || {}).length === 0, 'tournament rounds earn no stars');
    report('events on the casino clock, stars by win size, live view without ids, pot split by stars after the event, paid once, migration-safe', f);
  }

  section('daily challenge quest');
  {
    const f = fail, st = memStore(), ECON = require('./economy.js');
    const WED = new Date('2026-11-18T17:00:00Z');
    await PLAY.handle(st, 'u', { op: 'state' }, { now: () => WED });
    let e = st.wallets.get('u').econ;
    const hard = e.quests.list.filter(q => ECON.isHard(q));
    ok(e.quests.list.length === 4 && hard.length === 1, 'four quests a day, one of them the challenge');
    // an account dealt three quests today (before the challenge existed) gets today's challenge
    const w = st.wallets.get('u');
    e.quests.list = e.quests.list.filter(q => !ECON.isHard(q));
    await st.commit('u', w.version, { chips: w.chips, vault: 0, econ: e, ledger: [] });
    await PLAY.handle(st, 'u', { op: 'state' }, { now: () => WED });
    const back = st.wallets.get('u').econ.quests.list;
    ok(back.length === 4 && back.filter(q => ECON.isHard(q)).length === 1 && back[3].id === hard[0].id, "today's challenge added to a list dealt without it");
    // complete it and claim: 5x a normal quest
    const w2 = st.wallets.get('u');
    e = w2.econ;
    if (!e.quests.list.some(q => ECON.isHard(q))) e.quests.list.push(ECON.dailyChallenge(e.quests.day, e.quests.tier));
    const i = e.quests.list.findIndex(q => ECON.isHard(q));
    Object.assign(e.quests.list[i], { progress: e.quests.list[i].target, done: true, claimed: false, reward: ECON.questReward(0, WED, e.quests.list[i]) });
    await st.commit('u', w2.version, { chips: w2.chips, vault: 0, econ: e, ledger: [] });
    const c0 = st.wallets.get('u').chips;
    const r = await PLAY.handle(st, 'u', { op: 'claim', i, day: e.quests.day }, { now: () => WED });
    ok(r.ok && r.reward.chips === ECON.QUEST_CHIPS * ECON.CHALLENGE_MULT && st.wallets.get('u').chips === c0 + r.reward.chips, 'challenge pays 5x a normal quest (' + (r.reward && r.reward.chips) + ')');
    ok(r.reward.xp === ECON.QUEST_XP * ECON.CHALLENGE_XP_MULT, 'and 3x the XP');
    report('daily challenge: one a day, backfilled into today\'s list, pays 5x chips / 3x XP', f);
  }

  section('leaderboard');
  {
    const f = fail, st = memStore({ jackpot: true }), ri = seededInt(12), jri = seededInt(13);
    for (const [u, name] of [['u1', 'Alex'], ['u2', 'Sam'], ['u3', 'Kai']]) {
      st.profiles.set(u, { display_name: name, avatar: 'fox' });
      await PLAY.handle(st, u, { op: 'state' });
    }
    // last week's play must not count toward this week
    st.now = () => '2020-01-01T00:00:00.000Z';
    let seq = 0;
    for (let i = 0; i < 20; i++) { const r = await PLAY.handle(st, 'u1', { op: 'deal', table: 'slot_gilded', seq, level: 10 }, { randInt: ri, jpRandInt: jri }); seq = r.view.seq; }
    st.now = () => new Date().toISOString();
    const lastWeek = st.ledger.filter(r => r.user === 'u1' && (r.kind === 'bet' || r.kind === 'payout')).reduce((a, r) => a + r.amount, 0);
    for (let i = 0; i < 60; i++) { const r = await PLAY.handle(st, 'u1', { op: 'deal', table: 'slot_gilded', seq, level: 10 }, { randInt: ri, jpRandInt: jri }); seq = r.view.seq; }
    let s2 = 0;
    for (let i = 0; i < 30; i++) { const r = await PLAY.handle(st, 'u2', { op: 'deal', table: 'slot_lantern', seq: s2, level: 2 }, { randInt: ri, jpRandInt: jri }); s2 = r.view.seq; }
    // u3 buys and equips a frame and a title
    const w3 = st.wallets.get('u3');
    await st.commit('u3', w3.version, { chips: w3.chips + 100000, vault: 0, econ: w3.econ, ledger: [{ account: 'chips', amount: 100000, kind: 'quests' }] });
    ok((await PLAY.handle(st, 'u3', { op: 'buy', id: 'frame-gold' })).ok, 'buy a frame');
    ok((await PLAY.handle(st, 'u3', { op: 'buy', id: 'title-regular' })).ok, 'buy a title');
    st.profiles.set('nobody', null);
    const r = await PLAY.handle(st, 'u2', { op: 'leaderboard' });
    ok(r.ok && r.board && r.board.players.length === 3, 'three players on the board');
    const by = Object.fromEntries(r.board.players.map(p => [p.name, p]));
    const net = (u, since) => st.ledger.filter(x => x.user === u && (x.kind === 'bet' || x.kind === 'payout') && (!since || x.at >= since)).reduce((a, x) => a + x.amount, 0);
    ok(by.Alex.worth === st.wallets.get('u1').chips + st.wallets.get('u1').vault, 'worth = chips + vault');
    ok(by.Alex.weekNet === net('u1') - lastWeek && by.Alex.weekNet === net('u1', r.board.since), 'week net counts only this casino-clock week');
    ok(by.Sam.weekNet === net('u2'), 'week net = game results');
    ok(by.Kai.equipped.frame === 'frame-gold' && by.Kai.title === 'Regular' && by.Kai.weekNet === 0, 'equipped frame and title show; grants and shop are not winnings');
    ok(by.Sam.mine && !by.Alex.mine && !by.Kai.mine, 'mine marks the caller only');
    ok(!/"user_id"|"u1"|"u2"|"u3"/.test(JSON.stringify(r)), 'no user id in the board');
    ok(by.Alex.level >= 1 && by.Alex.tier && by.Alex.bestWin >= 0, 'rank and best win present');
    ok(by.Alex.allNet === net('u1') && by.Alex.gains - by.Alex.losses === by.Alex.allNet && by.Alex.gains > 0 && by.Alex.losses > 0,
      'all-time gains - losses = all-time net = every game result');
    ok(by.Kai.gains === 0 && by.Kai.losses === 0, 'grants and shop are neither gains nor losses');
    const bare = await PLAY.handle(memStore(), 'x', { op: 'leaderboard' });
    ok(bare.ok && Array.isArray(bare.board.players), 'a store with no players gives an empty board');
    const off = { wallet: async () => null };
    ok((await PLAY.handle(off, 'x', { op: 'leaderboard' })).board === null, 'no leaderboard function: board is null');
    report('worth, this week (casino clock), best win, jackpots; cosmetics on cards; no user ids; off without the migration', f);
  }

  section('the deal is indifferent to who you are (hard rule 2)');
  {
    const f = fail;
    async function play(xp, chips) {
      const st = memStore();
      await PLAY.handle(st, 'u', { op: 'state' });
      const w = st.wallets.get('u');
      w.econ = { xp };
      if (chips > w.chips) await st.commit('u', st.wallets.get('u').version, { chips, vault: 0, econ: Object.assign(st.wallets.get('u').econ, { xp }), ledger: [{ account: 'chips', amount: chips - w.chips, kind: 'quests' }] });
      const rnd = mulberry32(5), ri = seededInt(6);
      const out = [];
      let seq = { bj: 0, fb: 0 };
      for (let i = 0; i < 400; i++) {
        const t = i % 2 ? 'fb' : 'bj';
        let r = await PLAY.handle(st, 'u', { op: 'deal', table: t, seq: seq[t], bet: 20, side: t === 'fb' ? { potOfGold: 2 } : { perfectPairs: 2 } }, { randInt: ri });
        seq[t] = r.view.seq;
        while (r.view.round) {
          const a = r.view.legal.stand ? (rnd() < 0.5 ? 'hit' : 'stand') : 'decline';
          r = await PLAY.handle(st, 'u', { op: 'act', table: t, seq: seq[t], action: a }, { randInt: ri });
          seq[t] = r.view.seq;
        }
        out.push(JSON.stringify([r.view.last.dealer, r.view.last.hands.map(h => [h.cards, h.outcome]), r.view.last.net]));
        const w2 = st.wallets.get('u');
        if (w2.chips < 200) await st.commit('u', w2.version, { chips: w2.chips + 1000, vault: 0, econ: w2.econ, ledger: [{ account: 'chips', amount: 1000, kind: 'quests' }] });
      }
      return out;
    }
    const broke = await play(0, 1000), diamond = await play(500000, 200000);
    ok(broke.length === 400 && broke.every((x, i) => x === diamond[i]), 'Lv1 with 1,000 and Diamond with 200,000 got different rounds');
    report('Lv1 / 1,000 chips vs Diamond / 200,000 chips: identical 400 rounds', f);
  }

  console.log(`\n${fail ? 'FAIL' : 'PASS'}: ${pass} checks, ${fail} failed (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  process.exit(fail ? 1 : 0);
}

module.exports = { memStore, mulberry32, seededInt };
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
