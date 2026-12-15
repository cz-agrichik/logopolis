'use strict';
// ============================================================
//  Термы и римские дома (Римский Кипр, знание «Римская архитектура»).
//  Римский дом (BUILDINGS.domus, near: 'thermae') строят только стороной к термам — по сторонам клетки, не по углам; одна терма
//  обслуживает до четырёх домов. Продали термы — дом без них не работает: мест нет, налогов нет.
//  Термы жгут дерево (BUILDINGS.thermae.fuel — по силе рук); нет дерева или рук — термы холодные: дома вокруг не платят налогов,
//  но жители остаются. Тепло считает такт (production) и пишет в b.cold — для карты и окна здания.
// ============================================================

Object.assign(Game, {
  /** Клетки по сторонам (не по углам). */
  sideTiles(x, y) { return [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => this.tile(x + dx, y + dy)).filter(Boolean); },
  /** Соседи по сторонам, которые нужны зданию (near): термы у римского дома. */
  nearBuildings(b) {
    const want = BUILDINGS[b.type].near;
    if (!want) return [];
    return this.sideTiles(b.x, b.y).map(t => this.buildingAt(t.x, t.y)).filter(n => n && n.type === want);
  },
  /** Работает ли здание, которому нужен сосед: есть ли он. Здание «на бумаге» (справка, превью, балансер) — считается при соседе. */
  served(b) {
    if (!BUILDINGS[b.type].near) return true;
    if (!this.state.buildings.includes(b)) return true;
    return this.nearBuildings(b).length > 0;
  },
  /** Тепло для дома: лучшее из терм рядом (0…1 — на сколько топят). heat — из такта; без него — по отметкам терм (b.cold). */
  nearHeat(b, heat) {
    let best = 0;
    for (const n of this.nearBuildings(b)) best = Math.max(best, heat ? heat.get(n) || 0 : n.cold ? 0 : 1);
    return best;
  },
  /** Сколько римских домов перестанут работать, если убрать эти термы: у них других терм рядом нет. */
  orphansOf(b) {
    if (b.type !== 'thermae') return 0;
    return this.sideTiles(b.x, b.y).map(t => this.buildingAt(t.x, t.y))
      .filter(n => n && BUILDINGS[n.type].near === b.type && this.nearBuildings(n).every(x => x === b)).length;
  },
  /** Сколько домов вокруг терм (для окна терм). */
  housesAround(b) {
    return this.sideTiles(b.x, b.y).map(t => this.buildingAt(t.x, t.y)).filter(n => n && BUILDINGS[n.type].near === b.type).length;
  },
});
