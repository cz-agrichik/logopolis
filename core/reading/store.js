'use strict';
// ============================================================
//  ReaderStore — хранилище читалки библиотеки (library/). Единственный, кто знает её ключи и форматы в хранилище
//  браузера: колода карточек слов, «Мои тексты» (и их пределы), мой уровень, поля, озвучка; снимок для аккаунта
//  (snapshot / apply / summary — как Learn.snapshot / fromSnapshot); что учится и выучено в игре — по сохранению обучения.
//  Через него ходят читалка и полка (library/), «Слова из чтения» игры (ui/desktop/school.js) и аккаунт (platform/account.js).
//
//  ReaderStore(storage): storage — как localStorage (getItem / setItem / removeItem): в браузере — он сам, в тестах —
//  подделка; null — хранилища нет. Чтение не бросает: испорчено или недоступно — пусто (кроме deck.load: читалке надо
//  знать, что карточки не прочитались). Запись бросает (приватный режим, нет места, предел) — это ловит страница.
//  Свои ошибки — с кодом (error.code: noStorage, format, tooLong, tooMany, notBackupJson, notBackup, noGreek),
//  текст по коду — в content/ru/library.js (LibText.own.errorText).
//  Форматы не менять: они лежат в браузерах читателей и в аккаунтах.
// ============================================================

