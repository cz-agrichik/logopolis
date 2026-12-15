'use strict';
// ============================================================
//  «Жизнь на карте»: лёгкие анимации поверх острова (ui/common/land.js) — гребешки волн, чайки, лодки, дым кузниц
//  и печей, корабль приходит и уходит, беглая коза скачет, вакханка танцует, пойманная — прыгает «домой».
//  Слой .life живёт в #map постоянно: UI.renderMap пересоздаёт клетки, а слой не трогает — анимации не начинаются заново.
//  Только transform и opacity (их считает видеокарта); положения — в долях карты, размеры — в em клетки.
//  prefers-reduced-motion — всё стоит (styles.css). Случайность — своя, по координатам (Land.tileRng): одно и то же при каждой загрузке.
// ============================================================

const Life = {
  el: null, sig: '',
  /** Позиция в слое: x, y — в клетках (можно дробные). */
  at(x, y) { return `left:${(x / MAP_W * 100).toFixed(2)}%;top:${(y / MAP_H * 100).toFixed(2)}%`; },

  /** Слой жизни в карте: создать один раз, дальше — только обновить дым и лодки, если город поменялся. */
  ensure(map) {
    let el = this.el && this.el.parentNode === map ? this.el : map.querySelector(':scope > .life');
    if (!el) {
      el = document.createElement('div');
      el.className = 'life'; el.setAttribute('aria-hidden', 'true');
      el.innerHTML = `<div class="l-waves">${this.waves()}</div><div class="l-boats"></div><div class="l-smoke"></div><div class="l-air">${this.gulls()}</div><div class="l-fx"></div>`;
      map.appendChild(el);
      this.sig = '';
    }
    this.el = el;
    this.update();
    return el;
  },

  /** Гребешки волн — в открытом море, подальше от берега (у берега — отмель). */
  waves() {
    let h = '';
    const wave = `<svg viewBox="0 0 30 8"><path d="M1 6 q7 -6 14 0 t14 0" fill="none" stroke="#e3f3fa" stroke-width="2.4" stroke-linecap="round"/></svg>`;
    for (const t of Game.map) {
      if (t.t !== 'sea') continue;
      const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const n = Game.tile(t.x + dx, t.y + dy); return n && n.t !== 'sea'; });
      const r = Land.tileRng(t, 11);
      if (near || r() > .45) continue;
      h += `<i class="wave" style="${this.at(t.x + .15 + r() * .55, t.y + .2 + r() * .6)};animation-duration:${(4.5 + r() * 3).toFixed(1)}s;animation-delay:${(-r() * 7).toFixed(1)}s">${wave}</i>`;
    }
    return h;
  },
  /** Две чайки: летят над морем — верхним и нижним рядом карты (там только вода), потом долго «за краем» — карта не мельтешит. */
  gulls() {
    const bird = `<svg class="gull" viewBox="0 0 24 10"><path class="wing" d="M1 7 Q6 1 12 6 Q18 1 23 7" fill="none" stroke="#2b2a26" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    return [[.5, 46, -6], [10.7, 58, -31]].map(([y, dur, delay]) => `<div class="flight" style="top:${(y / MAP_H * 100).toFixed(2)}%;animation-duration:${dur}s;animation-delay:${delay}s"><div class="bob">${bird}</div></div>`).join('');
  },
  /** Лодки — с «Мореплавания»: по нижнему ряду моря слева направо; после «Кораблей в Пирей» — ещё одна по верхнему, справа налево.
   *  Ряды подальше от берега: нижний — ниже пляжа клеток 9-го ряда. */
  boats(n) {
    const lanes = [[10.38, 84, -20, false], [.15, 97, -64, true]];
    return lanes.slice(0, n).map(([y, dur, delay, back]) => `<div class="flight boat${back ? ' back' : ''}" style="top:${(y / MAP_H * 100).toFixed(2)}%;animation-duration:${dur}s;animation-delay:${delay}s"><div class="bob">${Art.svg('ship')}</div></div>`).join('');
  },
  /** Дым: кузницы, литейни, рудники, мастерские, термы — с трубы, пока здание работает (не простаивает и не устарело). Не больше 10. */
  SMOKE: { forge: [.6, .02], foundry: [.6, .02], mine: [.55, .08], thermae: [.9, .12], workshop: [.62, .04] },
  smokeSources() {
    const order = Object.keys(this.SMOKE);
    return Game.state.buildings.filter(b => this.SMOKE[b.type] && !b.idle && !Game.obsoleteType(b.type))
      .sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type) || a.id - b.id).slice(0, 10)
      .map(b => [b.x + this.SMOKE[b.type][0], b.y + this.SMOKE[b.type][1], b.id]);
  },
  update() {
    if (!this.el) return;
    const boats = Game.hasTech('seafaring') ? (Game.hasTech('piraeus') ? 2 : 1) : 0, smoke = this.smokeSources();
    const sig = boats + '|' + smoke.map(p => p.join(',')).join(';');
    if (sig === this.sig) return;
    this.sig = sig;
    this.el.querySelector('.l-boats').innerHTML = this.boats(boats);
    this.el.querySelector('.l-smoke').innerHTML = smoke.map(([x, y, id]) => {
      const d = -((id * 0.37) % 4);
      return `<i class="puff" style="${this.at(x, y)};animation-delay:${d.toFixed(2)}s"></i><i class="puff" style="${this.at(x, y)};animation-delay:${(d - 2).toFixed(2)}s"></i>`;
    }).join('');
  },

  /** Короткий эффект в слое: исчезает сам. */
  fx(html, x, y, ms) {
    if (!this.el) return;
    const n = document.createElement('div');
    n.innerHTML = html;
    const f = n.firstElementChild;
    f.setAttribute('style', this.at(x, y));
    this.el.querySelector('.l-fx').appendChild(f);
    setTimeout(() => f.remove(), ms);
  },
  /** Пойманная коза (вакханка) прыгает «домой» и тает, под ней — облачко пыли. */
  caught(x, y, kind) { this.fx(`<div class="caught"><i class="dust"></i><span class="jump">${Art.svg(kind === 'maenad' ? 'maenad' : 'goat')}</span></div>`, x, y, 1400); },
  /** Корабль отчалил: уплывает от причала и тает. */
  sailed(spot) { if (spot) this.fx(`<div class="sail-away">${Art.svg('ship')}</div>`, spot.x, spot.y, 6000); },
};
