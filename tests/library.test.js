'use strict';
// Библиотека: разбор своего текста по словарю сайта (core/reading/owntext.js) и данные на диске.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
globalThis.LibText = require('../content/ru/library.js');   // как на странице: тексты подключены раньше
const Own = require('../core/reading/owntext.js');
const ReaderStore = require('../core/reading/store.js');
const memStorage = (mem = {}) => ({ mem, getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } });
const LIB = path.join(__dirname, '..', 'library');
const readJs = file => { const s = fs.readFileSync(path.join(LIB, file), 'utf8'); return JSON.parse(s.slice(s.indexOf('{'), s.trimEnd().replace(/;$/, '').lastIndexOf('}') + 1)); };

const dict = () => ({
  forms: {
    'έριξε': ['ρίχνω', 'VERB', 'Tense=Past', 'бросил'], 'ρίχνει': ['ρίχνω', 'VERB', '', 'бросает'],
    'μια': ['ένας', 'DET', '', '(артикль)'], 'ματιά': ['ματιά', 'NOUN', '', 'взгляд'],
    'καμιά': ['καμιά', 'DET', '', 'какой-нибудь'], 'φορά': ['φορά', 'NOUN', '', 'раз'],
    'σε': ['σε', 'ADP', '', 'в'], 'ήταν': ['είμαι', 'AUX', '', 'был'], 'οδοσ': ['η οδός', 'NOUN', '', 'улица'],
  },
  lemmas: { 'ρίχνω': { head: 'ρίχνω', ru: 'бросать' }, 'ματιά': { head: 'η ματιά', ru: 'взгляд' } },
  phrases: [[['ρίχνω', 'ένας', 'ματιά'], 'ρίχνω μια ματιά', 'взглянуть'], [['καμιά', 'φορά'], 'καμιά φορά', 'иногда']],
});
const form = (d, w) => Array.from(d.text).slice(w.start, w.end).join('');

test('свой текст: слова, предложения, элизия, ударения, имена', () => {
  const d = Own.build('Ο Νίκος έριξε μια γρήγορη ματιά. Καμιά φορά;\nΣ\' αυτή την ΟΔΟΣ ηταν ήσυχα…', dict());
  assert.deepStrictEqual(d.sentences.map(([a, b]) => Array.from(d.text).slice(a, b).join('')),
    ['Ο Νίκος έριξε μια γρήγορη ματιά.', 'Καμιά φορά;', 'Σ\' αυτή την ΟΔΟΣ ηταν ήσυχα…']);
  const by = Object.fromEntries(d.words.map(w => [form(d, w), w]));
  assert.ok(by['Νίκος'].unknown && by['γρήγορη'].unknown);
  assert.strictEqual(by['έριξε'].key, 'ρίχνω'); assert.strictEqual(by['έριξε'].seen, 'бросил');
  assert.strictEqual(by['Σ\''].key, 'σε', 'элизия σ\' → σε');
  assert.strictEqual(by['ΟΔΟΣ'].key, 'η οδός', 'заглавные и конечная сигма');
  assert.ok(by['ηταν'].guess && by['ηταν'].key === 'είμαι', 'без ударения — по форме без ударений');
  assert.deepStrictEqual(d.meta, { source: 'own', complete: true, known: 8, guessed: 1, total: 14 });
  assert.ok(d.words.every(w => w.s >= 0 && w.start >= d.sentences[w.s][0] && w.end <= d.sentences[w.s][1]));
});

test('свой текст: обороты по леммам, с промежутком, только внутри предложения', () => {
  const d = Own.build('Ρίχνει μια γρήγορη ματιά. Έριξε μια. Ματιά! Καμιά φορά.', dict());
  assert.deepStrictEqual(d.phrases.map(p => [p[0].map(i => form(d, d.words[i])), p[1]]),
    [[['Ρίχνει', 'μια', 'ματιά'], 'ρίχνω μια ματιά'], [['Καμιά', 'φορά'], 'καμιά φορά']]);
  const far = Own.build('Έριξε μια πολύ πολύ πολύ μεγάλη ματιά.', dict());
  assert.strictEqual(far.phrases.length, 0, 'больше двух чужих слов внутри — не оборот');
});