const ReaderStore = (() => {
  // уровни — core/reading/words.js (в Node — require)
  const W = typeof ReaderWords !== 'undefined' ? ReaderWords : require('./words.js');
  /** Ключи. Порядок — для raw(): по нему аккаунт видит, что читалка что-то поменяла. */
  const KEYS = {
    texts: 'greek-reader:own-texts:v1',     // «Мои тексты»: { version: 1, texts: { id: { id, title, text, created, updated, stats } } }
    deck: 'greek-reader:deck:v2',           // карточки слов: { version: 2, cards: { ключ: карточка } }
    level: 'greek-reader:my-level',         // мой уровень: 'A1'…'C2' ('' — по колодам игры)
    margin: 'greek-reader:margin-notes',    // заметки на полях: 'off' — выключены
  };
  // прежние версии: один свой текст без названия; список лемм вместо карточек
  const LEGACY = { text: 'greek-reader:own-text', lemmas: 'greek-reader:remembered-lemmas:v1' };
  const GAME_KEY = 'greekgame.learn.v1';   // сохранение обучения игры (Learn.KEY) — только читаем
  // тур по читалке (library/tour.js) — не в KEYS: в аккаунт не едет. { on: true, done: [шаги], n0 } — идёт
  // (n0 — сколько было карточек на старте); { finished: true } — пройден; { skipped: true } — пропущен. Игра ждёт его в туре по учёбе.
  const TOUR_KEY = 'greek-reader:tour';
  // произносить слово сразу, как нажали (library/reader.js) — не в KEYS: настройка этого устройства, в аккаунт не едет. 'off' — только по кнопке 🔊
  const SAY_KEY = 'greek-reader:say';
  const LEVELS = W.LEVELS;
  /** Статус слова в игре: чем дальше, тем больше. */
  const RANK = { new: 1, learning: 2, learned: 3 };
  /** Самый продвинутый из статусов («выучено» главнее «учится», пустое — ничего). */
  const bestStatus = (...list) => list.reduce((a, b) => (RANK[b] || 0) > (RANK[a] || 0) ? b : a, '');
  /** Пределы «Моих текстов»: сколько текстов и сколько знаков в одном (глава книги — 30–60 тысяч). */
  const LIMITS = { texts: 30, chars: 100000 };
  /** Свой текст длиннее (читалка и так не даёт больше LIMITS.chars) в аккаунт не идёт — живёт только в этом браузере. */
  const SYNC_MAX_CHARS = 300000;
  const BACKUP_APP = 'logos-own-texts';

  const fail = (code, extra) => Object.assign(new Error(code), { code }, extra);
  const hasGreek = text => /[Ͱ-Ͽἀ-῿]/.test(String(text || ''));
  /** Название по умолчанию — первая непустая строка (до 60 символов); '' — непустых строк нет. */
  function titleOf(text) {
    const first = String(text || '').split('\n').map(line => line.trim()).find(Boolean) || '';
    const chars = Array.from(first);
    return chars.length > 60 ? `${chars.slice(0, 57).join('')}…` : first;
  }
  /** Отпечаток (FNV-1a и длина): по нему видно, поменялся ли текст, без скачивания. Тот же JSON, что уходит в документ текста. */
  function hash(json) {
    let h = 0x811c9dc5;
    for (let i = 0; i < json.length; i++) { h ^= json.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return json.length.toString(36) + '-' + h.toString(36);
  }
  /** Сводка снимка для экрана выбора при входе: сколько своих текстов и карточек слов. */
  const summary = v => ({ texts: Object.keys((v && v.texts) || {}).length, cards: Object.keys((v && v.deck) || {}).length });
  /** В снимке ничего нет (уровень и поля без текстов и карточек — не в счёт). */
  const isEmpty = v => !v || (!Object.keys(v.texts || {}).length && !Object.keys(v.deck || {}).length);

  function open(storage) {
    const get = key => { if (!storage) return null; try { return storage.getItem(key); } catch (e) { return null; } };
    const json = key => { try { return JSON.parse(get(key) || 'null'); } catch (e) { return null; } };
    const set = (key, value) => { if (!storage) throw fail('noStorage'); storage.setItem(key, value); };
    const remove = key => { if (storage) storage.removeItem(key); };

    // ---------- «Мои тексты» ----------
    const readTexts = () => { const db = json(KEYS.texts); return db && db.texts && typeof db.texts === 'object' ? db : { version: 1, texts: {} }; };
    const writeTexts = db => set(KEYS.texts, JSON.stringify(db));
    const tooLong = text => String(text).length > LIMITS.chars;
    const newId = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const clean = item => ({
      id: String(item.id), title: String(item.title || titleOf(item.text)), text: String(item.text),
      created: String(item.created || item.updated || new Date().toISOString()),
      updated: String(item.updated || item.created || new Date().toISOString()),
      stats: item.stats && typeof item.stats === 'object' ? item.stats : null,
    });
    const texts = {
      list: () => Object.values(readTexts().texts).sort((a, b) => String(b.updated).localeCompare(String(a.updated))),
      get: id => readTexts().texts[id] || null,
      /** Сохранить новый (без id) или исправленный текст; stats — сводка разбора для полки. Предел — tooLong / tooMany (limit: true). */
      put({ id, title, text, stats }) {
        const db = readTexts();
        const old = id && db.texts[id];
        if (tooLong(text)) throw fail('tooLong', { limit: true, max: LIMITS.chars });
        if (!old && Object.keys(db.texts).length >= LIMITS.texts) throw fail('tooMany', { limit: true, max: LIMITS.texts });
        const now = new Date().toISOString();
        const item = clean({ id: old ? id : newId(), title: String(title || '').trim() || titleOf(text), text,
          created: old ? old.created : now, updated: now, stats: stats || null });
        db.texts[item.id] = item;
        writeTexts(db);
        return item;
      },
      /** Обновить только сводку разбора (stats) — без «изменён»: полка пересчитывает её, когда меняется словарь сайта. */
      setStats(id, stats) {
        const db = readTexts();
        if (!db.texts[id]) return false;
        db.texts[id].stats = stats && typeof stats === 'object' ? stats : null;
        writeTexts(db);
        return true;
      },
      remove(id) {
        const db = readTexts();
        const removed = db.texts[id] || null;
        if (removed) { delete db.texts[id]; writeTexts(db); }
        return removed;
      },
      restore(item) {
        const db = readTexts();
        db.texts[item.id] = clean(item);
        writeTexts(db);
      },
      /** Прежняя версия хранила один текст без названия — переносим его в список (один раз). */
      migrate() {
        const legacy = get(LEGACY.text);
        if (!legacy) return null;
        const item = hasGreek(legacy) ? texts.put({ text: legacy }) : null;
        remove(LEGACY.text);
        return item;
      },
      /** Копия всех текстов одним файлом JSON. */
      exportJson: () => JSON.stringify({ app: BACKUP_APP, version: 1, exported: new Date().toISOString(), texts: texts.list() }, null, 2),
      /** Загрузка файла: копия (.json) — добавляет новые тексты и обновляет те, что в копии свежее;
       *  обычный текст (.txt) — новый текст с названием по имени файла. Возвращает { added, updated, skipped, limited }:
       *  limited — сколько текстов из копии не взяли из-за пределов (LIMITS). */
      importFile(name, content) {
        const out = { added: 0, updated: 0, skipped: 0, limited: 0 };
        if (/\.json$/i.test(name)) {
          let parsed;
          try { parsed = JSON.parse(content); } catch (error) { throw fail('notBackupJson'); }
          if (!parsed || parsed.app !== BACKUP_APP || !Array.isArray(parsed.texts)) throw fail('notBackup');
          const db = readTexts();
          for (const item of parsed.texts) {
            if (!item || !item.id || !hasGreek(item.text)) { out.skipped += 1; continue; }
            const have = db.texts[item.id];
            if (tooLong(item.text) || (!have && Object.keys(db.texts).length >= LIMITS.texts)) { out.limited += 1; continue; }
            if (!have) { db.texts[item.id] = clean(item); out.added += 1; }
            else if (String(item.updated) > String(have.updated)) { db.texts[item.id] = clean(item); out.updated += 1; }
            else out.skipped += 1;
          }
          writeTexts(db);
          return out;
        }
        if (!hasGreek(content)) throw fail('noGreek', { file: String(name) });
        texts.put({ title: String(name).replace(/\.[^.]+$/, ''), text: content });
        out.added = 1;
        return out;
      },
    };

    // ---------- карточки слов ----------
    const deck = {
      /** Карточки как есть ({} — нет или испорчены) — для игры и аккаунта. */
      cards() { const d = json(KEYS.deck); return d && d.cards && typeof d.cards === 'object' ? d.cards : {}; },
      /** Для читалки: { cards, legacy } или null (карточек нет). legacy — перенесены из прежней версии (список лемм):
       *  их надо сохранить (deck.save). Хранилище недоступно или испорчено — исключение. */
      load(now = new Date().toISOString()) {
        if (!storage) throw fail('noStorage');
        const saved = storage.getItem(KEYS.deck);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (!parsed || typeof parsed.cards !== 'object') throw fail('format');
          return { cards: parsed.cards, legacy: false };
        }
        const old = JSON.parse(storage.getItem(LEGACY.lemmas) || '[]');
        if (!Array.isArray(old) || !old.length) return null;
        const cards = {};
        for (const key of old) if (typeof key === 'string' && key) cards[key] = { key, head: key, status: 'learning', addedAt: now, needsDetails: true };
        return { cards, legacy: true };
      },
      save(cards) { set(KEYS.deck, JSON.stringify({ version: 2, cards })); },
    };

    // ---------- мой уровень, поля, озвучка ----------
    const level = {
      /** Выбранный в читалке уровень или '' (не выбран — по колодам игры). */
      get() { const v = get(KEYS.level) || ''; return LEVELS.includes(v) ? v : ''; },
      set(v) { set(KEYS.level, v); },
    };
    const margin = {
      on: () => get(KEYS.margin) !== 'off',
      set(on) { set(KEYS.margin, on ? 'on' : 'off'); },
    };
    /** Озвучка сразу при нажатии на слово: по умолчанию включена. */
    const say = {
      on: () => get(SAY_KEY) !== 'off',
      set(on) { set(SAY_KEY, on ? 'on' : 'off'); },
    };
    /** Тур по читалке: состояние (null — не начинали) и запись. Не записалось — не страшно: тур просто начнётся заново. */
    const tour = {
      get() { const v = json(TOUR_KEY); return v && typeof v === 'object' ? v : null; },
      set(v) { try { set(TOUR_KEY, JSON.stringify(v)); } catch (e) { /* хранилище недоступно */ } },
      /** Пройден или пропущен — игре можно идти дальше. */
      over() { const v = this.get(); return !!(v && (v.finished || v.skipped)); },
    };

    /** Что учится и выучено в игре — по сохранению обучения: { words: Map(ключ слова → new | learning | learned), level }.
     *  Прогресс — у слова (ключ — wordKey, как Decks.wordKey); level — самая высокая включённая встроенная колода. */
    function game(wordKey = W.wordKey) {
      const words = new Map();
      const state = json(GAME_KEY);
      if (!state || !Array.isArray(state.decks)) return { words, level: '' };
      const progress = state.progress || {}, byWord = state.v >= 2;   // до v2 прогресс был у карточки
      const put = (key, status) => { if (!words.has(key) || RANK[status] > RANK[words.get(key)]) words.set(key, status); };
      const statusOf = p => p ? (p.rev >= 0 ? 'learned' : 'learning') : '';
      if (byWord) for (const [key, p] of Object.entries(progress)) if (p) put(key, statusOf(p));
      let best = -1;
      for (const d of state.decks) {
        const m = d.builtin && /^([ab][12])-/.exec(d.id || '');
        if (d.active && m) best = Math.max(best, LEVELS.indexOf(m[1].toUpperCase()));
        for (const card of d.cards || []) {
          const key = wordKey(card.front), p = byWord ? null : progress[card.id];
          if (p) put(key, statusOf(p));
          else if (!d.reading) put(key, 'new');   // «новое» — только из колод игры: «Слова из чтения» — это карточки читалки
        }
      }
      return { words, level: best >= 0 ? LEVELS[best] : '' };
    }

    // ---------- аккаунт ----------
    const hashes = new Map();   // id → { key, hash }: не считать отпечаток заново, пока текст не менялся
    return {
      texts, deck, level, margin, say, game, tour,
      /** Снимок для аккаунта: { texts: { id: { title, updated, hash } }, deck, level, margin }; null — хранилища нет.
       *  Сами тексты — ownTexts(), по документу на текст; длиннее SYNC_MAX_CHARS — не берём. */
      snapshot() {
        if (!storage) return null;
        try { storage.getItem(KEYS.deck); } catch (e) { return null; }
        const index = {};
        for (const [id, t] of Object.entries(readTexts().texts)) {
          if (!t || typeof t.text !== 'string' || t.text.length > SYNC_MAX_CHARS) continue;
          const key = `${t.updated}|${t.text.length}|${t.title}`;
          let c = hashes.get(id);
          if (!c || c.key !== key) hashes.set(id, c = { key, hash: hash(JSON.stringify(t)) });
          index[id] = { title: String(t.title || ''), updated: String(t.updated || ''), hash: c.hash };
        }
        return { texts: index, deck: deck.cards(), level: get(KEYS.level) || '', margin: get(KEYS.margin) || '' };
      },
      /** Свои тексты целиком: { id: текст }. */
      ownTexts: () => readTexts().texts,
      /** Снимок из аккаунта — сюда: тексты из оглавления (скачанные — got, остальные уже здесь), карточки, уровень, поля.
       *  Свои тексты длиннее SYNC_MAX_CHARS живут только здесь — остаются. */
      apply(v, got = {}) {
        if (!v || !storage) return;
        const have = readTexts().texts, next = {};
        for (const id of Object.keys(v.texts || {})) if (got[id] || have[id]) next[id] = got[id] || have[id];
        for (const [id, t] of Object.entries(have)) if (!(id in next) && t && typeof t.text === 'string' && t.text.length > SYNC_MAX_CHARS) next[id] = t;
        const put = (k, val) => { if (val) set(k, val); else remove(k); };
        put(KEYS.texts, JSON.stringify({ version: 1, texts: next }));
        put(KEYS.deck, JSON.stringify({ version: 2, cards: v.deck || {} }));
        put(KEYS.level, v.level || '');
        put(KEYS.margin, v.margin || '');
      },
      /** Всё хранилище читалки одной строкой — по ней видно, поменялось ли что-то (null — хранилища нет). */
      raw() {
        if (!storage) return null;
        try { return Object.values(KEYS).map(k => storage.getItem(k)).join('\u0001'); } catch (e) { return null; }
      },
    };
  }

  /** Резервная копия колоды — файл JSON. */
  const deckBackup = cards => JSON.stringify({ version: 2, exported: new Date().toISOString(), cards }, null, 2);
  /** Карточки из копии, которых в колоде cards ещё нет: { add: { ключ: карточка }, added }. Не копия — исключение (code 'format'). */
  function deckRestore(cards, text) {
    const parsed = JSON.parse(String(text));
    const incoming = parsed && parsed.cards;
    if (!incoming || typeof incoming !== 'object') throw fail('format');
    const add = {};
    for (const [key, card] of Object.entries(incoming)) if (card && typeof card === 'object' && !cards[key]) add[key] = card;
    return { add, added: Object.keys(add).length };
  }

  return Object.assign(open, { KEYS, GAME_KEY, TOUR_KEY, SAY_KEY, LEVELS, LIMITS, SYNC_MAX_CHARS, hasGreek, titleOf, hash, summary, isEmpty, bestStatus, deckBackup, deckRestore });
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ReaderStore;
