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
 *
 * Recordings: a page that also loads casino-sounds.js (real chips and cards,
 * CC0, embedded as base64 so file:// works) gets them through addSamples();
 * a name with recordings plays a random one of them, anything else (or a
 * browser that can't decode them) gets the synthesized sound. Recordings
 * play only while useSamples(true) (the 3D table turns them on while it's
 * open), so loading them doesn't change the 2D casino's sound.
 */
(function (root) {
  'use strict';
  const KEY = 'casino.sound.v1';
  let ctx = null, master = null, noiseBuf = null;
  let sampleSrc = null;          // name -> [base64 Ogg], until decoded
  const SAMPLES = {};            // name -> [AudioBuffer]
  const SAMPLE_VOL = 1.0;
  let useRec = false;            // recordings play only where a page turns them on (the 3D table)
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
      if (sampleSrc) decodeSamples();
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

  /** Recordings to use instead of synthesis: { name: [base64 Ogg, ...] }. */
  function addSamples(src) { sampleSrc = src; if (ctx) decodeSamples(); }
  function decodeSamples() {
    const src = sampleSrc; sampleSrc = null;
    for (const name of Object.keys(src)) for (const b64 of src[name]) {
      try {
        const bin = root.atob(b64), bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const done = (buf) => { (SAMPLES[name] = SAMPLES[name] || []).push(buf); };
        const p = ctx.decodeAudioData(bytes.buffer, done, () => {});
        if (p && p.catch) p.catch(() => {});   // can't decode: that name stays synthesized
      } catch (e) { /* no atob or decode: synthesized */ }
    }
  }
  /** One recording from a set; o.pan (-1 left .. 1 right) and o.vol optional. */
  function playSample(set, t, o, out) {
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = set[(Math.random() * set.length) | 0];   // which take: decoration only
    src.playbackRate.value = 0.95 + Math.random() * 0.1;
    g.gain.value = (o.vol == null ? 1 : o.vol) * SAMPLE_VOL;
    src.connect(g);
    if (o.pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, o.pan));
      g.connect(p); p.connect(out || master);
    } else g.connect(out || master);
    src.start(t);
  }
  // Names that only exist as recordings fall back to the nearest synthesized sound.
  const FALLBACK = { chipStack: 'chip', chipsCollect: 'chip', chipsClack: 'chip', cardSweep: 'card' };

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
    // Dice: a rattle in the hand, then two dice skittering off the back wall.
    dice:  (t) => {
      for (let i = 0; i < 7; i++) noise(t + i * 0.035, 0.025, { freq: 2600 + i * 90, q: 2, vol: 0.12 });
      for (let i = 0; i < 5; i++) noise(t + 0.34 + i * 0.06 * (1 + i * 0.3), 0.03, { freq: 1800 - i * 150, q: 1.5, vol: 0.22 - i * 0.03 });
    },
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
   * Quiet background for the area you are in, built ONLY from sounds the
   * games already make: the table chip click and card snap, and the soft
   * floor chime, now and then, a room away (lower volume, softer top end).
   * No continuous bed: the owner found a synthesized murmur ("wind") and
   * synthesized chatter both sounded bad, and asked for something reliable
   * instead of guesses. Math.random() here only times decoration; nothing in
   * a game ever reads it. Off with the sound toggle, paused while the tab is
   * hidden, never started before the first click or key press. */
  const AREAS = {   // average events per second
    floor: { chips: 0.35, cards: 0.15, chimes: 0.08 },
    pit:   { chips: 0.6,  cards: 0.45, chimes: 0.03 },
    slots: { chips: 0.1,  cards: 0,    chimes: 0.25 },
    // the 3D table's room: other tables around you (recordings when loaded)
    room:  { chips: 0.5,  cards: 0.3,  chimes: 0.06 },
  };
  const TICK = 0.25;   // seconds between scheduling passes
  let want = null, gestured = false, bus = null, timer = null;
  const hidden = () => !!(root.document && root.document.hidden);
  function tick() {
    const a = AREAS[want];
    if (!a || !bus || ctx.state !== "running") return;
    const t0 = ctx.currentTime + 0.05, at = () => t0 + Math.random() * TICK, out = bus;
    const rec = (name) => useRec && SAMPLES[name] && SAMPLES[name].length ? SAMPLES[name] : null;
    const away = () => ({ pan: Math.random() * 1.6 - 0.8, vol: 0.45 + Math.random() * 0.4 });
    if (rec('chipsCollect') && Math.random() < a.chips * TICK) {   // recorded: chips handled at another table
      playSample(Math.random() < 0.6 ? rec('chipsCollect') : rec('chipStack') || rec('chipsCollect'), at(), away(), out);
    } else if (!rec('chipsCollect') && Math.random() < a.chips * TICK) {   // the table chip click, once or a short stack
      const t = at(), n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) { noise(t + i * 0.06, 0.045, { freq: 3200, q: 3, vol: 0.35, out }); tone(t + i * 0.06, 2600, 0.04, { type: "triangle", vol: 0.12, out }); }
    }
    if (Math.random() < a.cards * TICK) {   // a card dealt somewhere (recorded, or the card snap)
      if (rec('card')) playSample(Math.random() < 0.04 && rec('shuffle') ? rec('shuffle') : rec('card'), at(), away(), out);
      else noise(at(), 0.08, { freq: 1600, q: 0.7, vol: 0.22, out });
    }
    if (Math.random() < a.chimes * TICK) notes(at(), [1318.5, 1568, 2093], 0.12, 0.35, { vol: 0.07, out });   // the floor chime
  }
  function sync() {
    if (!want || !on || !gestured || hidden()) { if (timer) { clearInterval(timer); timer = null; } return; }
    if (!audio()) return;
    if (!bus) {
      const lp = ctx.createBiquadFilter();   // a room away: quieter, softer top
      lp.type = "lowpass"; lp.frequency.value = 2600;
      bus = ctx.createGain(); bus.gain.value = 0.18;
      bus.connect(lp); lp.connect(master);
    }
    if (!timer) timer = setInterval(tick, TICK * 1000);
  }
  /** The area whose ambient bed should play: "floor", "pit", "slots", "room", or null for silence. */
  function ambient(name) { want = AREAS[name] ? name : null; sync(); }
  if (root.addEventListener && (root.AudioContext || root.webkitAudioContext)) {
    const first = () => { gestured = true; root.removeEventListener("pointerdown", first, true); root.removeEventListener("keydown", first, true); sync(); };
    root.addEventListener("pointerdown", first, true);
    root.addEventListener("keydown", first, true);
    if (root.document && root.document.addEventListener) root.document.addEventListener("visibilitychange", sync);
  }

  /**
   * Play sound `name` in `delayMs`. arg: extra detail for a synthesized
   * sound (e.g. win level), or { pan, vol } for a recording.
   */
  function play(name, delayMs, arg) {
    if (!(SOUNDS[name] || SOUNDS[FALLBACK[name]]) || !audio()) return;
    const t = ctx.currentTime + Math.max(0, delayMs || 0) / 1000;
    try {
      const set = useRec && SAMPLES[name];
      if (set && set.length) return playSample(set, t, arg && typeof arg === 'object' ? arg : {});
      (SOUNDS[name] || SOUNDS[FALLBACK[name]])(t, arg && typeof arg === 'object' ? undefined : arg);
    } catch (e) { /* audio is decoration */ }
  }
  function setOn(v) {
    on = !!v;
    try { if (root.localStorage) root.localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) { /* preference not saved */ }
    if (!on && timer) { clearInterval(timer); timer = null; }
    if (!on && ctx && ctx.suspend) ctx.suspend();
    if (on) sync();
  }

  const SFX = { play, setOn, ambient, addSamples, useSamples: (v) => { useRec = !!v; },
                isOn: () => on, hasSamples: (n) => !!(SAMPLES[n] && SAMPLES[n].length),
                names: Object.keys(SOUNDS), areas: Object.keys(AREAS) };
  if (typeof module === 'object' && module.exports) module.exports = SFX;
  else root.SFX = SFX;
})(typeof globalThis !== 'undefined' ? globalThis : this);