test('библиотека: каталог и словарь сайта на месте; в словаре нет предложений книг', () => {
  const cat = readJs('catalog.js'), dict = readJs('dict.js');
  assert.ok(cat.books.length >= 1 && cat.books.every(b => b.license), 'у книги сайта есть license');
  for (const b of cat.books) assert.ok(fs.existsSync(path.join(LIB, 'books', b.id + '.js')), b.id);
  const { stamp, ...counts } = cat.dict;
  assert.deepStrictEqual(counts, { forms: Object.keys(dict.forms).length, lemmas: Object.keys(dict.lemmas).length, phrases: dict.phrases.length });
  assert.match(stamp, /^[0-9a-f]{10}$/, 'отметка словаря — для кеша dict.js и пересчёта «Моих текстов»');
  for (const [f, a] of Object.entries(dict.forms)) {
    assert.strictEqual(f, Own.fold(f), 'ключ формы — как fold()');
    assert.ok(!/PROPN/.test(a[1]), 'имя собственное в словаре: ' + f);
  }
  assert.ok(dict.phrases.every(p => p[0].length >= 2 && p[0].length <= 5));
  // уровни: «B1», «A2–B1» (соседние), «?» или нет поля
  const LEVEL = /^(\?|(A1|A2|B1|B2|C1|C2)|A1–A2|A2–B1|B1–B2|B2–C1|C1–C2)$/;
  for (const [k, e] of Object.entries(dict.lemmas)) if (e.level != null) assert.match(e.level, LEVEL, 'уровень леммы ' + k);
  for (const p of dict.phrases) if (p[3] != null && p[3] !== '') assert.match(p[3], LEVEL, 'уровень оборота ' + p[1]);
  assert.ok(!('sentences' in dict) && !('text' in dict));
});

test('уровень на полке — тот же расчёт, что в читалке: числа слов по уровням в каталоге = подсчёт читалки по книге', () => {
  const shelves = [['catalog.js', 'books']];
  if (fs.existsSync(path.join(LIB, 'local', 'catalog.js'))) shelves.push(['local/catalog.js', 'local/books']);   // личная полка — только числа
  for (const [catalog, dir] of shelves) {
    for (const b of readJs(catalog).books) {
      const counted = Own.countLevels(readJs(`${dir}/${b.id}.js`));
      assert.deepStrictEqual(b.levels, counted, `${b.id}: пересобрать каталог (tools\\library\\convert.bat --all --offline)`);
      assert.ok(!('estimate' in b), 'уровень полка считает сама (OwnText.levelOf), оценки в каталоге нет');
    }
  }
});

test('мои тексты: хранилище в браузере — сохранить, править, удалить, вернуть, перенос старого, копия и загрузка', () => {
  const mem = {};
  const storage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
  mem['greek-reader:own-text'] = 'Παλιό κείμενο.';
  const S = ReaderStore(storage).texts;
  assert.strictEqual(S.migrate().title, 'Παλιό κείμενο.');
  assert.ok(!('greek-reader:own-text' in mem) && S.migrate() === null, 'старый ключ перенесён один раз');
  const a = S.put({ title: '', text: 'Πρώτη γραμμή\nκαι άλλη', stats: { known: 3, total: 4, phrases: 0 } });
  assert.strictEqual(a.title, 'Πρώτη γραμμή', 'название по умолчанию — первая строка');
  assert.ok(S.setStats(a.id, { known: 4, total: 4, dict: 'x' }) && S.get(a.id).updated === a.updated && S.get(a.id).stats.dict === 'x',
    'сводку полка пересчитывает без «изменён»');
  assert.strictEqual(S.setStats('нет', {}), false);
  const b = S.put({ id: a.id, title: 'Моё', text: 'Νέο κείμενο' });
  assert.strictEqual(b.id, a.id); assert.strictEqual(b.created, a.created); assert.strictEqual(S.get(a.id).title, 'Моё');
  assert.strictEqual(S.list().length, 2);
  const removed = S.remove(a.id); assert.strictEqual(S.list().length, 1);
  S.restore(removed); assert.strictEqual(S.get(a.id).text, 'Νέο κείμενο');
  // копия → в чистый браузер; повторная загрузка ничего не дублирует; свежая правка из копии обновляет
  const backup = S.exportJson();
  const mem2 = {};
  const S2 = ReaderStore(memStorage(mem2)).texts;
  assert.deepStrictEqual(S2.importFile('copy.json', backup), { added: 2, updated: 0, skipped: 0, limited: 0 });
  assert.deepStrictEqual(S2.importFile('copy.json', backup), { added: 0, updated: 0, skipped: 2, limited: 0 });
  const newer = JSON.parse(backup); newer.texts[0].text = 'Αλλαγμένο'; newer.texts[0].updated = '2999-01-01T00:00:00.000Z';
  assert.deepStrictEqual(S2.importFile('copy.json', JSON.stringify(newer)), { added: 0, updated: 1, skipped: 1, limited: 0 });
  assert.deepStrictEqual(S2.importFile('Σημειώσεις.txt', 'Ένα κείμενο.'), { added: 1, updated: 0, skipped: 0, limited: 0 });
  assert.ok(S2.list().some(t => t.title === 'Σημειώσεις'));
  assert.throws(() => S2.importFile('x.json', '{"texts": []}'), e => e.code === 'notBackup' && /не копия/.test(LibText.own.errorText(e)));
  assert.throws(() => S2.importFile('x.json', 'не json'), e => e.code === 'notBackupJson');
  assert.throws(() => S2.importFile('ru.txt', 'по-русски'), e => e.code === 'noGreek' && LibText.own.errorText(e) === 'В файле «ru.txt» нет греческого текста.');
  // пределы: не больше LIMITS.texts текстов, каждый до LIMITS.chars знаков (и при вставке, и при загрузке копии)
  const big = 'α'.repeat(ReaderStore.LIMITS.chars + 1);
  assert.throws(() => S2.put({ text: big }), e => e.limit && e.code === 'tooLong' && /100 000/.test(LibText.own.errorText(e)));
  assert.ok(S2.put({ text: 'α'.repeat(ReaderStore.LIMITS.chars) }), 'ровно предел — можно');
  while (S2.list().length < ReaderStore.LIMITS.texts) S2.put({ text: 'Κείμενο ' + S2.list().length });
  assert.throws(() => S2.put({ text: 'Ακόμα ένα' }), e => e.limit && e.code === 'tooMany' && /не больше 30/.test(LibText.own.errorText(e)));
  const one = S2.list()[0]; assert.ok(S2.put({ id: one.id, text: 'Διορθωμένο' }), 'править свой — можно и на пределе');
  const extra = { app: 'logos-own-texts', version: 1, texts: [{ id: 'tx1', title: 'x', text: 'Νέο', created: '2026', updated: '2026' }, { id: 'tx2', title: 'y', text: big, created: '2026', updated: '2026' }] };
  assert.deepStrictEqual(S2.importFile('copy.json', JSON.stringify(extra)), { added: 0, updated: 0, skipped: 0, limited: 2 });
  // хранилище испорчено — начинаем с пустого, а не падаем
  mem2['greek-reader:own-texts:v1'] = '{oops';
  assert.deepStrictEqual(S2.list(), []);
});

