/*
 * The 3D blackjack table (owner's direction, 2026-12-06): a seated view of
 * the casino's own blackjack tables, in three.js.
 *
 * PRESENTATION ONLY. index.html's blackjack controller deals and settles
 * every round (offline, or through the server online) and moves every chip;
 * this file draws the round it is handed (host.state()) and animates what is
 * new since it last looked: cards from the shoe, the hole card turned, chips
 * taken and paid, the table swept. Its buttons call the page's own bjDeal /
 * bjAct through the host. Nothing here decides a card or a payout.
 *
 * No visible dealer (the owner tried dealer hands and didn't want them):
 * cards slide out of the shoe and turn as they land.
 *
 * Classic script, loaded on demand after vendor/three.min.js (r159, the last
 * classic build, so file:// still works) and sound.js / casino-sounds.js.
 * GENERATED in part from the test page's scene code; edit here.
 */
(function (root) {
  'use strict';
  if (root.T3D) return;
  const THREE = root.THREE, BJ = root.BJ;
  let host = null, open = false;
  const $ = (id) => document.getElementById('t3-' + id);
  const fmt = (n) => n.toLocaleString('en-US');
  const sfx = (name, ms, arg) => { if (typeof SFX === 'object') SFX.play(name, ms, arg); };
  // Recorded sounds are placed left/right by where they happen on the felt.
  const at = (x, vol) => ({ pan: Math.max(-1, Math.min(1, x / 0.9)) * 0.7, vol });

  /* ============================================================== DOM ======== */
  const css = document.createElement('style');
  css.textContent = `
  #t3-wrap { position: fixed; inset: 0; z-index: 70; background: #07060a; overflow: hidden;
    font: 15px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #eee6d2; }
  #t3-wrap[hidden] { display: none; }
  #t3-wrap * { box-sizing: border-box; }
  #t3-gl { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
  #t3-wrap .vignette { position: absolute; inset: 0; pointer-events: none;
    background: radial-gradient(ellipse 75% 70% at 50% 55%, transparent 55%, rgba(0,0,0,.55) 100%); }
  #t3-wrap .plaque { position: absolute; left: 18px; top: 16px; padding: 10px 14px; border-radius: 10px;
    background: rgba(12,10,14,.62); border: 1px solid rgba(214,178,94,.35); backdrop-filter: blur(4px); }
  #t3-wrap .plaque b { display: block; font: 600 17px Georgia, serif; color: #f1d98f; letter-spacing: .04em; }
  #t3-wrap .plaque span { display: block; font-size: 12.5px; color: #c9bfa8; }
  #t3-wrap .corner { position: absolute; right: 18px; top: 16px; display: flex; gap: 8px; align-items: center; }
  #t3-wrap .corner button { color: #e9dcb8; font: 13px system-ui, sans-serif; padding: 7px 11px; cursor: pointer;
    border-radius: 8px; background: rgba(12,10,14,.62); border: 1px solid rgba(214,178,94,.3); }
  #t3-wrap .corner button:hover { border-color: rgba(241,217,143,.8); }
  #t3-wrap .corner button.on { border-color: #f1d98f; color: #f1d98f; }
  #t3-wrap .corner button:disabled { opacity: .45; cursor: default; }
  #t3-wrap .corner kbd { font: 11px system-ui; opacity: .55; margin-left: 4px; }
  #t3-wrap .label { position: absolute; transform: translate(-50%, -50%); pointer-events: none; white-space: nowrap;
    font: 600 14px system-ui, sans-serif; padding: 3px 9px; border-radius: 999px;
    background: rgba(8,8,10,.72); color: #f4ecd6; border: 1px solid rgba(255,255,255,.14); transition: opacity .25s; }
  #t3-wrap .label.on { border-color: #f1d98f; box-shadow: 0 0 0 2px rgba(241,217,143,.25); }
  #t3-wrap .label.bust { color: #ff9c8f; }
  #t3-wrap .label.bj { color: #f1d98f; }
  #t3-msg { position: absolute; left: 50%; bottom: 104px; transform: translateX(-50%); text-align: center;
    font: 600 18px Georgia, serif; color: #f6e7b8; text-shadow: 0 1px 6px #000; pointer-events: none;
    white-space: nowrap; padding: 6px 16px; border-radius: 999px; background: rgba(8,7,9,.62); }
  #t3-msg:empty { display: none; }
  #t3-wrap .bar { position: absolute; left: 0; right: 0; bottom: 0; padding: 14px 18px 18px; display: flex; align-items: center;
    justify-content: center; gap: 22px; background: linear-gradient(transparent, rgba(0,0,0,.7) 45%); }
  #t3-wrap .bank { position: absolute; left: 20px; bottom: 20px; font-size: 13px; color: #bfb49b; line-height: 1.5; }
  #t3-wrap .bank b { color: #f4ecd6; font-size: 17px; font-weight: 600; margin-left: 4px; }
  #t3-wrap .bank small { display: block; font-size: 11.5px; color: #8f866f; }
  #t3-wrap .spots { position: absolute; right: 20px; bottom: 22px; display: none; flex-direction: column; gap: 6px; align-items: stretch; z-index: 1; }
  #t3-wrap .spots.on { display: flex; }
  #t3-wrap .spots small { font-size: 11.5px; color: #8f866f; text-align: center; }
  #t3-wrap .spots button { font: 600 13px system-ui, sans-serif; color: #e9dcb8; padding: 7px 12px; border-radius: 8px; cursor: pointer;
    background: rgba(12,10,14,.62); border: 1px solid rgba(214,178,94,.3); }
  #t3-wrap .spots button:hover { border-color: rgba(241,217,143,.8); }
  #t3-wrap .spots button.on { border-color: #f1d98f; color: #1d1406; background: linear-gradient(#e6c86e, #b58e3a); }
  #t3-wrap .ctl { display: none; gap: 10px; align-items: center; }
  #t3-wrap .ctl.on { display: flex; }
  #t3-wrap .ctl button { font: 600 15px system-ui, sans-serif; color: #f4ecd6; min-width: 92px; padding: 11px 16px;
    border-radius: 10px; cursor: pointer; background: linear-gradient(#3a2f22, #241c14);
    border: 1px solid rgba(214,178,94,.55); box-shadow: 0 2px 8px rgba(0,0,0,.5), inset 0 1px rgba(255,255,255,.08); }
  #t3-wrap .ctl button:hover:not(:disabled) { border-color: #f1d98f; }
  #t3-wrap .ctl button:disabled { opacity: .38; cursor: default; }
  #t3-wrap .ctl button.go { background: linear-gradient(#d7b45a, #a27b2c); color: #1d1406; border-color: #f4dc94; }
  #t3-wrap .ctl button kbd { font: 11px system-ui; opacity: .55; margin-left: 6px; }
  #t3-wrap .ctl .chipbtn { width: 54px; height: 54px; min-width: 0; padding: 0; border-radius: 50%;
    font: 700 13px system-ui; border: none;
    background: radial-gradient(circle, #f1ede3 0 44%, transparent 45%),
      repeating-conic-gradient(from 15deg, var(--e) 0 12deg, var(--c) 12deg 60deg);
    box-shadow: 0 3px 8px rgba(0,0,0,.6), inset 0 0 0 3px rgba(0,0,0,.18); }
  #t3-wrap .ctl .chipbtn span { color: var(--t); }
  #t3-wrap .ctl .chipbtn:hover:not(:disabled) { transform: translateY(-2px); }
  #t3-wrap kbd { background: none; border: 0; padding: 0; font: 11px system-ui; }`;
  document.head.appendChild(css);

  const wrap = document.createElement('div');
  wrap.id = 't3-wrap'; wrap.hidden = true;
  wrap.innerHTML = `
    <canvas id="t3-gl"></canvas>
    <div class="vignette"></div>
    <div class="plaque"><b id="t3-name"></b><span id="t3-rules"></span><span id="t3-lim"></span></div>
    <div class="corner">
      <button id="t3-soundBtn" title="All sound on or off"></button>
      <button id="t3-roomBtn" title="The casino around you: other tables, now and then"></button>
      <button id="t3-viewBtn" title="Lean in over your cards (V, or the mouse wheel)">Lean in <kbd>V</kbd></button>
      <button id="t3-leave" title="Back to the casino (Esc)">Leave table</button>
    </div>
    <div id="t3-labels"></div>
    <div id="t3-msg"></div>
    <div class="spots" id="t3-spots"></div>
    <div class="bar">
      <div class="bank"><span id="t3-mode"></span><b id="t3-bank">0</b><br>Bet<b id="t3-bet">0</b></div>
      <div class="ctl" id="t3-betCtl"></div>
      <div class="ctl" id="t3-playCtl">
        <button data-a="hit">Hit<kbd>H</kbd></button>
        <button data-a="stand">Stand<kbd>S</kbd></button>
        <button data-a="double">Double<kbd>D</kbd></button>
        <button data-a="split">Split<kbd>P</kbd></button>
      </div>
      <div class="ctl" id="t3-insCtl">
        <button data-a="insure">Insurance</button>
        <button data-a="decline">No insurance</button>
      </div>
    </div>`;
  document.body.appendChild(wrap);
  const cv = $('gl');

  /* ============================================================== THREE ======
     Units are metres. The table is a half disc of radius R whose straight edge
     (the dealer's side) lies on z = 0; the player sits at +z. */
  const V3 = THREE.Vector3;
  const TH = 0.80, R = 1.05;
  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const ANISO = renderer.capabilities.getMaxAnisotropy();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x060508);
  scene.fog = new THREE.Fog(0x060508, 5, 22);
  const camera = new THREE.PerspectiveCamera(46, 1, 0.03, 80);
  // Two views, blended: sitting back (the room) and leaning in over your cards (V, or the mouse wheel).
  const VIEWS = [
    { cam: new V3(0, 1.25, 1.50), look: new V3(0, 0.76, 0.02) },
    { cam: new V3(0, 1.40, 1.16), look: new V3(0, 0.78, 0.52) },
  ];
  const CAM = new V3(), LOOK = new V3();
  let lean = 0, leanTo = 0;
  function viewBtn() { const b = $('viewBtn'); b.classList.toggle('on', leanTo > 0.5); b.firstChild.textContent = leanTo > 0.5 ? 'Sit back ' : 'Lean in '; }
  function toggleView() { leanTo = leanTo > 0.5 ? 0 : 1; viewBtn(); }
  cv.addEventListener('wheel', (e) => { leanTo = Math.max(0, Math.min(1, leanTo + (e.deltaY > 0 ? 0.25 : -0.25))); viewBtn(); }, { passive: true });

  function canvasTex(w, h, draw, opts) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    draw(cv.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = ANISO;
    if (opts && opts.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(opts.repeat[0], opts.repeat[1]); }
    return t;
  }
  // A small seeded generator for decoration (lights, grain). Never a card.
  function lcg(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

  /* ---- Lights: one warm pool on the felt, the room falling off into dark ---- */
  scene.add(new THREE.HemisphereLight(0x3b3346, 0x0b0806, 0.35));
  const spot = new THREE.SpotLight(0xffe0b0, 34, 0, 0.62, 0.75, 2);
  spot.position.set(0, TH + 2.45, 0.42);
  spot.target.position.set(0, TH, 0.42);
  spot.castShadow = true;
  spot.shadow.mapSize.set(2048, 2048);
  spot.shadow.camera.near = 1; spot.shadow.camera.far = 4;
  spot.shadow.bias = -0.0002; spot.shadow.radius = 4;
  scene.add(spot, spot.target);
  const fill = new THREE.PointLight(0xffd7a8, 0.9, 4, 2);   // a little light from behind the player
  fill.position.set(0, TH + 0.9, 2.1);
  scene.add(fill);

  /* ---- The floor: casino carpet ---- */
  const carpet = canvasTex(512, 512, (g, w) => {
    g.fillStyle = '#2a0c14'; g.fillRect(0, 0, w, w);
    const r = lcg(7);
    for (let i = 0; i < 2400; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.18})`; g.fillRect(r() * w, r() * w, 2, 2); }
    g.lineWidth = 6;
    for (const [cx, cy] of [[128, 128], [384, 384]]) {
      g.strokeStyle = '#7a5a22'; g.beginPath(); g.arc(cx, cy, 70, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = '#174a52'; g.beginPath(); g.arc(cx, cy, 44, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#8b6a2a';
      for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; g.beginPath(); g.arc(cx + Math.cos(a) * 96, cy + Math.sin(a) * 96, 9, 0, Math.PI * 2); g.fill(); }
    }
    g.strokeStyle = '#5c1c28'; g.lineWidth = 10;
    for (const [cx, cy] of [[384, 128], [128, 384]]) {
      g.beginPath(); g.moveTo(cx, cy - 60); g.lineTo(cx + 60, cy); g.lineTo(cx, cy + 60); g.lineTo(cx - 60, cy); g.closePath(); g.stroke();
    }
  }, { repeat: [34, 34] });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), new THREE.MeshStandardMaterial({ map: carpet, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  /* ---- The felt: printed from the rules ---- */
  const PX = 1024 / R;   // felt canvas pixels per metre (2048 px = the full circle's diameter)
  const SEAT_ANGLES = [0, 1, 2, 3, 4, 5, 6].map(i => (25 + i * (130 / 6)) * Math.PI / 180);
  const ME = 3;          // the middle seat
  const BET_R = 0.80, INS_R = 0.555;
  function arcText(g, C, text, r, font, color, spacing) {
    g.font = font; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
    const ws = [...text].map(ch => g.measureText(ch).width + (spacing || 0));
    let a = Math.PI / 2 + ws.reduce((s, w) => s + w, 0) / (2 * r);
    [...text].forEach((ch, i) => {
      a -= ws[i] / (2 * r);
      g.save(); g.translate(C + r * Math.cos(a), C + r * Math.sin(a)); g.rotate(a - Math.PI / 2); g.fillText(ch, 0, 0); g.restore();
      a -= ws[i] / (2 * r);
    });
  }
  /** Print the felt for a table: its payouts and dealer rule, read from its rules. */
  function feltDraw(g, w, rules) {
    const C = w / 2;
    const grd = g.createRadialGradient(C, C + 300, 100, C, C, C);
    grd.addColorStop(0, '#167049'); grd.addColorStop(1, '#0c4229');
    g.fillStyle = grd; g.fillRect(0, 0, w, w);
    // felt grain
    const img = g.getImageData(0, C, w, C), d = img.data, r = lcg(11);
    for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 16; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    g.putImageData(img, 0, C);
    const ink = 'rgba(236,214,150,.86)';
    const [bn, bd] = rules.blackjackPays;
    arcText(g, C, `BLACKJACK PAYS ${bn} TO ${bd}`, 0.455 * PX, '600 40px Georgia, serif', ink, 6);
    arcText(g, C, (rules.hitSoft17 ? 'DEALER MUST HIT SOFT 17' : 'DEALER MUST STAND ON ALL 17s') +
      (rules.push22 ? ' · DEALER 22 PUSHES' : ''), 0.375 * PX, '500 25px Georgia, serif', ink, 4);
    g.strokeStyle = 'rgba(236,214,150,.75)'; g.lineWidth = 3;
    for (const rr of [INS_R - 0.03, INS_R + 0.03]) { g.beginPath(); g.arc(C, C, rr * PX, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke(); }
    if (rules.insurance) arcText(g, C, 'INSURANCE PAYS 2 TO 1', INS_R * PX, '600 25px Georgia, serif', ink, 5);
  drawSideSpots(g, C, rules);
    SEAT_ANGLES.forEach((a, i) => {
      const x = C + BET_R * PX * Math.cos(a), y = C + BET_R * PX * Math.sin(a);
      g.lineWidth = i === ME ? 5 : 3.5;
      g.strokeStyle = i === ME ? 'rgba(241,217,143,.95)' : 'rgba(236,214,150,.55)';
      g.beginPath(); g.arc(x, y, 0.058 * PX, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, 0.049 * PX, 0, Math.PI * 2); g.stroke();
    });
  }
  const feltCanvas = document.createElement('canvas'); feltCanvas.width = feltCanvas.height = 2048;
  const feltTex = new THREE.CanvasTexture(feltCanvas);
  feltTex.colorSpace = THREE.SRGBColorSpace; feltTex.anisotropy = ANISO;
  let feltFor = null;
  function printFelt(id, rules) {
    if (feltFor === id) return;
    feltFor = id;
    feltDraw(feltCanvas.getContext('2d'), 2048, rules);
    feltTex.needsUpdate = true;
  }
  const felt = new THREE.Mesh(new THREE.CircleGeometry(R, 128, Math.PI, Math.PI),
    new THREE.MeshStandardMaterial({ map: feltTex, roughness: 0.92 }));
  felt.rotation.x = -Math.PI / 2; felt.position.y = TH; felt.receiveShadow = true;
  scene.add(felt);

  /* ---- Rail, trim, apron, dealer's side ---- */
  const leather = new THREE.MeshStandardMaterial({ color: 0x1c0f0b, roughness: 0.42, metalness: 0.05 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x5b2c14, roughness: 0.38, metalness: 0.05 });
  const darkWood = new THREE.MeshStandardMaterial({ color: 0x2a140a, roughness: 0.5 });
  function arcTorus(rad, tube, mat, y) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(rad, tube, 18, 120, Math.PI), mat);
    m.rotation.x = Math.PI / 2; m.position.y = y; m.castShadow = true; m.receiveShadow = true;
    scene.add(m); return m;
  }
  arcTorus(R + 0.05, 0.055, leather, TH + 0.012);
  arcTorus(R + 0.118, 0.016, wood, TH - 0.012);
  const apron = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.13, R + 0.07, 0.16, 96, 1, false, -Math.PI / 2, Math.PI), darkWood);
  apron.position.y = TH - 0.09; scene.add(apron);
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, TH - 0.15, 32), darkWood);
  pedestal.position.set(0, (TH - 0.15) / 2, 0.45); scene.add(pedestal);
  const ledge = new THREE.Mesh(new THREE.BoxGeometry(2 * (R + 0.13), 0.07, 0.18), wood);
  ledge.position.set(0, TH - 0.025, -0.09); ledge.castShadow = ledge.receiveShadow = true; scene.add(ledge);

  /* ============================================================== CHIPS ======
     The casino's palette (index.html CHIP_DENOMS): 39 mm clay, 3.4 mm thick. */
  const DENOMS = [
    { v: 100000, c: '#a8326e', e: '#f6d2e4', t: '100K' }, { v: 25000, c: '#2f6fc0', e: '#d6e6fb', t: '25K' },
    { v: 5000, c: '#c4602a', e: '#fbe1d0', t: '5K' }, { v: 1000, c: '#d9a92a', e: '#3a2a00', t: '1K' },
    { v: 500, c: '#6b3fa0', e: '#e8dcf7', t: '500' }, { v: 100, c: '#1e1e22', e: '#e8e4d9', t: '100' },
    { v: 25, c: '#2e8b47', e: '#e6f5ea', t: '25' }, { v: 5, c: '#c3302d', e: '#fbe0df', t: '5' },
    { v: 1, c: '#ecebe4', e: '#3b5ba5', t: '1' },
  ];
  const CHIP_R = 0.0195, CHIP_H = 0.0034;
  const chipGeo = new THREE.CylinderGeometry(CHIP_R, CHIP_R, CHIP_H, 40);
  function chipSide(d) {
    return canvasTex(512, 32, (g, w, h) => {
      g.fillStyle = d.c; g.fillRect(0, 0, w, h);
      g.fillStyle = d.e;
      for (let k = 0; k < 6; k++) g.fillRect(k * w / 6 + w / 30, 0, w / 22, h);
      g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(0, 0, w, 2); g.fillRect(0, h - 2, w, 2);
    });
  }
  function chipTop(d) {
    return canvasTex(256, 256, (g, w) => {
      const C = w / 2;
      g.fillStyle = d.c; g.beginPath(); g.arc(C, C, C, 0, Math.PI * 2); g.fill();
      g.fillStyle = d.e;
      for (let k = 0; k < 6; k++) {
        const a = k * Math.PI / 3; g.beginPath(); g.arc(C, C, C, a - 0.17, a + 0.17); g.arc(C, C, C * 0.8, a + 0.17, a - 0.17, true); g.fill();
      }
      g.strokeStyle = d.e; g.lineWidth = 4; g.setLineDash([9, 7]);
      g.beginPath(); g.arc(C, C, C * 0.7, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#f1ede3'; g.beginPath(); g.arc(C, C, C * 0.58, 0, Math.PI * 2); g.fill();
      g.strokeStyle = d.c; g.lineWidth = 3; g.beginPath(); g.arc(C, C, C * 0.52, 0, Math.PI * 2); g.stroke();
      g.fillStyle = d.v === 1 ? '#3b5ba5' : d.c; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `700 ${d.t.length > 3 ? 46 : 60}px system-ui, sans-serif`; g.fillText(d.t, C, C + 3);
    });
  }
  const CHIP_MATS = {};
  for (const d of DENOMS) {
    const side = new THREE.MeshStandardMaterial({ map: chipSide(d), roughness: 0.48 });
    const top = new THREE.MeshStandardMaterial({ map: chipTop(d), roughness: 0.42 });
    CHIP_MATS[d.v] = [side, top, top];
  }
  /** Largest chips first: 1,260 -> 1K + 100 x2 + 25 x2 + 5 x2. */
  function breakdown(amount) {
    const out = [];
    for (const d of DENOMS) { const n = Math.floor(amount / d.v); if (n) { out.push({ d, n }); amount -= n * d.v; } }
    return out;
  }
  function chipMesh(v) {
    const m = new THREE.Mesh(chipGeo, CHIP_MATS[v]);
    m.castShadow = true; m.receiveShadow = true;
    m.rotation.y = Math.random() * Math.PI * 2;   // decoration only
    return m;
  }
  /** A stack of these chips, bottom first. userData.chips says which: they go back to your rack. */
  function stackFrom(chips) {
    const g = new THREE.Group();
    chips.forEach((v, k) => {
      const m = chipMesh(v);
      m.position.set((Math.random() - 0.5) * 0.0012, CHIP_H / 2 + k * CHIP_H, (Math.random() - 0.5) * 0.0012);
      g.add(m);
    });
    g.userData.chips = chips.slice();
    g.userData.amount = chips.reduce((t, v) => t + v, 0);
    g.userData.height = chips.length * CHIP_H;
    return g;
  }
  /** A stack of `amount` as the dealer pays it: largest chips at the bottom. */
  const stackOf = (amount) => stackFrom(breakdown(amount).flatMap(({ d, n }) => Array(n).fill(d.v)));

  /* ---- The dealer's chip tray: rows of chips on edge ---- */
  const TRAY = new V3(0, TH, 0.075);
  {
    // the tray's top sits level with the middle of the rows, so you see the chips' upper halves, as in a real tray
    const tray = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.03, 0.125), new THREE.MeshStandardMaterial({ color: 0x2a2026, roughness: 0.35, metalness: 0.35 }));
    tray.position.set(0, TH + 0.004, 0.075); tray.receiveShadow = true; scene.add(tray);
    const rows = [5000, 1000, 1000, 500, 500, 100, 100, 100, 25, 25, 25, 5, 5];
    rows.forEach((v, i) => {
      const d = DENOMS.find(x => x.v === v);
      const side = chipSide(d); side.wrapS = side.wrapT = THREE.RepeatWrapping; side.repeat.set(1, 30);
      const face = CHIP_MATS[v][1];
      const row = new THREE.Mesh(new THREE.CylinderGeometry(CHIP_R, CHIP_R, 0.105, 28, 1, false),
        [new THREE.MeshStandardMaterial({ map: side, roughness: 0.5 }), face, face]);
      row.rotation.x = Math.PI / 2;
      row.position.set(-0.27 + i * 0.045, TH + 0.019, 0.075);
      row.castShadow = true; scene.add(row);
    });
  }

  /* ============================================================== CARDS ======
     Poker size, 63 x 88 mm. Faces are drawn once per card into a canvas. */
  const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  const SUITS = ['♣', '♦', '♥', '♠'];
  const CARD_W = 0.063 * 1.2, CARD_H = 0.088 * 1.2;   // a touch larger than life, to read from the seat
  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  const PIPS = {   // [column, row]: columns .32/.5/.68, rows .2-.8 of the card
    2: [[1, .2], [1, .8]], 3: [[1, .2], [1, .5], [1, .8]],
    4: [[0, .2], [2, .2], [0, .8], [2, .8]], 5: [[0, .2], [2, .2], [1, .5], [0, .8], [2, .8]],
    6: [[0, .2], [2, .2], [0, .5], [2, .5], [0, .8], [2, .8]],
    7: [[0, .2], [2, .2], [1, .35], [0, .5], [2, .5], [0, .8], [2, .8]],
    8: [[0, .2], [2, .2], [1, .35], [0, .5], [2, .5], [1, .65], [0, .8], [2, .8]],
    9: [[0, .2], [2, .2], [0, .4], [2, .4], [1, .5], [0, .6], [2, .6], [0, .8], [2, .8]],
    10: [[0, .2], [2, .2], [1, .31], [0, .4], [2, .4], [0, .6], [2, .6], [1, .69], [0, .8], [2, .8]],
  };
  const faceTex = {};
  // Paper under the table's spotlight: matte (no hot specular spot) and toned down a little so
  // white card stock doesn't clip to pure white and wash out the pips (owner: glare on the cards).
  const CARD_TINT = new THREE.Color(0xcfc9be);
  function cardFace(c) {
    if (faceTex[c]) return faceTex[c];
    const rank = c % 13, suit = (c / 13) | 0, r = RANKS[rank], s = SUITS[suit];
    const ink = suit === 1 || suit === 2 ? '#c0182b' : '#17171c';
    return faceTex[c] = canvasTex(256, 358, (g, w, h) => {
      roundRect(g, 1, 1, w - 2, h - 2, 18);
      const p = g.createLinearGradient(0, 0, w, h); p.addColorStop(0, '#fffdf7'); p.addColorStop(1, '#f1ebde');
      g.fillStyle = p; g.fill(); g.strokeStyle = '#cfc6b4'; g.lineWidth = 2; g.stroke();
      g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
      const corner = () => {
        g.font = `700 ${r === '10' ? 40 : 46}px Georgia, serif`; g.fillText(r, 30, 36);
        g.font = '34px serif'; g.fillText(s, 30, 74);
      };
      corner();
      g.save(); g.translate(w, h); g.rotate(Math.PI); corner(); g.restore();
      const pip = (x, y, size, flip) => {
        g.save(); g.translate(x, y); if (flip) g.rotate(Math.PI); g.font = `${size}px serif`; g.fillText(s, 0, 2); g.restore();
      };
      if (r === 'A') pip(w / 2, h / 2, 130);
      else if ('JQK'.includes(r)) {
        const x0 = w * 0.22, y0 = h * 0.15, fw = w * 0.56, fh = h * 0.70;
        g.fillStyle = suit === 1 || suit === 2 ? 'rgba(192,24,43,.08)' : 'rgba(30,40,90,.08)'; g.fillRect(x0, y0, fw, fh);
        g.strokeStyle = '#b8902f'; g.lineWidth = 3; g.strokeRect(x0, y0, fw, fh);
        g.lineWidth = 1; g.strokeRect(x0 + 6, y0 + 6, fw - 12, fh - 12);
        g.fillStyle = ink;
        for (const flip of [false, true]) {
          g.save(); g.translate(w / 2, h / 2); if (flip) g.rotate(Math.PI);
          g.font = '700 74px Georgia, serif'; g.fillText(r, 0, -fh * 0.22);
          g.font = '40px serif'; g.fillText(s, 0, -fh * 0.06);
          g.restore();
        }
      } else {
        const xs = [w * 0.32, w * 0.5, w * 0.68];
        for (const [col, row] of PIPS[r]) pip(xs[col], h * (0.12 + row * 0.76), 54, row > 0.5);
      }
    });
  }
  const backTex = canvasTex(256, 358, (g, w, h) => {
    roundRect(g, 1, 1, w - 2, h - 2, 18); g.fillStyle = '#fbf8f0'; g.fill();
    roundRect(g, 14, 14, w - 28, h - 28, 10);
    const p = g.createLinearGradient(0, 0, w, h); p.addColorStop(0, '#7d1620'); p.addColorStop(1, '#4d0b12');
    g.fillStyle = p; g.fill();
    g.save(); g.clip(); g.strokeStyle = 'rgba(255,225,200,.28)'; g.lineWidth = 2;
    for (let k = -h; k < w + h; k += 13) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + h, h); g.stroke(); g.beginPath(); g.moveTo(k, h); g.lineTo(k + h, 0); g.stroke(); }
    g.restore();
    g.strokeStyle = 'rgba(255,230,200,.6)'; g.lineWidth = 2; roundRect(g, 22, 22, w - 44, h - 44, 7); g.stroke();
  });
  const cardGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
  const backMat = new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.85, alphaTest: 0.5 });
  const faceMats = {};
  /**
   * A card: obj carries position and yaw; inner lays it flat and flips it
   * along its long side (flip 0 = face up, PI = face down). The card's top
   * points at the dealer, so the player reads it.
   */
  function makeCard(c) {
    const obj = new THREE.Group(), inner = new THREE.Group();
    const faceMat = c == null ? backMat : faceMatOf(c);   // null: a hole card the page doesn't know yet (online)
    const face = new THREE.Mesh(cardGeo, faceMat), back = new THREE.Mesh(cardGeo, backMat);
    back.rotation.y = Math.PI;
    face.castShadow = back.castShadow = true; face.receiveShadow = true;
    inner.add(face, back); obj.add(inner);
    inner.rotation.set(-Math.PI / 2, Math.PI, 0);
    scene.add(obj);
    return { c, obj, inner, face, up: false };
  }
  function faceMatOf(c) {
    return faceMats[c] || (faceMats[c] = new THREE.MeshStandardMaterial({ map: cardFace(c), color: CARD_TINT, roughness: 0.92, alphaTest: 0.5 }));
  }
  /** Give a face-down card its face once it's known (the hole card, at the end of the hand). */
  function reveal(card, c) {
    if (c == null || card.c === c) return;
    card.c = c; card.face.material = faceMatOf(c);
  }

  /* ---- The shoe and the discard holder ---- */
  const SHOE_AT = new V3(0.66, TH, 0.22), DISCARD_AT = new V3(-0.66, TH, 0.22);
  const shoe = new THREE.Group();
  {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.085, 0.22),
      new THREE.MeshStandardMaterial({ color: 0x241016, roughness: 0.18, metalness: 0.2 }));
    body.position.y = 0.0425; body.castShadow = true;
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.012, 0.05), wood);
    lip.position.set(0, 0.006, 0.125);
    const peek = new THREE.Mesh(new THREE.PlaneGeometry(CARD_W * 1.1, 0.06), backMat);
    peek.position.set(0, 0.035, 0.1105); peek.rotation.x = -0.5;
    shoe.add(body, lip, peek);
    shoe.position.copy(SHOE_AT); shoe.rotation.y = -Math.PI / 4;
    scene.add(shoe);
  }
  const SHOE_MOUTH = () => shoe.localToWorld(new V3(0, 0.012, 0.15));
  const discard = new THREE.Group();
  let discardPile;
  {
    // a smoked acrylic holder: base and three low walls, open toward the dealer
    const acr = new THREE.MeshStandardMaterial({ color: 0x1a1418, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.6 });
    const holder = new THREE.Group();
    for (const [w, h, d, x, y, z] of [[0.118, 0.004, 0.092, 0, 0.002, 0], [0.004, 0.05, 0.092, -0.059, 0.025, 0],
      [0.004, 0.05, 0.092, 0.059, 0.025, 0], [0.118, 0.05, 0.004, 0, 0.025, 0.046]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), acr); m.position.set(x, y, z); m.castShadow = true; holder.add(m);
    }
    const edge = new THREE.MeshStandardMaterial({ color: 0xf2eee4, roughness: 0.8 });
    discardPile = new THREE.Mesh(new THREE.BoxGeometry(CARD_H * 0.98, 1, CARD_W * 0.98), [edge, edge, backMat, edge, edge, edge]);
    discard.add(holder, discardPile);
    discard.position.copy(DISCARD_AT); discard.rotation.y = Math.PI / 4 + Math.PI / 2;
    scene.add(discard);
  }
  let lastPos = null;
  function renderDiscard() {
    const sh = host && host.shoe();   // counts only: online the cards stay on the server
    const used = sh && sh.size ? Math.min(1, sh.pos / sh.size) : 0;
    if (sh && !sh.csm && lastPos != null && sh.pos < lastPos && open) sfx('shuffle', 0, at(SHOE_AT.x, 0.8));   // a fresh shoe
    lastPos = sh ? sh.pos : null;
    const hgt = Math.max(0.0005, used * 0.09);   // six decks stand about 9 cm
    discardPile.visible = used > 0;
    discardPile.scale.y = hgt; discardPile.position.y = 0.004 + hgt / 2;
  }

  /* ---- The room beyond the light: other tables, bokeh lights ---- */
  const BOKEH = [];
  {
    const r = lcg(42);
    const glow = canvasTex(128, 128, (g, w) => {
      const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
      grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.35, 'rgba(255,255,255,.55)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd; g.fillRect(0, 0, w, w);
    });
    const disc = canvasTex(128, 128, (g, w) => {   // an out-of-focus light: a soft-edged disc
      const grd = g.createRadialGradient(w / 2, w / 2, w * 0.3, w / 2, w / 2, w / 2);
      grd.addColorStop(0, 'rgba(255,255,255,.85)'); grd.addColorStop(0.7, 'rgba(255,255,255,.55)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd; g.fillRect(0, 0, w, w);
    });
    const COLORS = [0xffc36b, 0xffa040, 0xffd9a0, 0xff5a5a, 0x40d8c8, 0xb37bff, 0xfff0d0, 0xffc36b];

    for (let i = 0; i < 110; i++) {
      const z = -3.5 - r() * 15, x = (r() - 0.5) * (8 + -z * 1.4), y = 0.5 + r() * 3.6;
      const m = new THREE.SpriteMaterial({ map: disc, color: COLORS[(r() * COLORS.length) | 0], blending: THREE.AdditiveBlending,
        transparent: true, depthWrite: false, fog: false, opacity: 0.12 + r() * 0.3 });
      const s = new THREE.Sprite(m); const size = 0.12 + r() * 0.35 + -z * 0.02;
      s.scale.set(size, size, 1); s.position.set(x, y, z); scene.add(s);
      BOKEH.push({ s, base: m.opacity, ph: r() * 6.28, sp: r() < 0.35 ? 1.5 + r() * 3 : 0.3 + r() * 0.6 });
    }
    // other tables in the pit: dim felt under their own light, chandelier glows above
    for (const [x, z, a] of [[-3.6, -3.8, 0.4], [3.9, -4.6, -0.5], [-0.6, -7.5, 0.1], [5.6, -10, -0.3], [-6, -10.5, 0.6]]) {
      const t = new THREE.Group();
      const f = new THREE.Mesh(new THREE.CircleGeometry(1.05, 48, Math.PI, Math.PI), new THREE.MeshBasicMaterial({ color: 0x0d3a26 }));
      f.rotation.x = -Math.PI / 2; f.position.y = TH;
      const rail = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.05, 8, 40, Math.PI), new THREE.MeshBasicMaterial({ color: 0x120a07 }));
      rail.rotation.x = Math.PI / 2; rail.position.y = TH;
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), new THREE.MeshBasicMaterial({ map: glow, color: 0x6a4a22,
        blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
      pool.rotation.x = -Math.PI / 2; pool.position.set(0, 0.01, 0.3);
      t.add(f, rail, pool); t.position.set(x, 0, z); t.rotation.y = a; scene.add(t);
      const ch = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffcf8a, blending: THREE.AdditiveBlending,
        transparent: true, depthWrite: false, fog: false, opacity: 0.35 }));
      ch.scale.set(1.2, 1.2, 1); ch.position.set(x, 3.3, z); scene.add(ch);
    }
    // slot banks along the far walls: dark cabinets, lit screens and toppers
    const screens = [0, 1, 2, 3, 4, 5].map(v => canvasTex(128, 96, (g, w, h) => {
      const hue = [210, 280, 30, 340, 170, 50][v];
      const grd = g.createLinearGradient(0, 0, 0, h); grd.addColorStop(0, `hsl(${hue},70%,45%)`); grd.addColorStop(1, `hsl(${hue + 30},80%,18%)`);
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
      for (let c = 0; c < 5; c++) for (let rr = 0; rr < 3; rr++) {
        g.fillStyle = `hsl(${(hue + 60 * ((c + rr + v) % 6)) % 360},90%,${60 + 10 * ((c * rr) % 3)}%)`;
        g.beginPath(); g.arc(14 + c * 25, 22 + rr * 26, 8, 0, Math.PI * 2); g.fill();
      }
    }));
    const cab = new THREE.MeshStandardMaterial({ color: 0x15121a, roughness: 0.5, metalness: 0.4 });
    const cabGeo = new THREE.BoxGeometry(0.66, 1.45, 0.55), scrGeo = new THREE.PlaneGeometry(0.52, 0.42), topGeo = new THREE.PlaneGeometry(0.6, 0.3);
    function bank(x0, z0, yaw, n) {
      const g = new THREE.Group();
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * 0.72, v = (i * 7 + n + Math.round(x0)) % 6;
        const body = new THREE.Mesh(cabGeo, cab); body.position.set(x, 0.725, 0);
        const scr = new THREE.Mesh(scrGeo, new THREE.MeshBasicMaterial({ map: screens[v], color: 0x9a9a9a }));
        scr.position.set(x, 1.12, 0.28);
        const top = new THREE.Mesh(topGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(((v * 60 + 20) % 360) / 360, 0.85, 0.5) }));
        top.position.set(x, 1.62, 0.2);
        const light = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: top.material.color, blending: THREE.AdditiveBlending,
          transparent: true, depthWrite: false, opacity: 0.5 }));
        light.scale.set(1.4, 0.9, 1); light.position.set(x, 1.62, 0.3);
        g.add(body, scr, top, light);
        BOKEH.push({ s: light, base: 0.5, ph: r() * 6.28, sp: 0.8 + r() * 2 });
      }
      g.position.set(x0, 0, z0); g.rotation.y = yaw; scene.add(g);
    }
    bank(-1.2, -12.5, 0, 10); bank(7.8, -11.5, -0.35, 8);
    bank(-8.2, -5.5, Math.PI / 2 - 0.2, 7); bank(8.6, -4, -Math.PI / 2 + 0.25, 6);
    // our own light's glow on the carpet around the table
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), new THREE.MeshBasicMaterial({ map: glow, color: 0x3a2610,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(0, 0.01, 0.5); scene.add(pool);
  }

  /* ============================================================== TWEENS ===== */
  const tweens = [];
  const easeOut = (p) => 1 - Math.pow(1 - p, 3);
  const easeInOut = (p) => p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  function tween(ms, fn, ease) {
    return new Promise(res => tweens.push({ t0: performance.now(), ms, fn, ease: ease || easeInOut, res }));
  }
  const wait = (ms) => tween(ms, () => {});
  function stepTweens(now) {
    for (let i = tweens.length - 1; i >= 0; i--) {
      const t = tweens[i], p = Math.max(0, Math.min(1, (now - t.t0) / t.ms));
      t.fn(t.ease(p), p);
      if (p >= 1) { tweens.splice(i, 1); t.res(); }
    }
  }

  /* ============================================================== LAYOUT =====
     Where things go on the felt for the round in view. */
  const handX = (i, n) => (i - (n - 1) / 2) * 0.21;
  function cardSpot(i, n, j, sideways) {
    return { pos: new V3(handX(i, n) - 0.026 + j * 0.022, TH + 0.0009 + j * 0.0008, 0.66 - j * 0.03 + (sideways ? -0.014 : 0)),
             yaw: sideways ? Math.PI / 2 : 0 };
  }
  const dealerSpot = (j) => ({ pos: new V3(-0.085 + j * 0.086, TH + 0.0009 + j * 0.0003, 0.265), yaw: 0 });
  const betSpot = (i, n) => new V3(handX(i, n), TH, BET_R);
  const dblSpot = (i, n) => betSpot(i, n).add(new V3(0.045, 0, 0.01));
  const paySpot = (i, n) => betSpot(i, n).add(new V3(-0.045, 0, 0.012));
  const INS_SPOT = new V3(0, TH, INS_R);
  const BANK_Z = 0.935, BANK_X = 0.12;
  const bankSpot = () => new V3(BANK_X + 0.04, TH + 0.02, BANK_Z);
  const trayTop = () => TRAY.clone().add(new V3(0, 0.03, 0));

  /* ---- Side bets: small printed spots beside your main spot, from the rules ----
     Left of the main spot first, then right. A table offers what its rules
     have a paytable for (main floor: Pairs and 21+3; Free Bet: Pot of Gold). */
  const SIDE_KEYS = ['perfectPairs', 'twentyOnePlus3', 'potOfGold'];
  const SIDE_PRINT = { perfectPairs: 'PAIRS', twentyOnePlus3: '21+3', potOfGold: 'POT OF GOLD' };
  const SIDE_NAME = { perfectPairs: 'Perfect Pairs', twentyOnePlus3: '21+3', potOfGold: 'Pot of Gold' };
  const SIDE_SHORT = { main: 'Bet', perfectPairs: 'Pairs', twentyOnePlus3: '21+3', potOfGold: 'Pot of Gold' };
  const CAT_NAME = { perfect: 'Perfect pair', colored: 'Colored pair', mixed: 'Mixed pair', suitedTrips: 'Suited trips',
    straightFlush: 'Straight flush', trips: 'Three of a kind', straight: 'Straight', flush: 'Flush' };
  const catName = (c) => CAT_NAME[c] || (/^coins(\d)$/.test(c) ? c.slice(5) + (c === 'coins1' ? ' coin' : ' coins') : c);
  const SIDE_R = 0.03;
  function sideSpots(rules) {
    const at = [new V3(-0.1, TH, 0.865), new V3(0.1, TH, 0.865)], out = {};
    SIDE_KEYS.filter(k => rules[k]).forEach((k, i) => { if (at[i]) out[k] = at[i]; });
    return out;
  }
  let SIDES = {};   // the open table's side spots
  /** Print the side spots (called from feltDraw). */
  function drawSideSpots(g, C, rules) {
    const sp = sideSpots(rules);
    for (const k of Object.keys(sp)) {
      const x = C + sp[k].x * PX, y = C + sp[k].z * PX;
      g.strokeStyle = 'rgba(236,214,150,.8)';
      g.lineWidth = 3; g.beginPath(); g.arc(x, y, SIDE_R * PX, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 1.2; g.beginPath(); g.arc(x, y, SIDE_R * PX - 6, 0, Math.PI * 2); g.stroke();
      g.fillStyle = 'rgba(236,214,150,.9)'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '600 15px Georgia, serif';
      g.fillText(SIDE_PRINT[k], x, y + SIDE_R * PX + 14);
    }
  }

  /* ---- House chips: Free Bet's free doubles and splits, and Pot of Gold coins ----
     Not yours: the dealer puts them out and takes them back; they never reach
     your stacks. */
  const LAMMER_TEX = {};
  const lammerSide = new THREE.MeshStandardMaterial({ color: 0xd9b23c, roughness: 0.35, metalness: 0.3 });
  const lammerGeo = new THREE.CylinderGeometry(CHIP_R * 1.06, CHIP_R * 1.06, CHIP_H * 1.3, 40);
  function lammer(amount) {
    const top = LAMMER_TEX[amount] || (LAMMER_TEX[amount] = new THREE.MeshStandardMaterial({ roughness: 0.4, map: canvasTex(256, 256, (g, w) => {
      const C = w / 2;
      g.fillStyle = '#e8c24a'; g.beginPath(); g.arc(C, C, C, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#7a5a10'; g.lineWidth = 6; g.beginPath(); g.arc(C, C, C * 0.86, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#3d2a00'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '800 64px system-ui, sans-serif'; g.fillText('FREE', C, C - 26);
      g.font = '700 50px system-ui, sans-serif'; g.fillText(fmt(amount), C, C + 36);
    }) }));
    const m = new THREE.Mesh(lammerGeo, [lammerSide, top, top]);
    m.castShadow = true; m.position.y = CHIP_H * 0.65;
    const grp = new THREE.Group(); grp.add(m);
    grp.userData = { amount, chips: [], house: true };
    return grp;
  }
  const coinGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.0022, 28);
  const coinMat = new THREE.MeshStandardMaterial({ color: 0xf0c040, roughness: 0.25, metalness: 0.85 });
  function coin() { const m = new THREE.Mesh(coinGeo, coinMat); m.castShadow = true; return m; }

  /** What's drawn: the round it belongs to (id), its cards and chip stacks per hand and side bet. */
  const blankView = (id) => ({ id: id === undefined ? null : id, settled: false, active: 0, hands: [], dealer: [],
    ins: null, insPay: null, side: {}, coins: [] });
  const blankHand = () => ({ cards: [], bet: null, dbl: null, free: null, pay: null, staked: 0, freeShown: 0 });
  let view = blankView();
  function viewObjects() {
    const out = [];
    for (const h of view.hands) { for (const c of h.cards) out.push(c.obj); for (const k of ['bet', 'dbl', 'free', 'pay']) if (h[k]) out.push(h[k]); }
    for (const c of view.dealer) out.push(c.obj);
    for (const s of Object.values(view.side)) for (const k of ['stack', 'pay']) if (s[k]) out.push(s[k]);
    out.push(view.ins, view.insPay, ...view.coins);
    return out.filter(Boolean);
  }
  function clearView(id) {
    for (const o of viewObjects()) scene.remove(o);
    view = blankView(id);
  }
  const onFelt = () => view.dealer.length > 0 || view.hands.some(h => h.cards.length);
  function place(card, spot, up) {
    card.obj.position.copy(spot.pos); card.obj.rotation.y = spot.yaw + (Math.random() - 0.5) * 0.04;
    card.inner.rotation.y = up ? 0 : Math.PI; card.up = up;
  }
  const freeSpot = (i, n, vh) => vh.bet ? dblSpot(i, n) : betSpot(i, n);
  const put = (obj, pos) => { obj.position.copy(pos); scene.add(obj); return obj; };

  /* ---- Your chips: the casino's own rack (the 2D tray's), in stacks ----------
     rack: counts per denomination, the host's RACK for this mode. While you
     build a bet the chips you put down come out of a local copy (a 100 chip
     when you click 100; change from a bigger chip only when you have none),
     and that copy becomes the casino's rack at the deal. During a hand's
     settlement it stays as it was until your chips are swept back. */
  let rack = {}, frozen = false;
  // Chips on the spots, not yet bet (UI only until Deal): spot ('main' or a side key) -> chip values.
  let pend = { main: [] }, pendGroups = {}, target = 'main';
  const pendSum = (k) => (pend[k] || []).reduce((t, v) => t + v, 0);
  const pendTotal = () => Object.keys(pend).reduce((t, k) => t + pendSum(k), 0);
  function pendBet() {
    const side = {};
    for (const k of Object.keys(SIDES)) if (pendSum(k)) side[k] = pendSum(k);
    return { main: pendSum('main'), side };
  }
  const rackTotal = (r) => DENOMS.reduce((t, d) => t + d.v * (r[d.v] || 0), 0);
  function syncRack() { if (!frozen && !pendTotal() && host) rack = host.rack(); }
  function rackBreak(v) {
    const i = DENOMS.findIndex(d => d.v === v), next = DENOMS[i + 1];
    rack[v]--;
    rack[next.v] = (rack[next.v] || 0) + v / next.v;   // every ratio in the palette is whole
  }
  /** Chips worth `amount`, biggest that fit first, changing a bigger chip when needed. */
  function rackTake(amount) {
    const taken = []; let left = amount;
    for (;;) {
      for (const d of DENOMS) while ((rack[d.v] || 0) > 0 && d.v <= left) { rack[d.v]--; left -= d.v; taken.push(d.v); }
      if (!left) return taken;
      const big = DENOMS.slice().reverse().find(d => d.v > left && rack[d.v] > 0);
      if (!big) { for (const v of taken) rack[v]++; return null; }
      rackBreak(big.v);
    }
  }
  /** One chip of value v: that chip if you have one, else change, else smaller chips. */
  function rackTakeChip(v) {
    if (!(rack[v] > 0)) {
      for (;;) {
        const big = DENOMS.slice().reverse().find(d => d.v > v && rack[d.v] > 0);
        if (!big) break;
        rackBreak(big.v);
        if (rack[v] > 0) break;
      }
    }
    if (rack[v] > 0) { rack[v]--; return [v]; }
    return rackTake(v);
  }
  function rackReturn(chips) { for (const v of chips) rack[v] = (rack[v] || 0) + 1; }

  let bankGroup = null;
  const PILE_TOP = {};   // denomination -> the top chip of its last pile (where a chip leaves from)
  function renderBank() {
    if (bankGroup) scene.remove(bankGroup);
    bankGroup = new THREE.Group();
    const cols = [];
    for (const d of DENOMS) for (let left = rack[d.v] || 0; left > 0; left -= 20) cols.push({ d, n: Math.min(20, left) });
    const shown = cols.slice(0, 16);
    for (const k of Object.keys(PILE_TOP)) delete PILE_TOP[k];
    shown.forEach((col, i) => {
      const x = BANK_X + i * 0.044;
      for (let k = 0; k < col.n; k++) {
        const m = chipMesh(col.d.v);
        m.position.set(x + (Math.random() - 0.5) * 0.001, TH + CHIP_H / 2 + k * CHIP_H, BANK_Z + (Math.random() - 0.5) * 0.001);
        bankGroup.add(m);
      }
      PILE_TOP[col.d.v] = new V3(x, TH + CHIP_H / 2 + (col.n - 1) * CHIP_H, BANK_Z);
    });
    scene.add(bankGroup);
    renderBankNumber();
  }
  const spotPos = (k) => k === 'main' ? betSpot(0, 1) : SIDES[k];
  function renderPending() {
    for (const g of Object.values(pendGroups)) scene.remove(g);
    pendGroups = {};
    for (const k of Object.keys(pend)) if (pend[k].length && spotPos(k)) pendGroups[k] = put(stackFrom(pend[k]), spotPos(k));
  }
  /* The spot your chips go on: a soft gold ring on the felt (click a spot, or the buttons). */
  const ring = new THREE.Mesh(new THREE.RingGeometry(1, 1.18, 48),
    new THREE.MeshBasicMaterial({ color: 0xffdf8a, transparent: true, opacity: 0.55, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.visible = false; scene.add(ring);
  function renderTarget(show) {
    const p = spotPos(target);
    ring.visible = !!(show && p && Object.keys(SIDES).length);
    if (!ring.visible) return;
    const r = target === 'main' ? 0.062 : SIDE_R + 0.004;
    ring.scale.set(r, r, 1); ring.position.set(p.x, TH + 0.0007, p.z);
  }

  /* ============================================================== MOTION =====
     Cards slide out of the shoe and turn as they land; chips glide. Nothing
     here knows a card before the host's round has it (online, the hole card
     is null until the hand is over, and drawn face down until then). */
  async function deal(card, spot, up, ms) {
    ms = ms || 430;
    const from = SHOE_MOUTH(), fromYaw = -Math.PI / 4;
    card.obj.position.copy(from); card.obj.rotation.y = fromYaw; card.inner.rotation.y = Math.PI;
    const jitter = (Math.random() - 0.5) * 0.05;
    sfx('card', 0, at(SHOE_AT.x, 0.9));
    sfx('flip', ms * (up ? 0.85 : 0.9), at(spot.pos.x, up ? 0.7 : 0.5));   // and lands
    await tween(ms, (p, raw) => {
      card.obj.position.lerpVectors(from, spot.pos, p);
      card.obj.position.y += Math.sin(raw * Math.PI) * 0.012;
      card.obj.rotation.y = fromYaw + (spot.yaw + jitter - fromYaw) * p;
      if (up) {
        const f = Math.max(0, Math.min(1, (raw - 0.3) / 0.6));
        card.inner.rotation.y = Math.PI * (1 - easeInOut(f));
        card.inner.position.y = Math.sin(f * Math.PI) * 0.035;
      }
    }, easeOut);
    card.inner.position.y = 0;
    card.up = up;
  }
  async function flip(card) {
    sfx('flip', 120, at(card.obj.position.x, 0.8));
    await tween(300, (p) => { card.inner.rotation.y = Math.PI * (1 - p); card.inner.position.y = Math.sin(p * Math.PI) * 0.04; });
    card.inner.position.y = 0; card.up = true;
  }
  async function slide(obj, to, ms) {
    const from = obj.position.clone();
    await tween(ms || 380, (p, raw) => { obj.position.lerpVectors(from, to, p); obj.position.y += Math.sin(raw * Math.PI) * 0.02; }, easeInOut);
  }
  async function moveCard(card, spot, ms) {
    const from = card.obj.position.clone(), y0 = card.obj.rotation.y;
    await tween(ms || 320, (p) => { card.obj.position.lerpVectors(from, spot.pos, p); card.obj.rotation.y = y0 + (spot.yaw - y0) * p; });
  }
  /** The dealer takes these to the tray. */
  async function take(objs, x) {
    objs = objs.filter(Boolean);
    if (!objs.length) return;
    sfx('chipsCollect', 0, at(x == null ? objs[0].position.x : x));
    await Promise.all(objs.map(o => slide(o, trayTop(), 420)));
    for (const o of objs) scene.remove(o);
  }
  /** The dealer pays `amount` from the tray to `to`. */
  async function pay(amount, to) {
    const s = put(stackOf(amount), trayTop());
    sfx('chipStack', 330, at(to.x));
    await slide(s, to, 450);
    return s;
  }

  /** The opening deal: your stakes go in, then player, dealer up, player, dealer hole (face down). */
  async function openingDeal(r) {
    const vh = blankHand();
    view.hands = [vh];
    const g = pendGroups.main;
    vh.bet = g && g.userData.amount === r.baseBet ? g : put(stackOf(r.baseBet), betSpot(0, 1));   // dealt from elsewhere: as the dealer would stack it
    vh.staked = r.baseBet;
    for (const k of Object.keys(r.side || {})) {
      const sg = pendGroups[k], at2 = SIDES[k] || betSpot(0, 1).add(new V3(0, 0, 0.07));
      view.side[k] = { stack: sg && sg.userData.amount === r.side[k].bet ? sg : put(stackOf(r.side[k].bet), at2), pay: null, done: false };
    }
    const used = new Set([vh.bet, ...Object.values(view.side).map(s => s.stack)]);
    for (const g2 of Object.values(pendGroups)) if (!used.has(g2)) scene.remove(g2);
    pend = { main: [] }; pendGroups = {};
    renderTarget(false);
    for (const [who, j] of [['p', 0], ['d', 0], ['p', 1], ['d', 1]]) {
      if (who === 'p') { const c = makeCard(r.hands[0].cards[j]); vh.cards.push(c); await deal(c, cardSpot(0, 1, j), true); }
      else { const c = makeCard(j === 0 ? r.dealer[0] : null); view.dealer.push(c); await deal(c, dealerSpot(j), j === 0); }
      await wait(90);
    }
  }
  /** Pairs and 21+3 are decided by the first cards: the dealer settles them straight away, as at a real table. */
  async function settleDealtSides(r) {
    for (const k of ['perfectPairs', 'twentyOnePlus3']) {
      const vs = view.side[k], sb = r.side && r.side[k];
      if (!vs || !sb || vs.done) continue;
      vs.done = true;
      await wait(250);
      if (sb.returned > 0) {
        vs.text = `${catName(sb.outcome)} ${sb.pays}:1`;
        vs.pay = await pay(sb.returned - sb.bet, SIDES[k].clone().add(new V3(Math.sign(SIDES[k].x) * 0.044, 0, 0)));
      } else { await take([vs.stack]); vs.stack = null; }
    }
  }

  /** Bring the drawn round up to the host's round, dealing whatever is new. */
  async function sync(r, live) {
    const n = r.hands.length;
    if (n > view.hands.length && view.hands.length) {
      // A split: the second card of the hand that was in play becomes the next hand.
      const from = Math.min(view.active, view.hands.length - 1);
      const moved = view.hands[from].cards.pop();
      const nh = blankHand(); nh.cards.push(moved);
      view.hands.splice(from + 1, 0, nh);
    }
    const moves = [];
    view.hands.forEach((vh, i) => {
      vh.cards.forEach((c, j) => moves.push(moveCard(c, cardSpot(i, n, j, r.hands[i].doubled && j === 2))));
      if (vh.bet) moves.push(slide(vh.bet, betSpot(i, n), 320));
      if (vh.dbl) moves.push(slide(vh.dbl, dblSpot(i, n), 320));
      if (vh.free) moves.push(slide(vh.free, freeSpot(i, n, vh), 320));
    });
    await Promise.all(moves);
    // stakes: the bet that came with a split, a double's second stack (your chips); the house's free chips
    for (let i = 0; i < n; i++) {
      const vh = view.hands[i], h = r.hands[i];
      if (!vh.bet && h.bet > 0) {
        const s = put(stackOf(h.doubled && !h.freeDoubled ? h.bet / 2 : h.bet), bankSpot());
        vh.bet = s; sfx('chipStack', 260, at(betSpot(i, n).x));
        await slide(s, betSpot(i, n), 360);
        vh.staked = s.userData.amount;
      }
      if (h.bet > vh.staked) {
        const s = put(stackOf(h.bet - vh.staked), bankSpot());
        vh.dbl = s; sfx('chipStack', 260, at(betSpot(i, n).x));
        await slide(s, dblSpot(i, n), 360);
        vh.staked = h.bet;
      }
      if (h.free > vh.freeShown) {   // a free double or free split: the house's button, for the whole free amount
        if (vh.free) scene.remove(vh.free);
        const s = put(lammer(h.free), trayTop());
        vh.free = s; vh.freeShown = h.free; sfx('chip', 200, at(betSpot(i, n).x));
        await slide(s, freeSpot(i, n, vh), 400);
      }
    }
    const pot = r.side && r.side.potOfGold;
    if (pot && SIDES.potOfGold) {
      while (view.coins.length < pot.coins) {   // one gold coin per free double or free split
        const c = put(coin(), trayTop()), k = view.coins.length;
        view.coins.push(c); sfx('chip', 150, at(SIDES.potOfGold.x));
        await slide(c, SIDES.potOfGold.clone().add(new V3(0.042, 0.0011 + k * 0.0022, -0.006)), 380);
      }
    }
    if (r.insurance && !view.ins) {
      const s = put(stackOf(r.insurance), bankSpot()); view.ins = s; sfx('chipStack', 280);
      await slide(s, INS_SPOT, 380);
    }
    syncRack(); renderBank();
    // new player cards, hand by hand
    for (let i = 0; i < n; i++) {
      const vh = view.hands[i], h = r.hands[i];
      while (vh.cards.length < h.cards.length) {
        const j = vh.cards.length, card = makeCard(h.cards[j]);
        vh.cards.push(card);
        await deal(card, cardSpot(i, n, j, h.doubled && j === 2), true);
        await wait(70);
      }
    }
    view.active = r.active;
    // the dealer: turn the hole card once the hand is over, then draw
    if (!live) {
      const hole = view.dealer[1];
      if (hole && !hole.up) { reveal(hole, r.dealer[1]); await wait(250); await flip(hole); }
      while (view.dealer.length < r.dealer.length) {
        await wait(380);
        const j = view.dealer.length, card = makeCard(r.dealer[j]);
        view.dealer.push(card);
        await deal(card, dealerSpot(j), true);
      }
    }
  }

  /** The hand is over: the dealer takes and pays, you see the result, the table is swept. */
  async function settle(r) {
    view.settled = true;
    frozen = true;   // your stacks stay as they were until your chips come back
    await wait(400);
    const n = r.hands.length;
    for (let i = n - 1; i >= 0; i--) {   // right to left, as the dealer works
      const vh = view.hands[i], h = r.hands[i];
      if (h.returned === 0) {
        await take([vh.bet, vh.dbl, vh.free], betSpot(i, n).x);
        vh.bet = vh.dbl = vh.free = null;
      } else {
        if (h.returned > h.bet) vh.pay = await pay(h.returned - h.bet, paySpot(i, n));
        if (vh.free) { await take([vh.free]); vh.free = null; }   // the house's button goes back; it was paid in chips
      }
      await wait(120);
    }
    await settleDealtSides(r);   // already done unless the hand was over at the deal
    const pot = r.side && r.side.potOfGold, vp = view.side.potOfGold;
    if (pot && vp && !vp.done) {
      vp.done = true;
      if (pot.returned > 0) {
        vp.text = `${catName(pot.outcome)} ${pot.pays}:1`;
        vp.pay = await pay(pot.returned - pot.bet, SIDES.potOfGold.clone().add(new V3(-0.044, 0, 0)));
        await take(view.coins); view.coins = [];
      } else { await take([vp.stack, ...view.coins]); vp.stack = null; view.coins = []; }
    }
    if (view.ins) {
      if (r.insuranceReturned > 0) view.insPay = await pay(r.insuranceReturned - r.insurance, INS_SPOT.clone().add(new V3(-0.045, 0, 0)));
      else { await take([view.ins]); view.ins = null; }
    }
    say(outcomeText(r));
    const later = afterSettle.splice(0);
    for (const fn of later) { try { fn(); } catch (e) { /* the page's celebration */ } }
    refresh();
    await hold(queue.length ? 0 : 2600);
    await sweep();
  }
  /** Cards into the discard holder, your chips back to your stacks (house chips to the tray). */
  async function sweep() {
    if (!onFelt()) { clearView(view.id); frozen = false; syncRack(); renderBank(); return; }
    const all = view.dealer.concat(...view.hands.map(h => h.cards));
    const moves = all.map(c => moveCard(c, { pos: DISCARD_AT.clone().add(new V3(0, 0.12, 0)), yaw: Math.PI / 4 }, 520));
    const mine = [], house = [];
    for (const vh of view.hands) { for (const k of ['bet', 'dbl', 'pay']) if (vh[k]) mine.push(vh[k]); if (vh.free) house.push(vh.free); }
    for (const s of Object.values(view.side)) for (const k of ['stack', 'pay']) if (s[k]) mine.push(s[k]);
    if (view.ins) mine.push(view.ins); if (view.insPay) mine.push(view.insPay);
    house.push(...view.coins);
    for (const s of mine) moves.push(slide(s, bankSpot(), 520));
    for (const s of house) moves.push(slide(s, trayTop(), 520));
    sfx('cardSweep', 0, at(-0.3, 0.8));
    if (mine.length) sfx('chipsCollect', 280, at(BANK_X, 0.9));
    for (const s of Object.values(view.side)) s.text = '';
    await Promise.all(moves);
    clearView(view.id);
    frozen = false; syncRack();
    renderDiscard(); renderBank();
  }

  function outcomeText(r) {
    const words = { blackjack: 'Blackjack!', win: 'Win', push: 'Push', lose: 'Lose', bust: 'Bust' };
    const parts = r.hands.length > 1 ? r.hands.map((h, i) => `Hand ${i + 1}: ${words[h.outcome]}`).join(' · ') + ' · ' : '';
    if (r.dealerBlackjack) return `${parts}Dealer has blackjack. ${net(r.net)}`;
    if (r.dealer22Push) return `${parts}Dealer 22 pushes. ${net(r.net)}`;
    const d = BJ.handValue(r.dealer);
    if (r.hands.length === 1 && r.hands[0].outcome === 'blackjack') return `Blackjack! ${net(r.net)}`;
    return parts + (d.bust ? 'Dealer busts. ' : '') + net(r.net);
  }
  const net = (n) => n > 0 ? `You win ${fmt(n)}` : n < 0 ? `You lose ${fmt(-n)}` : 'Push';
  const say = (t) => { $('msg').textContent = t; };

  /* ============================================================== FOLLOW =====
     update() is called by the page after every render; reconcile() works out
     what changed and animates it, one change at a time. */
  let running = false, dirty = false, dealing = false;
  const afterSettle = [];
  async function reconcile() {
    const s = host.state(), r = s.round;
    if (s.id !== view.id) {
      if (onFelt()) await sweep();               // the last hand is still out: clear it first
      if (!r || (!s.live && !dealing)) {   // a hand you didn't watch
        clearView(s.id); view.settled = true;
        return;
      }
      clearView(s.id);
      say('');
      await openingDeal(r);
      await settleDealtSides(r);
      dealing = false;
    }
    if (!r || (view.settled && !s.live)) return;   // already shown (or a finished hand from before you sat down)
    await sync(r, s.live);
    if (s.live) { prompt(r); return; }
    if (!view.settled) await settle(r);
  }
  async function kick() {
    if (running) { dirty = true; return; }
    running = true;
    try { do { dirty = false; await reconcile(); } while (dirty && open); }
    catch (e) { console.error('3D table:', e); }
    finally { running = false; refresh(); drain(); }
  }
  function prompt(r) {
    if (r.phase === 'insurance') say(`Insurance? It costs ${fmt(r.baseBet / 2)} and pays 2 to 1.`);
    else say(r.hands.length > 1 ? `Hand ${r.active + 1} of ${r.hands.length}` : '');
  }

  /* Clicks that arrive while the table is busy wait their turn; a click during
     the pause after a hand ends the pause. */
  const queue = [];
  let holdEnd = null;
  const busy = () => running || dealing || (host && host.busy());
  function whenFree(fn) {
    if (!busy()) return fn();
    if (holdEnd) { queue.push(fn); holdEnd(); }
  }
  async function drain() { while (queue.length && !busy()) await queue.shift()(); }
  function hold(ms) {
    return new Promise(res => { const t = setTimeout(done, ms); function done() { clearTimeout(t); holdEnd = null; res(); } holdEnd = done; });
  }

  /* ============================================================== CONTROLS === */
  const CHIP_BTNS = [5, 25, 100, 500, 1000];
  const table = () => host.table();
  const stepOf = (t) => Math.max(t.step || 1, t.rules.betUnit);
  const betSum = (b) => b.main + Object.values(b.side).reduce((t, v) => t + v, 0);
  /** What's wrong with a bet { main, side }, in words, or ''. */
  function betError(b) {
    const t = table(), step = stepOf(t), amt = b.main;
    if (!amt) return betSum(b) ? 'Side bets ride with a main bet: put chips on your main spot too.' : '';
    if (amt < t.min) return `The minimum bet here is ${fmt(t.min)}.`;
    if (amt > t.max) return `The most you can bet here is ${fmt(t.max)}.`;
    if (amt % step) return `Bets go in steps of ${step}, so a blackjack always pays whole chips: add ${step - amt % step} more.`;
    for (const k of Object.keys(b.side)) if (b.side[k] > t.max) return `The most on ${SIDE_NAME[k]} is ${fmt(t.max)}.`;
    if (betSum(b) > rackTotal(rack) + pendTotal()) return 'Not enough chips.';
    return '';
  }
  const betOk = () => pendTotal() > 0 && !betError(pendBet());
  /** The last bet (the page's: TS().bet and TS().side), on this table's spots. */
  function lastBet() {
    const l = host.lastBet() || {}, side = {};
    for (const k of Object.keys(SIDES)) if (l.side && l.side[k] > 0) side[k] = l.side[k];
    return { main: l.main || 0, side };
  }
  const canRebet = () => { const l = lastBet(); return l.main > 0 && !betError(l) && rackTotal(rack) + pendTotal() >= betSum(l); };
  {
    const box = $('betCtl');
    for (const v of CHIP_BTNS) {
      const d = DENOMS.find(x => x.v === v), b = document.createElement('button');
      b.className = 'chipbtn'; b.dataset.v = v;
      b.style.cssText = `--c:${d.c};--e:${d.e};--t:${d.v === 1 ? '#3b5ba5' : d.c}`;
      b.innerHTML = `<span>${d.t}</span>`;
      b.onclick = () => whenFree(() => addChip(v));
      box.appendChild(b);
    }
    for (const [id, label, fn] of [['clear', 'Clear', clearBet], ['rebet', 'Rebet', rebet], ['dealBtn', 'Deal', doDeal]]) {
      const b = document.createElement('button'); b.id = 't3-' + id; b.innerHTML = label + (id === 'dealBtn' ? '<kbd>Space</kbd>' : '');
      if (id === 'dealBtn') b.className = 'go';
      b.onclick = () => whenFree(fn); box.appendChild(b);
    }
  }
  /** The spot buttons (Bet / Pairs / 21+3 / Pot of Gold), for the open table. */
  function buildSpots() {
    const box = $('spots');
    const keys = ['main', ...Object.keys(SIDES)];
    box.innerHTML = keys.length > 1 ? '<small>Chips go on</small>' + keys.map(k => `<button data-spot="${k}">${SIDE_SHORT[k]}</button>`).join('') : '';
    box.querySelectorAll('button').forEach(b => { b.onclick = () => setTarget(b.dataset.spot); });
  }
  function setTarget(k) {
    if (k !== 'main' && !SIDES[k]) return;
    target = k; refresh();
  }
  async function addChip(v) {
    if (busy() || host.state().live || pendSum(target) + v > table().max || rackTotal(rack) < v) return;
    if (!pendTotal()) say('');
    const from = (PILE_TOP[v] || bankSpot()).clone();
    const chips = rackTakeChip(v);
    if (!chips) return;
    renderBank();
    const k = target, flying = put(stackFrom(chips), from); sfx('chip', 200);
    const top = spotPos(k).clone().setY(TH + (pendGroups[k] ? pendGroups[k].userData.height : 0));
    (pend[k] = pend[k] || []).push(...chips);
    refresh();
    await slide(flying, top, 240);
    scene.remove(flying);
    renderPending(); refresh();
  }
  function returnPending() { for (const k of Object.keys(pend)) rackReturn(pend[k]); pend = { main: [] }; }
  function clearBet() {
    if (busy() || !pendTotal()) return;
    returnPending(); sfx('chipsCollect');
    renderPending(); renderBank(); say(''); refresh();
  }
  function rebet() {
    if (busy() || host.state().live || !canRebet()) return;
    returnPending();
    const l = lastBet();
    for (const [k, amt] of [['main', l.main], ...Object.entries(l.side)]) {
      const chips = rackTake(amt);
      if (!chips) { returnPending(); break; }
      pend[k] = chips;
    }
    sfx('chipStack'); say('');
    renderPending(); renderBank(); refresh();
  }
  /** Deal: the chips on your spots become the casino's bets (the page deals; online, the server). */
  async function doDeal() {
    if (busy() || host.state().live) return;
    if (!pendTotal() && canRebet()) { rebet(); await wait(250); }
    if (!betOk()) { refresh(); return; }
    const b = pendBet(), before = host.rack();
    host.setRack(rack);         // the exact chips you put down leave your stacks
    dealing = true; refresh();
    let ok = false;
    try { ok = await host.deal(b.main, b.side); }
    finally {
      if (!ok) {                // refused (limit, chips, connection): your chips are still yours
        dealing = false;
        host.setRack(before);
        say(host.message() || 'The deal didn\'t go through.');
        refresh();
      }
    }
    if (ok) kick();
  }
  async function act(a) {
    const s = host.state();
    if (busy() || !s.live || !BJ.legalActions(s.round, host.bankroll())[a]) return;
    view.active = s.round.active;
    await host.act(a);   // the page re-renders, which calls update()
  }
  wrap.querySelectorAll('#t3-playCtl button, #t3-insCtl button').forEach(b => { b.onclick = () => act(b.dataset.a); });
  addEventListener('keydown', (e) => {
    if (!open) return;
    e.stopPropagation();   // the 2D page's shortcuts stay quiet under the 3D table
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'escape') { e.preventDefault(); T3D.close(); return; }
    if (k === ' ') { e.preventDefault(); whenFree(() => host.state().live ? null : doDeal()); }
    if (k === 'v') toggleView();
    const map = { h: 'hit', s: 'stand', d: 'double', p: 'split' };
    if (map[k]) act(map[k]);
  }, true);
  $('leave').onclick = () => T3D.close();
  $('viewBtn').onclick = toggleView;

  /* Click a betting spot on the felt to put your chips there. */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), feltPlane = new THREE.Plane(new V3(0, 1, 0), -TH), hit = new V3();
  function spotAt(e) {
    const rc = cv.getBoundingClientRect();
    ndc.set((e.clientX - rc.left) / rc.width * 2 - 1, -(e.clientY - rc.top) / rc.height * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (!ray.ray.intersectPlane(feltPlane, hit)) return null;
    const spots = [['main', betSpot(0, 1), 0.07], ...Object.keys(SIDES).map(k => [k, SIDES[k], 0.05])];
    for (const [k, p, r] of spots) if (Math.hypot(hit.x - p.x, hit.z - p.z) < r) return k;
    return null;
  }
  const betting = () => host && !host.state().live && !dealing;
  cv.addEventListener('click', (e) => { if (!betting() || !Object.keys(SIDES).length) return; const k = spotAt(e); if (k) setTarget(k); });
  cv.addEventListener('pointermove', (e) => { cv.style.cursor = betting() && Object.keys(SIDES).length && spotAt(e) ? 'pointer' : ''; });

  function refresh() {
    if (!host) return;
    const s = host.state(), r = s.round, live = s.live;
    const bettingNow = !live && !dealing;
    $('betCtl').classList.toggle('on', bettingNow);
    $('spots').classList.toggle('on', bettingNow && Object.keys(SIDES).length > 0);
    $('playCtl').classList.toggle('on', live && r.phase === 'player');
    $('insCtl').classList.toggle('on', live && r.phase === 'insurance');
    renderTarget(bettingNow && !running);
    if (bettingNow) {
      const settling = running;   // the last hand is still on the felt: clicks wait for the sweep
      const have = rackTotal(rack) + (settling && r ? r.returned : 0), l = lastBet(), lt = betSum(l), pt = pendTotal();
      $('dealBtn').disabled = pt ? !betOk() : !(canRebet() || (settling && l.main && have >= lt));
      $('dealBtn').firstChild.textContent = pt || !lt ? 'Deal' : `Deal ${fmt(lt)}`;
      $('clear').disabled = settling || !pt;
      $('rebet').disabled = settling || !canRebet() || JSON.stringify(pendBet()) === JSON.stringify(l);
      wrap.querySelectorAll('.chipbtn').forEach(b => { b.disabled = pendSum(target) + +b.dataset.v > table().max || have < +b.dataset.v; });
      $('spots').querySelectorAll('button').forEach(b => {
        b.classList.toggle('on', b.dataset.spot === target);
        const amt = pendSum(b.dataset.spot);
        b.textContent = SIDE_SHORT[b.dataset.spot] + (amt ? ` ${fmt(amt)}` : '');
      });
      if (!settling) {
        const err = pt ? betError(pendBet()) : '';
        if (err) say(err);
        else if (!pt && !$('msg').textContent) say(rackTotal(rack) < table().min ? 'Not enough chips for this table.' : 'Place your bet');
        else if (pt && betOk() && /steps of|minimum|most you can|most on|ride with/.test($('msg').textContent)) say('');
      }
    } else if (live) {
      const legal = BJ.legalActions(r, host.bankroll()), free = BJ.freeOffers(r);
      wrap.querySelectorAll('#t3-playCtl button, #t3-insCtl button').forEach(b => { b.disabled = busy() || !legal[b.dataset.a]; });
      wrap.querySelector('#t3-playCtl [data-a="double"]').firstChild.textContent = free.double ? 'Free double' : 'Double';
      wrap.querySelector('#t3-playCtl [data-a="split"]').firstChild.textContent = free.split ? 'Free split' : 'Split';
    }
    $('mode').textContent = host.mode();
    renderBankNumber();
  }
  function renderBankNumber() {
    $('bank').textContent = fmt(rackTotal(rack));
    const s = host && host.state();
    $('bet').textContent = fmt(pendTotal() || (s && s.live ? s.round.wagered : 0));
  }

  /* ---- Sound: the table's own (recordings), and the room around you ---- */
  const PREF_KEY = 'casino.table3d.prefs.v1';
  const prefs = (() => { try { return JSON.parse(localStorage.getItem(PREF_KEY) || 'null') || {}; } catch (e) { return {}; } })();
  const roomOn = () => prefs.room !== false;
  function soundBtns() {
    const on = typeof SFX === 'object' && SFX.isOn();
    $('soundBtn').textContent = on ? 'Sound: on' : 'Sound: off';
    $('roomBtn').textContent = roomOn() ? 'Room: on' : 'Room: off';
    $('roomBtn').disabled = !on;
    if (typeof SFX === 'object' && open) SFX.ambient(on && roomOn() ? 'room' : null);
  }
  $('soundBtn').onclick = () => { if (typeof SFX === 'object') SFX.setOn(!SFX.isOn()); soundBtns(); if (host.soundChanged) host.soundChanged(); };
  $('roomBtn').onclick = () => {
    prefs.room = !roomOn();
    try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { /* not saved */ }
    soundBtns();
  };

  /* ---- Hand totals and side-bet wins, floating over the felt ---- */
  const labelBox = $('labels'), labels = [];
  function labelAt(i) {
    while (labels.length <= i) { const d = document.createElement('div'); d.className = 'label'; labelBox.appendChild(d); labels.push(d); }
    return labels[i];
  }
  function totalText(cards) {
    const v = BJ.handValue(cards);
    if (cards.length === 2 && v.total === 21) return 'Blackjack';
    if (v.bust) return `${v.total} Bust`;
    return v.soft && v.total < 21 ? `Soft ${v.total}` : String(v.total);
  }
  const tmpV = new V3();
  function drawLabels() {
    let k = 0;
    const W = wrap.clientWidth, H = wrap.clientHeight;
    const label = (text, pos, cls) => {
      const el = labelAt(k++);
      tmpV.copy(pos).project(camera);
      el.style.left = ((tmpV.x + 1) / 2 * W) + 'px';
      el.style.top = ((1 - tmpV.y) / 2 * H) + 'px';
      el.textContent = text; el.className = 'label ' + (cls || ''); el.style.opacity = 1;
    };
    const s = host.state(), r = s.round;
    view.hands.forEach((vh, i) => {
      if (!vh.cards.length) return;
      const t = totalText(vh.cards.map(c => c.c));
      const on = s.live && r && r.phase === 'player' && r.active === i && r.hands.length > 1;
      label(t, new V3(handX(i, view.hands.length) - 0.105, TH, 0.66), (on ? 'on ' : '') + (t.includes('Bust') ? 'bust' : t === 'Blackjack' ? 'bj' : ''));
    });
    for (const key of Object.keys(view.side)) {
      const vs = view.side[key];
      if (vs.text && SIDES[key]) label(vs.text, SIDES[key].clone().add(new V3(0, 0.03, -0.045)), 'bj');
    }
    const shown = view.dealer.filter(c => c.up && c.c != null).map(c => c.c);
    if (shown.length) label(totalText(shown), new V3(-0.185, TH, 0.265), '');
    for (let i = k; i < labels.length; i++) labels[i].style.opacity = 0;
  }

  /** Draw a round as it stands, with no animation (sitting down mid-hand). */
  function restore(s) {
    const r = s.round;
    clearView(s.id);
    if (!r || !s.live) { view.settled = true; return; }
    const n = r.hands.length;
    view.hands = r.hands.map((h, i) => {
      const vh = blankHand();
      vh.staked = h.bet; vh.freeShown = h.free;
      h.cards.forEach((c, j) => { const card = makeCard(c); place(card, cardSpot(i, n, j, h.doubled && j === 2), true); vh.cards.push(card); });
      const own = h.doubled && !h.freeDoubled ? h.bet / 2 : h.bet;
      if (own > 0) vh.bet = put(stackOf(own), betSpot(i, n));
      if (h.doubled && !h.freeDoubled) vh.dbl = put(stackOf(h.bet / 2), dblSpot(i, n));
      if (h.free > 0) vh.free = put(lammer(h.free), freeSpot(i, n, vh));
      return vh;
    });
    r.dealer.forEach((c, j) => { const card = makeCard(j === 1 ? null : c); place(card, dealerSpot(j), j === 0); view.dealer.push(card); });
    for (const k of Object.keys(r.side || {})) {
      const sb = r.side[k], p = SIDES[k] || betSpot(0, 1).add(new V3(0, 0, 0.07));
      const vs = view.side[k] = { stack: put(stackOf(sb.bet), p), pay: null, done: k !== 'potOfGold' };
      if (k === 'potOfGold') continue;
      if (sb.returned > 0) { vs.text = `${catName(sb.outcome)} ${sb.pays}:1`; vs.pay = put(stackOf(sb.returned - sb.bet), p.clone().add(new V3(Math.sign(p.x) * 0.044, 0, 0))); }
      else { scene.remove(vs.stack); vs.stack = null; }
    }
    const pot = r.side && r.side.potOfGold;
    if (pot && SIDES.potOfGold) for (let k = 0; k < pot.coins; k++) view.coins.push(put(coin(), SIDES.potOfGold.clone().add(new V3(0.042, 0.0011 + k * 0.0022, -0.006))));
    if (r.insurance) view.ins = put(stackOf(r.insurance), INS_SPOT);
    view.active = r.active;
    prompt(r);
  }

  /* ============================================================== LOOP ======= */
  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  wrap.addEventListener('pointermove', (e) => { mouse.tx = e.clientX / innerWidth - 0.5; mouse.ty = e.clientY / innerHeight - 0.5; });
  function resize() {
    const w = wrap.clientWidth || innerWidth, h = wrap.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = camera.aspect < 1.3 ? 50 + (1.3 - camera.aspect) * 30 : 50;   // keep the table in view on narrow windows
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', () => { if (open) resize(); });
  let raf = 0;
  function frame(now) {
    raf = 0;
    if (!open) return;
    stepTweens(now);
    mouse.x += (mouse.tx - mouse.x) * 0.04; mouse.y += (mouse.ty - mouse.y) * 0.04;
    lean += (leanTo - lean) * 0.08;
    const t = now / 1000, e = easeInOut(lean), sway = 1 - 0.6 * e;
    CAM.lerpVectors(VIEWS[0].cam, VIEWS[1].cam, e); LOOK.lerpVectors(VIEWS[0].look, VIEWS[1].look, e);
    camera.position.set(CAM.x + mouse.x * 0.07 * sway, CAM.y - mouse.y * 0.035 * sway + Math.sin(t * 0.7) * 0.0025, CAM.z);
    camera.lookAt(LOOK.x + mouse.x * 0.05 * sway, LOOK.y - mouse.y * 0.03 * sway, LOOK.z);
    for (const b of BOKEH) b.s.material.opacity = b.base * (0.75 + 0.25 * Math.sin(t * b.sp + b.ph));
    renderer.render(scene, camera);
    drawLabels();
    raf = requestAnimationFrame(frame);
  }

  /* ============================================================== API ======== */
  const T3D = {
    /**
     * Sit down. host: table() { id, name, room, rules, min, max, step },
     * state() { round, live, id }, bankroll(), busy(), rack(), setRack(r),
     * shoe() { pos, size, csm }, lastBet() { main, side }, deal(main, side) -> Promise<bool>, act(a),
     * message(), mode(), close().
     */
    open(h) {
      host = h;
      const t = table();
      SIDES = sideSpots(t.rules); target = 'main';
      printFelt(t.id, t.rules);
      buildSpots();
      $('name').textContent = t.name + (t.room ? ` · ${t.room}` : '');
      $('rules').textContent = `${t.rules.decks} decks · Blackjack pays ${t.rules.blackjackPays[0]} to ${t.rules.blackjackPays[1]} · ` +
        (t.rules.hitSoft17 ? 'Dealer hits soft 17' : 'Dealer stands on all 17s') + (t.rules.csm ? ' · Continuous shuffler' : '');
      $('lim').textContent = `Min ${fmt(t.min)} · Max ${fmt(t.max)} · Steps of ${stepOf(t)}`;
      wrap.hidden = false; open = true;
      pend = { main: [] }; renderPending();
      frozen = false; rack = host.rack();
      restore(host.state());
      resize(); renderDiscard(); renderBank(); say(''); refresh();
      if (typeof SFX === 'object' && SFX.useSamples) SFX.useSamples(true);
      soundBtns();
      if (!raf) raf = requestAnimationFrame(frame);
    },
    /** Stand up: back to the 2D page. Chips on your spot that weren't bet go back to your stacks (nothing left the casino's rack). */
    close() {
      if (!open) return;
      open = false; wrap.hidden = true;
      if (holdEnd) holdEnd();
      pend = { main: [] }; renderPending();
      clearView(null);
      if (typeof SFX === 'object' && SFX.useSamples) SFX.useSamples(false);
      const h = host; host && h.close();
    },
    /** The page calls this after every blackjack render. */
    update() { if (open && host) kick(); },
    /** The page's celebration (win sound, big-win popup) for the hand that just settled: runs when the 3D result shows. */
    afterSettle(fn) { if (open && running) afterSettle.push(fn); else fn(); },
    isOpen: () => open,
    // For the headless checks and screenshots only: advance animations, read the drawn state.
    _test: { step: (t) => stepTweens(t), busy: () => busy(), running: () => running, rack: () => Object.assign({}, rack),
             pending: () => pendTotal(), target: () => target, setTarget: (k) => setTarget(k), view: () => view, rackTotal },
  };
  root.T3D = T3D;
})(typeof globalThis !== 'undefined' ? globalThis : this);
