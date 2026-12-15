'use strict';
// ============================================================
//  Город: состояние, карта, сохранение, справочные функции.
//  Обучение хранится отдельно — core/learning/learn.js.
// ============================================================

const Game = {
  state: null,
  KEY: 'greekgame.city.v1',
  map: [],
  rates: {}, eff: 1, cap: 0, need: 0, storage: 0, fx: null,
  goat: null,   // { x, y, ttl } — беглая коза на карте

  newState() {
    const res = {};
    for (const k of RES_KEYS) res[k] = 0;
    Object.assign(res, { food: 80, wood: 70, stone: 30 });
    const s = {
      v: 2, epoch: 0, res,
      logos: 0, logosEarned: 0,
      pop: 2, popAcc: 0, starveAcc: 0,
      techs: [], buildings: [], nextId: 1,
      buffs: {}, cooldowns: {}, readyAt: {}, stash: [],
      stats: { goats: 0, gathered: {}, rites: 0 },
      tutorial: { offer: true },   // новой игре предлагаем обучение (core/city/tutorial.js)
      timers: { goat: 40, raid: null, ship: null }, ship: null,
      log: [], lastSave: Date.now(), finished: false,
    };
    const dist = t => Math.hypot(t.x - 10, t.y - 5);
    const home = this.map.filter(t => t.t === 'plain' && !t.coast).sort((a, b) => dist(a) - dist(b))[0];
    s.buildings.push({ id: s.nextId++, type: 'house', level: 1, x: home.x, y: home.y });
    const pen = this.map.filter(t => t.t === 'hill' || t.t === 'forest').sort((a, b) => dist(a) - dist(b))[0];
    s.buildings.push({ id: s.nextId++, type: 'goatpen', level: 1, x: pen.x, y: pen.y });
    return s;
  },

  genMap() {
    const map = [];
    for (let y = 0; y < MAP_H; y++) {
      const row = (MAP_ROWS[y] + '~'.repeat(MAP_W)).slice(0, MAP_W);
      for (let x = 0; x < MAP_W; x++) {
        let ch = row[x];
        if (x === 0 || y === 0 || x === MAP_W - 1 || y === MAP_H - 1) ch = '~';
        const t = ch === '~' ? 'sea' : ch === 'F' ? 'forest' : ch === 'H' ? 'hill' : 'plain';
        map.push({ x, y, t, coast: false });
      }
    }
    this.map = map;
    for (const tile of map) {
      if (tile.t === 'sea') continue;
      tile.coast = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
        const n = this.tile(tile.x + dx, tile.y + dy);
        return n && n.t === 'sea';
      });
    }
  },

  tile(x, y) {
    if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return null;
    return this.map[y * MAP_W + x];
  },

  // ---------- сохранение ----------
  /**
   * Хранилище подставляет платформа (см. platform/): { load(key), save(key, text), remove(key), restart() }.
   * Без него игра работает, но ничего не сохраняет (так ядро можно гонять в тестах).
   */
  io: null,

  /** Город из старого общего сохранения (до разделения на город и обучение). */
  fromLegacy(old) {
    const s = Object.assign({}, old);
    for (const k of ['decks', 'progress', 'settings', 'learnLog']) delete s[k];
    s.stats = { goats: (old.stats || {}).goats || 0 };
    return s;
  },

  /** Загрузить город или null. legacy — разобранное старое общее сохранение, если своего ещё нет. */
  load(legacy = null) {
    try {
      const raw = this.io && this.io.load(this.KEY);
      const s = raw ? JSON.parse(raw) : legacy && legacy.v === 2 ? this.fromLegacy(legacy) : null;
      if (!s || s.v !== 2) return null;
      for (const k of RES_KEYS) if (typeof s.res[k] !== 'number') s.res[k] = 0;
      s.timers = s.timers || { goat: 40, raid: null };
      s.ship = s.ship || null;
      s.stats = s.stats || {};
      s.stats.goats = s.stats.goats || 0;
      s.buffs = s.buffs || {};
      s.cooldowns = s.cooldowns || {};
      s.readyAt = s.readyAt || {};
      s.stash = s.stash || [];
      if (s.finished && EPOCHS[s.epoch] && !EPOCHS[s.epoch].locked) s.finished = false;   // эпоха, бывшая концом прототипа, теперь открыта
      s.log = s.log || [];
      s.techs = s.techs.map(t => t === 'picrolite' ? 'carving' : t);   // переименование v2 → v3
      const st = this.state; this.state = s; this.retireWonders(); this.state = st;   // старые сохранения: чудеса прошлой эпохи
      return s;
    } catch (e) { return null; }
  },
  save() {
    if (this.resetting || !this.state) return;   // после сброса не пересохраняем старую игру
    this.state.lastSave = Date.now();
    if (this.io) this.io.save(this.KEY, JSON.stringify(this.state));
  },
  /** Город без прогресса — как только что начатый (newState): эпоха первая, знаний и Логоса нет, стоят только
   *  стартовые хижина и загон 1-го уровня. Терять в нём нечего: при входе в аккаунт город оттуда возьмём без вопросов. */
  isNewCity(s) {
    if (!s) return true;
    const b = s.buildings || [];
    return !s.epoch && !(s.techs || []).length && !s.logosEarned && !s.logos && !(s.stash || []).length
      && b.length <= 2 && b.every(x => (x.type === 'house' || x.type === 'goatpen') && x.level === 1);
  },
  /** Новая игра: город, знания и Логос — с нуля. Обучение хранится отдельно и не трогается. */
  newGame() {
    const s = this.newState();
    s.introPending = true;
    s.tutorial = { on: false, veteran: true, done: [] };   // игру уже знают: обучение не предлагаем (пройти можно во вкладке «Эпоха»)
    const old = this.state || {};   // вид («Только учёба») и тур по учёбе — не про город: остаются (core/city/tutorial.js)
    if (old.view) s.view = old.view;
    if (old.tour) s.tour = old.tour;
    this.state = s;
    this.save();
    this.resetting = true;
    if (this.io) this.io.restart();
  },

  /** Запись в летопись: код события и параметры (текст — в content/ru/messages.js). */
  log(k, p = {}) {
    this.state.log.unshift({ t: Date.now(), k, p });
    this.state.log.length = Math.min(this.state.log.length, 30);
    Bus.emit('log', { entry: this.state.log[0] });
  },

  // ---------- справочные функции ----------
  hasTech(id) { return this.state.techs.includes(id); },
  buildingAt(x, y) { return this.state.buildings.find(b => b.x === x && b.y === y); },
  count(type) { return this.state.buildings.filter(b => b.type === type).length; },
  /** Чудо type улучшено до другого (Святилище богини → Святилище Афродиты): улучшение стоит в городе или на складе. */
  upgradedFrom(type) {
    const up = t => { for (let B = BUILDINGS[t], g = 0; B && B.upgradeOf && g < 5; B = BUILDINGS[B.upgradeOf], g++) if (B.upgradeOf === type) return true; return false; };
    return this.state.buildings.some(b => up(b.type)) || (this.state.stash || []).some(up);
  },
  /** Чудо есть в городе — само или в улучшенном виде (для обрядов, которые его требуют). */
  hasWonder(type) {
    return this.built(type) || this.state.buildings.some(b => { for (let B = BUILDINGS[b.type], g = 0; B && B.upgradeOf && g < 5; B = BUILDINGS[B.upgradeOf], g++) if (B.upgradeOf === type) return true; return false; });
  },
  /** Чудо, чьё время прошло: оно уже стало обычным зданием (BUILDINGS[type].retire) — с эпохи retire.epoch или после знания retire.tech. */
  retired(type) { const r = BUILDINGS[type].retire; return !!r && (r.epoch != null ? this.state.epoch >= r.epoch : this.hasTech(r.tech)); },
  /** Превратить прошедшие чудеса эпохи в обычные здания. Возвращает [[чудо, здание, уровень]]. */
  retireWonders() {
    const out = [];
    for (const b of this.state.buildings) {
      if (!this.retired(b.type)) continue;
      const r = BUILDINGS[b.type].retire;
      out.push([b.type, r.into, r.level]);
      b.from = b.type; b.type = r.into; b.level = r.level;
    }
    return out;
  },
  built(type) { return this.count(type) > 0; },
  /** Чудо убрано на склад: не стоит на карте, бонусы не действуют, но поставить можно бесплатно. */
  stashed(type) { return (this.state.stash || []).includes(type); },
  owned(type) { return this.built(type) || this.stashed(type); },
  /** Предел уровня: эпохи — или здания type, если знание подняло его выше (maxLevelTech: склады после «Обожжённого кирпича»). */
  maxLevel(type) {
    let m = 1;
    for (let e = this.state.epoch; e >= 0; e--) if (EPOCHS[e].maxLevel) { m = EPOCHS[e].maxLevel; break; }
    for (const [t, L] of Object.entries((type && BUILDINGS[type] && BUILDINGS[type].maxLevelTech) || {})) if (L > m && this.hasTech(t)) m = L;
    if (type && BUILDINGS[type] && BUILDINGS[type].maxLevel) m = Math.min(m, BUILDINGS[type].maxLevel);   // свой предел (термы — 1, римский дом — 5)
    return m;
  },

  /** Облик здания в эпохе (структура: capBonus). Название и значок облика — в словаре. */
  form(type, epoch = this.state.epoch) {
    const B = BUILDINGS[type];
    if (B.special || !B.forms) return {};
    for (let e = Math.min(epoch, B.forms.length - 1); e >= 0; e--) if (B.forms[e]) return B.forms[e];
    return B.forms.find(Boolean);
  },

  addLogos(n) {
    this.state.logos += n;
    this.state.logosEarned += n;
  },
};
