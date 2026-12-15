'use strict';
// ============================================================
//  «Живая земля»: остров под клетками карты — сплошной, с неровным берегом, отмелью, прибоем и пляжем,
//  с мягкими переходами между равниной, лесом и холмами. Клетки остались прежними (клик, стройка, подсветка),
//  только стали прозрачными: под ними — одна картинка-подложка (фон #map).
//  Карта острова не меняется (MAP_ROWS), поэтому подложка строится один раз: SVG с фильтрами → холст → картинка-фон (apply).
//  Рощи и бугры на пустых клетках леса и холмов — в самих клетках (Land.deco), чтобы уходить, когда там встаёт здание.
//  Случайность — своя, по координатам клетки: картинка одна и та же при каждой загрузке.
// ============================================================

const Land = {
  S: 100,   // клетка в единицах подложки и в пикселях готовой картинки (1800 × 1100)

  /** Повторяемая случайность от числа: mulberry32. */
  rng(seed) {
    let a = seed | 0;
    return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  },
  tileRng(t, salt = 0) { return this.rng(Math.imul(t.x + 1, 73856093) ^ Math.imul(t.y + 1, 19349663) ^ salt); },

  /** Подложка: море с волнами, отмель, прибой, пляж, земля по типам клеток, зерно. tiles — Game.map. */
  svg(tiles, W, H) {
    const S = this.S, at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? null : tiles[y * W + x];
    const rects = (pred, grow, fill) => tiles.filter(pred).map(t => `<rect x="${t.x * S - grow}" y="${t.y * S - grow}" width="${S + 2 * grow}" height="${S + 2 * grow}" fill="${fill}"/>`).join('');
    const land = t => t.t !== 'sea', sea = t => t.t === 'sea';
    // волны — короткие гребешки в открытом море (у берега их съедает отмель)
    let waves = '';
    for (const t of tiles) {
      if (!sea(t)) continue;
      const r = this.tileRng(t, 11);
      const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const n = at(t.x + dx, t.y + dy); return n && land(n); });
      if (near || r() > .45) continue;
      const x = t.x * S + 15 + r() * 55, y = t.y * S + 20 + r() * 60, w = 16 + r() * 14;
      waves += `<path d="M${x.toFixed(1)} ${y.toFixed(1)} q${(w / 4).toFixed(1)} -6 ${(w / 2).toFixed(1)} 0 t${(w / 2).toFixed(1)} 0" fill="none" stroke="#cfe9f5" stroke-width="3" stroke-linecap="round" opacity="${(.25 + r() * .25).toFixed(2)}"/>`;
    }
    // «капля»: размытые квадраты клеток сливаются в один остров с круглыми краями (порог по прозрачности),
    // а шум сдвигает край — берег неровный. Шум один на все слои (seed), поэтому отмель, прибой и пляж идут вдоль одного берега.
    const goo = (id, blur, a, b) => `<filter id="${id}" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="${blur}"/>
        <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ${a} ${b}" result="g"/>
        <feTurbulence type="fractalNoise" baseFrequency=".012" numOctaves="2" seed="9" result="n"/>
        <feDisplacementMap in="g" in2="n" scale="30" xChannelSelector="R" yChannelSelector="G"/></filter>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W * S} ${H * S}" preserveAspectRatio="none">
    <defs>
      ${goo('goo', 30, 30, -14)}${goo('gooSoft', 34, 14, -6)}
      <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="3" seed="4"/>
        <feColorMatrix type="matrix" values="0 0 0 0 .35  0 0 0 0 .28  0 0 0 0 .18  0 0 0 .9 0"/>
        <feComposite in2="SourceGraphic" operator="in"/></filter>
      <radialGradient id="deep" cx="50%" cy="45%" r="75%"><stop offset="0" stop-color="#2f80ad"/><stop offset="1" stop-color="#1d557c"/></radialGradient>
      <radialGradient id="vign" cx="45%" cy="40%" r="80%"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#0b2230" stop-opacity=".28"/></radialGradient>
      <mask id="landMask"><g filter="url(#goo)">${rects(land, 6, '#fff')}</g></mask>
    </defs>
    <rect width="100%" height="100%" fill="url(#deep)"/>
    ${waves}
    <g filter="url(#gooSoft)" opacity=".85">${rects(land, 40, '#4fb0c6')}</g>
    <g filter="url(#goo)" opacity=".9">${rects(land, 22, '#7fd0d8')}</g>
    <g filter="url(#goo)">${rects(land, 13, '#f4efe0')}</g>
    <g filter="url(#goo)">${rects(land, 9, '#ead6a0')}</g>
    <g mask="url(#landMask)">
      <rect width="100%" height="100%" fill="#d9c487"/>
      <g filter="url(#goo)">${rects(t => t.t === 'forest', 4, '#93a457')}</g>
      <g filter="url(#goo)">${rects(t => t.t === 'hill', 2, '#bb915b')}</g>
      <rect width="100%" height="100%" fill="#fff" filter="url(#grain)" opacity=".5"/>
    </g>
    <rect width="100%" height="100%" fill="url(#vign)"/>
  </svg>`;
  },

  /** Поставить подложку фоном карты. SVG с фильтрами дорого растрировать на большом экране телефона (размытия и шум на миллионах
   *  пикселей), поэтому он растрируется один раз в холст постоянного размера (клетка — S пикселей), а фоном ставится готовая
   *  картинка (blob). Пока она готовится (доли секунды), карта показывает прежние цветные клетки — класс land ставится,
   *  когда картинка готова. Не вышло с холстом (старый браузер) — фоном сам SVG. */
  apply(el, tiles = Game.map, W = MAP_W, H = MAP_H) {
    if (el.dataset.land) return;
    el.dataset.land = 'wait';
    const svg = this.svg(tiles, W, H), src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    const done = url => { el.style.backgroundImage = `url("${url}")`; el.classList.add('land'); el.dataset.land = '1'; };
    try {
      const img = new Image();
      img.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = W * this.S; c.height = H * this.S;
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          c.toBlob(b => done(b ? URL.createObjectURL(b) : src));
        } catch (e) { done(src); }
      };
      img.onerror = () => done(src);
      img.src = src;
    } catch (e) { done(src); }
  },

  /** Убранство пустой клетки: роща из 3–4 деревьев в лесу, два бугра на холме. Положения — по координатам клетки. */
  deco(t) {
    if (t.t === 'forest') {
      const r = this.tileRng(t, 3), n = 3 + Math.floor(r() * 2);
      let h = '';
      for (let i = 0; i < n; i++) h += `<span class="grove" style="left:${(4 + r() * 60).toFixed(0)}%;top:${(r() * 50).toFixed(0)}%;font-size:${(.55 + r() * .35).toFixed(2)}em">${Art.svg('tree')}</span>`;
      return h;
    }
    if (t.t === 'hill') {
      const r = this.tileRng(t, 5);
      let p = '';
      for (let i = 0; i < 2; i++) {
        const cx = 28 + r() * 44, cy = 48 + r() * 28, w = 26 + r() * 12;
        p += `<path d="M${(cx - w).toFixed(1)} ${(cy + 10).toFixed(1)} Q${(cx - w * .3).toFixed(1)} ${(cy - w * .9).toFixed(1)} ${(cx + w * .1).toFixed(1)} ${(cy - w * .55).toFixed(1)} Q${(cx + w * .6).toFixed(1)} ${(cy - w * .2).toFixed(1)} ${(cx + w).toFixed(1)} ${(cy + 10).toFixed(1)}Z" fill="#c9a06a"/>
          <path d="M${(cx + w * .1).toFixed(1)} ${(cy - w * .55).toFixed(1)} Q${(cx + w * .6).toFixed(1)} ${(cy - w * .2).toFixed(1)} ${(cx + w).toFixed(1)} ${(cy + 10).toFixed(1)} L${(cx + w * .15).toFixed(1)} ${(cy + 10).toFixed(1)}Z" fill="#8f6639" opacity=".6"/>`;
      }
      return `<svg class="mounds" viewBox="0 0 100 100" aria-hidden="true">${p}</svg>`;
    }
    return '';
  },
};