test('хранилище читалки: карточки — формат v2, перенос списка лемм, испорченное и недоступное хранилище', () => {
  const st = memStorage(), R = ReaderStore(st);
  assert.strictEqual(R.deck.load(), null, 'карточек нет');
  assert.deepStrictEqual(R.deck.cards(), {});
  st.mem['greek-reader:remembered-lemmas:v1'] = JSON.stringify(['ρίχνω', '', 5, 'ματιά']);
  assert.deepStrictEqual(R.deck.load('2026-01-01'), { legacy: true, cards: {
    ρίχνω: { key: 'ρίχνω', head: 'ρίχνω', status: 'learning', addedAt: '2026-01-01', needsDetails: true },
    ματιά: { key: 'ματιά', head: 'ματιά', status: 'learning', addedAt: '2026-01-01', needsDetails: true } } });
  const cards = { 'form:πίνει|πίνω': { key: 'form:πίνει|πίνω', status: 'learning' } };
  R.deck.save(cards);
  assert.strictEqual(st.mem['greek-reader:deck:v2'], JSON.stringify({ version: 2, cards }), 'формат тот же');
  assert.deepStrictEqual(R.deck.load(), { cards, legacy: false });
  assert.deepStrictEqual(R.deck.cards(), cards);
  st.mem['greek-reader:deck:v2'] = '{oops';
  assert.throws(() => R.deck.load(), SyntaxError, 'читалке надо знать, что карточки не прочитались');
  assert.deepStrictEqual(R.deck.cards(), {}, 'игре и аккаунту — пусто');
  // хранилища нет / браузер его не даёт
  const none = ReaderStore(null);
  assert.throws(() => none.deck.load(), e => e.code === 'noStorage');
  assert.throws(() => none.texts.put({ text: 'Κείμενο' }), e => e.code === 'noStorage');
  assert.deepStrictEqual([none.texts.list(), none.deck.cards(), none.level.get(), none.margin.on(), none.snapshot(), none.raw()], [[], {}, '', true, null, null]);
  const blocked = ReaderStore({ getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('SecurityError'); }, removeItem() {} });
  assert.throws(() => blocked.deck.load(), /SecurityError/);
  assert.deepStrictEqual([blocked.texts.list(), blocked.deck.cards(), blocked.snapshot(), blocked.raw()], [[], {}, null, null]);
});

