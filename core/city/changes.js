'use strict';
// ============================================================
//  Перемены эпохи: уходящие ресурсы и устаревшие здания.
//  Знание с retire: { res: { старый: { into, rate, prodToo } }, buildings: { старое: новое | { местность: новое } } }
//  — запасы старого ресурса переходят в новый, цены со старым ресурсом пересчитываются в новый,
//  здания, которые делали старый ресурс, устаревают: их можно перестроить (уровень сохраняется) или продать (sellInfo — как любое здание).
// ============================================================

Object.assign(Game, {
  /** Ушёл ли ресурс k и во что: { into, rate, prodToo } или null. Следует цепочке (бронза → железо → …). */
  retiredRes(k) {
    for (const id of this.state.techs) {
      const r = TECH_BY_ID[id] && TECH_BY_ID[id].retire && TECH_BY_ID[id].retire.res;
      if (r && r[k]) return r[k];
    }
    return null;
  },
  /** Ресурс-преемник: во что превратился k (или сам k). Бонусы к ушедшему ресурсу переходят на преемника. */
  liveKey(k) {
    let r, guard = 0;
    while ((r = this.retiredRes(k)) && guard++ < 5) k = r.into;
    return k;
  },
  /** Ресурс-преемник и курс: [ключ, во сколько раз меньше] — камень после «Обожжённого кирпича» → ['brick', 0.5]. */
  liveRate(k) {
    let r, rate = 1, guard = 0;
    while ((r = this.retiredRes(k)) && guard++ < 5) { rate *= r.rate; k = r.into; }
    return [k, rate];
  },
  /** Цена «по-новому»: уходящие ресурсы заменены преемниками по курсу. */
  liveCost(cost) {
    const out = {};
    for (const [k0, v0] of Object.entries(cost || {})) {
      let k = k0, v = v0, r, guard = 0;
      while ((r = this.retiredRes(k)) && guard++ < 5) { v *= r.rate; k = r.into; }
      out[k] = (out[k] || 0) + Math.ceil(v);
    }
    return out;
  },
  /** Во что превращается устаревшее здание этого типа на этой клетке, или null. */
  successorOf(type, tile) {
    for (const id of this.state.techs) {
      const m = TECH_BY_ID[id] && TECH_BY_ID[id].retire && TECH_BY_ID[id].retire.buildings;
      if (!m || !m[type]) continue;
      const into = m[type];
      return typeof into === 'string' ? into : (tile && into[tile.t]) || Object.values(into)[0];
    }
    return null;
  },
  /** Тип здания устарел: новые такие не строятся. */
  obsoleteType(type) { return !!this.successorOf(type, null); },
  /** Здание доживает (retire.sunset у знания): работает, но новых не строят, не улучшают, можно продать как устаревшее.
   *  Рудники после «Медной монеты»: медь стала монетами, рудник чеканит их вдвое хуже. */
  sunsetType(type) {
    return this.state.techs.some(id => { const r = TECH_BY_ID[id] && TECH_BY_ID[id].retire; return !!(r && r.sunset && r.sunset.includes(type)); });
  },
  /** Знание, после которого здание устарело или доживает. */
  retiringTech(type) {
    return this.state.techs.map(id => TECH_BY_ID[id]).find(T => T && T.retire && ((T.retire.buildings && T.retire.buildings[type]) || (T.retire.sunset && T.retire.sunset.includes(type)))) || null;
  },

  /** Перестроить устаревшее здание в новое того же уровня: цена — постройка нового (без наценки за количество). */
  rebuildInfo(b) {
    const into = this.successorOf(b.type, this.tile(b.x, b.y));
    if (!into) return null;
    const cost = this.liveCost(this.baseCost(into));
    const reason = this.lackReason(cost, 0);
    return { into, level: b.level, cost, ok: !reason, reason };
  },
  rebuild(b) {
    const r = this.rebuildInfo(b);
    if (!r || !r.ok) return false;
    this.pay(r.cost);
    const from = b.type;
    b.type = r.into; b.idle = false; b.rest = null;
    this.log('rebuilt', { from, into: r.into, level: b.level, epoch: this.state.epoch });
    this.fx = this.effects();
    this.save();
    return true;
  },
  /** Что вернёт продажа здания: весь λ его уровней за Логос и половина (BALANCE.sellBack) всех ресурсов — постройки
   *  и улучшений. Цены — нынешние, без наценки за количество; ушедшие ресурсы — преемниками (камень → кирпич).
   *  Продаётся любое обычное здание; чудо не продают — его убирают на склад. */
  sellInfo(b) {
    const B = BUILDINGS[b.type];
    if (!B || B.special) return null;
    const spent = Object.assign({}, this.liveCost(this.baseCost(b.type)));
    let logos = 0;
    for (let L = 2; L <= b.level; L++) {
      const u = this.upgradeCost(b.type, L);
      logos += u.logos;
      for (const [k, v] of Object.entries(u.cost)) spent[k] = (spent[k] || 0) + v;
    }
    const res = {}, over = {}, cap = this.storageCap();
    for (const [k, v] of Object.entries(spent)) {
      const h = Math.floor(v * BALANCE.sellBack);
      if (h <= 0) continue;
      res[k] = h;
      const lost = Math.floor((this.state.res[k] || 0) + h - cap);   // сверх склада — пропадёт
      if (lost > 0) over[k] = Math.min(h, lost);
    }
    return { logos, res, over, orphans: this.orphansOf(b) };   // orphans — сколько римских домов останутся без терм
  },
  sell(b) {
    const r = this.sellInfo(b);
    if (!r) return false;
    const s = this.state, cap = this.storageCap();
    s.buildings = s.buildings.filter(x => x !== b);
    s.logos += r.logos;
    for (const [k, v] of Object.entries(r.res)) s.res[k] = Math.min(cap, s.res[k] + v);
    this.log('sold', { type: b.type, level: b.level, logos: r.logos, epoch: s.epoch });
    this.save();
    return true;
  },

  /** Знание изучено: запасы уходящих ресурсов переходят в новые по курсу stock (0 — просто пропадают). */
  applyRetire(T) {
    const r = T.retire && T.retire.res;
    if (!r) return;
    const s = this.state, cap = this.storageCap();
    for (const [from, { into, rate, stock = rate }] of Object.entries(r)) {
      const have = Math.floor(s.res[from] || 0), amount = Math.floor(have * stock);
      s.res[into] = Math.min(cap, (s.res[into] || 0) + amount);
      s.res[from] = 0;
      this.log('resRetired', { from, into, have, amount });
    }
  },
});
