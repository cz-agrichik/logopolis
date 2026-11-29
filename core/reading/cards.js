'use strict';
// ============================================================
//  Карточки слов читалки для открытой книги (core/reading/book.js).
//  Единица карточки — слово (ключ леммы), форма слова («form:<форма>|<лемма>») или оборот («phrase:<словарная форма>»).
//  В колоде хранится только своё: греческое слово, предложение из книги, название книги, статус, даты. Переводы — производные
//  данные книги: берутся из книги в момент показа и экспорта (view). Поле saved — копия последнего известного перевода
//  на случай, когда слово открыто в другой книге.
//
//  ReaderCards(book, { lang, gameStatus }):
//    lang — «русские» правила и подписи из content/ru/library.js (LibText.cardLang): infinitive(gloss) — перевод в инфинитиве?,
//      personalGram(gram) — грамматика личной формы?, uposLabel(upos) — подпись части речи, formPos / phrasePos — подписи
//      «форма» / «оборот» (хранятся в карточке);
//    gameStatus(head) — что со словом в игре: '' | 'new' | 'learning' | 'learned'.
//  Без страницы, хранилища и русского текста.
// ============================================================

const ReaderCards = (() => {
  const W = typeof ReaderWords !== 'undefined' ? ReaderWords : require('./words.js');
  const S = typeof ReaderStore !== 'undefined' ? ReaderStore : require('./store.js');
  /** Поля перевода карточки (то, что берётся из книги). */
  const FIELDS = ['head', 'pos', 'meaning', 'meaningEn', 'gloss', 'exampleRu', 'level', 'formGram', 'formRu', 'formLevel',
    'lemmaHead', 'lemmaMeaning', 'lemmaLevel'];

  function open(book, { lang, gameStatus = () => '' }) {
    const { words, sentences, phrases } = book;
    // Перевод личной формы глагола в инфинитиве («ξυπνούσε — просыпаться») — это перевод леммы, а не формы. Личная — по разбору
    // (VerbForm=Fin) или по грамматике формы: разборщик нередко принимает сослагательное после να за инфинитив.
    const personalForm = (feats, gram) => /VerbForm=Fin/.test(feats || '') || lang.personalGram(gram);
    const looksInfinitive = (gloss, feats, gram) => personalForm(feats, gram) && lang.infinitive(gloss);

    /** Три слоя слова: лемма (словарный перевод, уровень слова), форма (грамматика, перевод формы, уровень формы)
     *  и место в тексте (перевод в этом предложении). Форма — в паре только с переводом формы, лемма — со словарным. */
    function wordInfo(word) {
      const lemma = book.lemmas[word.key] || {};
      const head = lemma.head || word.lemma || word.form;
      const f = book.forms[`${W.foldForm(word.form)}|${word.key}`] || [];
      const gram = word.gram || f[0] || '';
      const formRuRaw = word.formRu || f[1] || '';
      const formRu = looksInfinitive(formRuRaw, word.feats, gram) ? '' : formRuRaw;
      const inflected = !word.unknown && (Boolean(gram) || W.isInflected(word.form, head));
      const gloss = word.ru && !looksInfinitive(word.ru, word.feats, gram) ? word.ru : '';
      // свой текст: как эту самую форму переводили в книгах — тоже перевод формы
      const seen = (word.seen || '').split(';')[0].trim();
      const seenGloss = seen && !seen.startsWith('(') && !looksInfinitive(seen, word.feats, gram) ? seen : '';
      return {
        head,
        pos: lemma.pos || lang.uposLabel(word.upos),
        meaning: lemma.ru || '',
        meaningEn: lemma.en || word.en || '',
        gloss: gloss || formRu || seenGloss || (inflected ? '' : lemma.ru || ''),   // перевод ЭТОЙ формы (или словарный, если форма и есть лемма)
        seen: word.seen || '',
        level: lemma.level || '',
        inflected,
        gram,
        formRu,
        formLevel: word.formLevel || f[2] || '',
        game: S.bestStatus(gameStatus(head), inflected ? gameStatus(word.form) : ''),   // слово или эта самая форма
      };
    }

    /** Переводы для карточки из этой книги или null, если единицы в книге нет. Предпочитаем то самое вхождение — из предложения карточки. */
    function translationsFor(card) {
      if (W.isFormKey(card.key)) {
        const list = (book.formsByKey.get(card.key) || []).map(i => words[i]);
        if (!list.length) return null;
        const s = card.example ? book.findSentence(card.example) : -1;
        const same = list.find(w => w.s === s);
        const word = same || list[0];
        const info = wordInfo(word);
        return {
          head: /PROPN/.test(word.upos) ? word.form : word.form.toLocaleLowerCase('el'),
          pos: lang.formPos, meaning: info.gloss || info.formRu, meaningEn: '', gloss: '',
          exampleRu: (same || !card.example) && word.s >= 0 ? sentences[word.s].ru : '',
          level: W.maxLevel(info.level, info.formLevel), formGram: info.gram, formRu: '', formLevel: info.formLevel,
          lemmaHead: info.head, lemmaMeaning: info.meaning, lemmaLevel: info.level,
        };
      }
      if (W.isPhraseKey(card.key)) {
        const list = (book.phrasesByKey.get(card.key) || []).map(i => phrases[i]);
        if (!list.length) return null;
        const s = card.example ? book.findSentence(card.example) : -1;
        const same = list.find(p => words[p.w[0]].s === s);
        const phrase = same || list[0];
        const sentence = sentences[words[phrase.w[0]].s];
        return {
          head: phrase.head, pos: lang.phrasePos, meaning: phrase.ru, meaningEn: '', gloss: '',
          exampleRu: (same || !card.example) && sentence ? sentence.ru : '', level: phrase.level,
        };
      }
      const list = book.wordsByKey.get(card.key);
      if (!list) return null;
      const s = card.example ? book.findSentence(card.example) : -1;
      let word = null;
      if (s >= 0) word = list.map(i => words[i]).find(w => w.s === s && (!card.form || w.form === card.form)) || null;
      const sameSentence = Boolean(word);
      word = word || words[list[0]];
      const info = wordInfo(word);
      return {
        head: info.head,
        pos: info.pos,
        meaning: info.meaning || info.gloss,
        meaningEn: info.meaningEn,
        gloss: sameSentence ? info.gloss : '',
        exampleRu: sameSentence ? sentences[s].ru : (card.example ? '' : book.sentenceOf(word).ru),
        level: info.level,
        formGram: info.inflected ? info.gram : '',
        formRu: info.inflected ? (sameSentence ? info.gloss : info.formRu) : '',
        formLevel: info.inflected ? info.formLevel : '',
      };
    }

    const make = (fields, word) => {
      const card = { ...fields, example: book.sentenceOf(word).text, book: book.title, addedAt: new Date().toISOString(), status: 'learning' };
      card.saved = translationsFor(card) || {};
      return card;
    };

    return {
      wordInfo,
      translationsFor,
      /** Новые карточки: форма слова, оборот (по первому слову), слово. */
      fromForm: word => make({ key: W.formCardKey(word), kind: 'form', form: word.form }, word),
      fromPhrase: phrase => make({ key: phrase.key, kind: 'phrase', form: book.phraseText(phrase) }, words[phrase.w[0]]),
      fromWord: word => make({ key: word.key, form: word.form }, word),
      /** То, что видит пользователь и что уходит в экспорт: своё + переводы из книги (или сохранённые). */
      view(card) {
        const fresh = translationsFor(card);
        const saved = card.saved || {};
        const view = { ...card };
        for (const field of FIELDS) view[field] = (fresh && fresh[field]) || saved[field] || '';
        if (!view.head) view.head = card.key;
        view.fromOtherBook = !fresh;
        return view;
      },
      /** Сколько единиц этой книги уже в колоде. */
      inDeck: cards => [...book.wordsByKey.keys(), ...book.phrasesByKey.keys(), ...book.formsByKey.keys()].filter(key => cards[key]).length,
      /** При открытии книги: старые карточки — к нынешней модели, запасная копия переводов — свежая для единиц этой книги.
       *  Возвращает { cards, changed } (cards — новая колода, исходная не меняется). */
      refresh(cards) {
        const next = JSON.parse(JSON.stringify(cards));
        let changed = false;
        // После пересборки книги у слова сменилась лемма (Stanza дала «απλά», а модель — «απλώς»): находим слово
        // по сохранённому предложению и форме и переносим карточку на новый ключ.
        for (const card of Object.values(next)) {
          if (W.isPhraseKey(card.key) || W.isFormKey(card.key) || book.wordsByKey.has(card.key) || !card.example || !card.form) continue;
          const s = book.findSentence(card.example);
          if (s < 0) continue;
          const word = words.find(w => w.s === s && w.form === card.form);
          if (!word || word.key === card.key || next[word.key]) continue;
          delete next[card.key];
          next[word.key] = { ...card, key: word.key };
          changed = true;
        }
        for (const card of Object.values(next)) {
          // Старые карточки хранили переводы прямо в себе — переносим их в saved.
          if (!card.saved) {
            card.saved = {};
            for (const field of FIELDS) if (card[field]) card.saved[field] = card[field];
            changed = true;
          }
          for (const field of FIELDS) if (field in card) { delete card[field]; changed = true; }
          if (W.isPhraseKey(card.key) || W.isFormKey(card.key)) {
            const fresh = translationsFor(card);
            if (fresh && JSON.stringify(fresh) !== JSON.stringify(card.saved)) { card.saved = fresh; changed = true; }
            continue;
          }
          const list = book.wordsByKey.get(card.key);
          if (!list) continue;
          if (card.needsDetails || !card.example) {   // карточка из старого списка лемм — дополнить из книги
            const word = words[list[0]];
            card.form = word.form;
            card.example = book.sentenceOf(word).text;
            card.book = book.title;
            delete card.needsDetails;
            changed = true;
          }
          const fresh = translationsFor(card);
          if (fresh && JSON.stringify(fresh) !== JSON.stringify(card.saved)) { card.saved = fresh; changed = true; }
        }
        return { cards: next, changed };
      },
    };
  }

  /** Карточка слова, встреченного в изменённой форме (форма — вторым планом). */
  const inflected = card => !W.isPhraseKey(card.key) && !W.isFormKey(card.key) && Boolean(card.form) && W.isInflected(card.form, card.head);
  return Object.assign(open, {
    FIELDS,
    inflected,
    /** Кандидаты по уровню: 'mine' — моего уровня и ниже, 'above' — выше, 'none' — без уровня. */
    bucket(card, myLevel) {
      const t = W.levelTop(card.level);
      return t < 0 ? 'none' : t <= W.LEVELS.indexOf(myLevel) ? 'mine' : 'above';
    },
    /** Поиск в колоде: query — уже в нижнем регистре. */
    matches(card, query) {
      if (!query) return true;
      return [card.head, card.key, card.form, card.meaning, card.gloss, card.meaningEn].join(' ').toLocaleLowerCase('ru').includes(query);
    },
  });
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ReaderCards;