test('хранилище читалки: мой уровень, поля, что учится в игре', () => {
  const st = memStorage(), R = ReaderStore(st);
  assert.strictEqual(R.level.get(), '');
  R.level.set('B1');
  assert.strictEqual(st.mem['greek-reader:my-level'], 'B1');
  assert.strictEqual(R.level.get(), 'B1');
  st.mem['greek-reader:my-level'] = 'Z9';
  assert.strictEqual(R.level.get(), '', 'чужое значение — как не выбран');
  assert.strictEqual(R.margin.on(), true);
  R.margin.set(false); assert.strictEqual(st.mem['greek-reader:margin-notes'], 'off'); assert.strictEqual(R.margin.on(), false);
  R.margin.set(true); assert.strictEqual(st.mem['greek-reader:margin-notes'], 'on');
  // озвучка сразу: по умолчанию включена; настройка этого устройства — в снимок для аккаунта не идёт
  assert.strictEqual(R.say.on(), true);
  R.say.set(false); assert.strictEqual(st.mem['greek-reader:say'], 'off'); assert.strictEqual(R.say.on(), false);
  assert.ok(!('say' in R.snapshot()) && !Object.values(ReaderStore.KEYS).includes(ReaderStore.SAY_KEY));
  R.say.set(true); assert.strictEqual(R.say.on(), true);
  assert.deepStrictEqual(require('../core/reading/words.js').levelTop('A2–B1'), 2);
  // обучение игры: прогресс у слова (v2), «новое» — из колод игры, не из «Слов из чтения»; уровень — по включённым встроенным
  const key = w => w.toLowerCase();
  assert.deepStrictEqual(R.game(key), { words: new Map(), level: '' }, 'игры нет');
  st.mem['greekgame.learn.v1'] = JSON.stringify({ v: 2, progress: { νερό: { rev: 1 }, ψωμί: { rev: -1 } }, decks: [
    { id: 'a1-base', builtin: true, active: true, cards: [{ front: 'Νερό' }, { front: 'Σπίτι' }] },
    { id: 'b1-base', builtin: true, active: false, cards: [] },
    { id: 'a2-more', builtin: true, active: true, cards: [] },
    { id: 'reading', reading: true, active: true, cards: [{ front: 'Ματιά' }] },
  ] });
  const g = R.game(key);
  assert.deepStrictEqual([...g.words].sort(), [['νερό', 'learned'], ['σπίτι', 'new'], ['ψωμί', 'learning']]);
  assert.strictEqual(g.level, 'A2');
});

test('хранилище читалки для аккаунта: снимок (оглавление с отпечатками), применение, длинные тексты остаются здесь', () => {
  const st = memStorage(), R = ReaderStore(st);
  assert.ok(ReaderStore.isEmpty(R.snapshot()), 'пустая читалка');
  const t1 = R.texts.put({ title: 'Ένα', text: 'Ένα κείμενο.' });
  const long = { id: 'tlong', title: 'Μακρύ', text: 'α'.repeat(ReaderStore.SYNC_MAX_CHARS + 1), created: '2026', updated: '2026', stats: null };
  const db = JSON.parse(st.mem['greek-reader:own-texts:v1']); db.texts.tlong = long; st.mem['greek-reader:own-texts:v1'] = JSON.stringify(db);
  R.deck.save({ ρίχνω: { key: 'ρίχνω', status: 'learning' } });
  R.level.set('A2');
  const snap = R.snapshot();
  assert.deepStrictEqual(snap, { texts: { [t1.id]: { title: 'Ένα', updated: t1.updated, hash: ReaderStore.hash(JSON.stringify(t1)) } },
    deck: { ρίχνω: { key: 'ρίχνω', status: 'learning' } }, level: 'A2', margin: '' }, 'длинный текст в аккаунт не идёт');
  assert.deepStrictEqual(ReaderStore.summary(snap), { texts: 1, cards: 1 });
  assert.ok(!ReaderStore.isEmpty(snap));
  assert.deepStrictEqual(Object.keys(R.ownTexts()).sort(), [t1.id, 'tlong'].sort());
  // из аккаунта: другой текст (скачан), без карточек; длинный здешний остаётся
  const before = R.raw();
  const t2 = { id: 't2', title: 'Δύο', text: 'Δύο.', created: '2026', updated: '2026', stats: null };
  R.apply({ texts: { t2: { title: 'Δύο', updated: '2026', hash: ReaderStore.hash(JSON.stringify(t2)) } }, deck: {}, level: '', margin: 'off' }, { t2 });
  assert.notStrictEqual(R.raw(), before);
  assert.deepStrictEqual(Object.keys(R.ownTexts()).sort(), ['t2', 'tlong']);
  assert.strictEqual(st.mem['greek-reader:deck:v2'], JSON.stringify({ version: 2, cards: {} }));
  assert.ok(!('greek-reader:my-level' in st.mem), 'пустой уровень — ключ убран');
  assert.strictEqual(R.margin.on(), false);
  assert.strictEqual(R.raw().split('\u0001').length, 4);
});

