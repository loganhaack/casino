/*
 * Sound effects: presentation only.
 *
 * Every sound is synthesized with the Web Audio API (oscillators and
 * filtered noise), so there are no audio files and index.html still opens
 * from file://. Quiet by design (master volume 0.2). The on/off choice is a
 * per-browser preference in localStorage. Nothing here knows a result: the
 * page asks for a sound by name after a result is already decided.
 *
 * Browsers only allow audio after a user gesture; the context is created on
 * the first sound, which always follows a click. With no Web Audio (Node
 * harnesses, old browsers) every call is a no-op.
 */
(function (root) {
  'use strict';
  const KEY = 'casino.sound.v1';
  let ctx = null, master = null, noiseBuf = null;
  let on = (() => { try { return root.localStorage ? root.localStorage.getItem(KEY) !== 'off' : true; } catch (e) { return true; } })();

  function audio() {
    if (!on) return null;
    if (!ctx) {
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch (e) { return null; }
      master = ctx.createGain();
      master.gain.value = 0.2;
      master.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;   // white noise for clicks and shuffles (not game randomness)
    }
    if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
    return ctx;
  }

  function env(g, t, vol, attack, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  function tone(t, freq, dur, o) {
    o = o || {};
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (o.glide) osc.frequency.exponentialRampToValueAtTime(o.glide, t + dur);
    env(g, t, o.vol || 0.4, o.attack || 0.005, dur);
    osc.connect(g); g.connect(o.out || master);
    osc.start(t); osc.stop(t + dur + 0.05);
  }
  function noise(t, dur, o) {
    o = o || {};
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseBuf;
    f.type = o.filter || 'bandpass';
    f.frequency.value = o.freq || 2000;
    f.Q.value = o.q || 1;
    env(g, t, o.vol || 0.3, o.attack || 0.002, dur);
    src.connect(f); f.connect(g); g.connect(o.out || master);
    src.start(t); src.stop(t + dur + 0.05);
  }
  const notes = (t, freqs, step, dur, o) => freqs.forEach((f, i) => tone(t + i * step, f, dur, o));

  const SOUNDS = {
    chip:  (t) => { noise(t, 0.045, { freq: 3200, q: 3, vol: 0.35 }); tone(t, 2600, 0.04, { type: 'triangle', vol: 0.12 }); },
    card:  (t) => noise(t, 0.08, { freq: 1600, q: 0.7, vol: 0.22 }),
    flip:  (t) => noise(t, 0.05, { freq: 2600, q: 1.2, vol: 0.16 }),
    // A riffle: two quick runs of card ticks, then the squared-up thump.
    shuffle: (t) => {
      for (let k = 0; k < 2; k++) for (let i = 0; i < 12; i++) {
        noise(t + k * 0.45 + i * 0.022, 0.03, { freq: 2200 + i * 60, q: 1.4, vol: 0.12 });
      }
      noise(t + 0.95, 0.07, { freq: 500, q: 0.8, vol: 0.25 });
    },
    // Reels: a soft mechanical whir for `ms`, then each reel's thunk.
    spin:  (t, ms) => {
      const end = t + (ms || 1000) / 1000;
      for (let x = t; x < end - 0.05; x += 0.065) noise(x, 0.03, { freq: 900 + 300 * Math.sin(x * 9), q: 2, vol: 0.06 });
    },
    reelStop: (t) => { tone(t, 150, 0.12, { vol: 0.45, glide: 70 }); noise(t, 0.04, { freq: 700, q: 1, vol: 0.25 }); },
    tease: (t) => tone(t, 220, 0.6, { type: 'sawtooth', vol: 0.05, glide: 440, attack: 0.1 }),
    coin:  (t) => tone(t, 1500 + Math.random() * 500, 0.05, { type: 'triangle', vol: 0.08 }),
    // Wins, by size: 1 small, 2 medium, 3 large.
    win:   (t, level) => {
      const seq = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568];
      notes(t, seq.slice(0, 2 + 2 * Math.min(level || 1, 2)), 0.07, 0.18, { type: 'triangle', vol: 0.22 });
    },
    bigWin: (t) => {
      notes(t, [523.25, 659.25, 783.99, 1046.5], 0.09, 0.3, { type: 'square', vol: 0.07 });
      notes(t + 0.38, [783.99, 1046.5, 1318.5, 1568, 2093], 0.06, 0.4, { type: 'triangle', vol: 0.2 });
      for (let i = 0; i < 14; i++) tone(t + 0.7 + i * 0.07, 1800 + Math.random() * 1400, 0.08, { type: 'triangle', vol: 0.07 });
    },
    feature: (t) => {
      tone(t, 300, 0.7, { type: 'sawtooth', vol: 0.05, glide: 1200, attack: 0.05 });
      notes(t + 0.6, [1046.5, 1318.5, 1568, 2093], 0.08, 0.35, { type: 'triangle', vol: 0.2 });
    },
    jackpot: (t) => {
      // bells: a bright ring repeated, over a rising chord
      for (let k = 0; k < 6; k++) {
        const b = t + k * 0.32;
        tone(b, 1318.5, 0.6, { vol: 0.16 }); tone(b, 1975.5, 0.5, { vol: 0.09 }); tone(b + 0.16, 1568, 0.5, { vol: 0.14 });
      }
      notes(t, [261.63, 329.63, 392, 523.25], 0.22, 1.6, { type: 'triangle', vol: 0.1, attack: 0.08 });
    },
    // Another player's jackpot on the floor: a short, distant chime.
    floor: (t) => notes(t, [1318.5, 1568, 2093], 0.12, 0.35, { vol: 0.07 }),
  };

  /* ---------------------------------------------------------- ambient -----
   * A quiet bed of casino sound for the area you are in: a low crowd murmur
   * (looped brown noise, slowly breathing) plus distant chip clicks, card
   * pitches and slot chimes at random moments. Math.random() here only times
   * decoration; nothing in a game ever reads it. Off with the sound toggle,
   * paused while the tab is hidden, and never started before the first click
   * or key press (browsers refuse audio until then). */
  const AREAS = {   // murmur level; chips / cards / chimes: average events per second
    floor: { murmur: 0.10, chips: 0.5, cards: 0.25, chimes: 0.45 },
    pit:   { murmur: 0.11, chips: 0.9, cards: 0.7,  chimes: 0.12 },
    slots: { murmur: 0.08, chips: 0.1, cards: 0,    chimes: 1.1 },
  };
  const TICK = 0.25;   // seconds between scheduling passes
  let want = null, gestured = false, bus = null, bed = null, timer = null;
  const hidden = () => !!(root.document && root.document.hidden);

  function startBed() {
    if (!bus) {
      const lp = ctx.createBiquadFilter();   // everything ambient sounds a room away
      lp.type = "lowpass"; lp.frequency.value = 2400;
      bus = ctx.createGain(); bus.gain.value = 0.5;
      bus.connect(lp); lp.connect(master);
    }
    const len = ctx.sampleRate * 4, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }   // brown noise
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    const lfo = ctx.createOscillator(), depth = ctx.createGain();
    src.buffer = buf; src.loop = true;
    f.type = "lowpass"; f.frequency.value = 420; f.Q.value = 0.5;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    lfo.frequency.value = 0.11; depth.gain.value = 0;
    lfo.connect(depth); depth.connect(g.gain);
    src.connect(f); f.connect(g); g.connect(bus);
    src.start(); lfo.start();
    bed = { src, g, lfo, depth };
  }
  function stopBed() {
    if (timer) { clearInterval(timer); timer = null; }
    if (!bed) return;
    const b = bed, t = ctx.currentTime;
    bed = null;
    b.g.gain.cancelScheduledValues(t); b.depth.gain.cancelScheduledValues(t);
    b.g.gain.setTargetAtTime(0.0001, t, 0.15); b.depth.gain.setTargetAtTime(0, t, 0.15);
    b.src.stop(t + 0.8); b.lfo.stop(t + 0.8);
  }
  const CHIME = [1046.5, 1174.7, 1318.5, 1568, 1760, 2093];
  function tick() {
    const a = AREAS[want];
    if (!a || !bed || ctx.state !== "running") return;
    const t0 = ctx.currentTime + 0.05, at = () => t0 + Math.random() * TICK, out = bus;
    if (Math.random() < a.chips * TICK) {
      const t = at(), n = 1 + Math.floor(Math.random() * 4);   // a stack being cut or a short riffle of chips
      for (let i = 0; i < n; i++) noise(t + i * 0.05, 0.035, { freq: 3000 + Math.random() * 800, q: 3, vol: 0.05, out });
    }
    if (Math.random() < a.cards * TICK) noise(at(), 0.06, { freq: 1500, q: 0.7, vol: 0.035, out });
    if (Math.random() < a.chimes * TICK) {
      const t = at(), k = Math.floor(Math.random() * (CHIME.length - 2));
      for (let i = 0; i < 3; i++) tone(t + i * 0.11, CHIME[k + i] / (Math.random() < 0.5 ? 2 : 1), 0.4, { vol: 0.02, out });
    }
  }
  function sync() {
    if (!want || !on || !gestured || hidden()) { if (ctx) stopBed(); return; }
    if (!audio()) return;
    if (!bed) startBed();
    const a = AREAS[want], t = ctx.currentTime;
    bed.g.gain.cancelScheduledValues(t); bed.depth.gain.cancelScheduledValues(t);
    bed.g.gain.setTargetAtTime(a.murmur, t, 0.6);
    bed.depth.gain.setTargetAtTime(a.murmur * 0.35, t, 0.6);
    if (!timer) timer = setInterval(tick, TICK * 1000);
  }
  /** The area whose ambient bed should play: "floor", "pit", "slots", or null for silence. */
  function ambient(name) { want = AREAS[name] ? name : null; sync(); }
  if (root.addEventListener && (root.AudioContext || root.webkitAudioContext)) {
    const first = () => { gestured = true; root.removeEventListener("pointerdown", first, true); root.removeEventListener("keydown", first, true); sync(); };
    root.addEventListener("pointerdown", first, true);
    root.addEventListener("keydown", first, true);
    if (root.document && root.document.addEventListener) root.document.addEventListener("visibilitychange", sync);
  }

  /** Play sound `name` in `delayMs` (arg: extra detail, e.g. win level). */
  function play(name, delayMs, arg) {
    const f = SOUNDS[name];
    if (!f || !audio()) return;
    try { f(ctx.currentTime + Math.max(0, delayMs || 0) / 1000, arg); } catch (e) { /* audio is decoration */ }
  }
  function setOn(v) {
    on = !!v;
    try { if (root.localStorage) root.localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) { /* preference not saved */ }
    if (!on && ctx) stopBed();
    if (!on && ctx && ctx.suspend) ctx.suspend();
    if (on) sync();
  }

  const SFX = { play, setOn, ambient, isOn: () => on, names: Object.keys(SOUNDS), areas: Object.keys(AREAS) };
  if (typeof module === 'object' && module.exports) module.exports = SFX;
  else root.SFX = SFX;
})(typeof globalThis !== 'undefined' ? globalThis : this);
