'use strict';
// ============================================================
//  Слова: ключи и уровни — одни на игру и читалку.
//  • wordKey — ключ прогресса слова в игре (Decks.wordKey зовёт его же): по нему читалка видит, что учится и выучено в игре.
//  • Ключи карточек читалки: слово — ключ леммы из книги; форма — «form:<форма>|<лемма>»; оборот — «phrase:<словарная форма>».
//  • Уровни CEFR: «B1», «A2–B1» (на границе двух), «?» — не ясен.
//  Свёртка формы — как form_key() в tools/library/bookconverter.py. Без страницы, хранилища и русского текста.
// ============================================================

const ReaderWords = (() => {
  const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  /** Верхний уровень из «A2–B1» — номер в LEVELS; -1 — уровня нет («?», пусто). */
  const levelTop = level => { const p = String(level || '').split('–').filter(x => LEVELS.includes(x)); return p.length ? LEVELS.indexOf(p[p.length - 1]) : -1; };
  /** Наибольший из уровней — по верхней границе; «?» и пустые не считаются (если других нет — первый непустой). */
  const maxLevel = (...levels) => levels.filter(l => levelTop(l) >= 0).sort((a, b) => levelTop(b) - levelTop(a))[0] || levels.find(Boolean) || '';

  /** Ключ слова в игре: строчные, без артикля, ξυπνάω = ξυπνώ. */
  const wordKey = front => String(front || '').normalize('NFC').toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim()
    .replace(/^(ο|η|το|οι|τα) /, '').replace(/άω$/, 'ώ');
  /** Форма для ключа карточки формы: NFC, строчные, ς → σ, ’ → ', без апострофов по краям. */
  const foldForm = value => String(value || '').normalize('NFC').toLowerCase().replace(/ς/g, 'σ').replace(/’/g, "'").replace(/^'+|'+$/g, '');
  /** Словарная форма без артикля: «η θάλασσα» → «θάλασσα». */
  const bareHead = head => String(head || '').replace(/^(?:ο|η|το|οι|τα|ένας|μία|μια|ένα)\s+/i, '');
  /** Форма отличается от словарной (лемма ξυπνάω / ξυπνώ — словарная, ξύπνησαν — нет). */
  const isInflected = (form, head) => {
    const f = foldForm(form), h = foldForm(bareHead(head));
    return Boolean(f && h) && f !== h && f !== h.replace(/άω$/, 'ώ') && f !== h.replace(/ώ$/, 'άω');
  };

  return {
    LEVELS, levelTop, maxLevel, wordKey, foldForm, bareHead, isInflected,
    /** Ключ леммы у книг первой версии (без поля key). */
    legacyKey: value => String(value || '').trim().normalize('NFC').toLocaleLowerCase('el'),
    /** Оборот — своя лексическая единица: «phrase:<словарная форма>» (NFC, строчные, ς → σ). */
    phraseKey: head => 'phrase:' + String(head || '').normalize('NFC').toLowerCase().replace(/ς/g, 'σ').replace(/\s+/g, ' ').trim(),
    isPhraseKey: key => String(key).startsWith('phrase:'),
    /** Форма — тоже единица для карточки: «βρίσκεται» и «θα βρω» учатся по-разному. */
    isFormKey: key => String(key).startsWith('form:'),
    formCardKey: word => `form:${foldForm(word.form)}|${word.key}`,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ReaderWords;