test('уровень текста: 97% знакомых слов — уровень (почти без словаря), 93–97% — «между» (P+), форма поднимает слово', () => {
  const words = [], lemmas = { a: { level: 'A1' }, b: { level: 'A2' }, c: { level: 'B1' }, d: { level: 'A1' }, n: {} };
  let text = '';
  const add = (form, key, upos = 'NOUN') => { const start = Array.from(text).length; text += form + ' '; words.push({ start, end: start + Array.from(form).length, key, upos }); };
  for (let i = 0; i < 94; i++) add('αα', 'a');
  add('δδ', 'd');                       // слово A1, но форма B1 — считается B1 (без поправки было бы A1 95%)
  for (let i = 0; i < 2; i++) add('ββ', 'b');
  for (let i = 0; i < 3; i++) add('γγ', 'c');
  add('Νίκος', 'n', 'PROPN');           // имя не считается
  const raw = { text, words, lemmas, forms: { 'δδ|d': ['аорист', 'x', 'B1'] } };
  assert.deepStrictEqual(Own.countLevels(raw), { A1: 94, A2: 2, B1: 4 });
  const L = Own.textLevel(raw);
  assert.deepStrictEqual(L, Own.levelOf(Own.countLevels(raw)), 'читалка и полка — один расчёт по числам слов');
  assert.strictEqual(L.total, 100);
  // A1 — 94%, A2 — 96% (меньше 97%), B1 — 100%: текст — B1, и это «между A2 и B1»
  assert.strictEqual(L.level, 'B1'); assert.strictEqual(L.label, 'A2+');
  assert.ok(Math.abs(L.coverage.A2 - 0.96) < 1e-9);
  // лесенка — от A1 до уровня текста: каково читать на каждом
  assert.deepStrictEqual(L.ladder.map(r => [r.level, r.ease]), [['A1', 'fair'], ['A2', 'fair'], ['B1', 'easy']]);
  assert.deepStrictEqual([0.99, 0.97, 0.95, 0.93, 0.92, 0.85, 0.5].map(Own.ease), ['easy', 'easy', 'fair', 'fair', 'hard', 'gist', 'none']);
  assert.deepStrictEqual([0.83, 0.99, 0.9914].map(Own.every), [6, 100, 120]);
  // пороги: 97% — уровень; 93–97% на уровне ниже — P+; ниже 93% — уровень без плюса
  assert.strictEqual(Own.levelOf({ A1: 97, A2: 3 }).label, 'A1', '97% на A1 — уровень A1');
  assert.strictEqual(Own.levelOf({ A1: 96, A2: 4 }).level, 'A2');
  assert.strictEqual(Own.levelOf({ A1: 96, A2: 4 }).label, 'A1+');
  assert.strictEqual(Own.levelOf({ A1: 93, A2: 7 }).label, 'A1+', '93% на A1 — ещё A1+');
  assert.strictEqual(Own.levelOf({ A1: 92, A2: 8 }).label, 'A2', '92% на A1 — уже A2');
  assert.strictEqual(Own.levelOf({ A1: 90, A2: 10 }).label, 'A2');
  assert.strictEqual(Own.levelLabel({ A1: 0.92, A2: 0.99 }, 'A2'), 'A2');
  assert.strictEqual(Own.levelLabel({ A1: 0.93, A2: 0.99 }, 'A2'), 'A1+');
  assert.strictEqual(Own.levelLabel({ A1: 0.97 }, 'A1'), 'A1');
  assert.strictEqual(Own.levelLabel({ A1: 0.6, A2: 0.85, B1: 0.94, B2: 0.98 }, 'B2'), 'B1+');
  assert.deepStrictEqual(['A1', 'A1+', 'A2', 'B1+', 'x', ''].map(Own.labelRank), [0, 0.5, 1, 2.5, -1, -1]);
  const V = LibText.reader.levels;
  assert.strictEqual(V.title(L), 'Уровень текста: A2+ (между A2 и B1)');
  assert.strictEqual(V.summary(L), 'на A1 знакомо 94% слов, на A2 — 96%, на B1 — 100%');
  assert.strictEqual(LibText.shelf.levelTip(L), 'По словарю сайта: на A1 знакомо 94% слов, на A2 — 96%, на B1 — 100%.');
  const A1p = Own.levelOf({ A1: 96, A2: 4 });
  assert.strictEqual(V.title(A1p), 'Уровень текста: A1+ (между A1 и A2)');
  assert.strictEqual(V.summary(A1p), 'на A1 знакомо 96% слов, на A2 — 100%');
  assert.deepStrictEqual(V.rules('A1', 'A2').map(r => r[0]), ['A1', 'A1+', 'A2']);
  assert.strictEqual(V.row(A1p.ladder[0], V.pct, V.ease.fair), 'знакомо 96% слов, незнакомо примерно каждое 25-е: ' + V.ease.fair);
  assert.strictEqual(V.unknown({ known: 346, total: 373 }), 'Не распознано 27 из 373 слов (7%) — они подчёркнуты пунктиром и в уровень не входят.');
  assert.strictEqual(V.unknown({ known: 21, total: 21 }), 'Все 21 слово нашлись в словаре сайта.');
  assert.strictEqual(V.pct(0.29), '29%'); assert.strictEqual(V.pct(0.986), '98%', 'вниз до целого: 98% — не раньше, чем есть');
  assert.strictEqual(Own.textLevel({ text: 'α', words: [], lemmas: {} }), null, 'слишком мало слов — уровня нет');
  assert.strictEqual(Own.levelOf(undefined), null, 'старый каталог без чисел — уровня нет');
});

