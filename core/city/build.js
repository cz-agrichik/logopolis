'use strict';
// ============================================================
//  Стройка: цены, постройка, улучшение, склад чудес (продажа — core/city/changes.js)
// ============================================================

Object.assign(Game, {
  // ---------- стоимость ----------
  /** Цена постройки здания без наценки за количество: своя — или та, что дало знание (costTech), ещё без пересчёта ушедших ресурсов. */
  baseCost(type) {
    const B = BUILDINGS[type];
    let cost = B.cost || {};
    for (const [t, c] of Object.entries(B.costTech || {})) if (this.hasTech(t)) cost = c;
    return cost;
  },
  buildCost(type) {
    const B = BUILDINGS[type];
    const own = this.state.buildings.filter(b => b.type === type && !b.from).length;   // бывшие чудеса — подарок, цену не поднимают
    const mult = B.special ? 1 : Math.pow(this.costGrowth(type), own);
    const cost = {};
    for (const [k, v] of Object.entries(this.baseCost(type))) cost[k] = Math.ceil(v * mult);
    return this.liveCost(cost);
  },
  /** Во сколько раз дороже каждое следующее здание этого типа: своё (costGrowth — термы и римские дома) или общее. */
  costGrowth(type) { return BUILDINGS[type].costGrowth || BALANCE.buildCostGrowth; },
  canAfford(cost, logos = 0) {
    for (const [k, v] of Object.entries(cost)) if ((this.state.res[k] || 0) < v) return false;
    return this.state.logos >= logos;
  },
  overStorage(cost) {
    const cap = this.storageCap();
    return Object.values(cost).some(v => v > cap);
  },
  pay(cost, logos = 0) {
    for (const [k, v] of Object.entries(cost)) this.state.res[k] -= v;
    this.state.logos -= logos;
  },

  /** Сколько зданий типа можно иметь сейчас: max — число или { эпоха: число } (с этой эпохи), maxTech — { знание: число } (больше после знания);
   *  null — без ограничения. */
  maxCount(type) {
    const B = BUILDINGS[type], m = B.max;
    let v = m == null ? null : typeof m === 'number' ? m : null;
    if (m && typeof m === 'object') for (const [e, n] of Object.entries(m)) if (+e <= this.state.epoch) v = n;
    for (const [t, n] of Object.entries(B.maxTech || {})) if (this.hasTech(t) && (v == null || n > v)) v = n;
    return v || null;
  },
  /** Цена «трудом» — без λ, но с горой обычных ресурсов. */
  laborCost(cost, logos, epoch, mult, buy = false) {
    const out = {};
    for (const [k, v] of Object.entries(cost || {})) out[k] = v * mult;
    if (buy && typeof buy === 'object') {
      // «закупка за рубежом» (царства-города): за каждый λ — свой набор ресурсов; товары после «Финикийцев» сами становятся серебром
      for (const [k, per] of Object.entries(buy)) out[k] = (out[k] || 0) + logos * per;
    } else if (buy) {
      // «купить у чужеземцев»: вместо λ — серебро (по ценнику столько же, сколько обычная замена λ ресурсами)
      out.silver = (out.silver || 0) + logos * BALANCE.laborSilverPerLogos;
    } else {
      const extra = logos * BALANCE.laborPerLogos;
      // без меди: путь трудом должен быть доступен и до первого рудника
      const split = epoch >= 1 ? { stone: 0.4, wood: 0.4, goods: 0.2 } : { wood: 0.5, stone: 0.5 };
      for (const [k, f] of Object.entries(split)) out[k] = (out[k] || 0) + extra * f;
    }
    const em = BALANCE.laborEpochMult[epoch] || BALANCE.laborEpochMult[BALANCE.laborEpochMult.length - 1];   // с каждой эпохой жёстче
    for (const k of Object.keys(out)) out[k] = Math.ceil(out[k] * em / 10) * 10;
    return out;
  },
  /** Цена постройки: mode 'logos' (обычный путь) или 'labor' (больше не используется). */
  priceOf(type, mode = 'logos') {
    const B = BUILDINGS[type];
    return { cost: this.buildCost(type), logos: B.logos || 0 };
  },

  /** Можно ли сейчас строить этот тип (без учёта клетки). */
  buildStatus(type, mode = 'logos') {
    const B = BUILDINGS[type], s = this.state;
    if (s.epoch < B.epoch) return { ok: false, hidden: true };
    if (this.obsoleteType(type) || this.sunsetType(type)) return { ok: false, hidden: true };   // устарело или доживает: новые такие не строят
    if (B.tech && !this.hasTech(B.tech)) return { ok: false, locked: true, reason: { code: 'needTech', tech: B.tech } };
    if (B.special && this.upgradedFrom(type)) return { ok: false, hidden: true };   // чудо уже улучшено до другого
    if (B.special && this.retired(type)) {   // чудо прошлой эпохи: строить нельзя; со склада ставится уже обычным зданием
      return this.stashed(type) ? { ok: true, stashed: true, into: B.retire.into, level: B.retire.level, cost: {}, logos: 0 } : { ok: false, hidden: true };
    }
    if (B.special && this.stashed(type)) return { ok: true, stashed: true, cost: {}, logos: 0 };
    if (B.special && this.built(type)) return { ok: false, done: true, reason: { code: 'builtAlready' } };
    if (B.upgradeOf && !this.owned(B.upgradeOf)) return { ok: false, locked: true, reason: { code: 'needBuilding', type: B.upgradeOf } };
    if (B.near && !this.built(B.near)) return { ok: false, cost: this.buildCost(type), logos: 0, reason: { code: 'needBuilding', type: B.near } };   // римский дом — сначала термы
    const { cost, logos } = this.priceOf(type, mode), upgrade = !!B.upgradeOf;
    const max = this.maxCount(type);
    if (max && this.count(type) >= max) return { ok: false, cost, logos, reason: { code: 'maxCount', max } };
    const reason = this.lackReason(cost, logos);
    if (reason) return { ok: false, cost, logos, poor: true, reason, upgrade };
    return { ok: true, cost, logos, upgrade };
  },

  /** Улучшить чудо (upgradeOf): новое встаёт на место старого — в городе или на складе. */
  upgradeWonder(type) {
    const B = BUILDINGS[type], st = this.buildStatus(type);
    if (!B.upgradeOf || !st.ok) return false;
    const s = this.state, b = s.buildings.find(x => x.type === B.upgradeOf);
    this.pay(st.cost, st.logos);
    if (b) b.type = type;
    else s.stash = s.stash.map(t => t === B.upgradeOf ? type : t);
    this.log('wonderUpgraded', { from: B.upgradeOf, into: type });
    this.fx = this.effects();
    this.save();
    return true;
  },

  canPlaceOn(type, tile) {
    const B = BUILDINGS[type];
    if (!tile || tile.t === 'sea') return false;
    if (this.buildingAt(tile.x, tile.y)) return false;
    if (!B.terrain.includes(tile.t)) return false;
    if (B.coast && !tile.coast) return false;
    if (B.near && !this.sideTiles(tile.x, tile.y).some(t => { const n = this.buildingAt(t.x, t.y); return n && n.type === B.near; })) return false;   // римский дом — стороной к термам
    if (this.goat && this.goat.x === tile.x && this.goat.y === tile.y) return false;
    return true;
  },

  build(type, x, y, mode = 'logos') {
    const st = this.buildStatus(type, mode);
    const tile = this.tile(x, y);
    if (!st.ok || !this.canPlaceOn(type, tile)) return false;
    const s = this.state;
    if (st.stashed) {   // чудо со склада — бесплатно (чудо прошлой эпохи встаёт уже обычным зданием)
      s.stash = s.stash.filter(t => t !== type);
      s.buildings.push(st.into ? { id: s.nextId++, type: st.into, level: st.level, x, y, from: type } : { id: s.nextId++, type, level: 1, x, y });
      this.log('stashBack', { type });
      this.save();
      return true;
    }
    this.pay(st.cost, st.logos);
    s.buildings.push({ id: s.nextId++, type, level: 1, x, y });
    this.log(BUILDINGS[type].special ? 'wonderBuilt' : 'built', { type, epoch: s.epoch });
    this.save();
    return true;
  },

  /** Цена улучшения ДО уровня target (без проверок). */
  upgradeCost(type, target) {
    const B = BUILDINGS[type];
    if (this.needsLogos(target)) return { cost: {}, logos: this.upgradeLogos(type, target) };   // λ-уровень: только λ
    if (B.levelCost) return { cost: this.liveCost(B.levelCost[target] || {}), logos: 0 };   // свои цены уровней (римский дом)
    const k = BALANCE.upCostBase * Math.pow(BALANCE.upCostGrowth, target - 2);   // ×upCostGrowth (1.65) за каждый уровень
    const cost = {};
    for (const [r, v] of Object.entries(this.baseCost(type))) cost[r] = Math.ceil(v * k);
    if (target >= BALANCE.goodsFromLevel) cost.goods = (cost.goods || 0) + Math.ceil(15 * Math.pow(BALANCE.upCostGrowth, target - BALANCE.goodsFromLevel));
    if (target >= BALANCE.copperFromLevel) cost.copper = (cost.copper || 0) + Math.ceil(15 * Math.pow(BALANCE.upCostGrowth, target - BALANCE.copperFromLevel));
    if (target >= BALANCE.bronzeFromLevel && target < BALANCE.ironFromLevel) cost.bronze = (cost.bronze || 0) + Math.ceil(8 * Math.pow(BALANCE.upCostGrowth, target - BALANCE.bronzeFromLevel));
    if (target >= BALANCE.ironFromLevel) cost.iron = (cost.iron || 0) + Math.ceil(30 * Math.pow(BALANCE.upCostGrowth, target - BALANCE.ironFromLevel));
    if (target >= BALANCE.coinFromLevel) cost.silver = (cost.silver || 0) + Math.ceil(60 * Math.pow(BALANCE.upCostGrowth, target - BALANCE.coinFromLevel));
    return { cost: this.liveCost(cost), logos: this.upgradeLogos(type, target) };
  },
  /** λ нужен только на «уровнях за Логос»: 3, 5, 7, 9, 12, 15, 18 (BALANCE.wisdomLevels). */
  needsLogos(target) { return !!BALANCE.wisdomLevels[target]; },
  /** Символический уровень мудрости (3-й, 7-й) — одна маленькая цена для всех. */
  symbolicLevel(target) { const w = BALANCE.wisdomLevels[target]; return !!(w && w.logos); },
  upgradeLogos(type, target) {
    const w = BALANCE.wisdomLevels[target];
    if (!w) return 0;
    return w.logos ? w.logos * (BUILDINGS[type].symbolicMult || 1) : Math.ceil((BUILDINGS[type].lp || 12) * w.lp);
  },

  /** Сведения об улучшении до следующего уровня: цена, хватает ли, причина «нельзя» (кодом). */
  upgradeInfo(b) {
    const B = BUILDINGS[b.type];
    if (B.special || this.obsoleteType(b.type) || this.sunsetType(b.type)) return null;   // устаревшее и доживающее не улучшают — перестраивают или продают
    const target = b.level + 1, maxL = this.maxLevel(b.type);
    if (B.maxLevel && target > B.maxLevel) return { capped: true, target, reason: { code: 'buildingMax', max: B.maxLevel } };   // свой предел здания
    if (target > maxL) {
      // выше предела здание поднимет знание этой эпохи (склады — «Обожжённый кирпич»)
      const more = Object.keys(B.maxLevelTech || {}).find(t => B.maxLevelTech[t] >= target && !this.hasTech(t) && TECH_BY_ID[t].epoch <= this.state.epoch);
      if (more) return { capped: true, target, reason: { code: 'needTech', tech: more } };
      const nextE = EPOCHS.findIndex(e => e.maxLevel > maxL);
      return { capped: true, target, reason: { code: 'levelCap', max: maxL, next: nextE > 0 ? nextE : null, nextMax: nextE > 0 ? EPOCHS[nextE].maxLevel : null } };
    }
    const { cost, logos } = this.upgradeCost(b.type, target);
    // уровню нужно знание: с 13-го — «Серебряная монета» у всех зданий, плюс свои знания у здания (levelTech)
    const need = (target >= BALANCE.coinFromLevel && !this.hasTech(BALANCE.coinTech) ? [0, BALANCE.coinTech] : null)
      || Object.entries(B.levelTech || {}).find(([L, t]) => target >= +L && !this.hasTech(t));
    if (need) return { target, cost, logos, ok: false, reason: { code: 'needTech', tech: need[1] } };
    const reason = this.lackReason(cost, logos);
    return { target, cost, logos, ok: !reason, reason };
  },

  upgrade(b) {
    const up = this.upgradeInfo(b);
    if (!up || !up.ok) return false;
    this.pay(up.cost, up.logos);
    b.level++;
    this.log('upgraded', { type: b.type, epoch: this.state.epoch, level: b.level });
    this.save();
    return true;
  },

  /** Убрать чудо на склад (например, чтобы переставить). */
  stashWonder(b) {
    if (!BUILDINGS[b.type].special) return false;
    const s = this.state;
    s.buildings = s.buildings.filter(x => x !== b);
    s.stash.push(b.type);
    this.log('stashed', { type: b.type });
    this.save();
    return true;
  },
});
