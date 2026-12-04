/*
 * Slot machine art: presentation only.
 *
 * Every symbol is drawn here as inline SVG (no image files, so index.html
 * still opens from file://). Nothing in this file knows a pay, a weight or a
 * result: it draws whatever symbol id it is asked for. The math is all in
 * slots-core.js.
 *
 * SLOT_ART.install()  puts one hidden <svg> sprite (gradients + <symbol>s)
 *                     into the page; symbols are then drawn with <use>.
 * SLOT_ART.html(machineId, symbolId)  markup for one symbol.
 */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------ paint -- */
  const DEFS = `
  <linearGradient id="sa-gold" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fff6c2"/><stop offset=".35" stop-color="#f5cf4a"/>
    <stop offset=".7" stop-color="#c8901a"/><stop offset="1" stop-color="#8a5a08"/></linearGradient>
  <linearGradient id="sa-gold-h" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#fff3b0"/><stop offset=".5" stop-color="#e3ac2a"/><stop offset="1" stop-color="#9a6508"/></linearGradient>
  <linearGradient id="sa-red7" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ff7a6e"/><stop offset=".45" stop-color="#e3121b"/><stop offset="1" stop-color="#7d0008"/></linearGradient>
  <radialGradient id="sa-cherry" cx=".35" cy=".3" r=".75">
    <stop offset="0" stop-color="#ff9a9a"/><stop offset=".3" stop-color="#e31b2a"/><stop offset="1" stop-color="#6e0010"/></radialGradient>
  <linearGradient id="sa-leaf" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#9be35b"/><stop offset="1" stop-color="#2e7d1a"/></linearGradient>
  <linearGradient id="sa-bar" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#3a3a3a"/><stop offset=".5" stop-color="#111"/><stop offset="1" stop-color="#000"/></linearGradient>
  <linearGradient id="sa-chrome" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffffff"/><stop offset=".45" stop-color="#c9ced6"/><stop offset=".55" stop-color="#8d95a0"/><stop offset="1" stop-color="#e9edf2"/></linearGradient>
  <linearGradient id="sa-brass" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#ffe9a8"/><stop offset=".5" stop-color="#c79a3b"/><stop offset="1" stop-color="#6e4b12"/></linearGradient>
  <linearGradient id="sa-wood" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#a0622d"/><stop offset="1" stop-color="#4e2a0f"/></linearGradient>
  <linearGradient id="sa-sea" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#3bc4e0"/><stop offset="1" stop-color="#0b4f7a"/></linearGradient>
  <linearGradient id="sa-sail" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#fffdf2"/><stop offset="1" stop-color="#d9cfae"/></linearGradient>
  <radialGradient id="sa-glow" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#fff7c0" stop-opacity=".95"/><stop offset=".5" stop-color="#ffcc33" stop-opacity=".45"/><stop offset="1" stop-color="#ff9900" stop-opacity="0"/></radialGradient>
  <radialGradient id="sa-lantern" cx=".45" cy=".4" r=".7">
    <stop offset="0" stop-color="#ffd27a"/><stop offset=".35" stop-color="#ff4b2b"/><stop offset="1" stop-color="#8a0a0a"/></radialGradient>
  <linearGradient id="sa-koi" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#ffb347"/><stop offset=".6" stop-color="#ff5e1a"/><stop offset="1" stop-color="#c22d00"/></linearGradient>
  <linearGradient id="sa-jade" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#b8ffd8"/><stop offset=".5" stop-color="#21b36b"/><stop offset="1" stop-color="#05502c"/></linearGradient>
  <linearGradient id="sa-redlacq" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ff5a4a"/><stop offset="1" stop-color="#8f0b0b"/></linearGradient>
  <linearGradient id="sa-steel" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#f4f7fb"/><stop offset=".45" stop-color="#9aa4b2"/><stop offset=".55" stop-color="#5d6673"/><stop offset="1" stop-color="#c9d0da"/></linearGradient>
  <linearGradient id="sa-lava" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fff2a8"/><stop offset=".3" stop-color="#ffb020"/><stop offset=".7" stop-color="#ff4a0a"/><stop offset="1" stop-color="#9a1500"/></linearGradient>
  <radialGradient id="sa-ember" cx=".5" cy=".45" r=".6">
    <stop offset="0" stop-color="#ffe9a0"/><stop offset=".35" stop-color="#ff8a1a"/><stop offset=".75" stop-color="#c22a00"/><stop offset="1" stop-color="#3a0800"/></radialGradient>
  <linearGradient id="sa-basalt" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#4a4246"/><stop offset="1" stop-color="#151214"/></linearGradient>
  <linearGradient id="sa-rune" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#2a6fd6"/><stop offset="1" stop-color="#0b2257"/></linearGradient>
  <filter id="sa-shadow" x="-20%" y="-20%" width="140%" height="140%">
    <feDropShadow dx="0" dy="2" stdDeviation="1.6" flood-color="#000" flood-opacity=".55"/></filter>`;

  /* -------------------------------------------- card-rank lettering -- */
  // Video slots' low symbols: big ornate letters, each rank its own colour.
  function rank(label, c1, c2, stroke, font) {
    const size = label.length > 1 ? 50 : 62;
    return `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
      <text x="50" y="${label.length > 1 ? 68 : 72}" text-anchor="middle" font-family="${font}" font-weight="900" font-size="${size}"
        fill="url(#g)" stroke="${stroke}" stroke-width="3.5" paint-order="stroke" filter="url(#sa-shadow)" letter-spacing="-3">${label}</text>`;
  }
  // gradient ids inside <symbol> must be unique across the sprite: rank() uses
  // a placeholder id "g" that build() rewrites per symbol.

  const SERIF = 'Georgia, \'Times New Roman\', serif';
  const SANS = '\'Arial Black\', Impact, \'Segoe UI\', sans-serif';

  /* ------------------------------------------------- Gilded Sevens -- */
  const barPlate = (y, h) => `<rect x="12" y="${y}" width="76" height="${h}" rx="5" fill="url(#sa-bar)" stroke="url(#sa-gold)" stroke-width="3"/>
    <text x="50" y="${y + h * 0.76}" text-anchor="middle" font-family="${SANS}" font-weight="900" font-size="${h * 0.78}" fill="#fff" letter-spacing="1">BAR</text>`;
  const GILDED = {
    blank: '',
    cherry: `<g filter="url(#sa-shadow)">
      <path d="M50 14 C46 30 36 44 30 58" stroke="#3c6b1a" stroke-width="3.5" fill="none" stroke-linecap="round"/>
      <path d="M50 14 C56 32 64 44 70 60" stroke="#3c6b1a" stroke-width="3.5" fill="none" stroke-linecap="round"/>
      <path d="M50 15 C62 4 80 8 84 18 C72 24 58 22 50 15 Z" fill="url(#sa-leaf)" stroke="#245c12" stroke-width="1.5"/>
      <circle cx="30" cy="68" r="19" fill="url(#sa-cherry)" stroke="#5a000c" stroke-width="2"/>
      <circle cx="70" cy="70" r="19" fill="url(#sa-cherry)" stroke="#5a000c" stroke-width="2"/>
      <ellipse cx="24" cy="61" rx="5" ry="3.5" fill="#fff" opacity=".7" transform="rotate(-30 24 61)"/>
      <ellipse cx="64" cy="63" rx="5" ry="3.5" fill="#fff" opacity=".7" transform="rotate(-30 64 63)"/></g>`,
    bar1: `<g filter="url(#sa-shadow)">${barPlate(34, 32)}</g>`,
    bar2: `<g filter="url(#sa-shadow)">${barPlate(20, 27)}${barPlate(53, 27)}</g>`,
    bar3: `<g filter="url(#sa-shadow)">${barPlate(10, 23)}${barPlate(38.5, 23)}${barPlate(67, 23)}</g>`,
    seven: `<text x="50" y="86" text-anchor="middle" font-family="${SANS}" font-weight="900" font-size="92"
      fill="url(#sa-red7)" stroke="url(#sa-gold)" stroke-width="5" paint-order="stroke" filter="url(#sa-shadow)">7</text>
      <path d="M30 22 L70 22" stroke="#fff" stroke-width="2" opacity=".35"/>`,
    crown: `<g filter="url(#sa-shadow)">
      <path d="M14 66 L10 28 L30 46 L50 18 L70 46 L90 28 L86 66 Z" fill="url(#sa-gold)" stroke="#7a4a00" stroke-width="2.5" stroke-linejoin="round"/>
      <rect x="13" y="64" width="74" height="12" rx="3" fill="url(#sa-gold-h)" stroke="#7a4a00" stroke-width="2"/>
      <circle cx="10" cy="27" r="5" fill="#e3121b" stroke="#7a4a00" stroke-width="1.5"/>
      <circle cx="50" cy="16" r="6" fill="#1e6fe3" stroke="#7a4a00" stroke-width="1.5"/>
      <circle cx="90" cy="27" r="5" fill="#e3121b" stroke="#7a4a00" stroke-width="1.5"/>
      <circle cx="50" cy="50" r="6" fill="#1fbf5a" stroke="#7a4a00" stroke-width="1.5"/>
      <rect x="16" y="80" width="68" height="16" rx="8" fill="#b3000c" stroke="url(#sa-gold)" stroke-width="2"/>
      <text x="50" y="93" text-anchor="middle" font-family="${SANS}" font-weight="900" font-size="12" fill="#fff">WILD 2X</text></g>`,
  };

  /* ------------------------------------------------ Sunken Galleon -- */
  const GALLEON = {
    nine:  rank('9',  '#b9fff4', '#0aa3a0', '#04373a', SERIF),
    ten:   rank('10', '#c5dcff', '#2a62e0', '#0b1f55', SERIF),
    jack:  rank('J',  '#d9ffb8', '#3aa61f', '#123d06', SERIF),
    queen: rank('Q',  '#f1d3ff', '#9a3be0', '#33104d', SERIF),
    king:  rank('K',  '#ffd0c4', '#e0402a', '#4d0f06', SERIF),
    ace:   rank('A',  '#fff4c2', '#e6a91c', '#4d3200', SERIF),
    anchor: `<g filter="url(#sa-shadow)" stroke="#3b2606" stroke-width="2" stroke-linejoin="round">
      <circle cx="50" cy="17" r="8" fill="none" stroke="url(#sa-brass)" stroke-width="5"/>
      <rect x="45" y="24" width="10" height="56" rx="3" fill="url(#sa-brass)"/>
      <rect x="28" y="32" width="44" height="8" rx="3" fill="url(#sa-brass)"/>
      <path d="M14 58 C18 84 40 90 50 90 C60 90 82 84 86 58 L94 62 L84 48 L74 60 L80 60 C76 76 62 80 50 80 C38 80 24 76 20 60 L26 60 L16 48 L6 62 Z" fill="url(#sa-brass)"/>
      <path d="M8 40 C22 52 30 30 50 40 C70 50 78 30 92 40" fill="none" stroke="#c9a46a" stroke-width="2.5" stroke-dasharray="4 3"/></g>`,
    compass: `<g filter="url(#sa-shadow)">
      <circle cx="50" cy="50" r="42" fill="url(#sa-brass)" stroke="#3b2606" stroke-width="2"/>
      <circle cx="50" cy="50" r="34" fill="#f4ead2" stroke="#8a6526" stroke-width="2"/>
      <g stroke="#8a6526" stroke-width="1.5">${[0, 45, 90, 135].map(a => `<line x1="50" y1="18" x2="50" y2="24" transform="rotate(${a} 50 50)"/><line x1="50" y1="76" x2="50" y2="82" transform="rotate(${a} 50 50)"/>`).join('')}</g>
      <path d="M50 20 L57 50 L50 80 L43 50 Z" fill="#1d2f5a"/><path d="M50 20 L57 50 L43 50 Z" fill="#d42020"/>
      <path d="M20 50 L50 44 L80 50 L50 56 Z" fill="#6b7a99"/>
      <circle cx="50" cy="50" r="5" fill="url(#sa-gold)" stroke="#3b2606" stroke-width="1.5"/>
      <text x="50" y="16" text-anchor="middle" font-family="${SERIF}" font-weight="900" font-size="11" fill="#3b2606">N</text></g>`,
    parrot: `<g filter="url(#sa-shadow)" stroke="#1b1b1b" stroke-width="1.6" stroke-linejoin="round">
      <path d="M42 54 C30 70 30 88 36 96 L44 96 C46 84 52 74 56 66 Z" fill="#1e5ee6"/>
      <path d="M48 58 C40 74 42 90 48 96 L54 96 C54 84 58 72 60 64 Z" fill="#f5c400"/>
      <ellipse cx="54" cy="52" rx="20" ry="24" fill="#e3211b"/>
      <path d="M40 46 C34 60 40 74 54 74 C46 66 44 56 46 46 Z" fill="#20a83a"/>
      <circle cx="56" cy="30" r="17" fill="#e3211b"/>
      <path d="M68 28 C84 28 86 46 74 50 C76 42 72 38 66 38 Z" fill="#f2c94c"/>
      <path d="M66 38 C72 38 74 44 72 48 C68 46 66 42 66 38 Z" fill="#2b2b2b"/>
      <circle cx="58" cy="26" r="6" fill="#fff"/><circle cx="59.5" cy="26" r="3" fill="#111" stroke="none"/>
      <circle cx="60.5" cy="25" r="1" fill="#fff" stroke="none"/></g>`,
    captain: `<g filter="url(#sa-shadow)" stroke-linejoin="round">
      <path d="M6 52 C20 20 80 20 94 52 C80 46 66 50 50 58 C34 50 20 46 6 52 Z" fill="#161616" stroke="url(#sa-gold)" stroke-width="3"/>
      <path d="M14 50 C28 28 72 28 86 50" fill="none" stroke="url(#sa-gold)" stroke-width="2"/>
      <circle cx="50" cy="40" r="9" fill="#f2f2f2" stroke="#111" stroke-width="1"/>
      <circle cx="47" cy="39" r="2" fill="#111"/><circle cx="53" cy="39" r="2" fill="#111"/>
      <path d="M42 50 L58 44 M42 44 L58 50" stroke="#f2f2f2" stroke-width="2.5"/>
      <path d="M78 30 C92 10 96 30 88 40" fill="none" stroke="#d93030" stroke-width="5" stroke-linecap="round"/>
      <path d="M30 62 C30 80 40 92 50 92 C60 92 70 80 70 62 C62 66 38 66 30 62 Z" fill="#e8b98f" stroke="#5a3010" stroke-width="2"/>
      <path d="M32 74 C36 92 64 92 68 74 C62 84 38 84 32 74 Z" fill="#5a2d0c"/>
      <rect x="35" y="66" width="12" height="7" rx="3" fill="#111"/><line x1="30" y1="66" x2="70" y2="64" stroke="#111" stroke-width="1.5"/>
      <circle cx="58" cy="69" r="2.5" fill="#111"/></g>`,
    wild: `<g filter="url(#sa-shadow)">
      <rect x="2" y="2" width="96" height="96" rx="10" fill="url(#sa-sea)" stroke="url(#sa-gold)" stroke-width="4"/>
      <path d="M50 10 L50 62 M30 18 L30 62 M70 20 L70 62" stroke="#3b2606" stroke-width="3"/>
      <path d="M50 12 C62 20 62 34 50 42 Z M50 40 C64 46 64 58 50 62 Z" fill="url(#sa-sail)" stroke="#8a7a55" stroke-width="1"/>
      <path d="M30 20 C40 26 40 36 30 42 Z M30 42 C42 48 42 58 30 62 Z" fill="url(#sa-sail)" stroke="#8a7a55" stroke-width="1"/>
      <path d="M70 22 C80 28 80 38 70 44 Z M70 44 C80 50 80 58 70 62 Z" fill="url(#sa-sail)" stroke="#8a7a55" stroke-width="1"/>
      <path d="M50 10 L62 13 L50 16 Z" fill="#d42020"/>
      <path d="M12 60 L88 60 L80 76 L20 76 Z" fill="url(#sa-wood)" stroke="#2a1404" stroke-width="2"/>
      <path d="M16 66 L84 66" stroke="url(#sa-gold)" stroke-width="2"/>
      <path d="M2 78 C14 72 22 84 34 78 C46 72 54 84 66 78 C78 72 86 84 98 78 L98 98 L2 98 Z" fill="#0a3a5c" opacity=".85"/>
      <rect x="16" y="80" width="68" height="16" rx="4" fill="#b3000c" stroke="url(#sa-gold)" stroke-width="2"/>
      <text x="50" y="93" text-anchor="middle" font-family="${SANS}" font-weight="900" font-size="13" fill="url(#sa-gold)" letter-spacing="2">WILD</text></g>`,
    chest: `<g filter="url(#sa-shadow)">
      <circle cx="50" cy="40" r="40" fill="url(#sa-glow)"/>
      <path d="M14 40 C14 20 86 20 86 40 L86 46 L14 46 Z" fill="url(#sa-wood)" stroke="#2a1404" stroke-width="2"/>
      <g fill="url(#sa-gold)" stroke="#7a4a00" stroke-width="1.5">
        <circle cx="34" cy="40" r="7"/><circle cx="48" cy="36" r="7"/><circle cx="62" cy="39" r="7"/><circle cx="42" cy="44" r="6"/><circle cx="57" cy="45" r="6"/></g>
      <path d="M8 48 L92 48 L88 88 L12 88 Z" fill="url(#sa-wood)" stroke="#2a1404" stroke-width="2"/>
      <path d="M8 48 L92 48 L91 56 L9 56 Z M24 48 L28 88 L20 88 L16 48 Z M76 48 L84 48 L80 88 L72 88 Z" fill="url(#sa-gold)" stroke="#7a4a00" stroke-width="1.5"/>
      <rect x="42" y="56" width="16" height="16" rx="3" fill="url(#sa-gold)" stroke="#7a4a00" stroke-width="1.5"/>
      <circle cx="50" cy="63" r="2.5" fill="#2a1404"/><path d="M50 64 L50 69" stroke="#2a1404" stroke-width="2"/>
      <path d="M22 18 l3 -8 l3 8 l8 3 l-8 3 l-3 8 l-3 -8 l-8 -3 Z M74 12 l2 -5 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2 Z" fill="#fff8d0"/></g>`,
  };

  /* ---------------------------------------------- Lantern Festival -- */
  const LANTERN = {
    nine:  rank('9',  '#b8ffd8', '#16955a', '#033a1f', SERIF),
    ten:   rank('10', '#c2f1ff', '#1a8fc4', '#04324a', SERIF),
    jack:  rank('J',  '#ffe1b8', '#e07a10', '#4d2603', SERIF),
    queen: rank('Q',  '#ffd3e6', '#d4317a', '#4d0a2a', SERIF),
    king:  rank('K',  '#ffd0c0', '#c81e1e', '#4a0505', SERIF),
    ace:   rank('A',  '#fff7c7', '#e0b21a', '#4d3a00', SERIF),
    fan: `<g filter="url(#sa-shadow)">
      <path d="M50 82 L8 46 A50 50 0 0 1 92 46 Z" fill="url(#sa-redlacq)" stroke="url(#sa-gold)" stroke-width="3" stroke-linejoin="round"/>
      <g stroke="url(#sa-gold)" stroke-width="1.6">${[-40, -27, -14, 0, 14, 27, 40].map(a => `<line x1="50" y1="82" x2="50" y2="20" transform="rotate(${a} 50 82)"/>`).join('')}</g>
      <path d="M22 44 C34 30 66 30 78 44" fill="none" stroke="#fff3c4" stroke-width="2.5" opacity=".8"/>
      <circle cx="50" cy="40" r="7" fill="url(#sa-gold)" stroke="#7a4a00" stroke-width="1"/>
      <circle cx="50" cy="82" r="5" fill="url(#sa-gold)" stroke="#7a4a00" stroke-width="1.5"/>
      <path d="M50 86 C48 92 52 94 50 98" stroke="#e3211b" stroke-width="3" fill="none"/></g>`,
    lantern: `<g filter="url(#sa-shadow)">
      <circle cx="50" cy="52" r="44" fill="url(#sa-glow)" opacity=".7"/>
      <line x1="50" y1="2" x2="50" y2="14" stroke="url(#sa-gold)" stroke-width="3"/>
      <rect x="32" y="12" width="36" height="9" rx="2" fill="url(#sa-gold)" stroke="#7a4a00" stroke-width="1.5"/>
      <ellipse cx="50" cy="50" rx="34" ry="30" fill="url(#sa-lantern)" stroke="#7a0a0a" stroke-width="2"/>
      <g fill="none" stroke="#ffcf6a" stroke-width="1.6" opacity=".85"><ellipse cx="50" cy="50" rx="22" ry="30"/><ellipse cx="50" cy="50" rx="9" ry="30"/></g>
      <rect x="32" y="78" width="36" height="9" rx="2" fill="url(#sa-gold)" stroke="#7a4a00" stroke-width="1.5"/>
      <path d="M44 87 L42 99 M50 87 L50 99 M56 87 L58 99" stroke="#e3211b" stroke-width="3"/>
      <text x="50" y="58" text-anchor="middle" font-family="${SERIF}" font-weight="900" font-size="22" fill="#ffe08a" opacity=".9">福</text></g>`,
    koi: `<g filter="url(#sa-shadow)" stroke="#5a1a00" stroke-width="1.8" stroke-linejoin="round">
      <path d="M14 52 C24 30 58 26 74 40 L92 26 C88 42 88 58 92 74 L74 60 C58 76 24 72 14 52 Z" fill="url(#sa-koi)"/>
      <path d="M30 40 C40 34 52 36 56 46 C46 50 36 48 30 40 Z M44 60 C52 56 60 58 62 64 C54 66 48 64 44 60 Z" fill="#fff6ea" stroke="none"/>
      <path d="M40 34 C44 20 56 18 60 30" fill="#ff8c3a"/><path d="M40 66 C42 80 54 82 56 70" fill="#ff8c3a"/>
      <circle cx="24" cy="48" r="4" fill="#111" stroke="none"/><circle cx="23" cy="47" r="1.2" fill="#fff" stroke="none"/>
      <path d="M14 54 C8 58 6 64 4 66 M16 56 C12 62 12 66 10 70" stroke="#5a1a00" stroke-width="1.5" fill="none"/>
      <g fill="none" stroke="#ffd2a0" stroke-width="1" opacity=".8"><path d="M40 52 a4 4 0 0 1 8 0 M50 50 a4 4 0 0 1 8 0 M60 50 a4 4 0 0 1 8 0"/></g></g>`,
    dragon: `<g filter="url(#sa-shadow)" stroke="#063d1f" stroke-width="2" stroke-linejoin="round">
      <circle cx="50" cy="50" r="46" fill="url(#sa-redlacq)" stroke="url(#sa-gold)" stroke-width="4"/>
      <path d="M22 66 C18 44 34 24 56 24 C72 24 84 34 84 46 L72 50 L80 58 L66 58 C64 66 58 72 50 74 L48 84 L40 74 C32 74 26 72 22 66 Z" fill="url(#sa-jade)"/>
      <path d="M42 28 L32 8 L48 24 Z M56 24 L60 6 L64 26 Z" fill="url(#sa-gold)" stroke="#7a4a00" stroke-width="1.5"/>
      <path d="M72 50 L84 46 M66 58 L80 58" stroke="#063d1f"/>
      <path d="M50 74 C40 88 26 90 14 84 M66 58 C80 72 90 80 94 92" fill="none" stroke="url(#sa-gold)" stroke-width="2.5" stroke-linecap="round"/>
      <ellipse cx="58" cy="38" rx="7" ry="5" fill="#fff8b0"/><circle cx="59" cy="38" r="2.6" fill="#111" stroke="none"/>
      <g fill="none" stroke="#0a6b38" stroke-width="1.4"><path d="M30 56 a5 5 0 0 1 10 0 M36 46 a5 5 0 0 1 10 0 M40 62 a5 5 0 0 1 10 0"/></g>
      <path d="M76 44 C80 42 84 44 86 42" stroke="#fff" stroke-width="2" fill="none"/></g>`,
    wild: `<g filter="url(#sa-shadow)">
      <circle cx="50" cy="50" r="46" fill="url(#sa-gold-h)" stroke="#7a4a00" stroke-width="3"/>
      <circle cx="50" cy="50" r="38" fill="none" stroke="#fff3b0" stroke-width="2" opacity=".8"/>
      <rect x="40" y="18" width="20" height="20" rx="2" fill="#7a1010" stroke="#7a4a00" stroke-width="2"/>
      <g font-family="${SERIF}" font-weight="900" font-size="12" fill="#7a3a00" text-anchor="middle"><text x="22" y="54">財</text><text x="78" y="54">寶</text></g>
      <rect x="10" y="56" width="80" height="22" rx="6" fill="#b3000c" stroke="#fff3b0" stroke-width="2"/>
      <text x="50" y="74" text-anchor="middle" font-family="${SANS}" font-weight="900" font-size="17" fill="url(#sa-gold)" letter-spacing="2">WILD</text></g>`,
    firework: `<g filter="url(#sa-shadow)">
      <circle cx="50" cy="44" r="40" fill="url(#sa-glow)" opacity=".8"/>
      <g stroke-linecap="round" stroke-width="3.5">${Array.from({ length: 16 }, (_, i) => {
        const a = i * 22.5, col = ['#ff3b3b', '#ffd23b', '#3bd2ff', '#ff6bd6'][i % 4];
        return `<line x1="50" y1="30" x2="50" y2="${i % 2 ? 12 : 6}" stroke="${col}" transform="rotate(${a} 50 44)"/>`;
      }).join('')}</g>
      <circle cx="50" cy="44" r="7" fill="#fff8d0"/>
      <rect x="14" y="74" width="72" height="20" rx="6" fill="#4a0f7a" stroke="url(#sa-gold)" stroke-width="2"/>
      <text x="50" y="89" text-anchor="middle" font-family="${SANS}" font-weight="900" font-size="13" fill="#ffe680" letter-spacing="1">BONUS</text></g>`,
  };

  // Obsidian Forge: fire-forged steel on basalt. Ranks are glowing-metal letters.
  const FORGE = {
    nine:  rank('9',  '#ffe3c2', '#c2561a', '#3a1204', SANS),
    ten:   rank('10', '#d6e6ff', '#4a6fa8', '#0e1e3a', SANS),
    jack:  rank('J',  '#e6ffd0', '#4c9a2a', '#133006', SANS),
    queen: rank('Q',  '#f6d8ff', '#8e3bc4', '#2b0c40', SANS),
    king:  rank('K',  '#ffd6cc', '#d0301c', '#420a04', SANS),
    ace:   rank('A',  '#fff4bf', '#e0a21a', '#3f2a00', SANS),
    axe: `<g filter="url(#sa-shadow)" stroke-linejoin="round">
      <rect x="46" y="10" width="8" height="82" rx="3" fill="url(#sa-wood)" stroke="#2a1606" stroke-width="2"/>
      <path d="M50 16 C30 14 14 26 12 46 C24 42 38 44 50 52 Z" fill="url(#sa-steel)" stroke="#2b3038" stroke-width="2.5"/>
      <path d="M50 16 C70 14 86 26 88 46 C76 42 62 44 50 52 Z" fill="url(#sa-steel)" stroke="#2b3038" stroke-width="2.5"/>
      <path d="M16 42 C26 36 38 38 48 46 M84 42 C74 36 62 38 52 46" fill="none" stroke="#ff7a1a" stroke-width="2.5" opacity=".9"/>
      <rect x="43" y="50" width="14" height="8" rx="2" fill="url(#sa-gold)" stroke="#5a3a00" stroke-width="1.5"/>
      <rect x="44" y="76" width="12" height="6" rx="2" fill="url(#sa-gold)" stroke="#5a3a00" stroke-width="1.5"/></g>`,
    helm: `<g filter="url(#sa-shadow)" stroke-linejoin="round">
      <path d="M26 40 C18 30 12 16 16 6 C22 16 30 24 36 30 Z" fill="#f2e6c8" stroke="#5a4a2a" stroke-width="2"/>
      <path d="M74 40 C82 30 88 16 84 6 C78 16 70 24 64 30 Z" fill="#f2e6c8" stroke="#5a4a2a" stroke-width="2"/>
      <path d="M22 62 C22 36 34 24 50 24 C66 24 78 36 78 62 L78 82 L62 86 L60 64 L40 64 L38 86 L22 82 Z" fill="url(#sa-steel)" stroke="#2b3038" stroke-width="2.5"/>
      <rect x="46" y="44" width="8" height="34" rx="2" fill="#6d7684" stroke="#2b3038" stroke-width="1.5"/>
      <path d="M30 52 L46 52 M54 52 L70 52" stroke="#111" stroke-width="5" stroke-linecap="round"/>
      <path d="M30 52 L46 52 M54 52 L70 52" stroke="#ff8a1a" stroke-width="1.6" stroke-linecap="round" opacity=".9"/>
      <path d="M24 40 C34 32 66 32 76 40" fill="none" stroke="url(#sa-gold)" stroke-width="3"/></g>`,
    shield: `<g filter="url(#sa-shadow)" stroke-linejoin="round">
      <path d="M50 6 L86 18 C86 52 74 78 50 94 C26 78 14 52 14 18 Z" fill="url(#sa-gold-h)" stroke="#5a3a00" stroke-width="2.5"/>
      <path d="M50 14 L78 23 C78 51 68 72 50 85 C32 72 22 51 22 23 Z" fill="url(#sa-rune)" stroke="#0b1a3a" stroke-width="1.5"/>
      <g fill="none" stroke="#7fe0ff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M50 26 L50 74 M50 34 L38 46 M50 34 L62 46 M50 54 L40 64 M50 54 L60 64"/></g>
      <g fill="none" stroke="#e8fbff" stroke-width="1.2" stroke-linecap="round" opacity=".8">
        <path d="M50 26 L50 74 M50 34 L38 46 M50 34 L62 46"/></g></g>`,
    golem: `<g filter="url(#sa-shadow)" stroke-linejoin="round">
      <circle cx="50" cy="50" r="47" fill="url(#sa-ember)"/>
      <path d="M24 34 L36 14 L64 14 L76 34 L80 62 L66 84 L34 84 L20 62 Z" fill="url(#sa-basalt)" stroke="#ffb020" stroke-width="3"/>
      <path d="M36 14 L44 34 L36 50 L24 34 M64 14 L56 34 L64 50 L76 34 M36 50 L50 58 L64 50 M44 34 L56 34 M34 84 L40 66 L50 58 L60 66 L66 84 M20 62 L36 50 M80 62 L64 50"
        fill="none" stroke="url(#sa-lava)" stroke-width="4" stroke-linecap="round"/>
      <path d="M33 40 L45 44 L43 48 L32 45 Z M67 40 L55 44 L57 48 L68 45 Z" fill="#fff2a8" stroke="#ff7a1a" stroke-width="1.5"/>
      <path d="M40 70 C46 74 54 74 60 70" fill="none" stroke="#ffd23b" stroke-width="3" stroke-linecap="round"/></g>`,
    hammer: `<g filter="url(#sa-shadow)" stroke-linejoin="round">
      <circle cx="50" cy="44" r="40" fill="url(#sa-ember)" opacity=".7"/>
      <rect x="46" y="34" width="8" height="40" rx="3" fill="url(#sa-wood)" stroke="#2a1606" stroke-width="2" transform="rotate(-28 50 50)"/>
      <g transform="rotate(-28 50 50)">
        <rect x="24" y="16" width="52" height="22" rx="4" fill="url(#sa-steel)" stroke="#2b3038" stroke-width="2.5"/>
        <rect x="20" y="14" width="10" height="26" rx="3" fill="#6d7684" stroke="#2b3038" stroke-width="2"/>
        <rect x="70" y="14" width="10" height="26" rx="3" fill="#6d7684" stroke="#2b3038" stroke-width="2"/>
        <path d="M34 27 L66 27" stroke="#ff8a1a" stroke-width="3" stroke-linecap="round"/></g>
      <rect x="10" y="66" width="80" height="24" rx="7" fill="#8a1200" stroke="url(#sa-gold)" stroke-width="2.5"/>
      <text x="50" y="85" text-anchor="middle" font-family="${SANS}" font-weight="900" font-size="18" fill="url(#sa-lava)" stroke="#2a0600" stroke-width="1" letter-spacing="2">WILD</text></g>`,
    volcano: `<g filter="url(#sa-shadow)" stroke-linejoin="round">
      <circle cx="50" cy="30" r="26" fill="url(#sa-glow)"/>
      <path d="M44 30 C40 18 46 8 50 4 C52 14 60 16 56 30 Z" fill="url(#sa-lava)"/>
      <path d="M8 80 L36 34 L44 40 L50 32 L56 40 L64 34 L92 80 Z" fill="url(#sa-basalt)" stroke="#0a0808" stroke-width="2.5"/>
      <path d="M44 40 L42 54 L48 64 L44 80 M56 40 L60 52 L54 62 L58 80" fill="none" stroke="url(#sa-lava)" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M36 34 L44 40 L50 32 L56 40 L64 34" fill="none" stroke="#ffb020" stroke-width="3"/>
      <rect x="12" y="76" width="76" height="20" rx="6" fill="#3a0800" stroke="url(#sa-gold)" stroke-width="2"/>
      <text x="50" y="91" text-anchor="middle" font-family="${SANS}" font-weight="900" font-size="12" fill="#ffd23b" letter-spacing="1">FREE SPINS</text></g>`,
  };

  // Midnight Diner: a neon-lit roadside diner after hours. Ranks are neon tubing.
  const neon = (label, col, glow) => `<text x="50" y="${label.length > 1 ? 68 : 72}" text-anchor="middle" font-family="${SANS}" font-weight="900" font-size="${label.length > 1 ? 50 : 60}"
      fill="none" stroke="${glow}" stroke-width="9" opacity=".35">${label}</text>
    <text x="50" y="${label.length > 1 ? 68 : 72}" text-anchor="middle" font-family="${SANS}" font-weight="900" font-size="${label.length > 1 ? 50 : 60}"
      fill="#fff" stroke="${col}" stroke-width="4" paint-order="stroke">${label}</text>`;
  const DINER = {
    jack:  neon('J', '#29d3ff', '#29d3ff'),
    queen: neon('Q', '#ff4fd8', '#ff4fd8'),
    king:  neon('K', '#7dff5a', '#7dff5a'),
    ace:   neon('A', '#ffd23b', '#ffb000'),
    fries: `<g filter="url(#sa-shadow)" stroke-linejoin="round">
      ${[22, 31, 40, 49, 58, 67, 76].map((x, i) => `<rect x="${x - 4}" y="${12 + (i % 3) * 6}" width="8" height="46" rx="2" fill="#ffd23b" stroke="#a86a00" stroke-width="1.5" transform="rotate(${(i - 3) * 4} ${x} 60)"/>`).join('')}
      <path d="M18 44 L82 44 L74 94 L26 94 Z" fill="url(#sa-redlacq)" stroke="#5a0000" stroke-width="2.5"/>
      <path d="M30 60 C40 52 60 52 70 60" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>
      <circle cx="50" cy="74" r="8" fill="#fff" stroke="#5a0000" stroke-width="1.5"/></g>`,
    shake: `<g filter="url(#sa-shadow)" stroke-linejoin="round">
      <rect x="54" y="2" width="6" height="40" rx="2" fill="#ff4fd8" stroke="#7a0a5e" stroke-width="1.5" transform="rotate(14 57 22)"/>
      <circle cx="40" cy="14" r="7" fill="url(#sa-cherry)" stroke="#5a0010" stroke-width="1.5"/>
      <path d="M22 34 C20 22 34 16 42 22 C48 14 66 16 70 26 C80 28 80 38 74 40 L26 40 C20 40 18 36 22 34 Z" fill="#fffaf2" stroke="#b8a890" stroke-width="2"/>
      <path d="M26 40 L74 40 L66 86 L34 86 Z" fill="#ff9ad5" stroke="#8a2a62" stroke-width="2.5"/>
      <path d="M32 50 L68 50" stroke="#fff" stroke-width="3" opacity=".7"/>
      <path d="M34 86 L66 86 L62 96 L38 96 Z" fill="url(#sa-chrome)" stroke="#4a4f57" stroke-width="2"/></g>`,
    burger: `<g filter="url(#sa-shadow)" stroke-linejoin="round">
      <path d="M14 44 C14 18 86 18 86 44 Z" fill="#e2a043" stroke="#6e3c08" stroke-width="2.5"/>
      ${[[30, 30], [44, 26], [58, 28], [70, 34], [38, 38], [56, 38]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="2.6" ry="1.6" fill="#fff6d8"/>`).join('')}
      <path d="M10 48 C20 42 26 54 36 46 C46 54 54 42 64 48 C74 54 80 42 90 48 L88 54 L12 54 Z" fill="#4fc23a" stroke="#1e5a12" stroke-width="2"/>
      <path d="M14 52 L86 52 L92 60 L72 58 L60 66 L54 58 L14 60 Z" fill="#ffc21a" stroke="#a86a00" stroke-width="2"/>
      <rect x="12" y="58" width="76" height="14" rx="7" fill="#6e3414" stroke="#2e1204" stroke-width="2.5"/>
      <path d="M14 74 L86 74 C86 90 14 90 14 74 Z" fill="#d48f3a" stroke="#6e3c08" stroke-width="2.5"/></g>`,
    jukebox: `<g filter="url(#sa-shadow)" stroke-linejoin="round">
      <path d="M16 94 L16 40 C16 6 84 6 84 40 L84 94 Z" fill="url(#sa-wood)" stroke="#2a1606" stroke-width="2.5"/>
      <path d="M24 90 L24 42 C24 16 76 16 76 42 L76 90 Z" fill="none" stroke="#ff4fd8" stroke-width="4"/>
      <path d="M30 88 L30 44 C30 24 70 24 70 44 L70 88" fill="none" stroke="#ffd23b" stroke-width="3"/>
      <path d="M36 86 L36 46 C36 32 64 32 64 46 L64 86" fill="none" stroke="#29d3ff" stroke-width="3"/>
      <rect x="40" y="48" width="20" height="14" rx="2" fill="#fff6d0" stroke="#5a3a00" stroke-width="1.5"/>
      <g stroke="url(#sa-chrome)" stroke-width="2.5">${[68, 74, 80].map(y => `<line x1="40" y1="${y}" x2="60" y2="${y}"/>`).join('')}</g></g>`,
    wild: `<g filter="url(#sa-shadow)" stroke-linejoin="round">
      <rect x="8" y="16" width="84" height="48" rx="12" fill="#14051f" stroke="url(#sa-chrome)" stroke-width="3"/>
      <text x="50" y="52" text-anchor="middle" font-family="${SANS}" font-weight="900" font-size="28" fill="none" stroke="#ff2f7a" stroke-width="8" opacity=".35" letter-spacing="2">OPEN</text>
      <text x="50" y="52" text-anchor="middle" font-family="${SANS}" font-weight="900" font-size="28" fill="#fff" stroke="#ff2f7a" stroke-width="3" paint-order="stroke" letter-spacing="2">OPEN</text>
      <line x1="30" y1="6" x2="30" y2="16" stroke="#8d95a0" stroke-width="2"/><line x1="70" y1="6" x2="70" y2="16" stroke="#8d95a0" stroke-width="2"/>
      <rect x="10" y="70" width="80" height="24" rx="7" fill="#0b3a5c" stroke="#29d3ff" stroke-width="2.5"/>
      <text x="50" y="89" text-anchor="middle" font-family="${SANS}" font-weight="900" font-size="18" fill="#bff3ff" stroke="#03243a" stroke-width="1" letter-spacing="2">WILD</text></g>`,
    cup: `<g filter="url(#sa-shadow)" stroke-linejoin="round">
      <path d="M38 22 C32 14 44 10 38 2 M52 22 C46 14 58 10 52 2 M66 22 C60 14 72 10 66 2" fill="none" stroke="#f4efe2" stroke-width="3" stroke-linecap="round" opacity=".8"/>
      <path d="M72 36 C88 36 88 60 70 60" fill="none" stroke="#f4efe2" stroke-width="6"/>
      <path d="M24 28 L76 28 L72 66 C70 72 30 72 28 66 Z" fill="#f4efe2" stroke="#6e6a60" stroke-width="2.5"/>
      <ellipse cx="50" cy="30" rx="25" ry="5" fill="#4a2208"/>
      <rect x="26" y="40" width="48" height="8" fill="#e0463a"/>
      <rect x="12" y="76" width="76" height="20" rx="6" fill="#4a0f2e" stroke="#ff4fd8" stroke-width="2"/>
      <text x="50" y="91" text-anchor="middle" font-family="${SANS}" font-weight="900" font-size="12" fill="#ffd6f2" letter-spacing="1">FREE SPINS</text></g>`,
  };

  // Starfall Observatory: brass instruments under a night sky. Ranks are silver starlight.
  const STARFALL = {
    ten:   rank('10', '#eef4ff', '#7d8fb8', '#141c36', SERIF),
    jack:  rank('J',  '#e6f6ff', '#5aa0d8', '#0b2240', SERIF),
    queen: rank('Q',  '#f2e8ff', '#9a7ad8', '#22143e', SERIF),
    king:  rank('K',  '#fff0e0', '#d89a5a', '#3a2008', SERIF),
    ace:   rank('A',  '#fffbe0', '#e0c04a', '#3a2e00', SERIF),
    moon: `<g filter="url(#sa-shadow)">
      <circle cx="50" cy="50" r="44" fill="url(#sa-glow)" opacity=".5"/>
      <path d="M62 10 C36 14 22 34 24 56 C26 78 46 92 70 88 C50 82 38 66 38 48 C38 30 48 16 62 10 Z" fill="url(#sa-gold)" stroke="#7a5210" stroke-width="2.5"/>
      <circle cx="40" cy="60" r="3" fill="#c8901a" opacity=".6"/><circle cx="36" cy="44" r="2" fill="#c8901a" opacity=".6"/>
      <path d="M78 26 L80 32 L86 34 L80 36 L78 42 L76 36 L70 34 L76 32 Z" fill="#fff"/></g>`,
    planet: `<g filter="url(#sa-shadow)">
      <ellipse cx="50" cy="52" rx="46" ry="12" fill="none" stroke="#e8c88a" stroke-width="5" transform="rotate(-18 50 52)"/>
      <circle cx="50" cy="50" r="27" fill="url(#sa-koi)" stroke="#6e2a00" stroke-width="2.5"/>
      <path d="M26 42 C38 46 62 40 74 44 M24 56 C40 60 60 54 76 58" fill="none" stroke="#ffd7a0" stroke-width="3" opacity=".7"/>
      <path d="M8 62 C30 58 70 42 92 38" fill="none" stroke="#fff0c8" stroke-width="5" transform="rotate(-2 50 52)"/></g>`,
    astrolabe: `<g filter="url(#sa-shadow)" stroke-linejoin="round">
      <circle cx="50" cy="54" r="38" fill="url(#sa-brass)" stroke="#4a3006" stroke-width="3"/>
      <circle cx="50" cy="54" r="28" fill="#0b2257" stroke="#e8c88a" stroke-width="2"/>
      <g stroke="#e8c88a" stroke-width="1.5">${Array.from({ length: 12 }, (_, i) => `<line x1="50" y1="26" x2="50" y2="31" transform="rotate(${i * 30} 50 54)"/>`).join('')}</g>
      <ellipse cx="50" cy="54" rx="22" ry="12" fill="none" stroke="#7fe0ff" stroke-width="2"/>
      <path d="M50 30 L50 78 M26 54 L74 54" stroke="#e8c88a" stroke-width="1.5" opacity=".7"/>
      <path d="M50 54 L66 40" stroke="url(#sa-gold)" stroke-width="4" stroke-linecap="round"/>
      <circle cx="50" cy="54" r="4" fill="url(#sa-gold)"/>
      <circle cx="50" cy="12" r="7" fill="none" stroke="url(#sa-brass)" stroke-width="4"/></g>`,
    telescope: `<g filter="url(#sa-shadow)" stroke-linejoin="round">
      <path d="M44 56 L26 94 M50 56 L50 94 M56 56 L74 94" stroke="url(#sa-wood)" stroke-width="5" stroke-linecap="round"/>
      <g transform="rotate(-30 50 50)">
        <rect x="8" y="40" width="60" height="16" rx="3" fill="url(#sa-brass)" stroke="#4a3006" stroke-width="2.5"/>
        <rect x="64" y="36" width="26" height="24" rx="3" fill="url(#sa-brass)" stroke="#4a3006" stroke-width="2.5"/>
        <rect x="2" y="43" width="10" height="10" rx="2" fill="#6e4b12" stroke="#2a1a06" stroke-width="2"/>
        <rect x="30" y="38" width="6" height="20" fill="#c79a3b" stroke="#4a3006" stroke-width="1.5"/>
        <ellipse cx="90" cy="48" rx="3" ry="11" fill="#9fe0ff" stroke="#4a3006" stroke-width="1.5"/></g>
      <path d="M86 6 L88 12 L94 14 L88 16 L86 22 L84 16 L78 14 L84 12 Z" fill="#fff"/></g>`,
    comet: `<g filter="url(#sa-shadow)" stroke-linejoin="round">
      <path d="M72 26 C52 30 26 46 6 70 C30 56 50 50 70 46 Z" fill="#7fe0ff" opacity=".35"/>
      <path d="M72 28 C56 34 36 46 18 62 C38 52 54 46 70 42 Z" fill="#bff3ff" opacity=".6"/>
      <circle cx="72" cy="34" r="14" fill="url(#sa-glow)"/>
      <circle cx="72" cy="34" r="7" fill="#fff"/>
      <rect x="10" y="66" width="80" height="24" rx="7" fill="#0b2257" stroke="url(#sa-gold)" stroke-width="2.5"/>
      <text x="50" y="85" text-anchor="middle" font-family="${SANS}" font-weight="900" font-size="18" fill="#bff3ff" stroke="#03122e" stroke-width="1" letter-spacing="2">WILD</text></g>`,
    starmap: `<g filter="url(#sa-shadow)" stroke-linejoin="round">
      <circle cx="50" cy="40" r="34" fill="#f2e6c8" stroke="#7a5a2a" stroke-width="2.5"/>
      <circle cx="50" cy="40" r="28" fill="#0b2257" stroke="#c79a3b" stroke-width="1.5"/>
      <path d="M30 50 L40 30 L54 36 L64 22 M54 36 L62 52 L44 58" fill="none" stroke="#bff3ff" stroke-width="1.5" opacity=".8"/>
      ${[[30, 50], [40, 30], [54, 36], [64, 22], [62, 52], [44, 58]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="#fff"/>`).join('')}
      <rect x="12" y="76" width="76" height="20" rx="6" fill="#0b2257" stroke="url(#sa-gold)" stroke-width="2"/>
      <text x="50" y="91" text-anchor="middle" font-family="${SANS}" font-weight="900" font-size="12" fill="#ffd23b" letter-spacing="1">FREE SPINS</text></g>`,
  };

  const ART = { gilded: GILDED, galleon: GALLEON, lantern: LANTERN, forge: FORGE, diner: DINER, starfall: STARFALL };

  /* ------------------------------------------------- cabinet scenes -- */
  // One themed illustration per machine, drawn behind the marquee title and
  // on its lobby tile (viewBox 400 x 140). Decoration only: flat shapes and
  // gradients, no filters, so a cabinet costs nothing per frame.
  // A small seeded scatter so the starfields are the same on every load.
  function dots(n, seed, x0, y0, w, h, rMax, fill) {
    let s = seed, out = '';
    const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let i = 0; i < n; i++) out += `<circle cx="${(x0 + rnd() * w).toFixed(1)}" cy="${(y0 + rnd() * h).toFixed(1)}" r="${(0.4 + rnd() * rMax).toFixed(2)}" fill="${fill}" opacity="${(0.35 + rnd() * 0.65).toFixed(2)}"/>`;
    return out;
  }
  const spark = (x, y, r, fill) => `<path d="M${x} ${y - r} L${x + r * 0.22} ${y - r * 0.22} L${x + r} ${y} L${x + r * 0.22} ${y + r * 0.22} L${x} ${y + r} L${x - r * 0.22} ${y + r * 0.22} L${x - r} ${y} L${x - r * 0.22} ${y - r * 0.22} Z" fill="${fill}"/>`;
  const rays = (cx, cy, n, len, a, b) => Array.from({ length: n }, (_, i) => {
    const t0 = Math.PI * i / n, t1 = Math.PI * (i + 1) / n;
    const p = (t) => `${(cx - Math.cos(t) * len).toFixed(1)} ${(cy - Math.sin(t) * len).toFixed(1)}`;
    return `<path d="M${cx} ${cy} L${p(t0)} L${p(t1)} Z" fill="${i % 2 ? a : b}"/>`;
  }).join('');
  const lantern = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><line x1="0" y1="-14" x2="0" y2="-8" stroke="#3a1a00" stroke-width="1.5"/>
    <rect x="-6" y="-9" width="12" height="3" rx="1" fill="#e0b43a"/><ellipse cx="0" cy="3" rx="11" ry="12" fill="url(#sa-lantern)"/>
    <path d="M-5 -7 Q-9 3 -5 13 M5 -7 Q9 3 5 13" stroke="#7a0a0a" stroke-width="1" fill="none" opacity=".6"/>
    <rect x="-6" y="13" width="12" height="3" rx="1" fill="#e0b43a"/><line x1="0" y1="16" x2="0" y2="24" stroke="#ffcf4a" stroke-width="1.5"/></g>`;
  const burst = (x, y, r, c) => Array.from({ length: 12 }, (_, i) => {
    const t = Math.PI * 2 * i / 12, c1 = Math.cos(t), s1 = Math.sin(t);
    return `<line x1="${(x + c1 * r * 0.3).toFixed(1)}" y1="${(y + s1 * r * 0.3).toFixed(1)}" x2="${(x + c1 * r).toFixed(1)}" y2="${(y + s1 * r).toFixed(1)}" stroke="${c}" stroke-width="2" stroke-linecap="round"/>`;
  }).join('') + `<circle cx="${x}" cy="${y}" r="${r * 0.18}" fill="#fff6c2"/>`;

  const SCENE_DEFS = `
  <linearGradient id="sc-night" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#020a1a"/><stop offset="1" stop-color="#0d3a5c"/></linearGradient>
  <linearGradient id="sc-wave1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b6f9a"/><stop offset="1" stop-color="#052a45"/></linearGradient>
  <linearGradient id="sc-wave2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0f4f78"/><stop offset="1" stop-color="#021628"/></linearGradient>
  <radialGradient id="sc-moon" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fffbe6" stop-opacity=".55"/><stop offset="1" stop-color="#fffbe6" stop-opacity="0"/></radialGradient>
  <linearGradient id="sc-dusk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#16021e"/><stop offset=".7" stop-color="#4b0d5c"/><stop offset="1" stop-color="#8a1a3a"/></linearGradient>
  <linearGradient id="sc-lavasky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c0403"/><stop offset=".6" stop-color="#3a0d04"/><stop offset="1" stop-color="#b8360a"/></linearGradient>
  <linearGradient id="sc-lavariver" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff4a0a"/><stop offset=".5" stop-color="#ffd26a"/><stop offset="1" stop-color="#ff4a0a"/></linearGradient>
  <linearGradient id="sc-neonsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#07030f"/><stop offset="1" stop-color="#3a0b4e"/></linearGradient>
  <linearGradient id="sc-deep" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#01030c"/><stop offset=".7" stop-color="#0b1a3e"/><stop offset="1" stop-color="#1d3a7a"/></linearGradient>
  <linearGradient id="sc-band" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7fe0ff" stop-opacity="0"/><stop offset=".5" stop-color="#b9c8ff" stop-opacity=".22"/><stop offset="1" stop-color="#7fe0ff" stop-opacity="0"/></linearGradient>
  <linearGradient id="sc-tail" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7fe0ff" stop-opacity="0"/><stop offset="1" stop-color="#e8fbff"/></linearGradient>`;

  const SCENES = {
    gilded: `<rect width="400" height="140" fill="#3a0207"/>${rays(200, 150, 18, 260, '#8b0a14', '#5a050c')}
      <ellipse cx="200" cy="150" rx="120" ry="70" fill="url(#sa-glow)" opacity=".55"/>
      ${spark(40, 28, 9, '#ffd864')}${spark(360, 34, 11, '#ffd864')}${spark(80, 96, 6, '#fff3b0')}${spark(318, 100, 7, '#fff3b0')}${spark(140, 18, 5, '#fff3b0')}${spark(262, 16, 5, '#fff3b0')}
      ${[0, 1, 2, 3].map(i => `<rect x="${14 + i * 4}" y="${120 - i * 11}" width="34" height="10" rx="2" fill="url(#sa-gold)" stroke="#8a5a08"/>`).join('')}
      ${[0, 1, 2, 3].map(i => `<rect x="${352 - i * 4}" y="${120 - i * 11}" width="34" height="10" rx="2" fill="url(#sa-gold)" stroke="#8a5a08"/>`).join('')}`,
    galleon: `<rect width="400" height="140" fill="url(#sc-night)"/>${dots(60, 7, 0, 0, 400, 80, 1.1, '#fff')}
      <circle cx="330" cy="34" r="40" fill="url(#sc-moon)"/><circle cx="330" cy="34" r="15" fill="#fffbe6"/><circle cx="325" cy="30" r="3" fill="#e8e2c8"/><circle cx="336" cy="39" r="2" fill="#e8e2c8"/>
      <g fill="#03101c"><path d="M52 92 L120 92 L112 104 L62 104 Z"/><rect x="84" y="46" width="2.5" height="46"/><rect x="66" y="56" width="2" height="36"/><rect x="102" y="58" width="2" height="34"/>
      <path d="M70 50 Q85 60 70 74 Z M88 48 Q106 62 88 80 Z M104 60 Q116 68 104 82 Z" opacity=".9"/></g>
      <path d="M0 98 Q25 90 50 98 T100 98 T150 98 T200 98 T250 98 T300 98 T350 98 T400 98 V140 H0 Z" fill="url(#sc-wave1)"/>
      <path d="M0 112 Q30 104 60 112 T120 112 T180 112 T240 112 T300 112 T360 112 T420 112 V140 H0 Z" fill="url(#sc-wave2)"/>
      <path d="M300 96 Q330 92 360 96 M240 108 Q262 104 284 108 M30 116 Q52 112 74 116" stroke="#fffbe6" stroke-width="1.5" opacity=".45" fill="none"/>`,
    lantern: `<rect width="400" height="140" fill="url(#sc-dusk)"/>${dots(30, 11, 0, 0, 400, 70, 0.9, '#ffe7c2')}
      ${burst(22, 100, 15, '#ff5edb')}${burst(380, 102, 14, '#ffd23b')}${burst(214, 16, 12, '#3bd2ff')}
      ${[[30, 26], [80, 36], [132, 30], [268, 32], [318, 22], [366, 34]].map(([x, y]) => `<line x1="${x}" y1="0" x2="${x}" y2="${y - 12}" stroke="#2a0510" stroke-width="1.2"/>` + lantern(x, y, 0.9)).join('')}
      <g fill="#16020c"><path d="M120 140 V118 H280 V140 Z"/><path d="M100 120 Q200 96 300 120 Z"/><path d="M150 104 Q200 88 250 104 Z"/><rect x="160" y="102" width="80" height="8"/></g>
      <path d="M100 120 Q200 96 300 120" stroke="#e0b43a" stroke-width="2" fill="none"/>`,
    forge: `<rect width="400" height="140" fill="url(#sc-lavasky)"/>
      <path d="M0 140 L0 92 L46 62 L80 84 L130 40 L172 78 L200 66 L238 88 L282 36 L330 80 L370 58 L400 76 V140 Z" fill="#150605"/>
      <path d="M0 124 Q60 112 120 122 T240 120 T400 118 V132 Q300 128 200 134 T0 136 Z" fill="url(#sc-lavariver)" opacity=".9"/>
      <g fill="#0a0303" transform="translate(150 2)"><path d="M166 100 H238 Q232 108 222 110 H214 L218 124 H186 L190 110 H178 Q170 106 166 100 Z"/><rect x="180" y="124" width="44" height="6"/></g>
      ${dots(40, 23, 60, 10, 280, 100, 1.3, '#ffb020')}`,
    diner: `<rect width="400" height="140" fill="url(#sc-neonsky)"/>${dots(25, 31, 0, 0, 400, 60, 0.8, '#ffe6fb')}
      <path d="M352 20 A14 14 0 1 0 366 38 A11 11 0 1 1 352 20 Z" fill="#ffe6fb"/>
      ${[0, 1, 2].map(i => `<path d="M0 ${28 + i * 3.5} H400" stroke="${['#ff4fd8', '#29d3ff', '#ffd23b'][i]}" stroke-width="1.6" opacity=".8"/>`).join('')}
      <g transform="translate(0 10)"><g>${Array.from({ length: 4 }, (_, r) => {
        const y0 = 92 + r * 12, y1 = y0 + 12, w0 = 40 + r * 18, w1 = w0 + 18;
        return Array.from({ length: 20 }, (_, c) => {
          const x = c - 10;
          const [a, b, cc, d] = [200 + x * w0, 200 + (x + 1) * w0, 200 + (x + 1) * w1, 200 + x * w1];
          return (c + r) % 2 ? '' : `<path d="M${a.toFixed(1)} ${y0} L${b.toFixed(1)} ${y0} L${cc.toFixed(1)} ${y1} L${d.toFixed(1)} ${y1} Z" fill="#e9edf2" opacity=".85"/>`;
        }).join('');
      }).join('')}</g>
      <rect x="0" y="90" width="400" height="2" fill="#ff4fd8"/>
      <g fill="#0a0314">${[70, 130, 270, 330].map(x => `<rect x="${x - 2}" y="98" width="4" height="30"/><ellipse cx="${x}" cy="96" rx="13" ry="4"/><ellipse cx="${x}" cy="128" rx="9" ry="2.5"/>`).join('')}</g>
      ${[70, 130, 270, 330].map(x => `<ellipse cx="${x}" cy="95" rx="13" ry="3" fill="none" stroke="#ff4fd8" stroke-width="1.2"/>`).join('')}</g>`,
    starfall: `<rect width="400" height="140" fill="url(#sc-deep)"/><path d="M0 120 L400 0 V40 L0 140 Z" fill="url(#sc-band)"/>
      ${dots(110, 47, 0, 0, 400, 120, 1.2, '#fff')}
      <path d="M60 28 L150 54" stroke="url(#sc-tail)" stroke-width="3" stroke-linecap="round"/><circle cx="150" cy="54" r="3.5" fill="#fff"/>
      <path d="M250 12 L300 26" stroke="url(#sc-tail)" stroke-width="2" stroke-linecap="round"/><circle cx="300" cy="26" r="2.2" fill="#fff"/>
      <path d="M0 140 Q120 108 200 116 T400 112 V140 Z" fill="#030716"/>
      <g fill="#060c22"><rect x="336" y="100" width="50" height="24"/><path d="M334 102 A27 27 0 0 1 388 102 Z"/></g>
      <path d="M357 78 L365 78 L365 102 L357 102 Z" fill="#c79a3b" opacity=".7"/><path d="M361 84 L384 66" stroke="#9aa4b2" stroke-width="4.5" stroke-linecap="round"/>
      <rect x="346" y="108" width="5" height="7" fill="#ffd23b" opacity=".7"/><rect x="371" y="108" width="5" height="7" fill="#ffd23b" opacity=".7"/>`,
  };

  /* -------------------------------------------------------- sprite -- */
  function build() {
    let out = `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true"><defs>${DEFS}${SCENE_DEFS}</defs>`;
    for (const [m, body] of Object.entries(SCENES)) out += `<symbol id="sa-scene-${m}" viewBox="0 0 400 140" preserveAspectRatio="xMidYMid slice">${body}</symbol>`;
    for (const [m, syms] of Object.entries(ART)) {
      for (const [id, body] of Object.entries(syms)) {
        const gid = `sa-${m}-${id}-g`;
        const b = body.replace(/id="g"/g, `id="${gid}"`).replace(/url\(#g\)/g, `url(#${gid})`);
        out += `<symbol id="sa-${m}-${id}" viewBox="0 0 100 100">${b}</symbol>`;
      }
    }
    return out + '</svg>';
  }

  let installed = false;
  function install(doc) {
    doc = doc || (typeof document !== 'undefined' ? document : null);
    if (installed || !doc || !doc.body || typeof doc.body.insertAdjacentHTML !== 'function') return;
    doc.body.insertAdjacentHTML('afterbegin', build());
    installed = true;
  }

  function html(machine, sym) {
    if (!ART[machine] || ART[machine][sym] == null || ART[machine][sym] === '') return '';
    return `<svg class="sym" viewBox="0 0 100 100" aria-hidden="true"><use href="#sa-${machine}-${sym}"/></svg>`;
  }

  /** The machine's themed illustration, filling its box (cropped, never stretched). */
  function scene(machine, cls) {
    if (!SCENES[machine]) return '';
    return `<svg class="${cls || 'scene'}" viewBox="0 0 400 140" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><use href="#sa-scene-${machine}"/></svg>`;
  }

  const SLOT_ART = { install, html, scene, build, has: (m, s) => !!(ART[m] && s in ART[m]), hasScene: (m) => !!SCENES[m] };
  if (typeof module === 'object' && module.exports) module.exports = SLOT_ART;
  else root.SLOT_ART = SLOT_ART;
})(typeof globalThis !== 'undefined' ? globalThis : this);
