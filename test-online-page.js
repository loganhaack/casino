#!/usr/bin/env node
/*
 * Online play through the REAL page code against the REAL server logic.
 *
 *   node test-online-page.js [rounds]     # default 2000 per table, ~10s
 *
 * index.html runs behind a stub DOM (as in the payout harnesses), signed in
 * with a fake session. Its fetch() goes to supabase/functions/play/logic.js
 * over an in-memory store with commit_turn()'s rules (from test-server.js),
 * so the only fake piece is the network.
 *
 * Checks:
 *   - signing in loads the server wallet (1,000) and switches the blackjack
 *     tables to online; the bank shows the server's chips
 *   - online rounds never touch the browser's chips or the browser ledger,
 *     and the page's display matches the server's wallet after every round
 *   - the page never holds the shoe, or the hole card before the round ends
 *   - Offline mode plays on browser chips and leaves the server alone;
 *     switching back finds the server state intact
 *   - a reload in the middle of an online round resumes it from the server
 *   - a dropped connection resyncs from the server; nothing is lost or doubled
 *   - Three Card Poker online: the page never holds the dealer's cards
 *     before the hand ends; page and server agree every hand; a reload
 *     mid-hand resumes it; offline poker still uses browser chips
 *   - slots online: every spin is decided and paid by the server; the page's
 *     bankroll and display match it; free spins resume from the server after
 *     a reload; browser chips untouched
 *   - linked jackpots: the page shows the server's meters, a jackpot hit is
 *     paid through the ledger and celebrated, another player's hit is picked
 *     up, and no response ever carries a drop point
 *   - signing out returns to offline play
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const BJ = require('./blackjack-core.js');
const TCP = require('./tcp-core.js');
const PLAY = require('./supabase/functions/play/logic.js');
const { memStore, mulberry32 } = require('./test-server.js');

const ROUNDS = parseInt(process.argv[2], 10) || 2000;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; if (fail < 30) console.log('  FAIL ' + m); } };
const report = (name, before) => console.log(`  ${fail === before ? 'ok  ' : 'FAIL'} ${name}`);
const tick = async (n = 50) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };
/** Wait for a fresh page to sign in and load the server state. Boot is really async (e.g. SHA-256 via crypto.subtle runs off-thread), so never wait a fixed number of turns: a busy machine made that flaky. */
const booted = async (P, max = 20000) => { for (let i = 0; i < max && !P.H.online(); i++) await tick(1); await tick(); };

const USER = '11111111-2222-3333-4444-555555555555';
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

/** One page load. `net` is shared server state; `storage` is this browser's localStorage. */
function loadPage(net, storage) {
  function makeEl(id) {
    return {
      id, textContent: '', innerHTML: '', className: '', value: '', checked: false,
      disabled: false, hidden: false, style: {}, dataset: {},
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      appendChild() {}, addEventListener() {}, remove() {}, querySelector() { return null; },
    };
  }
  const els = new Map();
  const fetch = async (url, init = {}) => {
    const u = String(url);
    const reply = (status, body) => ({ ok: status < 400, status,
      json: async () => body, text: async () => JSON.stringify(body) });
    if (net.down) { net.down--; throw new TypeError('Failed to fetch'); }
    const authz = init.headers && init.headers.Authorization;
    if (u.includes('/auth/v1/user')) return reply(200, { id: USER, email: 'p@example.com' });
    if (u.includes('/rest/v1/profiles')) return reply(200, [{ id: USER, display_name: 'Tester', avatar: 'fox' }]);
    if (u.includes('/functions/v1/play')) {
      if (authz !== 'Bearer tok') return reply(401, { ok: false, error: 'signed_out', message: 'Sign in.' });
      net.calls++;
      const res = await PLAY.handle(net.store, USER, JSON.parse(init.body));
      net.responses.push(res);
      if (net.dropReply) { net.dropReply--; throw new TypeError('Failed to fetch'); }   // server applied it; reply lost
      return reply(200, res);
    }
    if (u.includes('/auth/v1/logout')) return reply(204, {});
    throw new Error('unexpected fetch ' + u);
  };
  const sandbox = {
    console, crypto: globalThis.crypto, performance: globalThis.performance, fetch,
    Blob: class {}, URL: { createObjectURL: () => '', revokeObjectURL: () => {} },
    confirm: () => false, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0,
    // Reduced motion: the page skips animations (a real browser mode), so the
    // stub clock never leaves input blocked behind an animation.
    matchMedia: () => ({ matches: true, addEventListener() {} }),
    location: { protocol: 'https:', hash: '', pathname: '/casino/', search: '', origin: 'https://example.github.io' },
    history: { replaceState() {} },
    localStorage: {
      getItem: k => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k),
    },
    document: {
      getElementById: id => { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id); },
      querySelectorAll: () => [], querySelector: () => null, createElement: () => makeEl('tmp'),
      addEventListener: () => {}, body: makeEl('body'),
    },
    BJ, ECON: require('./economy.js'), TABLE_RULES: require('./tables.js'), TCP: require('./tcp-core.js'),
    SLOTS: require('./slots-core.js'), SLOT_ART: require('./slots-art.js'), JACKPOT: require('./jackpot.js'), ROULETTE: require('./roulette-core.js'), PAIGOW: require('./paigow-core.js'), VPOKER: require('./video-poker-core.js'), BACCARAT: require('./baccarat-core.js'), CRAPS: require('./craps-core.js'),
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script + `
;globalThis.__h = { el: (id) => document.getElementById(id), getS: () => S, getON: () => ON, online, TS, bankroll, showGame, bjDeal, bjAct, onToggle, onRescue,
  acctSignOut, econClaimQuest, econClaimAll, econVault, econBuy, econEquip, econSpinClick, econUnclaimed, E,
  TCPS, onTcpDeal, onTcpAct, deal, resolve, getPhase: () => phase, PGS, pgDeal, pgSet, setPgLow: (l) => { pgLow = l; },
  VPS, vpDeal, vpDraw, setVpHeld: (h) => { vpHeld = h; }, BCS, bcDeal, CRS, crRoll, crClick, crTakeDown, $,
  SLS, slotST, slotPick, onSlotSpin, slotSpin, setAnimUntil: (v) => { animUntil = v; },
  getLB: () => LB, lbLoad, lbCard, RLS, onRlSpin, rlSpin,
  tnSet, tnOn, G, tnLoadBoard, tnClaim, getTNB: () => TNB, tnRender,
  get bjTable() { return bjTable; } };`, sandbox, { filename: 'index.html:script' });
  return { H: sandbox.__h, el: id => sandbox.document.getElementById(id) };
}

function newNet() { return { store: memStore({ jackpot: true }), calls: 0, responses: [], down: 0, dropReply: 0 }; }
function signedInStorage() {
  return new Map([['casino.auth.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r',
    expires_at: Math.floor(Date.now() / 1000) + 86400, user: { id: USER, email: 'p@example.com' } })]]);
}

/**
 * Finish the current round: decline insurance, then `move` (default stand).
 * Guarded: an action the page ignores (illegal right now) would otherwise
 * spin forever on resolved promises and starve the watchdog timer.
 */
