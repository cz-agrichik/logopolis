'use strict';
// ============================================================
//  Слова из чтения: карточки читалки библиотеки → карточки колоды игры «📖 Слова из чтения».
//  Читалка хранит свои карточки сама (ReaderStore), игра их только читает; здесь — правило отбора и вид карточки.
//  Берутся карточки, которые в читалке ещё учатся, уровня не выше уровня ученика и с переводом (без перевода в игре
//  бесполезны: у формы его нет, пока книгу не пересоберут). Подписи («оборот», «от …») — со страницы (labels).
//  Без страницы, хранилища и русского текста.
// ============================================================

const ReaderForGame = (() => {
  const W = typeof ReaderWords !== 'undefined' ? ReaderWords : require('./words.js');

  // артикль в начале словарной формы: «ο Αγώνας» → «Αγώνας»
  const bare = head => String(head || '').replace(/^(ο|η|το|οι|τα)\s+/, '');

  /** Карточка колоды игры из карточки читалки { key, form, status, saved }; mine — номер уровня ученика в LEVELS (-1 — не берём).
   *  labels: { phrase: подпись оборота, lemmaOf: head => подпись «от леммы» }. */
  function cardOf(c, mine, labels) {
    const t = c && c.saved || {};
    if (!c || c.status === 'learned' || W.levelTop(t.level) < 0 || W.levelTop(t.level) > mine || !(t.meaning || t.gloss)) return null;
    const key = String(c.key);
    if (key.startsWith('form:')) {
      return { key, front: t.head || c.form, back: t.meaning || '',
        hint: [t.formGram, t.lemmaHead && labels.lemmaOf(bare(t.lemmaHead))].filter(Boolean).join(', ') };
    }
    if (key.startsWith('phrase:')) return { key, front: t.head, back: t.meaning || '', hint: labels.phrase };
    return { key, front: bare(t.head || key), back: t.meaning || t.gloss || '', hint: t.head && t.head !== bare(t.head) ? t.head : '' };
  }

  /** Карточки читалки → карточки колоды игры, уровень которых не выше level (уровень ученика: «A2», «B1»…).
   *  Неизвестный уровень — пусто: слова без уровня в игру не берём. */
  function fromReader(readerCards, level, labels) {
    const mine = W.LEVELS.indexOf(level);
    const out = [];
    for (const c of readerCards) {
      const card = cardOf(c, mine, labels);
      if (card) out.push(card);
    }
    return out;
  }

  return { bare, cardOf, fromReader };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ReaderForGame;