// ---------- логика читалки без страницы (core/reading): книга, карточки, перенос, экспорт — на демо-книге ----------
const RW = require('../core/reading/words.js');
const Book = require('../core/reading/book.js');
const Cards = require('../core/reading/cards.js');
const Export = require('../core/reading/export.js');
const demo = () => Book.open(readJs('books/isycho-proi.js'));   // «Ένα ήσυχο πρωί», A1
const kit = (book, statuses = {}) => Cards(book, { lang: LibText.cardLang, gameStatus: h => statuses[RW.wordKey(h)] || '' });
const at = (book, f) => book.words.findIndex(w => w.form === f);

test('читалка: книга — индексы, предложения, абзацы; испорченные позиции — код ошибки', () => {
  const b = demo(), i = at(b, 'πίνει'), w = b.words[i];
  assert.strictEqual(b.title, 'Ένα ήσυχο πρωί');
  assert.ok(b.nested, 'слова — внутри своих предложений');
  // демо-книгу можно дописывать: проверяем первое вхождение и первое предложение, а не весь текст
  assert.strictEqual(b.wordsByKey.get('πίνω')[0], i);
  assert.strictEqual(b.formsByKey.get(RW.formCardKey(w))[0], i);
  const first = b.sentenceOf(w).text;
  assert.match(first, /^Κάθε πρωί πίνει καφέ .*και διαβάζει ένα βιβλίο\.$/);
  assert.strictEqual(b.findSentence(' ' + first.replace(/ /g, '  ') + ' '), w.s, 'пробелы не в счёт');
  assert.deepStrictEqual([0, at(b, 'Μαρία'), at(b, 'Σήμερα')].map(j => b.paragraphOfWord[j]), [0, 1, 2]);
  assert.ok(b.has('πίνω') && b.has(RW.formCardKey(w)) && !b.has('phrase:κάτι'));
  assert.strictEqual(b.firstWord('πίνω'), i);
  assert.strictEqual(b.firstWord('phrase:κάτι'), undefined);
  assert.throws(() => Book.open({ text: 'αβ', words: [{ start: 1, end: 2 }, { start: 0, end: 1 }] }), e => e.code === 'badPositions');
  assert.strictEqual(Book.open({ text: '', words: [] }), null);
});

test('читалка: карточки слова, формы и оборота — переводы из книги; в другой книге — сохранённые', () => {
  const b = demo(), w = b.words[at(b, 'πίνει')], k = kit(b, { 'πίνω': 'learning' });
  const info = k.wordInfo(w);
  assert.deepStrictEqual([info.head, info.inflected, info.meaning, info.game], ['πίνω', true, 'пить', 'learning']);
  const word = k.fromWord(w);
  assert.deepStrictEqual(Object.keys(word), ['key', 'form', 'example', 'book', 'addedAt', 'status', 'saved'], 'формат карточки прежний');
  assert.deepStrictEqual([word.key, word.form, word.book, word.status, word.saved.meaning, word.saved.head], ['πίνω', 'πίνει', 'Ένα ήσυχο πρωί', 'learning', 'пить', 'πίνω']);
  assert.ok(word.saved.formGram && word.saved.exampleRu, 'форма и перевод предложения — из книги');
  const form = k.fromForm(w);
  assert.deepStrictEqual([form.key, form.kind, form.saved.pos, form.saved.lemmaHead, form.saved.lemmaMeaning],
    ['form:πίνει|πίνω', 'form', LibText.reader.pos.form, 'πίνω', 'пить']);
  const v = k.view(word);
  assert.strictEqual(v.fromOtherBook, false);
  for (const f of Cards.FIELDS) assert.ok(f in v);
  // в другой книге слова нет — показываем сохранённый перевод
  const other = kit(Book.open(Own.build('Έριξε μια ματιά.', dict())));
  const ov = other.view(word);
  assert.deepStrictEqual([ov.fromOtherBook, ov.meaning, ov.head], [true, 'пить', 'πίνω']);
  // оборот (свой текст по словарю сайта)
  const t = Book.open(Own.build('Ρίχνει μια γρήγορη ματιά.', dict())), kt = kit(t);
  const p = kt.fromPhrase(t.phrases[0]);
  assert.deepStrictEqual([p.key, p.kind, p.form, p.saved.meaning, p.saved.pos], ['phrase:ρίχνω μια ματιά', 'phrase', 'Ρίχνει μια γρήγορη ματιά', 'взглянуть', LibText.reader.pos.phrase]);
  assert.strictEqual(kt.inDeck({ [p.key]: p }), 1);
  // уровни и поиск
  assert.strictEqual(Cards.bucket({ level: 'A2–B1' }, 'B1'), 'mine');
  assert.strictEqual(Cards.bucket({ level: 'B2' }, 'B1'), 'above');
  assert.strictEqual(Cards.bucket({ level: '?' }, 'B1'), 'none');
  assert.ok(Cards.matches(v, 'пить') && !Cards.matches(v, 'море'));
  assert.ok(Cards.inflected(v) && !Cards.inflected(k.view(form)));
});

