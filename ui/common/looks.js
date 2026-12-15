'use strict';
// ============================================================
//  Облик: какой рисунок из assets/art.js показывать для здания,
//  знания или обряда. Общее для всех HTML-интерфейсов.
// ============================================================

const Looks = {
  /** Префикс рисунков здания: рисунки называются <префикс>0, 1, 2… в порядке появления. */
  ART: {
    house: 'house', field: 'field', goatpen: 'goatpen', lumber: 'lumber', quarry: 'quarry',
    workshop: 'workshop', storehouse: 'store', mine: 'mine', port: 'port', foundry: 'foundry', scribe: 'scribe',
    vineyard: 'vineyard', olivegrove: 'olivegrove', forge: 'forge', thermae: 'thermae', domus: 'domus',
  },

  /** Стадия облика для цвета значка уровня: 3, 5, 7, 9. */
  stage(level) { return level >= 9 ? 4 : level >= 7 ? 3 : level >= 5 ? 2 : level >= 3 ? 1 : 0; },

  /**
   * Облики здания в эпохе: [{ from, icons, form }] — с какого уровня, какие рисунки (первый — главный,
   * второй — поменьше рядом), облик какой эпохи (form: от неё и название).
   * Каждая эпоха рисует только свои верхние уровни, нижние берёт у прошлых:
   *   здание медного века — 1, 3: медный облик; 5: в медном веке оба медных рисунка (нарядный медный), позже — бронзовый базовый;
   *     7: бронзовый нарядный; 9: в бронзовом веке оба бронзовых, в железном — железный базовый; 12: железный нарядный;
   *   здание бронзового века — 1, 3, 5 (оба), 7, 9 (оба); в железном веке 9 — железный базовый, 12 — железный нарядный;
   *   здание железного века — 1, 5, 9.
   * В эллинском Кипре верх снова сдвигается: 12 — эллинский базовый, 15 — эллинский нарядный;
   *   железный облик остаётся на 9-м (у здания железного века — 9-й и 5-й). Облик меняется на уровнях мудрости (за λ).
   * Пара «нарядный + базовый рядом» — только на 5-м и 9-м уровнях (в своей эпохе); на 12-м и 15-м — один рисунок.
   * В Римском Кипре 18-й (пока только у складов, после «Обожжённого кирпича») — эллинская пара: рисунок 15-го впереди, 12-го позади.
   * Нет рисунков следующей эпохи (козий загон уходит с «Виноградарством») — остаётся лучший прошлый облик.
   * Здания Римского Кипра (термы, римский дом) — свои рисунки на 1-м, 3-м и 5-м уровнях.
   */
  looks(type, epoch = Game.state.epoch) {
    const B = BUILDINGS[type], p = this.ART[type], k = i => p + i, has = i => Art.has(k(i));
    const L = (from, icons, form) => ({ from, icons: icons.map(k), form });
    const rome = (a, b) => epoch >= 4 ? [L(18, [b, a], 3)] : [];   // 18-й: рисунок 15-го (b) впереди, 12-го (a) позади
    if (B.epoch === 0) {
      const out = [L(1, [0], 0), L(3, [1], 0)];
      if (epoch === 0) return out.concat(L(5, [1, 0], 0));
      out.push(L(5, [2], 1), L(7, [3], 1));
      if (epoch >= 3 && has(6)) return out.concat(L(9, [4], 2), L(12, [6], 3), L(15, [7], 3), ...rome(6, 7));
      return out.concat(epoch >= 2 && has(4) ? [L(9, [4], 2), L(12, [5], 2)] : [L(9, [3, 2], 1)]);
    }
    if (B.epoch === 1) {
      const out = [L(1, [0], 1), L(3, [1], 1), L(5, [1, 0], 1), L(7, [2], 1)];
      if (epoch >= 3 && has(5)) return out.concat(L(9, [3], 2), L(12, [5], 3), L(15, [6], 3), ...rome(5, 6));
      return out.concat(epoch >= 2 && has(3) ? [L(9, [3], 2), L(12, [4], 2)] : [L(9, [2, 1], 1)]);
    }
    // здание Римского Кипра (термы, римский дом): свой облик на 1-м, 3-м и 5-м уровнях — сколько рисунков есть
    if (B.epoch === 4) return [L(1, [0], 4), ...(has(1) ? [L(3, [1], 4)] : []), ...(has(2) ? [L(5, [2], 4)] : [])];
    if (epoch >= 3 && has(3)) return [L(1, [0], 2), L(5, [1], 2), L(9, [2], 2), L(12, [3], 3), L(15, [4], 3), ...rome(3, 4)];
    return [L(1, [0], 2), L(5, [1], 2), L(9, [2], 2)];
  },
  /** Облик здания на уровне: { from, icons, form }. */
  look(type, level = 1, epoch = Game.state.epoch) {
    const L = this.looks(type, epoch);
    return L.filter(x => x.from <= level).pop() || L[0];
  },
  /** Ключи рисунков здания на уровне (у чуда — его рисунок). */
  icons(type, level = 1, epoch = Game.state.epoch) {
    const B = BUILDINGS[type];
    if (B.special) return [type];
    if (!this.ART[type]) return [];
    return this.look(type, level, epoch).icons;
  },
  /** Смена обликов по всем открытым эпохам: [{ form, from, epoch }] — с какого уровня и в какой эпохе впервые появляется
   *  облик (а с ним и название) эпохи form. Для справки: «Круглая хижина — сначала; Дом из сырцового кирпича — с 5-го…». */
  formsByLevel(type) {
    const B = Cat.bld[type], open = Cat.epochs.filter(E => !E.locked).length, seen = new Set(), out = [];
    if (B.special || !B.forms || !this.ART[type]) return out;
    for (let e = B.epoch; e < open; e++) for (const x of this.looks(type, e)) {
      if (!B.forms[x.form] || seen.has(x.form) || x.from > Cat.epochs[e].maxLevel) continue;
      seen.add(x.form);
      out.push({ form: x.form, from: x.from, epoch: e });
    }
    return out;
  },
  /** Название здания на уровне — по облику: у хижины 1-го уровня и в бронзовом веке медное имя. */
  name(type, level = 1, epoch = Game.state.epoch) {
    const B = Cat.bld[type];
    if (B.special || !B.forms || !this.ART[type]) return Cat.form(type, epoch).name;
    const f = B.forms[this.look(type, level, epoch).form];
    return f ? f.name : Cat.form(type, epoch).name;
  },
  /** Сменился ли облик при переходе на level. */
  newLook(type, level, epoch = Game.state.epoch) {
    return this.icons(type, level, epoch).join() !== this.icons(type, level - 1, epoch).join();
  },

  /** Описание обряда с числами, которые растут с эпохами ({min}, {supply}, {floor} в тексте);
   *  part — 'lore' (рассказ) или 'fx' (что даёт), без него — целиком. {res:k} — название ресурса, {gen:k} — «не меньше {floor} …» (камня / кирпичей). */
  riteDesc(R, part) {
    const m = n => `${n} ${plural(n, 'минуту', 'минуты', 'минут')}`, floor = 30 * (1 + Game.state.epoch);
    return String((part ? R[part] : R.desc) || '').replace('{min}', m(Math.round(Game.ritualDur(R) / 60))).replace('{supply}', m(Game.suppliesSec() / 60)).replace('{floor}', floor)
      .replace(/\{res:(\w+)\}/g, (_, k) => Cat.res[Game.liveKey(k)].name.toLowerCase())   // ушедший ресурс — его преемник
      .replace(/\{gen:(\w+)\}/g, (_, k) => { const x = Cat.res[Game.liveKey(k)]; return x.gen ? plural(floor, ...x.gen) : x.name.toLowerCase(); });
  },
  /** Медальон знания и обряда. */
  techIcon(T) { return Art.svg('t_' + T.id); },
  riteIcon(R) { const k = 'r_' + R.id; return Art.has(k) ? Art.svg(k) : Lex.rite[R.id].icon; },
};
