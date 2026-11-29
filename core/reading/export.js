'use strict';
// ============================================================
//  Экспорт карточек читалки: Anki / Quizlet / Brainscape / CSV — строки файлов, без страницы.
//  Карточки — уже с переводами (ReaderCards…view). Подписи — из content/ru/library.js (labels):
//  inText(form) — «; в тексте: …», formLevel(level) — «форма B1», ankiDeck — имя колоды Anki, from(head, meaning) — «от … — …».
//  Подсказки «как загрузить» показывает страница. Без русского текста.
// ============================================================

const ReaderExport = (() => {
  const W = typeof ReaderWords !== 'undefined' ? ReaderWords : require('./words.js');
  const C = typeof ReaderCards !== 'undefined' ? ReaderCards : require('./cards.js');
  const escapeHtml = value => String(value || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const oneLine = value => String(value || '').replace(/[\t\r\n]+/g, ' ').trim();
  const csvCell = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const csvRow = values => values.map(csvCell).join(',');

  /** Тексты одной карточки для экспорта (labels — подписи). */
  function texts(labels) {
    const formNote = card => W.isFormKey(card.key) && card.lemmaHead
      ? [card.formGram, labels.from(W.bareHead(card.lemmaHead), card.lemmaMeaning)].filter(Boolean).join(', ') : '';
    // лицевая сторона: слово (лемма), а встреченная форма — рядом, вторым планом
    const frontText = card => C.inflected(card) ? `${card.head || card.key} (${card.form})` : (card.head || card.key);
    const formText = card => [card.form, card.formRu && `— ${card.formRu}`, card.formGram && `(${card.formGram})`].filter(Boolean).join(' ');
    const backText = card => {
      const meaning = card.meaning || card.gloss || card.meaningEn || '';
      const base = card.pos ? `${meaning} (${card.pos})` : meaning;
      if (formNote(card)) return `${meaning} (${formNote(card)})`;
      return C.inflected(card) ? base + labels.inText(formText(card)) : base;
    };
    const ankiFront = card => {
      const head = `<b>${escapeHtml(card.head || card.key)}</b>`;
      return C.inflected(card) ? `${head}<br><span style="font-size:.7em;color:#8a7a66">${escapeHtml(card.form)}</span>` : head;
    };
    const ankiBack = card => {
      const parts = [`<b>${escapeHtml(card.meaning || card.gloss || card.meaningEn)}</b>`];
      if (card.pos || card.level) parts.push(`<small>${escapeHtml([card.pos, card.level && card.level !== '?' ? card.level : ''].filter(Boolean).join(', '))}</small>`);
      if (card.meaningEn) parts.push(`<small>en: ${escapeHtml(card.meaningEn)}</small>`);
      if (formNote(card)) parts.push(`<small>${escapeHtml(formNote(card))}</small>`);
      if (C.inflected(card)) {
        parts.push(`<br><i>${escapeHtml(card.form)}</i>${card.formRu ? ` — ${escapeHtml(card.formRu)}` : ''}`
          + (card.formGram || card.formLevel ? ` <small>(${escapeHtml([card.formGram, card.formLevel && card.formLevel !== '?' ? labels.formLevel(card.formLevel) : ''].filter(Boolean).join('; '))})</small>` : ''));
      }
      if (card.example) {
        const example = escapeHtml(card.example);
        const form = escapeHtml(card.form);
        const marked = form && example.includes(form) ? example.replace(form, `<b>${form}</b>`) : example;
        parts.push(`<br><i>${marked}</i>`);
        if (card.exampleRu) parts.push(`<small>${escapeHtml(card.exampleRu)}</small>`);
      }
      return parts.join('<br>');
    };
    return { frontText, backText, ankiFront, ankiBack };
  }

  /** Форматы: имя файла, copy — ещё и скопировать текст (Quizlet вставляют из буфера), bom — с меткой UTF-8 (Excel). */
  const FORMATS = {
    anki: { filename: 'greek-cards-anki.txt' },
    quizlet: { filename: 'greek-cards-quizlet.txt', copy: true },
    brainscape: { filename: 'greek-cards-brainscape.csv' },
    csv: { filename: 'greek-cards.csv', bom: true },
  };

  /** Содержимое файла формата kind для карточек list. */
  function build(kind, list, labels) {
    const t = texts(labels);
    if (kind === 'anki') {
      return [
        '#separator:tab',
        '#html:true',
        '#deck:' + labels.ankiDeck,
        '#tags column:3',
        ...list.map(card => [oneLine(t.ankiFront(card)), oneLine(t.ankiBack(card)), 'greek-reader'].join('\t')),
      ].join('\n') + '\n';
    }
    if (kind === 'quizlet') return list.map(card => `${oneLine(t.frontText(card))}\t${oneLine(t.backText(card))}`).join('\n');
    if (kind === 'brainscape') return list.map(card => csvRow([t.frontText(card), t.backText(card)])).join('\r\n') + '\r\n';
    if (kind === 'csv') {
      return [
        csvRow(['greek', 'word_form', 'part_of_speech', 'level', 'russian', 'english', 'meaning_in_text',
          'form_grammar', 'form_translation', 'form_level', 'example', 'example_ru', 'book', 'added', 'status']),
        ...list.map(card => csvRow([
          card.head || card.key, card.form, card.pos, card.level, card.meaning, card.meaningEn, card.gloss,
          card.formGram, card.formRu, card.formLevel,
          card.example, card.exampleRu, card.book, (card.addedAt || '').slice(0, 10),
          card.status === 'learned' ? 'learned' : 'learning',
        ])),
      ].join('\r\n') + '\r\n';
    }
    throw new Error('unknown format: ' + kind);
  }

  return {
    FORMATS, build,
    /** Какие карточки уходят в экспорт: учу (и выученные, если includeLearned) — по дате добавления. */
    select: (views, includeLearned) => views.filter(card => includeLearned || card.status !== 'learned')
      .sort((a, b) => String(a.addedAt).localeCompare(String(b.addedAt))),
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ReaderExport;