async function finish(P, move = 'stand') {
  for (let guard = 0; P.H.TS().round; guard++) {
    if (guard > 50) throw new Error('round did not finish');
    const r = P.H.TS().round;
    await P.H.bjAct(r.phase === 'insurance' ? 'decline' : typeof move === 'function' ? move(r) : move);
  }
}

/** Play one whole round on the current table with basic strategy. Returns the finished round. */
async function playRound(P, rnd) {
  await P.H.bjDeal();
  let guard = 0;
  while (P.H.TS().round) {
    const r = P.H.TS().round;
    ok(r.dealer.length === 2 && r.dealer[1] === null, 'hole card present in the page mid-round');
    const a = rnd() < 0.8 ? BJ.basicStrategy(r, P.H.bankroll()) : (rnd() < 0.5 ? 'hit' : 'stand');
    const legal = BJ.legalActions(r, P.H.bankroll());
    await P.H.bjAct(legal[a] ? a : (legal.stand ? 'stand' : 'decline'));
    if (++guard > 50) throw new Error('round did not finish');
  }
  return P.H.TS().last;
}

// A stuck round is a failure, not a hang.
setTimeout(() => { console.log('\nFAIL: timed out (a round never finished?)'); process.exit(1); }, 120000).unref();

(async function main() {
  const t0 = Date.now();
  const net = newNet(), storage = signedInStorage();

  console.log('\nsign in');
  let P = loadPage(net, storage);
  await booted(P);
  const S0chips = P.H.getS().chips, ledger0 = JSON.stringify(P.H.getS().econ.ledger);
  {
    const f = fail;
    ok(P.H.online(), 'online after sign-in');
    ok(P.H.bankroll() === 1000, 'bankroll is the server wallet (1000), got ' + P.H.bankroll());
    ok(P.el('bank').textContent === '1,000' || P.el('bank').textContent === '1000', 'bank shows server chips: ' + P.el('bank').textContent);
    ok(!P.el('modeBtn').hidden && /Online/.test(P.el('modeBtn').textContent), 'mode button shows Online');
    report('signing in loads the server wallet and goes online', f);
  }

  console.log(`\nplay ${ROUNDS} online rounds per table`);
  {
    const f = fail, rnd = mulberry32(42);
    for (const t of ['bj', 'bjlo', 'bjhi', 'fb']) {   // every blackjack table on the floor
      P.H.showGame(t);
      const ts = P.H.TS();
      ts.bet = t === 'bjhi' ? 100 : 20;   // the high-limit table's minimum is 100 (tables.js floor)
      ts.side = t === 'fb' ? { perfectPairs: 0, twentyOnePlus3: 0, potOfGold: 2 }
              : t === 'bjhi' ? { perfectPairs: 0, twentyOnePlus3: 0, potOfGold: 0 }   // no side bets there
              : { perfectPairs: 2, twentyOnePlus3: 0, potOfGold: 0 };
      for (let i = 0; i < ROUNDS; i++) {
        const w = net.store.wallets.get(USER);
        if (w.chips < 300) {   // top up through a grant so the run continues
          await net.store.commit(USER, w.version, { chips: w.chips + 2000, vault: 0, econ: w.econ,
            ledger: [{ account: 'chips', amount: 2000, kind: 'quests' }] });
          // The page doesn't see a grant made behind its back until its next reply, and it refuses to
          // send a deal it thinks it can't afford (below the 100 minimum at bjhi), so hand it the
          // server's new balance. Grants don't touch tables, so no seq goes stale.
          P.H.getON().wallet.chips = net.store.wallets.get(USER).chips;
        }
        const before = net.store.wallets.get(USER).chips, rows0 = net.store.ledger.length;
        const r = await playRound(P, rnd);
        const after = net.store.wallets.get(USER).chips;
        ok(r && r.phase === 'done' && r.dealer.every(c => c !== null), 'finished round shown in full');
        // Economy grants during the round (promos, a quest rollover) are their own ledger rows.
        const extra = net.store.ledger.slice(rows0).filter(x => x.account === 'chips' && x.kind !== 'bet' && x.kind !== 'payout').reduce((a, x) => a + x.amount, 0);
        ok(after - before === r.net + extra, `server moved ${after - before}, page shows net ${r.net} + grants ${extra}`);
        ok(P.H.bankroll() === after, `page bankroll ${P.H.bankroll()} == server ${after}`);
        ok(after === net.store.ledgerSum(USER), 'server chips == ledger');
        ok(P.H.getS().chips === S0chips, 'browser chips untouched');
      }
      ok(P.H.TS().stats.rounds >= ROUNDS, `${t}: page stats counted the rounds`);
    }
    ok(JSON.stringify(P.H.getS().econ.ledger) === ledger0, 'browser ledger untouched by online play');
    const leak = net.responses.some(res => /"pos"|"cut":\s*\d+,"cards"/.test(JSON.stringify(res)) ||
      (res.view && res.view.round && res.view.round.dealer[1] != null));
    ok(!leak, 'no server response carried the shoe or a live hole card');
    report(`${2 * ROUNDS} rounds: page and server agree every round; browser chips/ledger untouched`, f);
  }

  console.log('\noffline switch');
  {
    const f = fail;
    const serverBefore = JSON.stringify(net.store.wallets.get(USER)), calls = net.calls;
    P.H.onToggle();
    ok(!P.H.online() && P.H.TS() === P.H.getS()[P.H.bjTable], 'offline: tables use the browser save');
    ok(P.H.bankroll() === P.H.getS().chips, 'offline: bank shows browser chips');
    P.H.getS().bj.bet = 10;
    P.H.showGame('bj');
    P.H.bjDeal();
    for (let g = 0; P.H.TS().round; g++) { if (g > 50) throw new Error('offline round did not finish'); P.H.bjAct(BJ.basicStrategy(P.H.TS().round, P.H.getS().chips)); }
    ok(P.H.getS().chips !== S0chips || P.H.getS().bj.last.net === 0, 'offline round moved browser chips');
    ok(net.calls === calls && JSON.stringify(net.store.wallets.get(USER)) === serverBefore, 'offline round did not touch the server');
    P.H.onToggle();
    ok(P.H.online() && P.H.bankroll() === net.store.wallets.get(USER).chips, 'back online: server chips intact');
    report('Offline plays on browser chips, server untouched; switching back is seamless', f);
  }

  console.log('\nthree card poker online');
  {
    const f = fail, rnd = mulberry32(7), N = Math.max(300, ROUNDS >> 2);
    const S0 = P.H.getS().chips, L0 = JSON.stringify(P.H.getS().econ.ledger), tcpRound0 = P.H.getS().tcpRound;
    P.H.showGame('tcp');
    ok(!P.el('game-tcp').hidden, 'Poker table shows online (no offline-only panel)');
    const T = P.H.TCPS();
    ok(T === P.H.getON().tcp, 'Poker uses the online state');
    let decisions = 0, sideOnly = 0;
    for (let i = 0; i < N; i++) {
      const w = net.store.wallets.get(USER);
      if (w.chips < 300) {
        await net.store.commit(USER, w.version, { chips: w.chips + 2000, vault: 0, econ: w.econ,
          ledger: [{ account: 'chips', amount: 2000, kind: 'quests' }] });
      }
      const pick = () => (rnd() < 0.3 ? 0 : 5 * (1 + Math.floor(rnd() * 8)));
      T.bets = { ante: pick(), pp: pick(), scb: pick() };
      if (!T.bets.ante && !T.bets.pp && !T.bets.scb) T.bets.pp = 5;
      const before = net.store.wallets.get(USER).chips, rows0 = net.store.ledger.length;
      // A grant made behind the page's back shows up on the deal's reply.
      await P.H.onTcpDeal();
      const ON = P.H.getON();
      if (ON.tcp.round) {
        decisions++;
        ok(ON.tcp.round.dealer.length === 3 && ON.tcp.round.dealer.every(c => c === null), 'dealer cards in the page mid-hand');
        ok(P.H.getPhase() === 'decision', 'page waits for play/fold');
        const play = TCP.eval3(...ON.tcp.round.player).value >= TCP.Q64 && P.H.bankroll() >= ON.tcp.round.bets.ante;
        await P.H.onTcpAct(play ? 'play' : 'fold');
      } else sideOnly++;
      const last = ON.tcp.last, after = net.store.wallets.get(USER).chips;
      ok(last && last.dealer.every(c => c !== null) && !ON.tcp.round, 'finished hand shown in full');
      const extra = net.store.ledger.slice(rows0).filter(x => x.account === 'chips' && x.kind !== 'bet' && x.kind !== 'payout').reduce((a, x) => a + x.amount, 0);
      ok(after - before === last.result.net + extra, `server moved ${after - before}, page shows net ${last.result.net} + grants ${extra}`);
      ok(P.H.bankroll() === after, 'page bankroll == server');
      ok(after === net.store.ledgerSum(USER), 'server chips == ledger');
      ok(P.H.getS().chips === S0, 'browser chips untouched');
      ok(P.H.getPhase() === 'betting', 'ready for the next hand');
    }
    ok(T.stats.hands === N, `page stats counted ${T.stats.hands} of ${N} hands`);
    ok(decisions > 0 && sideOnly > 0, 'reached play/fold hands and side-bets-only hands');
    ok(JSON.stringify(P.H.getS().econ.ledger) === L0 && P.H.getS().tcpRound === tcpRound0, 'browser ledger and offline hand untouched');
    const leak = net.responses.some(res => {
      const vs = res.tables ? [res.tables.tcp] : res.table === 'tcp' && res.view ? [res.view] : [];
      return vs.some(v => v && v.round && v.round.dealer.some(c => c !== null));
    });
    ok(!leak, 'no server response carried a dealer card before the hand ended');

    // Reload in the middle of a hand: the server still has it.
    T.bets = { ante: 10, pp: 0, scb: 0 };
    await P.H.onTcpDeal();
    const mid = P.H.getON().tcp.round;
    ok(mid && P.H.getPhase() === 'decision', 'hand waiting on play/fold');
    const P2 = loadPage(net, storage);
    await booted(P2);
    P2.H.showGame('tcp');
    const r2 = P2.H.getON().tcp.round;
    ok(r2 && JSON.stringify(r2.player) === JSON.stringify(mid.player) && r2.dealer.every(c => c === null), 'reloaded page resumes the same hand, dealer still hidden');
    ok(P2.H.getPhase() === 'decision', 'reloaded page offers play/fold');
    await P2.H.onTcpAct('fold');
    ok(!P2.H.getON().tcp.round && net.store.wallets.get(USER).chips === net.store.ledgerSum(USER), 'fold after reload settles; ledger identity');
    P = P2;

    // Offline poker still plays on browser chips and leaves the server alone.
    const serverBefore = JSON.stringify(net.store.wallets.get(USER)), calls = net.calls;
    P.H.onToggle();
    ok(!P.H.online() && P.H.TCPS() === P.H.getS(), 'offline: poker uses the browser save');
    const c0 = P.H.getS().chips;
    P.H.getS().bets = { ante: 10, pp: 5, scb: 0 };
    P.H.deal();
    if (P.H.getPhase() === 'decision') P.H.resolve(false);
    const h = P.H.getS().history[P.H.getS().history.length - 1];
    ok(P.H.getS().chips === c0 + h.net, 'offline hand moved browser chips by its net');
    ok(net.calls === calls && JSON.stringify(net.store.wallets.get(USER)) === serverBefore, 'offline hand did not touch the server');
    P.H.onToggle();
    ok(P.H.online() && P.H.bankroll() === net.store.wallets.get(USER).chips, 'back online: server chips intact');
    report(`${N} online hands: page and server agree every hand, dealer never in the page early; reload resumes; offline poker unaffected`, f);
  }

  console.log('\npai gow online');
  {
    const f = fail, rnd = mulberry32(17), N = Math.max(200, ROUNDS >> 3);
    const PAIGOW = require('./paigow-core.js');
    const S0 = P.H.getS().chips, L0 = JSON.stringify(P.H.getS().econ.ledger);
    P.H.showGame('pg');
    const T = P.H.PGS();
    ok(T === P.H.getON().pg, 'Pai Gow uses the online state');
    for (let i = 0; i < N; i++) {
      const w = net.store.wallets.get(USER);
      if (w.chips < 600) {
        await net.store.commit(USER, w.version, { chips: w.chips + 2000, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: 2000, kind: 'quests' }] });
        P.H.getON().wallet.chips = net.store.wallets.get(USER).chips;
      }
      T.bets = { ante: 20 * (1 + Math.floor(rnd() * 5)), bonus: rnd() < 0.5 ? 0 : 5, hedge: rnd() < 0.5 ? 0 : 5 };
      const before = net.store.wallets.get(USER).chips, rows0 = net.store.ledger.length;
      await P.H.pgDeal();
      const r = P.H.getON().pg.round;
      if (!r) { ok(false, 'online deal refused'); break; }
      ok(r.player.length === 7 && r.dealer.length === 7 && r.dealer.every(c => c === null), 'seven cards; dealer hidden in the page mid-hand');
      if (rnd() < 0.3) { const legal = PAIGOW.splits(r.player).filter(s => s.ok); P.H.setPgLow(legal[Math.floor(rnd() * legal.length)].low.slice()); }
      await P.H.pgSet();
      const last = P.H.getON().pg.last, after = net.store.wallets.get(USER).chips;
      ok(last && !P.H.getON().pg.round && last.dealer.every(c => c !== null), 'settled hand shown in full');
      const extra = net.store.ledger.slice(rows0).filter(x => x.account === 'chips' && x.kind !== 'bet' && x.kind !== 'payout').reduce((a, x) => a + x.amount, 0);
      ok(after - before === last.result.net + extra, `server moved ${after - before}, page shows net ${last.result.net} + grants ${extra}`);
      ok(P.H.bankroll() === after && after === net.store.ledgerSum(USER), 'page bankroll == server == ledger');
      ok(P.H.getS().chips === S0, 'browser chips untouched');
    }
    ok(T.stats.hands === N, `page stats counted ${T.stats.hands} of ${N} hands`);
    ok(JSON.stringify(P.H.getS().econ.ledger) === L0, 'browser ledger untouched');
    const leak = net.responses.some(res => {
      const vs = res.tables ? [res.tables.pg] : res.table === 'pg' && res.view ? [res.view] : [];
      return vs.some(v => v && v.round && v.round.dealer.some(c => c !== null));
    });
    ok(!leak, 'no server response carried a dealer card before the hand was set');
    // Reload in the middle of a hand: the server still has it, dealer still hidden.
    T.bets = { ante: 20, bonus: 0, hedge: 0 };
    await P.H.pgDeal();
    const mid = P.H.getON().pg.round;
    const P2 = loadPage(net, storage);
    await booted(P2);
    P2.H.showGame('pg');
    const r2 = P2.H.getON().pg.round;
    ok(mid && r2 && JSON.stringify(r2.player) === JSON.stringify(mid.player) && r2.dealer.every(c => c === null), 'reloaded page resumes the same hand');
    await P2.H.pgSet();
    ok(!P2.H.getON().pg.round && net.store.wallets.get(USER).chips === net.store.ledgerSum(USER), 'setting after reload settles; ledger identity');
    P = P2;
    report(`${N} online Pai Gow hands: page and server agree every hand, dealer never in the page early; reload resumes`, f);
  }

  console.log('\nbaccarat online');
  {
    const f = fail, rnd = mulberry32(29), N = Math.max(300, ROUNDS >> 2);
    const S0 = P.H.getS().chips, L0 = JSON.stringify(P.H.getS().econ.ledger);
    P.H.showGame('bc');
    const T = P.H.BCS();
    ok(T === P.H.getON().bc, 'baccarat uses the online state');
    for (let i = 0; i < N; i++) {
      const w = net.store.wallets.get(USER);
      if (w.chips < 600) {
        await net.store.commit(USER, w.version, { chips: w.chips + 2000, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: 2000, kind: 'quests' }] });
        P.H.getON().wallet.chips = net.store.wallets.get(USER).chips;
      }
      T.bets = { player: 0, banker: 0, tie: rnd() < 0.3 ? 5 : 0, playerPair: rnd() < 0.2 ? 5 : 0, bankerPair: 0 };
      T.bets[rnd() < 0.5 ? 'player' : 'banker'] = 20;
      const before = net.store.wallets.get(USER).chips, rows0 = net.store.ledger.length, h0 = T.stats.hands;
      await P.H.bcDeal();
      const last = P.H.getON().bc.last, after = net.store.wallets.get(USER).chips;
      ok(last && T.stats.hands === h0 + 1, 'one hand dealt and shown');
      if (!last) break;
      const extra = net.store.ledger.slice(rows0).filter(x => x.account === 'chips' && x.kind !== 'bet' && x.kind !== 'payout').reduce((a, x) => a + x.amount, 0);
      ok(after - before === last.result.net + extra, `server moved ${after - before}, page shows net ${last.result.net} + grants ${extra}`);
      ok(P.H.bankroll() === after && after === net.store.ledgerSum(USER), 'page bankroll == server == ledger');
      ok(P.H.getS().chips === S0, 'browser chips untouched');
    }
    ok(T.stats.hands === N, `page stats counted ${T.stats.hands} of ${N} hands`);
    ok(T.road.length === Math.min(N, 72), 'the scoreboard comes from the server');
    ok(JSON.stringify(P.H.getS().econ.ledger) === L0, 'browser ledger untouched');
    const road = JSON.stringify(T.road);
    const P2 = loadPage(net, storage);
    await booted(P2);
    P2.H.showGame('bc');
    ok(JSON.stringify(P2.H.BCS().road) === road, 'a reload shows the same scoreboard, from the server');
    P = P2;
    report(`${N} online baccarat hands: page and server agree every hand; scoreboard from the server survives a reload`, f);
  }

  console.log('\ncraps online');
  {
    const f = fail, rnd = mulberry32(31), N = Math.max(300, ROUNDS >> 2);
    const C = require('./craps-core.js');
    const S0 = P.H.getS().chips, L0 = JSON.stringify(P.H.getS().econ.ledger);
    P.H.showGame('cr');
    const T = P.H.CRS();
    ok(T === P.H.getON().cr, 'craps uses the online state');
    const KEYS = ['pass', 'dp', 'come', 'dc', 'place6', 'place9', 'hard8', 'field', 'yo', 'passOdds', 'dpOdds', 'comeOdds6', 'comeOdds8'];
    let rolled = 0, downs = 0;
    for (let i = 0; i < N; i++) {
      const w = net.store.wallets.get(USER);
      if (w.chips < 800) {
        await net.store.commit(USER, w.version, { chips: w.chips + 3000, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: 3000, kind: 'quests' }] });
        P.H.getON().wallet.chips = net.store.wallets.get(USER).chips;
      }
      const k = Math.floor(rnd() * 3);
      for (let j = 0; j < k; j++) { T.chip = [1, 5, 25][Math.floor(rnd() * 3)]; P.H.crClick(KEYS[Math.floor(rnd() * KEYS.length)]); }
      if (T.point === null && !T.want.pass && !T.want.dp) P.H.crClick('pass');
      const before = net.store.wallets.get(USER).chips, rows0 = net.store.ledger.length, r0 = T.stats.rolls, in0 = C.sum(T.bets);
      if (rnd() < 0.04) {
        await P.H.crTakeDown();
        const after = net.store.wallets.get(USER).chips;
        ok(after - before === in0 - C.sum(T.bets), 'take-down: exactly what came down comes back');
        downs++;
      } else {
        await P.H.crRoll();
        if (T.stats.rolls !== r0 + 1) { ok(false, 'a roll was refused: ' + P.H.$('crMsg').innerHTML); break; }
        const last = T.last, after = net.store.wallets.get(USER).chips;
        const extra = net.store.ledger.slice(rows0).filter(x => x.account === 'chips' && x.kind !== 'bet' && x.kind !== 'payout').reduce((a, x) => a + x.amount, 0);
        ok(after - before === -(C.sum(last.bets) - in0) + last.returned + extra, `server moved ${after - before}; page: layout ${C.sum(last.bets) - in0} down, ${last.returned} back, grants ${extra}`);
        rolled++;
      }
      const tbl = net.store.tables.get(USER + '/cr').cr;
      ok(JSON.stringify(tbl.bets) === JSON.stringify(T.bets) && tbl.point === T.point, 'the page shows the server\'s table');
      ok(P.H.bankroll() === net.store.wallets.get(USER).chips && net.store.wallets.get(USER).chips === net.store.ledgerSum(USER), 'page bankroll == server == ledger');
      ok(P.H.getS().chips === S0, 'browser chips untouched');
      if (fail - f > 15) break;
    }
    ok(T.stats.rolls === rolled && rolled > N * 0.8 && downs > 0, `page stats counted ${T.stats.rolls} of ${rolled} rolls (${downs} take-downs)`);
    ok(JSON.stringify(P.H.getS().econ.ledger) === L0, 'browser ledger untouched');
    const table = JSON.stringify([T.point, T.bets, T.recent]);
    const P2 = loadPage(net, storage);
    await booted(P2);
    P2.H.showGame('cr');
    ok(JSON.stringify([P2.H.CRS().point, P2.H.CRS().bets, P2.H.CRS().recent]) === table, 'a reload shows the same table, from the server');
    P = P2;
    // Leave the table empty: chips on the layout are in play, so a Pass bet left riding would
    // (correctly) block the Rescue Wheel in a later section. Contract bets are rolled out.
    const T2 = P.H.CRS();
    let g2 = 0;
    while (C.sum(T2.bets) && g2++ < 300) {
      await P.H.crTakeDown();
      if (C.sum(T2.bets)) { T2.want = Object.assign({}, T2.bets); await P.H.crRoll(); }
    }
    ok(!C.sum(T2.bets) && !C.sum(net.store.tables.get(USER + '/cr').cr.bets), 'the craps table is cleared before moving on');
    report(`${N} online craps requests: page and server agree every roll and take-down; the table survives a reload`, f);
  }

  console.log('\nvideo poker online');
  {
    const f = fail, rnd = mulberry32(23), N = Math.max(300, ROUNDS >> 2);
    const R = require('./tables.js').videoPoker, ids = Object.keys(R.machines);
    const S0 = P.H.getS().chips, L0 = JSON.stringify(P.H.getS().econ.ledger);
    P.H.showGame('vp');
    const T = P.H.VPS();
    ok(T === P.H.getON().vp, 'video poker uses the online state');
    for (let i = 0; i < N; i++) {
      const w = net.store.wallets.get(USER);
      if (w.chips < 600) {
        await net.store.commit(USER, w.version, { chips: w.chips + 2000, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: 2000, kind: 'quests' }] });
        P.H.getON().wallet.chips = net.store.wallets.get(USER).chips;
      }
      T.machine = ids[i % ids.length]; T.coins = 1 + Math.floor(rnd() * 5); T.denom = R.denoms[Math.floor(rnd() * 3)];
      const before = net.store.wallets.get(USER).chips, rows0 = net.store.ledger.length;
      await P.H.vpDeal();
      const r = P.H.getON().vp.round;
      if (!r) { ok(false, 'online deal refused'); break; }
      ok(r.hand.length === 5 && !('draws' in r), 'five cards; the replacements never in the page');
      const held = [0, 1, 2, 3, 4].map(() => rnd() < 0.4);
      P.H.setVpHeld(held);
      await P.H.vpDraw();
      const last = P.H.getON().vp.last, after = net.store.wallets.get(USER).chips;
      ok(last && !P.H.getON().vp.round && last.final.every((c, k) => !held[k] || c === r.hand[k]), 'drawn: held cards kept');
      const extra = net.store.ledger.slice(rows0).filter(x => x.account === 'chips' && x.kind !== 'bet' && x.kind !== 'payout').reduce((a, x) => a + x.amount, 0);
      ok(after - before === last.result.net + extra, `server moved ${after - before}, page shows net ${last.result.net} + grants ${extra}`);
      ok(P.H.bankroll() === after && after === net.store.ledgerSum(USER), 'page bankroll == server == ledger');
      ok(P.H.getS().chips === S0, 'browser chips untouched');
    }
    ok(T.stats.hands === N, `page stats counted ${T.stats.hands} of ${N} hands`);
    ok(JSON.stringify(P.H.getS().econ.ledger) === L0, 'browser ledger untouched');
    ok(!net.responses.some(res => JSON.stringify(res).includes('"draws"')), 'no server response carried the replacement cards');
    // Reload in the middle of a hand: the server still has it.
    T.coins = 5; T.denom = 1;
    await P.H.vpDeal();
    const mid = P.H.getON().vp.round;
    const P2 = loadPage(net, storage);
    await booted(P2);
    P2.H.showGame('vp');
    const r2 = P2.H.getON().vp.round;
    ok(mid && r2 && JSON.stringify(r2.hand) === JSON.stringify(mid.hand), 'reloaded page resumes the same hand');
    ok(P2.H.VPS().machine === T.machine, 'machine choice survives the reload');
    await P2.H.vpDraw();
    ok(!P2.H.getON().vp.round && net.store.wallets.get(USER).chips === net.store.ledgerSum(USER), 'drawing after reload settles; ledger identity');
    P = P2;
    report(`${N} online video poker hands: page and server agree every hand, replacements never in the page; reload resumes`, f);
  }

  console.log('\nslots online');
  {
    const f = fail, SLOTS = require('./slots-core.js');
    const S0 = P.H.getS().chips, L0 = JSON.stringify(P.H.getS().econ.ledger), offSlots = JSON.stringify(P.H.getS().slots.m);
    P.H.showGame('slots');
    ok(P.H.SLS() === P.H.getON().slots, 'slots use the online state');
    let spins = 0, frees = 0;
    for (const id of SLOTS.MACHINE_IDS) {
      P.H.slotPick(id);
      const st = P.H.slotST(), m = SLOTS.MACHINES[id];
      st.level = m.kind === 'classic' ? 5 : 1;
      for (let i = 0; i < 150 || st.free; i++) {
        const w = net.store.wallets.get(USER);
        if (w.chips < 300) await net.store.commit(USER, w.version, { chips: w.chips + 2000, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: 2000, kind: 'quests' }] });
        const before = net.store.wallets.get(USER).chips, rows0 = net.store.ledger.length, wasFree = !!st.free;
        await P.H.onSlotSpin();
        spins++; if (wasFree) frees++;
        const after = net.store.wallets.get(USER).chips, last = st.last;
        const extra = net.store.ledger.slice(rows0).filter(x => x.account === 'chips' && x.kind !== 'bet' && x.kind !== 'payout').reduce((a, x) => a + x.amount, 0);
        // a linked jackpot (rare here, but the Mini can drop) is paid on top of the spin
        const jp = (last && last.jackpotWin) || 0;
        ok(last && after - before === last.win - last.cost + jp + extra, `${id}: server moved ${after - before}, page shows ${last && last.win - last.cost} + jackpot ${jp} + ${extra}`);
        ok(P.H.bankroll() === after && after === net.store.ledgerSum(USER), 'page bankroll == server == ledger');
        ok(!wasFree || last.cost === 0, 'free spin charged');
        if (i > 2000) break;
      }
    }
    // (Free spins online are checked below: that loop spins until a feature triggers.)
    ok(P.H.getS().chips === S0 && JSON.stringify(P.H.getS().econ.ledger) === L0 && JSON.stringify(P.H.getS().slots.m) === offSlots,
      'browser chips, ledger and offline slots untouched');

    // Reload in the middle of a feature: the server has it.
    P.H.slotPick('galleon');
    const st = P.H.slotST();
    for (let g = 0; !st.free && g < 5000; g++) {
      const w = net.store.wallets.get(USER);
      if (w.chips < 300) await net.store.commit(USER, w.version, { chips: w.chips + 2000, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: 2000, kind: 'quests' }] });
      await P.H.onSlotSpin();
    }
    ok(!!st.free, 'triggered free spins online');
    const feature = JSON.stringify(st.free);
    const P2 = loadPage(net, storage);
    await booted(P2);
    P2.H.showGame('slots');
    ok(P2.H.SLS().machine === 'galleon' && JSON.stringify(P2.H.slotST().free) === feature, 'reloaded page has the same feature, from the server');
    const c0 = net.store.wallets.get(USER).chips;
    await P2.H.onSlotSpin();
    ok(P2.H.slotST().last.cost === 0 && net.store.wallets.get(USER).chips >= c0, 'resumed free spin played free');
    while (P2.H.slotST().free) await P2.H.onSlotSpin();
    P = P2;
    report(`${spins} online spins (${frees} free) on ${SLOTS.MACHINE_IDS.length} machines: page == server every spin; feature survives a reload; browser untouched`, f);
  }

  console.log('\nlinked jackpots');
  {
    const f = fail, JACKPOT = require('./jackpot.js');
    P.H.showGame('slots');
    P.H.slotPick('gilded');
    const st = P.H.slotST();
    st.level = 25;
    // Make sure the pool exists, then set the Mini to drop on the next paid spin.
    await P.H.onSlotSpin();
    while (st.free) await P.H.onSlotSpin();
    const pool = net.store.jp.state;
    ok(pool && P.H.getON().jackpot && P.H.getON().jackpot.tiers.length === 4, 'page has the server\'s meters');
    pool.tiers.mini.hp = pool.tiers.mini.meter + 1;
    const commit = pool.tiers.mini.commit = await JACKPOT.sha256Hex(JACKPOT.commitText('mini', pool.tiers.mini.hp, pool.tiers.mini.salt));
    const before = net.store.wallets.get(USER).chips, rows0 = net.store.ledger.length;
    await P.H.onSlotSpin();
    const last = st.last, jpRows = net.store.ledger.slice(rows0).filter(x => /^jp:mini/.test(x.ref || ''));
    ok(jpRows.length === 1, 'the Mini dropped on that spin and was paid by a jp: ledger row');
    const res = net.responses[net.responses.length - 1].view.last;
    ok(res.jackpots.length >= 1 && res.jackpots[0].tier === 'mini' && res.jackpots[0].reveal.commit === commit, 'the spin carries the hit with its reveal');
    ok(P.H.el('bigHit').hidden === false && /Mini jackpot/i.test(P.H.el('bhTitle').textContent), 'the jackpot popup is up');
    const after = net.store.wallets.get(USER).chips;
    ok(after - before === res.win + res.jackpotWin - res.cost && P.H.bankroll() === after && after === net.store.ledgerSum(USER), 'page == server == ledger with the jackpot');
    ok(st.stats.jackpots >= 1, 'page stats count the jackpot');
    ok(!JACKPOT.auditError(net.store.jp.state), 'pool audit after the hit');
    // Another player's hit shows up on the next reply.
    net.store.jp.hits.push({ at: new Date(Date.now() + 5).toISOString(), user_id: 'someone-else', tier: 'major', amount: 6123, table_id: 'slot_lantern', name: 'Sam', reveal: null });
    await P.H.onSlotSpin();
    const seen = P.H.getON().jpHits.find(x => x.name === 'Sam');
    ok(seen && seen.mine === false && !('user_id' in seen), 'another player\'s hit arrives, by name, never by user id');
    ok(P.H.getON().jpHits.some(x => x.mine && x.tier === 'mini'), 'your own hit is marked as yours');
    const leak = net.responses.some(r => /"hp"\s*:\s*\d+,\s*"salt"/.test(JSON.stringify(r.jackpot || {})));
    ok(!leak, 'a meters view carried a live drop point');
    while (st.free) await P.H.onSlotSpin();
    report('meters from the server; a Mini drop is ledgered, celebrated and counted; other players\' hits arrive by name; no drop point leaks', f);
  }

  console.log('\nreload mid-round');
  {
    const f = fail;
    P.H.showGame('fb');
    let r = null;
    for (let i = 0; i < 200 && !r; i++) {   // deal until a round is left waiting for a decision
      await P.H.bjDeal();
      if (P.H.TS().round) r = P.H.TS().round;
    }
    const wagered = r.wagered, cards = JSON.stringify(r.hands.map(h => h.cards));
    const P2 = loadPage(net, storage);   // same browser, fresh page load
    await booted(P2);
    P2.H.showGame('fb');
    const r2 = P2.H.TS().round;
    ok(P2.H.online() && r2 && JSON.stringify(r2.hands.map(h => h.cards)) === cards && r2.wagered === wagered,
      'reloaded page resumes the same round from the server');
    ok(r2 && r2.dealer[1] === null, 'resumed round still hides the hole card');
    await finish(P2);
    ok(net.store.wallets.get(USER).chips === net.store.ledgerSum(USER), 'ledger identity after resumed round');
    P = P2;
    report('a reload mid-round resumes it from the server, hole card still hidden', f);
  }

  console.log('\nconnection problems');
  {
    const f = fail;
    P.H.showGame('bj');
    const bets = () => net.store.ledger.filter(x => x.kind === 'bet').length;
    // 1. Request never reaches the server (down), resync also fails once.
    let b0 = bets();
    net.down = 2;
    await P.H.bjDeal();
    ok(bets() === b0 && !P.H.TS().round, 'failed request: nothing bet, no phantom round');
    // 2. Server applies the deal but the reply is lost: page resyncs and shows the real round.
    b0 = bets();
    net.dropReply = 1;
    await P.H.bjDeal();
    const w = net.store.wallets.get(USER);
    ok(bets() === b0 + 1, 'lost reply: exactly one bet placed');
    ok(P.H.bankroll() === w.chips, 'lost reply: page resynced to the server balance');
    const srv = net.store.tables.get(USER + '/bj');
    ok(P.H.TS().seq === srv.seq, 'lost reply: page has the current seq');
    await finish(P);
    // 3. A click with a stale seq (as from a second tab) is refused and resynced.
    P.H.TS().seq -= 1;
    b0 = bets();
    await P.H.bjDeal();
    ok(bets() === b0 && P.H.TS().seq === net.store.tables.get(USER + '/bj').seq, 'stale click refused, page resynced');
    await P.H.bjDeal();
    ok(bets() === b0 + 1, 'next click works');
    await finish(P);
    report('dropped requests and lost replies resync; nothing lost or doubled', f);
  }

  console.log('\nrescue wheel');
  {
    const f = fail;
    P.H.showGame('bj');
    // Lose everything at the table (no shortcuts: real rounds through the page).
    const w0 = net.store.wallets.get(USER);
    await net.store.commit(USER, w0.version, { chips: 30, vault: 0, econ: w0.econ,
      ledger: [{ account: 'chips', amount: 30 - w0.chips, kind: 'shop' }] });
    const S0 = P.H.getS().chips;
    P.H.TS().bet = 10;
    P.H.TS().side = { perfectPairs: 0, twentyOnePlus3: 0 };   // 10 a round, so it can get under 10
    let guard = 0;
    while (net.store.wallets.get(USER).chips >= 10 && guard++ < 500) {
      await P.H.bjDeal();
      await finish(P, 'hit');
    }
    const low = net.store.wallets.get(USER).chips;
    ok(low < 10 && P.H.bankroll() === low, 'played down below 10 online');
    ok(/Rescue Wheel/.test(P.el('bjMsg').innerHTML), 'broke message offers the Rescue Wheel');
    ok(/25 \(50%\)/.test(P.el('bjMsg').innerHTML), 'broke message shows the published odds');
    await P.H.onRescue();
    const w = net.store.wallets.get(USER);
    const row = net.store.ledger[net.store.ledger.length - 1];
    ok(row.kind === 'rescueWheel' && w.chips === low + row.amount, 'server paid the rescue through the ledger');
    ok(P.H.bankroll() === w.chips, 'page shows the rescued balance');
    ok(P.H.getS().chips === S0, 'rescue did not touch browser chips');
    const n = net.store.ledger.length;
    await P.H.onRescue();
    ok(net.store.ledger.length === n, 'second rescue refused once above 10');
    report('play down to broke, rescue pays via the server ledger, odds shown, no double rescue', f);
  }

  console.log('\nrewards online');
  {
    const f = fail, S0 = P.H.getS().chips, L0 = JSON.stringify(P.H.getS().econ.ledger);
    const lastRow = () => net.store.ledger[net.store.ledger.length - 1];
    const synced = () => P.H.bankroll() === net.store.wallets.get(USER).chips && P.H.E().vault.balance === net.store.wallets.get(USER).vault;
    P.H.showGame('rewards');
    ok(!P.el('game-rewards').hidden, 'Rewards tab is available online');
    ok(JSON.stringify(P.H.E()) === JSON.stringify(net.store.wallets.get(USER).econ) || P.H.E().quests.day === net.store.wallets.get(USER).econ.quests.day,
      'page shows the server\'s economy state');

    // Give the account some chips to work with (a server-side grant, then refresh).
    let w = net.store.wallets.get(USER);
    await net.store.commit(USER, w.version, { chips: w.chips + 60000, vault: w.vault, econ: w.econ, ledger: [{ account: 'chips', amount: 60000, kind: 'promo' }] });
    await P.H.econVault(0);   // refused (zero), but refreshes the wallet
    ok(synced(), 'page picked up the server balance');

    // Bonus Wheel through the page's own spin button handler.
    const rows0 = net.store.ledger.length;
    P.H.econSpinClick('bonus');
    await tick();
    ok(net.store.ledger.length === rows0 + 1 && lastRow().kind === 'bonusWheel', 'Bonus Wheel spun on the server, paid via a bonusWheel row');
    ok(synced(), 'page balance matches the server after the spin');
    P.H.econSpinClick('bonus');
    await tick();
    ok(net.store.ledger.length === rows0 + 1, 'second spin refused by the server (cooldown)');

    // Vault.
    ok(await P.H.econVault(5000), 'deposit 5,000 via the page');
    ok(net.store.wallets.get(USER).vault === 5000 && synced(), 'server vault holds 5,000; page agrees');
    ok(!(await P.H.econVault(-999999)), 'over-withdraw refused');
    ok(await P.H.econVault(-1000), 'withdraw 1,000');
    ok(net.store.wallets.get(USER).vault === 4000 && synced(), 'server vault 4,000');

    // Shop: buy something on sale today, then equip a default back.
    const ECON = require('./economy.js');
    const t = new Date(), cyc = ECON.shopCycle(t);
    const id = [cyc.deal, ...cyc.spotlight, ...ECON.SHOP.map(x => x.id)]
      .find(x => { const p = ECON.shopPrice(x, t); return p && p.price > 0 && p.price <= P.H.bankroll() && !P.H.E().owned.includes(x); });
    ok(await P.H.econBuy(id), 'buy ' + id);
    ok(net.store.wallets.get(USER).econ.owned.includes(id) && lastRow().kind === 'shop' && synced(), 'server recorded the purchase via a shop row');
    ok(!(await P.H.econBuy(id)), 'buying it twice refused');
    ok(await P.H.econEquip('back-blue'), 'equip an owned card back');
    ok(net.store.wallets.get(USER).econ.equipped.back === 'back-blue', 'server recorded the equip');

    // Quests: finish one on the server and claim it through the page.
    w = net.store.wallets.get(USER);
    const e = JSON.parse(JSON.stringify(w.econ));
    // Earlier sections may have finished every quest today; reuse one if so.
    let qi = e.quests.list.findIndex(q => !q.done);
    if (qi < 0) qi = 0;
    if (qi >= 0) {
      Object.assign(e.quests.list[qi], { done: true, progress: e.quests.list[qi].target, claimed: false, reward: { chips: 77, xp: 7 } });
      await net.store.commit(USER, w.version, { chips: w.chips, vault: w.vault, econ: e, ledger: [] });
      await P.H.econVault(0);   // refresh
      ok(P.H.econUnclaimed().length >= 1, 'page sees the finished quest');
      const rw = await P.H.econClaimQuest(qi, e.quests.day);
      ok(rw && rw.chips === 77 && lastRow().kind === 'quests' && lastRow().amount === 77 && synced(), 'claimed through the page: server paid 77 via a quests row');
      ok(!(await P.H.econClaimQuest(qi, e.quests.day)), 'claiming again refused');
    } else ok(false, 'no open quest to finish');

    ok(net.store.wallets.get(USER).chips === net.store.ledgerSum(USER, 'chips') &&
       net.store.wallets.get(USER).vault === net.store.ledgerSum(USER, 'vault'), 'server ledger identity, chips and vault');
    ok(P.H.getS().chips === S0 && JSON.stringify(P.H.getS().econ.ledger) === L0, 'browser chips and browser ledger untouched by online rewards');
    report('Rewards online: Bonus Wheel, vault, shop, equip and quest claims all run on the server; page mirrors it', f);
  }

  console.log('\nroulette online');
  {
    const f = fail, R = require('./roulette-core.js');
    const S0 = P.H.getS().chips, rl0 = JSON.stringify(P.H.getS().rl.stats);
    P.H.showGame('roulette');
    ok(P.H.RLS() === P.H.getON().rl, 'roulette uses the online state');
    for (const wheel of R.WHEEL_IDS) {
      P.H.RLS().wheel = wheel;
      for (let i = 0; i < 60; i++) {
        const w = net.store.wallets.get(USER);
        if (w.chips < 300) await net.store.commit(USER, w.version, { chips: w.chips + 2000, vault: 0, econ: w.econ, ledger: [{ account: 'chips', amount: 2000, kind: 'quests' }] });
        P.H.RLS().bets = { 'straight:17': 15, ['red:' + [...R.RED].sort((a, b) => a - b).join('-')]: 10 };
        const before = net.store.wallets.get(USER).chips, rows0 = net.store.ledger.length;
        await P.H.onRlSpin();
        const res = net.responses[net.responses.length - 1].view.last;
        const after = net.store.wallets.get(USER).chips;
        const extra = net.store.ledger.slice(rows0).filter(x => x.account === 'chips' && x.kind !== 'bet' && x.kind !== 'payout').reduce((a, x) => a + x.amount, 0);
        ok(after - before === res.net + extra, `server moved ${after - before}, spin net ${res.net} + ${extra}`);
        ok(P.H.bankroll() === after && P.H.RLS().recent[0] === res.pocket, 'page bankroll and tote board match the server');
        ok(Object.keys(P.H.RLS().bets).length === 0 && P.H.RLS().lastBets['straight:17'] === 15, 'layout cleared, bets kept for Rebet');
      }
    }
    ok(P.H.getS().chips === S0 && JSON.stringify(P.H.getS().rl.stats) === rl0, 'browser chips and offline roulette untouched');
    report('120 online spins on both wheels: page == server every spin; browser untouched', f);
  }

  console.log('\ntournament');
  {
    const f = fail, ECON = require('./economy.js'), R = require('./roulette-core.js'), SLOTS = require('./slots-core.js');
    const TN = ECON.TOURNEY, week = ECON.tourneyWeek(new Date()), key = USER + '/' + ECON.tourneyTable(week);
    const ON = P.H.getON();
    const noVer = (w) => JSON.stringify(Object.assign({}, w, { version: 0 })), w0 = noVer(net.store.wallets.get(USER)), real0 = JSON.stringify([ON.ts.bj.seq, ON.tcp.seq, ON.rl.seq, ON.slots.m.galleon.seq]);
    const S0 = P.H.getS().chips;
    ok(ON.tn && ON.tn.entry && ON.tn.entry.week === week && ON.tn.entry.chips === TN.stack && !P.H.tnOn(), 'the week\'s entry loaded at boot, tournament mode off');
    P.H.tnSet(true);
    ok(P.H.tnOn() && P.H.bankroll() === TN.stack && P.H.G() === ON.tn.g, 'tournament mode: bankroll is the stack, tables are the entry\'s');
    ok(P.el('bankLbl').textContent === 'tournament chips' && !P.el('tnBadge').hidden, 'header says tournament chips; badge shown');
    const entry = () => net.store.tables.get(key);
    const same = (label) => ok(P.H.bankroll() === entry().chips && ON.tn.entry.chips === entry().chips && ON.tn.entry.rounds === entry().rounds,
      `${label}: page stack ${P.H.bankroll()} == server entry ${entry() && entry().chips}`);
    P.H.showGame('bj');
    ok(P.H.TS() === ON.tn.g.ts.bj, 'blackjack plays the entry\'s table');
    const rnd = mulberry32(31);
    for (let i = 0; i < 12; i++) { await playRound(P, rnd); same('blackjack'); }
    ok(entry().rounds === 12, '12 blackjack rounds counted (' + entry().rounds + ')');
    P.H.showGame('tcp');
    for (let i = 0; i < 6; i++) {
      P.H.TCPS().bets = { ante: 25, pp: 5, scb: 0 };
      await P.H.onTcpDeal();
      if (P.H.TCPS().round) await P.H.onTcpAct('play');
      same('three card poker');
    }
    P.H.showGame('roulette');
    for (let i = 0; i < 6; i++) {
      P.H.RLS().bets = { ['red:' + [...R.RED].sort((a, b) => a - b).join('-')]: 50 };
      await P.H.onRlSpin();
      same('roulette');
    }
    P.H.showGame('slots'); P.H.slotPick('galleon'); P.H.slotST().level = 2;
    // 8 paid spins (free spins don't count as rounds), then any feature played out
    for (let paid = 0, i = 0; paid < 8 || P.H.slotST().free; i++) { if (!P.H.slotST().free) paid++; await P.H.onSlotSpin(); same('slots'); if (i > 300) break; }
    ok(entry().rounds === 32 && /32\/100/.test(P.el('tnBadge').textContent), 'rounds counted across games (free spins not); badge shows them: ' + entry().rounds);
    ok(noVer(net.store.wallets.get(USER)) === w0, 'the wallet never moved (chips, vault, XP, quests)');
    ok(JSON.stringify([ON.ts.bj.seq, ON.tcp.seq, ON.rl.seq, ON.slots.m.galleon.seq]) === real0, 'your own online tables never moved');
    ok(P.H.getS().chips === S0, 'browser chips untouched');
    // over the tournament limit: refused in the page (Bronze's own limit is lower, the tournament's is the same for all)
    P.H.showGame('bj'); P.H.TS().bet = TN.maxBet + 500;
    const calls = net.calls; await P.H.bjDeal();
    ok(net.calls === calls && /tournament|limit/i.test(P.el('bjMsg').textContent), 'over the tournament limit stopped in the page');
    P.H.TS().bet = 10;
    P.H.tnSet(false);
    ok(!P.H.tnOn() && P.H.bankroll() === net.store.wallets.get(USER).chips && P.H.TS() === ON.ts.bj && P.el('tnBadge').hidden, 'back to your chips');
    // reload: the entry comes back from the server
    const P2 = loadPage(net, storage); await booted(P2); await tick(200);
    const ON2 = P2.H.getON();
    ok(ON2.tn.entry.chips === entry().chips && ON2.tn.entry.rounds === entry().rounds && !P2.H.tnOn(), 'a reload restores the entry from the server');
    P2.H.tnSet(true);
    ok(P2.H.bankroll() === entry().chips && ON2.tn.g.ts.bj.seq === entry().tables.bj.seq, '...and its tables');
    P2.H.tnSet(false);
    // last week's prize: an entry that played every round, claimed from the Tournament tab
    const prev = ECON.tourneyWeek(new Date(ECON.tourneyBounds(week).start.getTime() - 86400000));
    net.store.profiles.set(USER, { display_name: 'Tester', avatar: 'fox' });
    net.store.tables.set(USER + '/' + ECON.tourneyTable(prev), { week: prev, chips: 18000, rounds: TN.rounds, entered: 1, paid: null, tables: {} });
    P.H.showGame('tourney');
    await P.H.tnLoadBoard(true);
    const TNB = P.H.getTNB();
    ok(TNB.data && TNB.data.last && TNB.data.last.final && TNB.data.current, 'standings for this week and last week');
    TNB.view = 'last'; P.H.tnRender();
    ok(/data-tnclaim/.test(P.el('tnBody').innerHTML), 'a claim button for last week\'s prize');
    const c0 = net.store.wallets.get(USER).chips;
    await P.H.tnClaim(prev); await tick();
    const row = net.store.ledger[net.store.ledger.length - 1];
    ok(net.store.wallets.get(USER).chips === c0 + TN.prizes[0] && row.kind === 'tournament' && P.H.bankroll() === c0 + TN.prizes[0], 'prize paid through the ledger: ' + (net.store.wallets.get(USER).chips - c0));
    TNB.view = 'current'; P.H.tnRender();
    ok(/Tester/.test(P.el('tnBody').innerHTML) && /Tournament stack/.test(P.el('tnEntry').innerHTML), 'this week\'s standings and your entry drawn');
    report('tournament mode: every game on the entry, page == server every round; wallet and own tables untouched; reload; prize claim', f);
  }

  console.log('\nplayers');
  {
    const f = fail;
    net.store.profiles.set(USER, { display_name: 'Tester', avatar: 'fox' });
    net.store.profiles.set('friend-1', { display_name: 'Sam', avatar: 'owl' });
    await net.store.openWallet('friend-1', 1000);
    P.H.showGame('players');
    await tick();
    const LB = P.H.getLB();
    ok(LB.data && LB.data.players.length === 2, 'the board loaded both players from the server');
    const me = LB.data && LB.data.players.find(p => p.mine);
    ok(me && me.name === 'Tester' && me.worth === net.store.wallets.get(USER).chips + net.store.wallets.get(USER).vault, 'your row has your server worth');
    const body = P.el('lbBody').innerHTML;
    ok(/Tester/.test(body) && /Sam/.test(body) && /avf/.test(body), 'rows drawn with framed avatars');
    P.H.lbCard(0);
    ok(P.el('lbCard').hidden === false && /Net worth/.test(P.el('lbCard').innerHTML), 'a player card opens');
    report('Players tab: the server\'s board, your row marked, framed avatars, player cards', f);
  }

  console.log('\nsign out');
  {
    const f = fail;
    await P.H.acctSignOut();
    ok(!P.H.online() && P.H.bankroll() === P.H.getS().chips, 'signed out: offline on browser chips');
    ok(P.el('modeBtn').hidden, 'mode button hidden when signed out');
    report('signing out returns to offline play', f);
  }

  console.log(`\n${fail ? 'FAIL' : 'PASS'}: ${pass} checks, ${fail} failed (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
