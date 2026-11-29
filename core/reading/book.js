'use strict';
// ============================================================
//  Книга для читалки: данные книги (library/books/<id>.js, версии 1–3) или своего текста (core/reading/owntext.js) →
//  проверенная книга с индексами: слова по ключу леммы, обороты по ключу, формы по ключу карточки формы, предложения
//  по тексту, абзацы. Без страницы: отрисовка — library/reader.js. Ошибка в данных — исключение с кодом (code), текст —
//  в content/ru/library.js.
// ============================================================

const ReaderBook = (() => {
  const W = typeof ReaderWords !== 'undefined' ? ReaderWords : require('./words.js');
  const squash = value => String(value || '').replace(/\s+/g, ' ').trim();
  const fail = code => Object.assign(new Error(code), { code });
  const push = (map, key, i) => { if (!map.has(key)) map.set(key, []); map.get(key).push(i); };

  /** Книга из данных; null — данных нет (нет текста или слов); исключение (code 'badPositions') — слова не по порядку. */
  function open(input) {
    if (!input || typeof input.text !== 'string' || !input.text || !Array.isArray(input.words)) return null;
    const chars = Array.from(input.text);
    const slice = (start, end) => chars.slice(start, end).join('');
    const v2 = input.version >= 2;
    const sentences = v2 && Array.isArray(input.sentences)
      ? input.sentences.map(([start, end, ru]) => ({ start, end, ru: ru || '' }))
      : [];

    let cursor = 0;
    const words = [];
    for (const item of input.words) {
      if (!Number.isInteger(item.start) || !Number.isInteger(item.end) ||
          item.start < cursor || item.end <= item.start || item.end > chars.length) {
        throw fail('badPositions');
      }
      cursor = item.end;
      const form = slice(item.start, item.end);
      words.push({
        start: item.start,
        end: item.end,
        s: Number.isInteger(item.s) && sentences[item.s] ? item.s : -1,
        form,
        lemma: item.lemma || form,
        key: item.key || W.legacyKey(item.lemma || form),
        upos: item.upos || '',
        feats: item.feats || '',
        ru: item.ru || '',
        en: item.en || '',
        seen: item.seen || '',          // свой текст: как форму переводили в книгах
        gram: item.gram || '',          // свой текст: грамматика формы
        formRu: item.formRu || '',      // свой текст: перевод именно этой формы
        formLevel: item.formLevel || '',
        unknown: Boolean(item.unknown), // свой текст: слова нет в словаре сайта
        guess: Boolean(item.guess),     // свой текст: нашлось без учёта ударений
      });
    }

    // Обороты (версия 3): [[номера слов], словарная форма, перевод, уровень]
    const phrases = [];
    const phrasesOfWord = new Map();
    for (const item of Array.isArray(input.phrases) ? input.phrases : []) {
      if (!Array.isArray(item) || !Array.isArray(item[0])) continue;
      const w = item[0].filter(i => Number.isInteger(i) && i >= 0 && i < words.length);
      if (w.length < 2) continue;
      const head = String(item[1] || '');
      const index = phrases.push({ w, head, ru: String(item[2] || ''), level: item[3] || '', key: W.phraseKey(head) }) - 1;
      for (const i of w) push(phrasesOfWord, i, index);
    }

    // Старый формат без названия: первая строка текста, которая не ссылка.
    const firstLine = input.text.split('\n').map(line => line.trim())
      .find(line => /\p{L}/u.test(line) && !/^https?:\/\//.test(line)) || '';

    // Главы. Старые данные — одна глава на весь текст.
    const chapters = (v2 && Array.isArray(input.chapters) ? input.chapters : [])
      .filter(ch => ch && Number.isInteger(ch.start) && Number.isInteger(ch.end) && ch.end >= ch.start)
      .map(ch => ({ title: String(ch.title || ''), start: ch.start, end: Math.min(ch.end, chars.length) }));
    if (!chapters.length) chapters.push({ title: input.title || firstLine, start: 0, end: chars.length });

    // Индексы (по порядку слов в тексте): ключ леммы → слова, ключ оборота → обороты, ключ карточки формы → слова.
    const wordsByKey = new Map(), phrasesByKey = new Map(), formsByKey = new Map();
    words.forEach((word, i) => push(wordsByKey, word.key, i));
    phrases.forEach((phrase, i) => push(phrasesByKey, phrase.key, i));
    words.forEach((word, i) => push(formsByKey, W.formCardKey(word), i));

    // Каждое слово лежит внутри своего предложения, предложения — по порядку: текст можно показать по предложениям.
    const nested = sentences.length > 0 && words.every(word => {
      const sentence = sentences[word.s];
      return sentence && word.start >= sentence.start && word.end <= sentence.end;
    }) && sentences.every((sentence, i) => sentence.start < sentence.end && (i === 0 || sentence.start >= sentences[i - 1].end));

    // Абзац каждого слова: новый абзац — после пустой строки.
    let paragraph = 0, at = 0;
    const paragraphOfWord = words.map(word => {
      let newlines = 0;
      for (let i = at; i < word.start; i += 1) if (chars[i] === '\n') newlines += 1;
      if (newlines >= 2) paragraph += 1;
      at = word.end;
      return paragraph;
    });

    let sentenceIndex = null;   // текст предложения → номер (для карточек: найти сохранённое предложение)
    const book = {
      version: v2 ? 2 : 1,
      chapters,
      title: input.title || firstLine.slice(0, 120),
      chars,
      slice,
      sentences,
      words,
      lemmas: (v2 && input.lemmas) || {},
      phrases,
      phrasesOfWord,
      forms: (input.forms && typeof input.forms === 'object') ? input.forms : {},   // «форма|лемма» → [грамматика, перевод, уровень]
      meta: input.meta || {},
      wordsByKey, phrasesByKey, formsByKey, nested, paragraphOfWord,

      /** Предложение слова: { text, ru }. Старый формат без предложений — границы по знакам препинания. */
      sentenceOf(word) {
        if (word.s >= 0) {
          const sentence = sentences[word.s];
          return { text: squash(slice(sentence.start, sentence.end)), ru: sentence.ru };
        }
        const stops = new Set(['.', '!', '?', ';', '…', '\n']);
        let start = word.start;
        while (start > 0 && !stops.has(chars[start - 1])) start -= 1;
        let end = word.end;
        while (end < chars.length && !stops.has(chars[end])) end += 1;
        if (end < chars.length && chars[end] !== '\n') end += 1;
        return { text: squash(slice(start, end)), ru: '' };
      },
      /** Номер предложения книги с таким текстом (-1 — нет). */
      findSentence(textValue) {
        if (!sentenceIndex) {
          sentenceIndex = new Map();
          sentences.forEach((sentence, i) => {
            const key = squash(slice(sentence.start, sentence.end));
            if (!sentenceIndex.has(key)) sentenceIndex.set(key, i);
          });
        }
        return sentenceIndex.has(squash(textValue)) ? sentenceIndex.get(squash(textValue)) : -1;
      },
      /** Слово как часть оборота: самый длинный оборот, куда оно входит (или null). */
      phraseOfWord: index => (phrasesOfWord.get(index) || []).map(i => phrases[i]).sort((a, b) => b.w.length - a.w.length)[0] || null,
      /** Текст вхождения оборота: от первого его слова до последнего («έριξε μια γρήγορη ματιά»). */
      phraseText: phrase => squash(slice(words[phrase.w[0]].start, words[phrase.w[phrase.w.length - 1]].end)),
      /** Есть ли в книге единица с таким ключом карточки (слово, оборот, форма). */
      has: key => wordsByKey.has(key) || phrasesByKey.has(key) || formsByKey.has(key),
      /** Первое слово единицы с таким ключом карточки (номер; undefined — нет в книге). */
      firstWord(key) {
        if (W.isPhraseKey(key)) { const p = phrases[(phrasesByKey.get(key) || [])[0]]; return p ? p.w[0] : undefined; }
        return ((W.isFormKey(key) ? formsByKey : wordsByKey).get(key) || [])[0];
      },
    };
    return book;
  }

  return { open, squash };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ReaderBook;