test('читалка: перенос карточек под пересобранную книгу — новая лемма, старая модель, список лемм', () => {
  const b = demo(), w = b.words[at(b, 'πίνει')], k = kit(b);
  const sentence = b.sentenceOf(w).text;
  const old = { 'πίνομαι': { key: 'πίνομαι', form: 'πίνει', example: sentence, status: 'learning', meaning: 'старое' } };
  const r = k.refresh(old);
  assert.ok(r.changed);
  assert.deepStrictEqual(Object.keys(r.cards), ['πίνω'], 'лемма сменилась — карточка переехала на новый ключ');
  assert.strictEqual(r.cards['πίνω'].saved.meaning, 'пить');
  assert.ok(!('meaning' in r.cards['πίνω']), 'переводы — только в saved');
  assert.ok('πίνομαι' in old, 'исходная колода не тронута');
  const sea = b.words[at(b, 'θάλασσα')];
  const r2 = k.refresh({ [sea.key]: { key: sea.key, head: sea.key, status: 'learning', addedAt: 'x', needsDetails: true } });
  assert.deepStrictEqual([r2.cards[sea.key].form, r2.cards[sea.key].example, r2.cards[sea.key].book, r2.cards[sea.key].needsDetails],
    ['θάλασσα', b.sentenceOf(sea).text, 'Ένα ήσυχο πρωί', undefined], 'карточку из старого списка лемм дополнили из книги');
  const fresh = k.fromWord(w);
  assert.strictEqual(k.refresh({ [fresh.key]: fresh }).changed, false, 'свежая карточка — без изменений');
});

test('читалка: экспорт — Anki, Quizlet, Brainscape, CSV; что уходит в экспорт', () => {
  const b = demo(), w = b.words[at(b, 'πίνει')], k = kit(b);
  const word = { ...k.fromWord(w), addedAt: '2026-11-02T10:00:00Z' }, form = { ...k.fromForm(w), addedAt: '2026-11-01T10:00:00Z' };
  const learned = { ...k.fromWord(b.words[at(b, 'θάλασσα')]), status: 'learned' };
  const list = Export.select([word, form, learned].map(k.view), false);
  assert.deepStrictEqual(list.map(c => c.key), ['form:πίνει|πίνω', 'πίνω'], 'без выученных, по дате добавления');
  assert.strictEqual(Export.select([word, learned].map(k.view), true).length, 2);
  const L = LibText.exportLabels;
  const anki = Export.build('anki', list, L).split('\n');
  assert.deepStrictEqual(anki.slice(0, 4), ['#separator:tab', '#html:true', '#deck:' + LibText.reader.export.ankiDeck, '#tags column:3']);
  assert.strictEqual(anki[5].split('\t').length, 3);
  assert.ok(anki[5].startsWith('<b>πίνω</b><br><span') && anki[5].endsWith('\tgreek-reader'));
  // переводы — из книги (их даёт конвертер), здесь проверяем только строй строк
  const quizlet = Export.build('quizlet', list, L).split('\n');
  assert.strictEqual(quizlet.length, 2);
  assert.match(quizlet[0], /^πίνει\t.+ \(.+, от πίνω — пить\)$/);   // форма — и от какого слова
  assert.match(quizlet[1], /^πίνω \(πίνει\)\tпить \(гл\.\); в тексте: πίνει — .+ \(.+\)$/);   // слово — и встреченная форма
  const bs = Export.build('brainscape', list, L);
  assert.ok(bs.endsWith('\r\n') && bs.split('\r\n')[1].startsWith('"πίνω (πίνει)","пить ('));
  const csv = Export.build('csv', list, L).split('\r\n');
  assert.ok(csv[0].startsWith('"greek","word_form"') && csv[2].startsWith('"πίνω","πίνει"') && csv[2].endsWith('"Ένα ήσυχο πρωί","2026-11-02","learning"'));
  assert.ok(Export.FORMATS.csv.bom && Export.FORMATS.quizlet.copy);
});

test('читалка: резервная копия колоды — файл и загрузка (только новые карточки)', () => {
  const cards = { a: { key: 'a', status: 'learning' } };
  const backup = ReaderStore.deckBackup(cards);
  assert.deepStrictEqual(JSON.parse(backup).cards, cards);
  assert.deepStrictEqual(ReaderStore.deckRestore({}, backup), { add: cards, added: 1 });
  assert.deepStrictEqual(ReaderStore.deckRestore(cards, backup), { add: {}, added: 0 });
  assert.throws(() => ReaderStore.deckRestore(cards, '{"x":1}'), e => e.code === 'format');
  assert.throws(() => ReaderStore.deckRestore(cards, 'не json'), SyntaxError);
});

