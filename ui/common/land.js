'use strict';
// ============================================================
//  «Живая земля»: остров под клетками карты — сплошной, с неровным берегом, отмелью, прибоем и пляжем,
//  с мягкими переходами между равниной, лесом и холмами. Клетки остались прежними (клик, стройка, подсветка),
//  только стали прозрачными: под ними — одна картинка-подложка (фон #map).
//  Карта острова не меняется (MAP_ROWS), поэтому подложка строится один раз: SVG с фильтрами → холст → картинка-фон (apply).
//  Рощи и бугры на пустых клетках леса и холмов — в самих клетках (Land.deco), чтобы уходить, когда там встаёт здание.
//  Бухты: под гаванью и приморским чудом (BUILDINGS[тип].coast) берег заходит в клетку — нижняя полоса клетки и выход к морю
//  вырезаны из суши, пляжа и прибоя (маски): клетка наполовину земля, наполовину вода — та же отмель, что вокруг острова;
//  своя вода рисунка (class="aq" в assets/art.js) на карте прячется.
//  Построили или продали гавань — подложка пересобирается (сигнатура бухт), старая картинка висит, пока не готова новая.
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

  /** Бухты города: [{ x, y, sea, side, cw, ce, below }] — клетки гаваней и приморских чудес. sea — с каких сторон море;
   *  side — куда открыта бухта: одна сторона (юг, восток, запад, север — по порядку: вода рисунка внизу клетки), две сразу
   *  отрезали бы угол пляжа островком. cw / ce — слева / справа тоже бухта: вода идёт до края клетки, без перемычки из песка;
   *  below — бухта под этой клеткой: вода не заходит к ней, между ними остаётся полоса земли. */
  coves() {
    const sea = (x, y) => { const t = Game.tile(x, y); return !!t && t.t === 'sea'; };
    const list = Game.state.buildings.filter(b => BUILDINGS[b.type] && BUILDINGS[b.type].coast).map(b => {
      const m = { n: sea(b.x, b.y - 1), e: sea(b.x + 1, b.y), s: sea(b.x, b.y + 1), w: sea(b.x - 1, b.y) };
      return { x: b.x, y: b.y, sea: m, side: m.s ? 's' : m.e ? 'e' : m.w ? 'w' : m.n ? 'n' : '' };
    });
    const at = new Map(list.map(c => [c.x + ',' + c.y, c]));
    for (const c of list) {
      c.cw = at.has((c.x - 1) + ',' + c.y); c.ce = at.has((c.x + 1) + ',' + c.y);
      c.below = at.get(c.x + ',' + (c.y + 1)) || null;
    }
    // море только сверху, а соседняя бухта в ряду открыта к морю сама: вода идёт через неё, свой проток не нужен (он отрезал бы
    // верх соседней клетки островком)
    const open = c => c && c.side && c.side !== 'n';
    for (const c of list) if (c.side === 'n' && (open(at.get((c.x - 1) + ',' + c.y)) || open(at.get((c.x + 1) + ',' + c.y)))) c.side = 'via';
    return list;
  },
  /** Вода бухты — прямоугольниками в клетках (до размытия): клетка наполовину земля, наполовину вода — нижняя полоса (под
   *  кораблём рисунка, как прежняя вода самого рисунка) с выходом к морю. Здание стоит на берегу и смотрит в море.
   *  В ряду с соседней бухтой и с морской стороны вода идёт до края клетки — без песчаных перемычек и язычков; бухта над бухтой —
   *  полоса воды, полоса земли (причал), снова вода. */
  coveWater(c, grow) {
    const x0 = c.cw || c.sea.w ? -.1 : .08, x1 = c.ce || c.sea.e ? 1.1 : .92;
    const r = [[x0, .6, x1 - x0, c.below ? .4 : .46]];
    if (c.side === 's') r.push([x0, .7, x1 - x0, .7]);
    if (c.side === 'e') r.push([.6, .6, .8, .46]);
    if (c.side === 'w') r.push([-.4, .6, .8, .46]);
    if (c.side === 'n') r.push([.25, -.4, .5, .75], [.42, .3, .16, .4]);   // море сверху: узкий проток к воде внизу
    return r.map(([x, y, w, h]) => [c.x + x - grow, c.y + y - grow, w + 2 * grow, h + 2 * grow]);
  },
  /** Подложка: море, отмель, прибой, пляж, земля по типам клеток, зерно. tiles — Game.map, coves — бухты (Land.coves).
   *  Волны — живые, в слое Life. */
  svg(tiles, W, H, coves = []) {
    const S = this.S;
    const rects = (pred, grow, fill) => tiles.filter(pred).map(t => `<rect x="${t.x * S - grow}" y="${t.y * S - grow}" width="${S + 2 * grow}" height="${S + 2 * grow}" fill="${fill}"/>`).join('');
    // бухты вырезаются из слоёв острова (маской): из суши — шире всех, из пляжа — уже, из прибоя — по самой воде. Так берег
    // просто заходит в клетку — с тем же пляжем и прибоем, а вода бухты — та же отмель, что у всего острова, без своей каймы в море.
    const cove = (grow, fill) => coves.map(c => this.coveWater(c, grow).map(([x, y, w, h]) =>
      `<rect x="${(x * S).toFixed(1)}" y="${(y * S).toFixed(1)}" width="${(w * S).toFixed(1)}" height="${(h * S).toFixed(1)}" fill="${fill}"/>`).join('')).join('');
    const cut = (id, grow) => `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W * S}" height="${H * S}">
        <rect width="100%" height="100%" fill="#fff"/><g filter="url(#gooCove)">${cove(grow, '#000')}</g></mask>`;
    const cutBy = (id, body) => coves.length ? `<g mask="url(#${id})">${body}</g>` : body;
    const land = t => t.t !== 'sea';
    // «капля»: размытые квадраты клеток сливаются в один остров с круглыми краями (порог по прозрачности),
    // а шум сдвигает край — берег неровный. Шум один на все слои (seed), поэтому отмель, прибой и пляж идут вдоль одного берега.
    const goo = (id, blur, a, b) => `<filter id="${id}" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="${blur}"/>
        <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ${a} ${b}" result="g"/>
        <feTurbulence type="fractalNoise" baseFrequency=".012" numOctaves="2" seed="9" result="n"/>
        <feDisplacementMap in="g" in2="n" scale="30" xChannelSelector="R" yChannelSelector="G"/></filter>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W * S} ${H * S}" preserveAspectRatio="none">
    <defs>
      ${goo('goo', 30, 30, -14)}${goo('gooSoft', 34, 14, -6)}${goo('gooCove', 14, 16, -7)}
      <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="3" seed="4"/>
        <feColorMatrix type="matrix" values="0 0 0 0 .35  0 0 0 0 .28  0 0 0 0 .18  0 0 0 .9 0"/>
        <feComposite in2="SourceGraphic" operator="in"/></filter>
      <radialGradient id="deep" cx="50%" cy="45%" r="75%"><stop offset="0" stop-color="#2f80ad"/><stop offset="1" stop-color="#1d557c"/></radialGradient>
      <radialGradient id="vign" cx="45%" cy="40%" r="80%"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#0b2230" stop-opacity=".28"/></radialGradient>
      <mask id="landMask"><g filter="url(#goo)">${rects(land, 6, '#fff')}</g></mask>
      ${coves.length ? cut('cutSurf', 0) + cut('cutBeach', .05) + cut('cutLand', .1) : ''}
    </defs>
    <rect width="100%" height="100%" fill="url(#deep)"/>
    <g filter="url(#gooSoft)" opacity=".85">${rects(land, 40, '#4fb0c6')}</g>
    <g filter="url(#goo)" opacity=".9">${rects(land, 22, '#7fd0d8')}</g>
    ${cutBy('cutSurf', `<g filter="url(#goo)">${rects(land, 13, '#f4efe0')}</g>`)}
    ${cutBy('cutBeach', `<g filter="url(#goo)">${rects(land, 9, '#ead6a0')}</g>`)}
    ${cutBy('cutLand', `<g mask="url(#landMask)">
      <rect width="100%" height="100%" fill="#d9c487"/>
      <g filter="url(#goo)">${rects(t => t.t === 'forest', 4, '#93a457')}</g>
      <g filter="url(#goo)">${rects(t => t.t === 'hill', 2, '#bb915b')}</g>
      <rect width="100%" height="100%" fill="#fff" filter="url(#grain)" opacity=".5"/>
    </g>`)}
    <rect width="100%" height="100%" fill="url(#vign)"/>
  </svg>`;
  },

  /** Поставить подложку фоном карты. SVG с фильтрами дорого растрировать на большом экране телефона (размытия и шум на миллионах
   *  пикселей), поэтому он растрируется один раз в холст постоянного размера (клетка — S пикселей), а фоном ставится готовая
   *  картинка (blob). Пока она готовится (доли секунды), карта показывает прежние цветные клетки — класс land ставится,
   *  когда картинка готова. Не вышло с холстом (старый браузер) — фоном сам SVG. */
  apply(el, tiles = Game.map, W = MAP_W, H = MAP_H) {
    const coves = this.coves(), sig = coves.map(c => `${c.x},${c.y}`).sort().join(';');
    if (el.dataset.landSig === sig) return;   // бухты те же — подложка та же
    el.dataset.landSig = sig;
    const svg = this.svg(tiles, W, H, coves), src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    const done = url => {
      if (el.dataset.landSig !== sig) { if (url.startsWith('blob:')) URL.revokeObjectURL(url); return; }   // пока растрировали, город поменялся
      const old = this.blob; this.blob = url.startsWith('blob:') ? url : null;
      el.style.backgroundImage = `url("${url}")`; el.classList.add('land'); el.dataset.land = '1';
      if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
    };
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