// ---------- «Слова из чтения»: карточки читалки → колода игры (core/reading/forgame.js) ----------
const RF = require('../core/reading/forgame.js');
test('слова из чтения → игра: уровень не выше ученика, без выученных и без перевода; форма «от леммы», оборот, артикль', () => {
  const card = (key, saved, status = '', form) => ({ key, form, status, saved });
  const labels = { phrase: 'оборот', lemmaOf: h => 'от ' + h };
  const cards = [
    card('form:έριξε|ρίχνω', { head: 'έριξε', level: 'A1', meaning: 'бросил', formGram: 'аорист', lemmaHead: 'ο ρίχνω' }),
    card('ματιά', { head: 'η ματιά', level: 'A2', gloss: 'взгляд' }),           // перевод — gloss; артикль снят, в подсказке — с артиклем
    card('phrase:ρίχνω μια ματιά', { head: 'ρίχνω μια ματιά', level: 'A1', meaning: 'взглянуть' }),
    card('λέω', { head: 'λέω', level: 'B1', meaning: 'говорить' }),              // выше уровня ученика — нет
    card('σπίτι', { head: 'σπίτι', level: 'A1', meaning: '' }),                  // без перевода — нет
    card('μήλο', { head: 'μήλο', level: 'A1', meaning: 'яблоко' }, 'learned'),   // выучено — нет
    card('x', { head: 'x', level: 'nonsense', meaning: 'x' }),                   // уровень не распознан — нет
    card('y', { head: 'y', meaning: 'y' }),                                      // уровня нет — нет
    null,
  ];
  const at = (level) => RF.fromReader(cards, level, labels);
  assert.deepStrictEqual(at('A1'), [
    { key: 'form:έριξε|ρίχνω', front: 'έριξε', back: 'бросил', hint: 'аорист, от ρίχνω' },
    { key: 'phrase:ρίχνω μια ματιά', front: 'ρίχνω μια ματιά', back: 'взглянуть', hint: 'оборот' },
  ]);
  assert.deepStrictEqual(at('A2').map(c => c.key), ['form:έριξε|ρίχνω', 'ματιά', 'phrase:ρίχνω μια ματιά']);
  assert.deepStrictEqual(at('A2').find(c => c.key === 'ματιά'), { key: 'ματιά', front: 'ματιά', back: 'взгляд', hint: 'η ματιά' });
  assert.deepStrictEqual(at('B1').map(c => c.key), ['form:έριξε|ρίχνω', 'ματιά', 'phrase:ρίχνω μια ματιά', 'λέω']);
  assert.deepStrictEqual(RF.fromReader(cards, '', labels), [], 'уровень ученика не выбран — в игру ничего');
  assert.strictEqual(RF.bare('ο Αγώνας'), 'Αγώνας'); assert.strictEqual(RF.bare('ένας άντρας'), 'ένας άντρας', 'только ο/η/το/οι/τα — как в игре');
});

test('тур по читалке: состояние в хранилище (не в аккаунте), «пройден или пропущен»; тексты на каждый шаг library/tour.js', () => {
  const mem = {}, S = ReaderStore(memStorage(mem));
  assert.equal(S.tour.get(), null);
  assert.equal(S.tour.over(), false);
  S.tour.set({ on: true, done: ['word'], n0: 2 });
  assert.deepEqual(S.tour.get(), { on: true, done: ['word'], n0: 2 });
  assert.equal(S.tour.over(), false, 'идёт — игре ещё ждать');
  assert.ok(!Object.values(ReaderStore.KEYS).includes(ReaderStore.TOUR_KEY), 'тур — не в KEYS: в аккаунт не едет');
  const raw = S.raw();
  S.tour.set({ finished: true });
  assert.equal(S.raw(), raw, 'тур не меняет снимок читалки для аккаунта');
  assert.ok(S.tour.over());
  S.tour.set({ skipped: true });
  assert.ok(S.tour.over());
  S.tour.set(null);
  assert.equal(S.tour.get(), null, 'заново — с начала');
  assert.equal(ReaderStore(null).tour.over(), false, 'без хранилища — не падает');
  ReaderStore(null).tour.set({ finished: true });
  // каждый шаг тура — с текстом
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'library', 'tour.js'), 'utf8');
  const ids = [...src.slice(src.indexOf('const STEPS = ['), src.indexOf('];', src.indexOf('const STEPS = ['))).matchAll(/\{ id: "(\w+)"/g)].map(m => m[1]);
  assert.deepEqual(ids, ['word', 'popover', 'remember', 'margin', 'phrase', 'deck', 'level', 'export', 'own', 'back']);
  for (const id of ids) assert.ok(LibText.tour.steps[id] && LibText.tour.steps[id].text, `текст шага «${id}»`);
});
