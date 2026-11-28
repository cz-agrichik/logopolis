// Читалка библиотеки: строит текст книги (library/books/<id>.js) или своего текста (owntext.js),
// показывает карточку слова и оборота, ведёт колоду запомненных слов и экспортирует её
// в Anki / Quizlet / Brainscape / CSV. Запуск — GreekReader.start(данные); самодостаточный файл
// (bookconverter.py --html) запускается сам: данные лежат в window.GREEK_BOOK_DATA.
(() => {
  "use strict";

  // Тексты читалки — content/ru/library.js (LibText): подключается раньше этого файла.
  const T = LibText.reader;
  const $ = selector => document.querySelector(selector);
  const book = $("#book");

  // ───────────────────── Справочники грамматики ─────────────────────

  // подписи частей речи и признаков разбора — content/ru/library.js
  const UPOS = LibText.UPOS;
  // null — признак известен, но в подсказке не нужен.
  const FEATURES = LibText.FEATURES;

  function parseFeats(rawFeats) {
    const labels = [];
    const unknown = [];
    for (const part of String(rawFeats || "").split("|")) {
      const feature = part.trim();
      if (!feature) continue;
      const [name, value] = feature.split("=");
      const table = Object.prototype.hasOwnProperty.call(FEATURES, name) ? FEATURES[name] : null;
      if (table && Object.prototype.hasOwnProperty.call(table, value)) {
        if (table[value]) labels.push(table[value]);
      } else {
        unknown.push(feature);
      }
    }
    return { labels, unknown };
  }

  function uposLabel(upos) {
    return String(upos || "").split("+").map(tag => UPOS[tag] || "").filter(Boolean).join(" + ");
  }

  // ───────────────────── Данные книги (v1 и v2) ─────────────────────

  const legacyKey = value => String(value || "").trim().normalize("NFC").toLocaleLowerCase("el");
  // Оборот — своя лексическая единица: ключ карточки «phrase:<словарная форма>» (NFC, строчные, ς → σ).
  const phraseKey = head => "phrase:" + String(head || "").normalize("NFC").toLowerCase().replace(/ς/g, "σ").replace(/\s+/g, " ").trim();
  const isPhraseKey = key => String(key).startsWith("phrase:");
  // Форма — тоже единица для карточки: «βρίσκεται» и «θα βρω» учатся по-разному. Ключ «form:<форма>|<лемма>».
  const isFormKey = key => String(key).startsWith("form:");
  const formCardKey = word => `form:${foldForm(word.form)}|${word.key}`;
  // Уровни: «B1», «A2–B1», «?». Наибольший из нескольких — по верхней границе; «?» и пустые не считаются.
  const LEVEL_ORDER = ["A1", "A2", "B1", "B2", "C1", "C2"];
  const levelTop = level => { const parts = String(level || "").split("–").filter(x => LEVEL_ORDER.includes(x)); return parts.length ? LEVEL_ORDER.indexOf(parts[parts.length - 1]) : -1; };
  const maxLevel = (...levels) => levels.filter(l => levelTop(l) >= 0).sort((a, b) => levelTop(b) - levelTop(a))[0] || levels.find(Boolean) || "";

  // ───────────── Игра: что уже учится и выучено, мой уровень ─────────────
  // Игра и библиотека — один сайт, у них общее хранилище браузера. Обучение игры читаем (не пишем).
  // Прогресс в игре — у слова, а не у карточки (ключ — как Decks.wordKey): выучили слово в любой колоде,
  // в том числе в «Словах из чтения», — оно «выучено в игре» и здесь.
  const GAME_KEY = "greekgame.learn.v1";
  const LEVEL_KEY = "greek-reader:my-level";
  const gameWordKey = front => String(front || "").normalize("NFC").toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim()
    .replace(/^(ο|η|το|οι|τα) /, "").replace(/άω$/, "ώ");
  const game = { words: new Map(), level: "" };
  const GAME_RANK = { new: 1, learning: 2, learned: 3 };
  function loadGame() {
    game.words = new Map();
    game.level = "";
    let state = null;
    try { state = JSON.parse(localStorage.getItem(GAME_KEY) || "null"); } catch (error) { state = null; }
    if (!state || !Array.isArray(state.decks)) return;
    const progress = state.progress || {}, byWord = state.v >= 2;   // до v2 прогресс был у карточки
    const put = (key, status) => { if (!game.words.has(key) || GAME_RANK[status] > GAME_RANK[game.words.get(key)]) game.words.set(key, status); };
    const statusOf = p => p ? (p.rev >= 0 ? "learned" : "learning") : "";
    if (byWord) for (const [key, p] of Object.entries(progress)) if (p) put(key, statusOf(p));
    let best = -1;
    for (const deck of state.decks) {
      const m = deck.builtin && /^([ab][12])-/.exec(deck.id || "");
      if (deck.active && m) best = Math.max(best, LEVEL_ORDER.indexOf(m[1].toUpperCase()));
      for (const card of deck.cards || []) {
        const key = gameWordKey(card.front), p = byWord ? null : progress[card.id];
        if (p) put(key, statusOf(p));
        else if (!deck.reading) put(key, "new");   // «новое» — только из колод игры: «Слова из чтения» — это наши же карточки
      }
    }
    game.level = best >= 0 ? LEVEL_ORDER[best] : "";
  }
  const gameStatus = head => game.words.get(gameWordKey(head)) || "";
  const bestStatus = (...list) => list.reduce((a, b) => (GAME_RANK[b] || 0) > (GAME_RANK[a] || 0) ? b : a, "");
  const GAME_STATUS = T.game;
  function myLevel() {
    let own = "";
    try { own = localStorage.getItem(LEVEL_KEY) || ""; } catch (error) { own = ""; }
    return LEVEL_ORDER.includes(own) ? own : game.level || "A1";
  }
  // Форма слова и лемма: ключ формы «ξύπνησαν|ξυπνώ» — как form_key() в bookconverter.py
  const foldForm = value => String(value || "").normalize("NFC").toLowerCase().replace(/ς/g, "σ").replace(/\u2019/g, "'").replace(/^'+|'+$/g, "");
  const bareHead = head => String(head || "").replace(/^(?:ο|η|το|οι|τα|ένας|μία|μια|ένα)\s+/i, "");
  // форма отличается от словарной (лемма ξυπνάω/ξυπνώ — словарная, ξύπνησαν — нет)
  const isInflected = (form, head) => {
    const f = foldForm(form), h = foldForm(bareHead(head));
    return Boolean(f && h) && f !== h && f !== h.replace(/άω$/, "ώ") && f !== h.replace(/ώ$/, "άω");
  };
  // перевод личной формы глагола в инфинитиве («ξυπνούσε — просыпаться», «αγοράσει — купить») — это перевод леммы,
  // а не формы. Личная — по разбору (VerbForm=Fin) или по грамматике формы («3 л. ед. ч.», «повелит.»): разборщик
  // нередко принимает сослагательное после να за инфинитив. Инфинитив — «купить», «не знать», «быть в состоянии»,
  // но не «терпеть не может» и не «у нас есть» (как ru_infinitive() в bookconverter.py).
  const ruInfinitive = gloss => LibText.ru.infinitive(gloss);
  const personalForm = (feats, gram) => /VerbForm=Fin/.test(feats || "") || LibText.ru.personalGram(gram);
  const looksInfinitive = (gloss, feats, gram) => personalForm(feats, gram) && ruInfinitive(gloss);
  const squash = value => String(value || "").replace(/\s+/g, " ").trim();

  function normalizeData(input) {
    if (!input || typeof input.text !== "string" || !input.text || !Array.isArray(input.words)) {
      return null;
    }
    const chars = Array.from(input.text);
    const slice = (start, end) => chars.slice(start, end).join("");
    const v2 = input.version >= 2;
    const sentences = v2 && Array.isArray(input.sentences)
      ? input.sentences.map(([start, end, ru]) => ({ start, end, ru: ru || "" }))
      : [];

    let cursor = 0;
    const words = [];
    for (const item of input.words) {
      if (!Number.isInteger(item.start) || !Number.isInteger(item.end) ||
          item.start < cursor || item.end <= item.start || item.end > chars.length) {
        throw new Error(T.badPositions);
      }
      cursor = item.end;
      const form = slice(item.start, item.end);
      words.push({
        start: item.start,
        end: item.end,
        s: Number.isInteger(item.s) && sentences[item.s] ? item.s : -1,
        form,
        lemma: item.lemma || form,
        key: item.key || legacyKey(item.lemma || form),
        upos: item.upos || "",
        feats: item.feats || "",
        ru: item.ru || "",
        en: item.en || "",
        seen: item.seen || "",          // свой текст: как форму переводили в книгах
        gram: item.gram || "",          // свой текст: грамматика формы («аорист, 3 л. мн. ч.»)
        formRu: item.formRu || "",      // свой текст: перевод именно этой формы
        formLevel: item.formLevel || "",
        unknown: Boolean(item.unknown), // свой текст: слова нет в словаре сайта
        guess: Boolean(item.guess),     // свой текст: нашлось без учёта ударений
      });
    }

    // Обороты (версия 3): [[номера слов], словарная форма, перевод]
    const phrases = [];
    const phrasesOfWord = new Map();
    for (const item of Array.isArray(input.phrases) ? input.phrases : []) {
      if (!Array.isArray(item) || !Array.isArray(item[0])) continue;
      const w = item[0].filter(i => Number.isInteger(i) && i >= 0 && i < words.length);
      if (w.length < 2) continue;
      const head = String(item[1] || "");
      const index = phrases.push({ w, head, ru: String(item[2] || ""), level: item[3] || "", key: phraseKey(head) }) - 1;
      for (const i of w) {
        if (!phrasesOfWord.has(i)) phrasesOfWord.set(i, []);
        phrasesOfWord.get(i).push(index);
      }
    }

    // Старый формат без названия: берём первую строку текста, которая не ссылка.
    const firstLine = input.text.split("\n").map(line => line.trim())
      .find(line => /\p{L}/u.test(line) && !/^https?:\/\//.test(line)) || "";

    // Главы. Старые данные — одна глава на весь текст.
    const chapters = (v2 && Array.isArray(input.chapters) ? input.chapters : [])
      .filter(ch => ch && Number.isInteger(ch.start) && Number.isInteger(ch.end) && ch.end >= ch.start)
      .map(ch => ({ title: String(ch.title || ""), start: ch.start, end: Math.min(ch.end, chars.length) }));
    if (!chapters.length) chapters.push({ title: input.title || firstLine, start: 0, end: chars.length });

    return {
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
      forms: (input.forms && typeof input.forms === "object") ? input.forms : {},   // «форма|лемма» → [грамматика, перевод, уровень]
      meta: input.meta || {},
    };
  }

  // ───────────────────── Колода (localStorage) ─────────────────────

  const STORE_KEY = "greek-reader:deck:v2";
  const LEGACY_STORE_KEY = "greek-reader:remembered-lemmas:v1";
  let cards = {};
  let storageError = "";

  function loadDeck() {
    try {
      const saved = localStorage.getItem(STORE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (!parsed || typeof parsed.cards !== "object") throw new Error("format");
        cards = parsed.cards;
        return;
      }
      // Переезд со старой версии: там хранился только список лемм.
      const legacy = JSON.parse(localStorage.getItem(LEGACY_STORE_KEY) || "[]");
      if (Array.isArray(legacy) && legacy.length) {
        const now = new Date().toISOString();
        for (const key of legacy) {
          if (typeof key === "string" && key) {
            cards[key] = { key, head: key, status: "learning", addedAt: now, needsDetails: true };
          }
        }
        persist(cards);
      }
    } catch (error) {
      storageError = T.storageRead;
    }
  }

  function persist(next) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ version: 2, cards: next }));
    } catch (error) {
      storageError = T.storageWrite;
      return false;
    }
    cards = next;
    storageError = "";
    return true;
  }

  function updateCards(mutator) {
    const next = JSON.parse(JSON.stringify(cards));
    mutator(next);
    const ok = persist(next);
    refreshAll();
    return ok;
  }

  // ───────────────────── Построение текста ─────────────────────

  let data = null;
  const elementsByKey = new Map();
  const wordElements = [];                 // номер слова → его элемент
  const phrasesByKey = new Map();          // ключ оборота → номера его вхождений в data.phrases
  const formsByKey = new Map();            // ключ карточки формы → номера слов в этой форме
  const phraseWords = i => data.phrases[i].w.map(w => wordElements[w]).filter(Boolean);
  // слово как часть оборота: самый длинный оборот, куда оно входит (или null)
  const phraseOfWord = index => (data.phrasesOfWord.get(index) || [])
    .map(i => data.phrases[i]).sort((a, b) => b.w.length - a.w.length)[0] || null;
  const phraseIndex = phrase => data.phrases.indexOf(phrase);
  // текст вхождения оборота: от первого его слова до последнего («έριξε μια γρήγορη ματιά»)
  const phraseText = phrase => squash(data.slice(data.words[phrase.w[0]].start, data.words[phrase.w[phrase.w.length - 1]].end));
  const sentenceElements = [];

  function makeWordElement(word, index) {
    const element = document.createElement("span");
    element.className = "word";
    element.tabIndex = 0;
    element.setAttribute("role", "button");
    element.dataset.i = String(index);
    element.textContent = word.form;
    if (data.phrasesOfWord.has(index)) element.classList.add("word--phrase");
    if (word.unknown) element.classList.add("word--unknown");
    if (!elementsByKey.has(word.key)) elementsByKey.set(word.key, []);
    elementsByKey.get(word.key).push(element);
    wordElements[index] = element;
    return element;
  }

  const chapterSections = [];

  function indexPhrases() {
    data.phrases.forEach((phrase, i) => {
      if (!phrasesByKey.has(phrase.key)) phrasesByKey.set(phrase.key, []);
      phrasesByKey.get(phrase.key).push(i);
    });
    data.words.forEach((word, i) => {
      const key = formCardKey(word);
      if (!formsByKey.has(key)) formsByKey.set(key, []);
      formsByKey.get(key).push(i);
    });
  }

  function renderBook() {
    const fragment = document.createDocumentFragment();
    let target = fragment;
    let cursor = 0;
    let nextChapter = 0;
    const text = (start, end) => {
      if (end > start) target.appendChild(document.createTextNode(data.slice(start, end)));
    };
    // Каждая глава — свой <section>. Открываем новую, как только дошли до её начала;
    // разделитель между главами (пустые строки) не выводим — отступ даёт CSS.
    const advance = position => {
      while (nextChapter < data.chapters.length && data.chapters[nextChapter].start <= position) {
        const chapter = data.chapters[nextChapter];
        if (nextChapter > 0) text(cursor, Math.min(data.chapters[nextChapter - 1].end, chapter.start));
        const section = document.createElement("section");
        section.className = "chapter";
        section.id = `chapter-${nextChapter + 1}`;
        section.dataset.chapter = String(nextChapter);
        fragment.appendChild(section);
        chapterSections.push(section);
        target = section;
        cursor = Math.max(cursor, chapter.start);
        nextChapter += 1;
      }
    };

    // Сначала проверяем, что каждое слово лежит внутри своего предложения.
    const nested = data.sentences.length > 0 && data.words.every(word => {
      const sentence = data.sentences[word.s];
      return sentence && word.start >= sentence.start && word.end <= sentence.end;
    }) && data.sentences.every((sentence, i) =>
      sentence.start < sentence.end && (i === 0 || sentence.start >= data.sentences[i - 1].end));

    advance(0);
    if (nested) {
      let w = 0;
      data.sentences.forEach((sentence, s) => {
        advance(sentence.start);
        text(cursor, sentence.start);
        const span = document.createElement("span");
        span.className = "sentence";
        let inner = sentence.start;
        while (w < data.words.length && data.words[w].s === s) {
          const word = data.words[w];
          if (word.start > inner) span.appendChild(document.createTextNode(data.slice(inner, word.start)));
          span.appendChild(makeWordElement(word, w));
          inner = word.end;
          w += 1;
        }
        if (sentence.end > inner) span.appendChild(document.createTextNode(data.slice(inner, sentence.end)));
        target.appendChild(span);
        sentenceElements[s] = span;
        cursor = sentence.end;
      });
    } else {
      data.words.forEach((word, w) => {
        advance(word.start);
        text(cursor, word.start);
        target.appendChild(makeWordElement(word, w));
        cursor = word.end;
      });
    }
    advance(data.chars.length);
    text(cursor, data.chapters[data.chapters.length - 1].end);
    book.replaceChildren(fragment);
  }

  // ── Оглавление: выпадающий список глав в шапке ──
  const chapterSelect = $("#chapter-select");
  let currentChapter = -1;

  function setupChapters() {
    if (!chapterSelect) return;
    if (data.chapters.length < 2) {
      chapterSelect.hidden = true;
      return;
    }
    chapterSelect.replaceChildren(...data.chapters.map((chapter, i) => {
      const option = document.createElement("option");
      option.value = String(i);
      option.textContent = chapter.title || T.chapter(i + 1);
      return option;
    }));
    chapterSelect.hidden = false;
    chapterSelect.addEventListener("change", () => {
      const section = chapterSections[Number(chapterSelect.value)];
      if (section) {
        hidePopover();
        const top = section.getBoundingClientRect().top + window.scrollY - 70;
        window.scrollTo({ top, behavior: reduceMotion() ? "auto" : "smooth" });
      }
    });
  }

  function updateCurrentChapter() {
    if (!chapterSelect || chapterSections.length < 2) return;
    let index = 0;
    chapterSections.forEach((section, i) => {
      if (section.getBoundingClientRect().top < window.innerHeight * 0.35) index = i;
    });
    if (index !== currentChapter) {
      currentChapter = index;
      chapterSelect.value = String(index);
    }
  }


  function sentenceOf(word) {
    if (word.s >= 0) {
      const sentence = data.sentences[word.s];
      return { text: squash(data.slice(sentence.start, sentence.end)), ru: sentence.ru };
    }
    // Старый формат: ищем границы предложения по знакам препинания.
    const stops = new Set([".", "!", "?", ";", "…", "\n"]);
    let start = word.start;
    while (start > 0 && !stops.has(data.chars[start - 1])) start -= 1;
    let end = word.end;
    while (end < data.chars.length && !stops.has(data.chars[end])) end += 1;
    if (end < data.chars.length && data.chars[end] !== "\n") end += 1;
    return { text: squash(data.slice(start, end)), ru: "" };
  }

  // Три слоя слова: лемма (ξυπνάω — «просыпаться», уровень слова), форма (ξύπνησαν — аорист, 3 л. мн. ч.,
  // «проснулись», уровень формы) и место в тексте (перевод в этом предложении). Форма — в паре только
  // с переводом формы, лемма — со словарным переводом.
  function wordInfo(word) {
    const lemma = data.lemmas[word.key] || {};
    const head = lemma.head || word.lemma || word.form;
    const f = data.forms[`${foldForm(word.form)}|${word.key}`] || [];
    const gram = word.gram || f[0] || "";
    const formRuRaw = word.formRu || f[1] || "";
    const formRu = looksInfinitive(formRuRaw, word.feats, gram) ? "" : formRuRaw;
    const inflected = !word.unknown && (Boolean(gram) || isInflected(word.form, head));
    const gloss = word.ru && !looksInfinitive(word.ru, word.feats, gram) ? word.ru : "";
    // свой текст: как эту самую форму переводили в книгах — тоже перевод формы
    const seen = (word.seen || "").split(";")[0].trim();
    const seenGloss = seen && !seen.startsWith("(") && !looksInfinitive(seen, word.feats, gram) ? seen : "";
    return {
      head,
      pos: lemma.pos || uposLabel(word.upos),
      meaning: lemma.ru || "",
      meaningEn: lemma.en || word.en || "",
      gloss: gloss || formRu || seenGloss || (inflected ? "" : lemma.ru || ""),   // перевод ЭТОЙ формы (или словарный, если форма и есть лемма)
      seen: word.seen || "",
      level: lemma.level || "",
      inflected,
      gram,
      formRu,
      formLevel: word.formLevel || f[2] || "",
      game: bestStatus(gameStatus(head), inflected ? gameStatus(word.form) : ""),   // слово или эта самая форма
    };
  }

  // Уровень (CEFR; в греческой сертификации Α1–Γ2): "B1", "A2–B1" — на границе, "?" — не ясен, "" — нет данных.
  // prefix — T.level.form («форма …») или T.level.word («слово …»)
  function showLevel(chip, level, prefix = "") {
    chip.hidden = !level;
    chip.textContent = (prefix ? prefix + " " : "") + (level === "?" ? (prefix ? "?" : T.level.unknown) : level);
    chip.title = (prefix === T.level.form ? T.level.formTip : prefix === T.level.word ? T.level.wordTip : "") + T.level.tip;
  }

  const wiktionary = value => `https://en.wiktionary.org/wiki/${encodeURIComponent(String(value).toLocaleLowerCase("el"))}#Greek`;

  // ── Модель карточки ──
  // В колоде хранится только своё: греческое слово (ключ леммы + форма), предложение
  // из книги, название книги, статус и даты. Переводы — производные данные книги:
  // они берутся из book_content.js в момент показа и экспорта (см. cardView).
  // Поле saved — копия последнего известного перевода, только на случай, когда
  // слово открыто в другой книге и взять перевод больше неоткуда.
  const TRANSLATION_FIELDS = ["head", "pos", "meaning", "meaningEn", "gloss", "exampleRu", "level", "formGram", "formRu", "formLevel",
    "lemmaHead", "lemmaMeaning", "lemmaLevel"];

  function cardFromForm(word) {
    const card = {
      key: formCardKey(word),
      kind: "form",
      form: word.form,
      example: sentenceOf(word).text,
      book: data.title,
      addedAt: new Date().toISOString(),
      status: "learning",
    };
    card.saved = translationsFor(card) || {};
    return card;
  }

  function cardFromPhrase(phrase) {
    const first = data.words[phrase.w[0]];
    const card = {
      key: phrase.key,
      kind: "phrase",
      form: phraseText(phrase),
      example: sentenceOf(first).text,
      book: data.title,
      addedAt: new Date().toISOString(),
      status: "learning",
    };
    card.saved = translationsFor(card) || {};
    return card;
  }

  function cardFromWord(word) {
    const sentence = sentenceOf(word);
    const card = {
      key: word.key,
      form: word.form,
      example: sentence.text,
      book: data.title,
      addedAt: new Date().toISOString(),
      status: "learning",
    };
    card.saved = translationsFor(card) || {};
    return card;
  }

  // Индекс предложений книги по тексту — чтобы найти сохранённое предложение карточки.
  let sentenceIndex = null;
  function findSentence(textValue) {
    if (!sentenceIndex) {
      sentenceIndex = new Map();
      data.sentences.forEach((sentence, i) => {
        const key = squash(data.slice(sentence.start, sentence.end));
        if (!sentenceIndex.has(key)) sentenceIndex.set(key, i);
      });
    }
    return sentenceIndex.has(squash(textValue)) ? sentenceIndex.get(squash(textValue)) : -1;
  }

  // Переводы для карточки из текущей книги или null, если слова в книге нет.
  function translationsFor(card) {
    if (isFormKey(card.key)) {
      const list = (formsByKey.get(card.key) || []).map(i => data.words[i]);
      if (!list.length) return null;
      const s = card.example ? findSentence(card.example) : -1;
      const same = list.find(w => w.s === s);
      const word = same || list[0];
      const info = wordInfo(word);
      return {
        head: /PROPN/.test(word.upos) ? word.form : word.form.toLocaleLowerCase("el"),
        pos: T.pos.form, meaning: info.gloss || info.formRu, meaningEn: "", gloss: "",
        exampleRu: (same || !card.example) && word.s >= 0 ? data.sentences[word.s].ru : "",
        level: maxLevel(info.level, info.formLevel), formGram: info.gram, formRu: "", formLevel: info.formLevel,
        lemmaHead: info.head, lemmaMeaning: info.meaning, lemmaLevel: info.level,
      };
    }
    if (isPhraseKey(card.key)) {
      const list = (phrasesByKey.get(card.key) || []).map(i => data.phrases[i]);
      if (!list.length) return null;
      const s = card.example ? findSentence(card.example) : -1;
      const same = list.find(p => data.words[p.w[0]].s === s);
      const phrase = same || list[0];
      const sentence = data.sentences[data.words[phrase.w[0]].s];
      return {
        head: phrase.head, pos: T.pos.phrase, meaning: phrase.ru, meaningEn: "", gloss: "",
        exampleRu: (same || !card.example) && sentence ? sentence.ru : "", level: phrase.level,
      };
    }
    const elements = elementsByKey.get(card.key);
    if (!elements) return null;
    // Предпочитаем то самое вхождение, из предложения карточки.
    const s = card.example ? findSentence(card.example) : -1;
    let word = null;
    if (s >= 0) {
      word = elements.map(e => data.words[Number(e.dataset.i)])
        .find(w => w.s === s && (!card.form || w.form === card.form)) || null;
    }
    const sameSentence = Boolean(word);
    word = word || data.words[Number(elements[0].dataset.i)];
    const info = wordInfo(word);
    return {
      head: info.head,
      pos: info.pos,
      meaning: info.meaning || info.gloss,
      meaningEn: info.meaningEn,
      gloss: sameSentence ? info.gloss : "",
      exampleRu: sameSentence ? data.sentences[s].ru : (card.example ? "" : sentenceOf(word).ru),
      level: info.level,
      formGram: info.inflected ? info.gram : "",
      formRu: info.inflected ? (sameSentence ? info.gloss : info.formRu) : "",
      formLevel: info.inflected ? info.formLevel : "",
    };
  }

  // То, что видит пользователь и что уходит в экспорт: своё + переводы из книги.
  function cardView(card) {
    const fresh = translationsFor(card);
    const saved = card.saved || {};
    const view = { ...card };
    for (const field of TRANSLATION_FIELDS) {
      view[field] = (fresh && fresh[field]) || saved[field] || "";
    }
    if (!view.head) view.head = card.key;
    view.fromOtherBook = !fresh;
    return view;
  }

  // При открытии книги: приводим старые карточки к новой модели и обновляем
  // запасную копию переводов для слов, которые есть в этой книге.
  function refreshCardsFromBook() {
    const next = JSON.parse(JSON.stringify(cards));
    let changed = false;
    // Если после перегенерации книги у слова сменилась лемма (например, Stanza дала
    // «απλά», а модель — «απλώς»), находим слово по сохранённому предложению и форме
    // и переносим карточку на новый ключ.
    for (const card of Object.values(next)) {
      if (isPhraseKey(card.key) || isFormKey(card.key) || elementsByKey.has(card.key) || !card.example || !card.form) continue;
      const s = findSentence(card.example);
      if (s < 0) continue;
      const word = data.words.find(w => w.s === s && w.form === card.form);
      if (!word || word.key === card.key || next[word.key]) continue;
      delete next[card.key];
      next[word.key] = { ...card, key: word.key };
      changed = true;
    }
    for (const card of Object.values(next)) {
      // Старые карточки хранили переводы прямо в себе — переносим их в saved.
      if (!card.saved) {
        card.saved = {};
        for (const field of TRANSLATION_FIELDS) {
          if (card[field]) card.saved[field] = card[field];
        }
        changed = true;
      }
      for (const field of TRANSLATION_FIELDS) {
        if (field in card) { delete card[field]; changed = true; }
      }
      if (isPhraseKey(card.key) || isFormKey(card.key)) {
        const fresh = translationsFor(card);
        if (fresh && JSON.stringify(fresh) !== JSON.stringify(card.saved)) { card.saved = fresh; changed = true; }
        continue;
      }
      const elements = elementsByKey.get(card.key);
      if (!elements) continue;
      if (card.needsDetails || !card.example) {
        const word = data.words[Number(elements[0].dataset.i)];
        card.form = word.form;
        card.example = sentenceOf(word).text;
        card.book = data.title;
        delete card.needsDetails;
        changed = true;
      }
      const fresh = translationsFor(card);
      if (fresh && JSON.stringify(fresh) !== JSON.stringify(card.saved)) {
        card.saved = fresh;
        changed = true;
      }
    }
    if (changed) persist(next);
  }

  // ───────────────────── Подсветка и счётчики ─────────────────────

  const deckButton = $("#deck-button");
  const deckCount = $("#deck-count");

  const learningCard = key => cards[key] && cards[key].status !== "learned";

  function refreshHighlights() {
    const lit = new Set();
    for (const [key, elements] of elementsByKey) if (learningCard(key)) for (const element of elements) lit.add(element);
    for (const [key, list] of phrasesByKey) if (learningCard(key)) for (const i of list) for (const element of phraseWords(i)) lit.add(element);
    for (const [key, list] of formsByKey) if (learningCard(key)) for (const i of list) lit.add(wordElements[i]);
    for (const element of wordElements) if (element) element.classList.toggle("word--learning", lit.has(element));
  }

  function refreshCounts() {
    const all = Object.values(cards);
    const learning = all.filter(card => card.status !== "learned").length;
    deckCount.textContent = String(learning);
    deckButton.setAttribute("aria-label", T.deckLabel(learning, all.length - learning));
    $("#tab-learning-count").textContent = String(learning);
    $("#tab-learned-count").textContent = String(all.length - learning);
  }

  function refreshMeta() {
    if (!data) return;
    const known = [...elementsByKey.keys(), ...phrasesByKey.keys(), ...formsByKey.keys()].filter(key => cards[key]).length;
    const parts = [];
    const n = data.chapters.length;
    if (n > 1) parts.push(T.meta.chapters(n));
    parts.push(T.meta.words(data.words.length), T.meta.lemmas(elementsByKey.size));
    if (phrasesByKey.size) parts.push(T.meta.phrases(phrasesByKey.size));
    if (known) parts.push(T.meta.inDeck(known));
    if (textLevel) parts.push(T.meta.level(textLevel.level));
    $("#book-meta").textContent = parts.join(" · ");
    $("#book-meta").title = textLevel ? textLevelTip(textLevel) : "";
  }

  // уровень текста по словарю (owntext.js): покрытие 95% — понятно с опорой на контекст, 98% — свободно
  let textLevel = null;
  const textLevelTip = T.textLevelTip;

  function refreshAll() {
    refreshHighlights();
    refreshCounts();
    refreshMeta();
    if (!popover.hidden && currentWord) renderPopoverActions();
    if (!deckPanel.hidden) renderDeckList();
    renderMarginNotes();
  }

  // ───────────────────── Заметки на полях ─────────────────────
  // Для каждого слова из колоды («Учу») на правом поле пишется «форма — перевод»
  // на уровне строки, где слово стоит. В одном абзаце слово подписывается один раз.
  // Узкий экран (телефон): полей нет — те же заметки выписываются под абзацем, где слово стоит.

  const page = $("#page");
  const margin = $("#margin");
  const marginToggle = $("#margin-toggle");
  const MARGIN_PREF_KEY = "greek-reader:margin-notes";
  let marginEnabled = true;
  try { marginEnabled = localStorage.getItem(MARGIN_PREF_KEY) !== "off"; } catch (error) { /* не страшно */ }
  let paragraphOfWord = [];

  function computeParagraphs() {
    let paragraph = 0;
    let cursor = 0;
    paragraphOfWord = data.words.map(word => {
      let newlines = 0;
      for (let i = cursor; i < word.start; i += 1) if (data.chars[i] === "\n") newlines += 1;
      if (newlines >= 2) paragraph += 1;
      cursor = word.end;
      return paragraph;
    });
  }

  function renderMarginNotes() {
    if (!data || !margin) return;
    page.classList.toggle("page--no-margin", !marginEnabled);
    marginToggle.setAttribute("aria-pressed", String(marginEnabled));
    for (const element of book.querySelectorAll(".word--noted")) element.classList.remove("word--noted");
    margin.replaceChildren();
    for (const block of book.querySelectorAll(".para-notes")) block.remove();
    if (!marginEnabled) return;
    const inline = margin.offsetParent === null;   // узкий экран: полей нет — заметки под абзацами

    // Заметка — лексическая единица: слово или оборот. Запомненный оборот подписывается целиком;
    // запомненное слово внутри оборота — тоже оборотом (в этом месте текста оно значит то, что весь оборот).
    // В одном абзаце одна и та же единица подписывается один раз.
    const originTop = inline ? 0 : margin.getBoundingClientRect().top;
    const items = [];
    const seen = new Set();
    const add = (index, unit) => {
      const id = unit ? `p${phraseIndex(unit)}` : `w${index}`;
      const once = `${unit ? unit.key : data.words[index].key}|${paragraphOfWord[index]}`;
      if (seen.has(id) || seen.has(once)) return;
      seen.add(id);
      seen.add(once);
      const element = wordElements[index];
      items.push({ element, index, unit, top: inline ? index : element.getBoundingClientRect().top - originTop });
    };
    for (const [key, elements] of elementsByKey) {
      if (!learningCard(key)) continue;
      for (const element of elements) {
        const index = Number(element.dataset.i);
        const unit = phraseOfWord(index);
        add(unit ? unit.w[0] : index, unit);
      }
    }
    for (const [key, list] of phrasesByKey) {
      if (!learningCard(key)) continue;
      for (const i of list) add(data.phrases[i].w[0], data.phrases[i]);
    }
    for (const [key, list] of formsByKey) {
      if (!learningCard(key)) continue;
      for (const i of list) add(i, phraseOfWord(i));
    }
    items.sort((a, b) => a.top - b.top);

    let bottom = -Infinity;
    const blocks = new Map();   // абзац → блок заметок под ним (узкий экран)
    for (const item of items) {
      const word = data.words[item.index];
      // оборот — словарная форма со словарным переводом («ρίχνω μια ματιά — взглянуть»);
      // слово — форма с переводом формы, а у изменённой формы ниже мелко: «аорист от ξυπνάω»
      let label = word.form;
      let gloss;
      let below = "";
      if (item.unit) {
        label = item.unit.head;
        gloss = item.unit.ru;
      } else {
        const info = wordInfo(word);
        gloss = info.gloss;
        if (info.inflected) {
          const what = (info.gram.split(",")[0] || T.margin.defaultWhat).trim();
          below = T.margin.formOf(what, bareHead(info.head)) + (gloss ? "" : info.meaning ? ` (${info.meaning.split(";")[0]})` : "");
        }
      }
      // Служебные слова («(артикль)», «(частица)») на полях — только шум.
      if ((!gloss && !below) || (gloss && gloss.startsWith("("))) continue;
      const note = document.createElement("button");
      note.type = "button";
      note.className = item.unit ? "margin-note margin-note--phrase" : "margin-note";
      // уже выучено в игре — пометка зелёным: подсказка на полях для связности, учить не нужно
      const known = item.unit ? gameStatus(item.unit.head) : wordInfo(word).game;
      if (known === "learned") { note.classList.add("margin-note--known"); note.title = T.marginKnown; }
      note.dataset.i = String(item.index);
      const greek = el("span", "margin-note__gr", note);
      greek.lang = "el";
      greek.textContent = label;
      if (gloss) note.append(` — ${gloss}`);
      if (below) {
        const small = el("span", "margin-note__gram", note);
        small.textContent = below;
      }
      if (inline) {
        notesBlockFor(paragraphOfWord[item.index], blocks).appendChild(note);
      } else {
        margin.appendChild(note);
        // Заметки не наезжают друг на друга: следующая сдвигается ниже.
        const top = Math.max(item.top, bottom + 6);
        note.style.top = `${top}px`;
        bottom = top + note.offsetHeight;
      }
      for (const element of item.unit ? phraseWords(phraseIndex(item.unit)) : [item.element]) element.classList.add("word--noted");
    }
  }

  /** Блок заметок под абзацем: сразу после последнего предложения абзаца (узкий экран). */
  function notesBlockFor(paragraph, blocks) {
    if (blocks.has(paragraph)) return blocks.get(paragraph);
    let last = -1;
    for (let i = 0; i < paragraphOfWord.length; i += 1) if (paragraphOfWord[i] === paragraph) last = i;
    const word = wordElements[last];
    const after = (word && word.closest(".sentence")) || word;
    const block = document.createElement("span");
    block.className = "para-notes";
    after.after(block);
    blocks.set(paragraph, block);
    return block;
  }

  let marginTimer = 0;
  function scheduleMarginNotes() {
    clearTimeout(marginTimer);
    marginTimer = setTimeout(renderMarginNotes, 120);
  }

  // ───────────────────── Карточка слова ─────────────────────

  const popover = document.createElement("div");
  popover.className = "popover";
  popover.hidden = true;
  popover.setAttribute("role", "dialog");
  popover.setAttribute("aria-label", T.popover.aria);

  const el = (tag, className, parent) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  };

  // Слово внутри оборота: главная единица — оборот (сверху, крупно), ниже — само слово, мельче.
  const pPhrase = el("div", "popover__phrase", popover);
  const pPhraseTop = el("div", "popover__top", pPhrase);
  const pPhraseHead = el("span", "popover__form", pPhraseTop);
  pPhraseHead.lang = "el";
  const pPhraseChip = el("span", "chip popover__pos popover__phrase-chip", pPhraseTop);
  pPhraseChip.textContent = T.popover.phraseChip;
  const pPhraseLevel = el("span", "chip chip--level", pPhraseTop);
  const pPhraseRu = el("div", "popover__gloss", pPhrase);
  const pWordLabel = el("div", "popover__label", popover);
  pWordLabel.textContent = T.popover.wordInPhrase;
  const pTop = el("div", "popover__top", popover);
  const pForm = el("span", "popover__form", pTop);
  const pPos = el("span", "chip popover__pos", pTop);
  const pGloss = el("div", "popover__gloss", popover);
  const pEn = el("div", "popover__en", popover);
  const pGram = el("div", "popover__gram", popover);             // грамматика формы + уровень формы
  const pLemma = el("div", "popover__lemma", popover);
  const pSeen = el("div", "popover__seen", popover);
  const pGame = el("div", "popover__game", popover);
  const pGrammar = el("div", "popover__grammar", popover);
  const pRaw = el("div", "popover__raw", popover);
  const pSentence = el("div", "popover__sentence", popover);
  const pSentenceToggle = el("button", "disclosure", pSentence);
  pSentenceToggle.type = "button";
  pSentenceToggle.textContent = T.popover.sentence;
  const pSentenceText = el("div", "popover__sentence-text", pSentence);
  const pActions = el("div", "popover__actions", popover);
  const pError = el("div", "popover__error", popover);
  document.body.appendChild(popover);
  // Клики внутри карточки не должны закрывать её (кнопки перерисовываются на лету).
  popover.addEventListener("click", event => event.stopPropagation());

  let currentWord = null;
  let currentPhrase = null;   // оборот, в который входит выбранное слово (лексическая единица — он)
  let currentElement = null;
  let showSentence = false;
  let phraseElements = [];

  function markPhrase(elements) {
    for (const node of phraseElements) node.classList.remove("word--phrase-active");
    phraseElements = elements;
    for (const node of phraseElements) node.classList.add("word--phrase-active");
  }

  pSentenceToggle.addEventListener("click", () => {
    showSentence = !showSentence;
    pSentenceToggle.setAttribute("aria-expanded", String(showSentence));
    pSentenceText.hidden = !showSentence;
    if (currentElement) positionPopover(currentElement);
  });

  // changesDeck: кнопка меняет колоду — её блокируем, если хранилище недоступно.
  function button(label, className, onClick, changesDeck = true) {
    const node = document.createElement("button");
    node.type = "button";
    node.className = className;
    node.textContent = label;
    node.disabled = changesDeck && Boolean(storageError);
    node.addEventListener("click", onClick);
    return node;
  }

  function renderPopoverActions() {
    // Единицы для карточки: оборот (если слово в нём) или слово — главная; форма слова (если она изменённая)
    // и само слово внутри оборота — запасные, ссылками ниже.
    const info = wordInfo(currentWord);
    const units = [];
    const P = T.popover;
    if (currentPhrase) units.push({ key: currentPhrase.key, make: () => cardFromPhrase(currentPhrase), what: P.phrase, button: P.rememberPhrase, link: "" });
    units.push({ key: currentWord.key, make: () => cardFromWord(currentWord), what: P.word,
      button: info.inflected ? P.rememberWord : P.remember, link: P.onlyWord(bareHead(info.head)) });
    if (info.inflected) units.push({ key: formCardKey(currentWord), make: () => cardFromForm(currentWord), what: P.form,
      button: "", link: P.onlyForm(currentWord.form) });
    const [main, ...rest] = units;
    const card = cards[main.key];
    pActions.replaceChildren();
    if (!card) {
      pActions.append(button(main.button, "button", () => {
        const rect = currentElement.getBoundingClientRect();
        const fresh = main.make();
        if (updateCards(next => { next[fresh.key] = fresh; })) {
          flyToDeck(rect, cardView(fresh));
          lastAddedKey = fresh.key;
        }
      }));
    } else if (card.status !== "learned") {
      const status = el("span", "popover__status");
      status.textContent = P.inCards(main.what);
      pActions.append(
        status,
        button(P.learnedBtn, "button button--quiet", () => {
          updateCards(next => { next[card.key].status = "learned"; next[card.key].learnedAt = new Date().toISOString(); });
          toast(P.movedToLearned);
        }),
      );
    } else {
      const status = el("span", "popover__status");
      status.textContent = P.learned(main.what);
      pActions.append(
        status,
        button(P.again, "button button--quiet", () => {
          updateCards(next => { next[card.key].status = "learning"; delete next[card.key].learnedAt; });
        }),
      );
    }
    for (const unit of rest) {
      const extra = el("div", "popover__word-action", pActions);
      if (cards[unit.key]) extra.textContent = P.alsoInCards(unit.what, cardView(cards[unit.key]).head);
      else extra.append(button(unit.link, "link-button", () => {
        const rect = currentElement.getBoundingClientRect();
        const fresh = unit.make();
        if (updateCards(next => { next[fresh.key] = fresh; })) { flyToDeck(rect, cardView(fresh)); lastAddedKey = fresh.key; }
      }));
    }
    pError.textContent = storageError;
    pError.hidden = !storageError;
  }

  function showPopover(element) {
    const word = data.words[Number(element.dataset.i)];
    if (!word) return;
    const info = wordInfo(word);

    if (currentElement) currentElement.classList.remove("word--selected");
    setActiveSentence(word.s);
    currentWord = word;
    currentElement = element;
    element.classList.add("word--selected");

    // оборот: самый длинный из тех, куда входит слово, — главная единица карточки, все его слова подсвечены
    const index = Number(element.dataset.i);
    const phrase = phraseOfWord(index);
    currentPhrase = phrase;
    popover.classList.toggle("popover--phrase", Boolean(phrase));
    pPhrase.hidden = !phrase;
    pWordLabel.hidden = !phrase;
    markPhrase(phrase ? phraseWords(phraseIndex(phrase)) : []);
    if (phrase) {
      pPhraseHead.textContent = phrase.head;
      pPhraseRu.textContent = phrase.ru;
      showLevel(pPhraseLevel, phrase.level);
    }

    pForm.textContent = word.form;
    pPos.textContent = info.pos;
    pPos.hidden = !info.pos;

    // сверху — перевод ЭТОЙ формы (в книге — в этом предложении); словарный перевод — только у леммы ниже
    pGloss.textContent = info.gloss || (word.unknown ? T.popover.notInDict : info.inflected ? T.popover.formUnknown : T.popover.noTranslation);
    pGloss.classList.toggle("popover__gloss--empty", !info.gloss);
    pEn.textContent = info.meaningEn && !info.inflected ? `en: ${info.meaningEn}` : "";
    pEn.hidden = !pEn.textContent;

    pGram.replaceChildren();
    pGram.hidden = !(info.inflected && info.gram);
    if (!pGram.hidden) {
      pGram.append(info.gram);
      if (info.formLevel) { const chip = el("span", "chip chip--level", pGram); showLevel(chip, info.formLevel, T.level.form); }
    }

    pLemma.replaceChildren();
    pLemma.hidden = word.unknown;
    if (info.inflected) pLemma.append(T.popover.lemmaFrom);
    const head = el("b", "", pLemma);
    head.textContent = info.head;
    head.lang = "el";
    if (info.meaning && (info.inflected || info.meaning !== info.gloss)) pLemma.append(` — ${info.meaning}`);
    if (info.level) { const chip = el("span", "chip chip--level", pLemma); showLevel(chip, info.level, info.inflected ? T.level.word : ""); }
    pSeen.replaceChildren();
    if (info.seen && !info.seen.startsWith("(")) pSeen.append(T.popover.seen(info.seen));
    if (word.unknown || data.meta.source === "own") {
      if (pSeen.childNodes.length) pSeen.append(" · ");
      const link = el("a", "", pSeen);
      link.href = wiktionary(word.unknown ? word.form.replace(/['’]$/, "") : info.head.replace(/^(?:ο|η|το|οι|τα)\s+/, ""));
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = T.popover.wiktionary;
    }
    pSeen.hidden = !pSeen.childNodes.length;
    // в игре это слово (или оборот) уже есть
    const inGame = phrase ? gameStatus(phrase.head) || info.game : info.game;
    pGame.textContent = inGame ? GAME_STATUS[inGame] + (phrase && gameStatus(phrase.head) ? T.gamePhrase : "") : "";
    pGame.className = `popover__game popover__game--${inGame || "none"}`;
    pGame.hidden = !inGame;

    // признаки разборщика — только если модель не описала форму
    const { labels, unknown } = parseFeats(word.feats);
    pGrammar.replaceChildren(...labels.map(label => {
      const chip = el("span", "chip");
      chip.textContent = label;
      return chip;
    }));
    pGrammar.hidden = labels.length === 0 || !pGram.hidden;
    pRaw.textContent = [...unknown, ...(word.guess ? [T.popover.noAccents] : [])].join(" · ");
    pRaw.hidden = !pRaw.textContent;

    const sentence = word.s >= 0 ? data.sentences[word.s] : null;
    pSentence.hidden = !(sentence && sentence.ru);
    pSentenceText.textContent = sentence ? sentence.ru : "";
    pSentenceText.hidden = !showSentence;
    pSentenceToggle.setAttribute("aria-expanded", String(showSentence));

    renderPopoverActions();
    popover.hidden = false;
    positionPopover(element);
  }

  const isPhone = () => window.matchMedia("(max-width: 600px)").matches;

  function positionPopover(element) {
    if (isPhone()) return; // на телефоне карточка — нижняя шторка (CSS)
    const rect = element.getBoundingClientRect();
    const margin = 12;
    const width = popover.offsetWidth;
    const height = popover.offsetHeight;
    const left = Math.max(margin, Math.min(rect.left - 16, window.innerWidth - width - margin));
    const below = rect.bottom + 10;
    const above = rect.top - height - 10;
    const top = below + height <= window.innerHeight - margin ? below
      : above >= margin ? above
        : Math.max(margin, window.innerHeight - height - margin);
    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;
  }

  function hidePopover() {
    popover.hidden = true;
    markPhrase([]);
    currentPhrase = null;
    if (currentElement) currentElement.classList.remove("word--selected");
    setActiveSentence(-1);
    currentElement = null;
    currentWord = null;
  }

  let activeSentence = -1;
  function setActiveSentence(index) {
    if (sentenceElements[activeSentence]) sentenceElements[activeSentence].classList.remove("sentence--active");
    activeSentence = index;
    if (sentenceElements[index]) sentenceElements[index].classList.add("sentence--active");
  }

  // ───────────────────── Анимация «в колоду» ─────────────────────

  const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function bumpDeckButton() {
    deckButton.classList.remove("deck-button--bump");
    void deckButton.offsetWidth;
    deckButton.classList.add("deck-button--bump");
  }

  function flyToDeck(fromRect, card) {
    if (reduceMotion() || !document.body.animate) {
      bumpDeckButton();
      return;
    }
    const ghost = el("div", "fly-card", document.body);
    const title = el("b", "", ghost);
    title.textContent = card.head;
    const meaning = el("span", "", ghost);
    meaning.textContent = card.meaning || card.gloss || "";

    const target = deckButton.getBoundingClientRect();
    const w = ghost.offsetWidth;
    const h = ghost.offsetHeight;
    const sx = fromRect.left + fromRect.width / 2 - w / 2;
    const sy = fromRect.top + fromRect.height / 2 - h / 2;
    const ex = target.left + target.width / 2 - w / 2;
    const ey = target.top + target.height / 2 - h / 2;
    const mx = (sx + ex) / 2;
    const my = Math.min(sy, ey) - 50;

    ghost.animate([
      { transform: `translate(${sx}px, ${sy}px) scale(0.6)`, opacity: 0 },
      { transform: `translate(${sx}px, ${sy - 24}px) scale(1) rotate(0deg)`, opacity: 1, offset: 0.22 },
      { transform: `translate(${mx}px, ${my}px) scale(0.75) rotate(-6deg)`, opacity: 1, offset: 0.6 },
      { transform: `translate(${ex}px, ${ey}px) scale(0.18) rotate(-12deg)`, opacity: 0.3 },
    ], { duration: 820, easing: "cubic-bezier(0.45, 0, 0.25, 1)" }).onfinish = () => {
      ghost.remove();
      bumpDeckButton();
    };
  }

  // ───────────────────── Панель «Мои карточки» ─────────────────────

  const deckPanel = $("#deck");
  const scrim = $("#scrim");
  const deckList = $("#deck-list");
  const deckSearch = $("#deck-search");
  let activeTab = "learning";
  let levelFilter = "mine";   // карточки — кандидаты: «моего уровня» (и ниже), «выше», «все»
  let lastAddedKey = "";
  const cardBucket = card => {
    const t = levelTop(card.level);
    return t < 0 ? "none" : t <= LEVEL_ORDER.indexOf(myLevel()) ? "mine" : "above";
  };

  function openDeck() {
    hidePopover();
    deckPanel.hidden = false;
    scrim.hidden = false;
    renderDeckList();
    $("#deck-close").focus();
  }

  function closeDeck() {
    deckPanel.hidden = true;
    scrim.hidden = true;
    $("#export-hint").hidden = true;
    lastAddedKey = "";
    deckButton.focus();
  }

  function highlightExample(example, form) {
    const container = el("div", "card__example");
    container.lang = "el";
    const index = form ? example.indexOf(form) : -1;
    if (index < 0) {
      container.textContent = example;
      return container;
    }
    const mark = document.createElement("mark");
    mark.textContent = form;
    container.append(example.slice(0, index), mark, example.slice(index + form.length));
    return container;
  }

  function cardMatches(card, query) {
    if (!query) return true;
    const haystack = [card.head, card.key, card.form, card.meaning, card.gloss, card.meaningEn]
      .join(" ").toLocaleLowerCase("ru");
    return haystack.includes(query);
  }

  function renderDeckList() {
    const query = deckSearch.value.trim().toLocaleLowerCase("ru");
    const tabCards = Object.values(cards).map(cardView).filter(card => (activeTab === "learned") === (card.status === "learned"));
    const buckets = { mine: 0, above: 0, none: 0 };
    for (const card of tabCards) buckets[cardBucket(card)] += 1;
    $("#level-mine-count").textContent = String(buckets.mine);
    $("#level-above-count").textContent = String(buckets.above);
    $("#level-all-count").textContent = String(tabCards.length);
    for (const b of document.querySelectorAll("[data-lf]")) b.setAttribute("aria-pressed", String(b.dataset.lf === levelFilter));
    const level = $("#my-level");
    if (level && level.value !== myLevel()) level.value = myLevel();
    const list = tabCards
      .filter(card => levelFilter === "all" || cardBucket(card) === levelFilter)
      .filter(card => cardMatches(card, query))
      .sort((a, b) => String(b.learnedAt || b.addedAt).localeCompare(String(a.learnedAt || a.addedAt)));

    for (const tab of document.querySelectorAll(".tab")) {
      tab.setAttribute("aria-selected", String(tab.dataset.tab === activeTab));
    }

    if (!list.length) {
      const empty = el("div", "deck-empty");
      if (query) {
        empty.textContent = T.deck.nothingFound;
      } else if (activeTab === "learning" && tabCards.length) {
        empty.textContent = levelFilter === "mine" ? T.deck.noneMine(myLevel()) : T.deck.noneAbove;
      } else if (activeTab === "learning") {
        empty.innerHTML = T.deck.emptyLearningHtml;
      } else {
        empty.innerHTML = T.deck.emptyLearnedHtml;
      }
      deckList.replaceChildren(empty);
      return;
    }

    deckList.replaceChildren(...list.map(card => {
      const item = el("article", `card${card.status === "learned" ? " card--learned" : ""}`);
      if (card.key === lastAddedKey) item.classList.add("card--fresh");

      const top = el("div", "card__top", item);
      const head = el("span", "card__head", top);
      head.lang = "el";
      head.textContent = card.head || card.key;
      if (card.pos) {
        const pos = el("span", "chip card__pos", top);
        pos.textContent = card.pos;
      }
      if (card.level) {
        const level = el("span", "chip chip--level", top);
        showLevel(level, card.level);
      }
      // прогресс в игре — у слова: учится или выучено в любой колоде — так и пишем; иначе — едет ли в «Слова из чтения»
      const inGame = gameStatus(card.head);
      if (inGame && inGame !== "new") {
        const chip = el("span", `chip chip--game chip--game-${inGame}`, item);
        chip.textContent = GAME_STATUS[inGame];
      } else if (card.status !== "learned" && cardBucket(card) === "mine") {
        const chip = el("span", "chip chip--game chip--game-reading", item);
        chip.textContent = T.deck.toGame;
        chip.title = T.deck.toGameTip(inGame);
      } else if (inGame) {
        const chip = el("span", "chip chip--game chip--game-new", item);
        chip.textContent = GAME_STATUS.new;
      }
      const meaning = el("div", "card__meaning", item);
      meaning.textContent = card.meaning || card.gloss || card.meaningEn || "—";
      // карточка формы: ниже — что это за форма и от какого слова
      if (isFormKey(card.key) && card.lemmaHead) {
        const form = el("div", "card__form", item);
        form.append([card.formGram, LibText.from(bareHead(card.lemmaHead), card.lemmaMeaning)].filter(Boolean).join(" · "));
        if (card.formLevel) { const chip = el("span", "chip chip--level", form); showLevel(chip, card.formLevel, T.level.form); }
        if (card.lemmaLevel) { const chip = el("span", "chip chip--level", form); showLevel(chip, card.lemmaLevel, T.level.word); }
      }
      // слово встретилось в изменённой форме — она тоже в карточке, но вторым планом
      if (!isPhraseKey(card.key) && !isFormKey(card.key) && card.form && isInflected(card.form, card.head)) {
        const form = el("div", "card__form", item);
        const gr = el("i", "", form);
        gr.lang = "el";
        gr.textContent = card.form;
        form.append([card.formRu && ` — ${card.formRu}`, card.formGram && ` · ${card.formGram}`].filter(Boolean).join(""));
        if (card.formLevel) { const chip = el("span", "chip chip--level", form); showLevel(chip, card.formLevel, T.level.form); }
      }

      if (card.example) {
        item.appendChild(highlightExample(card.example, card.form));
        if (card.exampleRu) {
          const ru = el("div", "card__example-ru", item);
          ru.textContent = card.exampleRu;
        }
      }

      const actions = el("div", "card__actions", item);
      if (card.status === "learned") {
        actions.append(button(T.deck.again, "link-button", () =>
          updateCards(next => { next[card.key].status = "learning"; delete next[card.key].learnedAt; })));
      } else {
        actions.append(button(T.deck.learned, "link-button", () =>
          updateCards(next => { next[card.key].status = "learned"; next[card.key].learnedAt = new Date().toISOString(); })));
      }
      if (elementsByKey.has(card.key) || phrasesByKey.has(card.key) || formsByKey.has(card.key)) {
        actions.append(button(T.deck.find, "link-button", () => revealInText(card.key), false));
      }
      actions.append(button(T.deck.remove, "link-button link-button--danger", () => {
        const removed = cards[card.key];
        updateCards(next => { delete next[card.key]; });
        toast(T.deck.removed(card.head), T.deck.undo, () =>
          updateCards(next => { next[removed.key] = removed; }));
      }));
      if (card.fromOtherBook && card.book) {
        const source = el("span", "card__book", actions);
        source.textContent = T.deck.fromBook(card.book);
      }
      return item;
    }));
  }

  function revealInText(key) {
    const element = isPhraseKey(key) ? wordElements[data.phrases[(phrasesByKey.get(key) || [])[0]]?.w[0]]
      : isFormKey(key) ? wordElements[(formsByKey.get(key) || [])[0]] : (elementsByKey.get(key) || [])[0];
    if (!element) return;
    closeDeck();
    element.scrollIntoView({ block: "center", behavior: reduceMotion() ? "auto" : "smooth" });
    setTimeout(() => showPopover(element), reduceMotion() ? 0 : 450);
  }

  // ───────────────────── Экспорт ─────────────────────

  const escapeHtml = value => String(value || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const oneLine = value => String(value || "").replace(/[\t\r\n]+/g, " ").trim();
  const csvCell = value => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const csvRow = values => values.map(csvCell).join(",");

  function exportCards() {
    const includeLearned = $("#export-learned").checked;
    return Object.values(cards).map(cardView)
      .filter(card => includeLearned || card.status !== "learned")
      .sort((a, b) => String(a.addedAt).localeCompare(String(b.addedAt)));
  }

  const cardInflected = card => !isPhraseKey(card.key) && !isFormKey(card.key) && card.form && isInflected(card.form, card.head);
  const formNote = card => isFormKey(card.key) && card.lemmaHead
    ? [card.formGram, LibText.from(bareHead(card.lemmaHead), card.lemmaMeaning)].filter(Boolean).join(", ") : "";
  // лицевая сторона: слово (лемма), а встреченная форма — рядом, вторым планом
  const frontText = card => cardInflected(card) ? `${card.head || card.key} (${card.form})` : (card.head || card.key);
  const formText = card => [card.form, card.formRu && `— ${card.formRu}`, card.formGram && `(${card.formGram})`].filter(Boolean).join(" ");

  function backText(card) {
    const meaning = card.meaning || card.gloss || card.meaningEn || "";
    const base = card.pos ? `${meaning} (${card.pos})` : meaning;
    if (formNote(card)) return `${meaning} (${formNote(card)})`;
    return cardInflected(card) ? base + T.export.inText(formText(card)) : base;
  }

  function ankiFront(card) {
    const head = `<b>${escapeHtml(card.head || card.key)}</b>`;
    return cardInflected(card) ? `${head}<br><span style="font-size:.7em;color:#8a7a66">${escapeHtml(card.form)}</span>` : head;
  }

  function ankiBack(card) {
    const parts = [`<b>${escapeHtml(card.meaning || card.gloss || card.meaningEn)}</b>`];
    if (card.pos || card.level) parts.push(`<small>${escapeHtml([card.pos, card.level && card.level !== "?" ? card.level : ""].filter(Boolean).join(", "))}</small>`);
    if (card.meaningEn) parts.push(`<small>en: ${escapeHtml(card.meaningEn)}</small>`);
    if (formNote(card)) parts.push(`<small>${escapeHtml(formNote(card))}</small>`);
    if (cardInflected(card)) {
      parts.push(`<br><i>${escapeHtml(card.form)}</i>${card.formRu ? ` — ${escapeHtml(card.formRu)}` : ""}`
        + (card.formGram || card.formLevel ? ` <small>(${escapeHtml([card.formGram, card.formLevel && card.formLevel !== "?" ? T.export.formLevel(card.formLevel) : ""].filter(Boolean).join("; "))})</small>` : ""));
    }
    if (card.example) {
      const example = escapeHtml(card.example);
      const form = escapeHtml(card.form);
      const marked = form && example.includes(form) ? example.replace(form, `<b>${form}</b>`) : example;
      parts.push(`<br><i>${marked}</i>`);
      if (card.exampleRu) parts.push(`<small>${escapeHtml(card.exampleRu)}</small>`);
    }
    return parts.join("<br>");
  }

  const EXPORTERS = {
    anki: {
      filename: "greek-cards-anki.txt",
      build: list => [
        "#separator:tab",
        "#html:true",
        "#deck:" + T.export.ankiDeck,
        "#tags column:3",
        ...list.map(card => [
          oneLine(ankiFront(card)),
          oneLine(ankiBack(card)),
          "greek-reader",
        ].join("\t")),
      ].join("\n") + "\n",
      hint: T.export.hints.anki,
    },
    quizlet: {
      filename: "greek-cards-quizlet.txt",
      copy: true,
      build: list => list.map(card => `${oneLine(frontText(card))}\t${oneLine(backText(card))}`).join("\n"),
      hint: T.export.hints.quizlet,
    },
    brainscape: {
      filename: "greek-cards-brainscape.csv",
      build: list => list.map(card => csvRow([frontText(card), backText(card)])).join("\r\n") + "\r\n",
      hint: T.export.hints.brainscape,
    },
    csv: {
      filename: "greek-cards.csv",
      bom: true,
      build: list => [
        csvRow(["greek", "word_form", "part_of_speech", "level", "russian", "english", "meaning_in_text",
          "form_grammar", "form_translation", "form_level", "example", "example_ru", "book", "added", "status"]),
        ...list.map(card => csvRow([
          card.head || card.key, card.form, card.pos, card.level, card.meaning, card.meaningEn, card.gloss,
          card.formGram, card.formRu, card.formLevel,
          card.example, card.exampleRu, card.book, (card.addedAt || "").slice(0, 10),
          card.status === "learned" ? "learned" : "learning",
        ])),
      ].join("\r\n") + "\r\n",
      hint: T.export.hints.csv,
    },
  };

  function download(filename, content, withBom = false) {
    const blob = new Blob([withBom ? "﻿" : "", content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = el("a", "", document.body);
    link.href = url;
    link.download = filename;
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  async function copyText(textValue) {
    try {
      await navigator.clipboard.writeText(textValue);
      return true;
    } catch (error) {
      const area = el("textarea", "", document.body);
      area.value = textValue;
      area.style.position = "fixed";
      area.style.opacity = "0";
      area.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch (ignored) { ok = false; }
      area.remove();
      return ok;
    }
  }

  async function runExport(kind) {
    const exporter = EXPORTERS[kind];
    const list = exportCards();
    if (!list.length) {
      toast(T.export.none);
      return;
    }
    const content = exporter.build(list);
    download(exporter.filename, content, exporter.bom);
    if (exporter.copy) await copyText(content);
    const hint = $("#export-hint");
    hint.innerHTML = `${exporter.hint}<br><span style="opacity:.75">${T.export.count(list.length)}</span>`;
    hint.hidden = false;
  }

  function saveBackup() {
    const stamp = new Date().toISOString().slice(0, 10);
    download(`greek-cards-backup-${stamp}.json`,
      JSON.stringify({ version: 2, exported: new Date().toISOString(), cards }, null, 2));
    toast(T.export.backupSaved);
  }

  function loadBackup(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const incoming = parsed && parsed.cards;
        if (!incoming || typeof incoming !== "object") throw new Error("format");
        let added = 0;
        updateCards(next => {
          for (const [key, card] of Object.entries(incoming)) {
            if (!card || typeof card !== "object" || next[key]) continue;
            next[key] = card;
            added += 1;
          }
        });
        toast(T.export.backupAdded(added));
      } catch (error) {
        toast(T.export.backupBad);
      }
    };
    reader.readAsText(file);
  }

  // ───────────────────── Уведомления ─────────────────────

  const toastBox = $("#toast");
  let toastTimer = 0;
  function toast(message, actionLabel, action) {
    clearTimeout(toastTimer);
    toastBox.replaceChildren(message);
    if (actionLabel) {
      const undo = button(actionLabel, "link-button", () => { action(); toastBox.hidden = true; });
      undo.style.color = "inherit";
      undo.style.marginLeft = "12px";
      toastBox.append(undo);
    }
    toastBox.hidden = false;
    toastTimer = setTimeout(() => { toastBox.hidden = true; }, 4500);
  }

  // ───────────────────── Прогресс чтения ─────────────────────

  const progressBar = $("#progress-bar");
  function updateProgress() {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    progressBar.style.width = `${max > 0 ? Math.min(100, (window.scrollY / max) * 100) : 0}%`;
    updateCurrentChapter();
  }

  // ───────────────────── Запуск ─────────────────────

  function fail(message) {
    book.classList.add("book--empty");
    book.textContent = message;
  }

  let started = false;
  // options.notice — своя строка в плашке над текстом (свой текст: сколько слов нашлось в словаре)
  function start(raw, options = {}) {
  if (started) return;
  started = true;
  try {
    data = normalizeData(raw);
  } catch (error) {
    fail(T.badData(error.message));
    return;
  }
  if (!data) {
    fail(T.noData);
    return;
  }

  loadDeck();
  loadGame();
  renderBook();
  indexPhrases();
  textLevel = window.OwnText && window.OwnText.textLevel ? window.OwnText.textLevel(raw) : null;
  setupChapters();
  computeParagraphs();
  refreshCardsFromBook();
  if (data.title) {
    $("#book-title").textContent = data.title;
    document.title = data.title;
  }
  const notice = $("#notice");
  if (options.notice) {
    notice.textContent = options.notice;
    notice.hidden = false;
  } else if (data.version === 1) {
    notice.textContent = T.oldFormat;
    notice.hidden = false;
  } else if (data.meta.complete === false) {
    notice.textContent = T.incomplete;
    notice.hidden = false;
  }
  if (storageError) toast(storageError);
  refreshAll();
  updateProgress();

  // заметка под абзацем (узкий экран) — как заметка на полях: открывает карточку слова
  book.addEventListener("click", event => {
    const note = event.target.closest(".para-notes .margin-note");
    if (!note) return;
    event.stopPropagation();
    const element = book.querySelector(`.word[data-i="${note.dataset.i}"]`);
    if (element) showPopover(element);
  }, true);
  book.addEventListener("click", event => {
    const word = event.target.closest(".word");
    if (!word) return;
    event.stopPropagation();
    if (word === currentElement && !popover.hidden) hidePopover();
    else showPopover(word);
  });
  book.addEventListener("keydown", event => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const word = event.target.closest(".word");
    if (!word) return;
    event.preventDefault();
    showPopover(word);
  });
  document.addEventListener("click", event => {
    if (!popover.hidden && !popover.contains(event.target)) hidePopover();
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    if (!deckPanel.hidden) closeDeck();
    else if (!popover.hidden) {
      const element = currentElement;
      hidePopover();
      if (element) element.focus();
    }
  });
  window.addEventListener("scroll", () => {
    updateProgress();
    if (!popover.hidden && !isPhone()) hidePopover();
  }, { passive: true });
  window.addEventListener("resize", () => {
    if (!popover.hidden) hidePopover();
    scheduleMarginNotes();
  });
  // Пока грузятся шрифты, строки переносятся иначе — пересчитываем поля после загрузки.
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(renderMarginNotes);
  margin.addEventListener("click", event => {
    const note = event.target.closest(".margin-note");
    if (!note) return;
    event.stopPropagation();
    const element = book.querySelector(`.word[data-i="${note.dataset.i}"]`);
    if (element) showPopover(element);
  });
  marginToggle.addEventListener("click", () => {
    marginEnabled = !marginEnabled;
    try { localStorage.setItem(MARGIN_PREF_KEY, marginEnabled ? "on" : "off"); } catch (error) { /* ок */ }
    renderMarginNotes();
  });

  deckButton.addEventListener("click", event => {
    event.stopPropagation();
    openDeck();
  });
  $("#deck-close").addEventListener("click", closeDeck);
  scrim.addEventListener("click", closeDeck);
  deckPanel.addEventListener("click", event => event.stopPropagation());
  for (const tab of document.querySelectorAll(".tab")) {
    tab.addEventListener("click", () => {
      activeTab = tab.dataset.tab;
      renderDeckList();
    });
  }
  deckSearch.addEventListener("input", renderDeckList);
  for (const exportButton of document.querySelectorAll("[data-export]")) {
    exportButton.addEventListener("click", () => runExport(exportButton.dataset.export));
  }
  $("#backup-save").addEventListener("click", saveBackup);
  $("#backup-load").addEventListener("click", () => $("#backup-file").click());
  $("#backup-file").addEventListener("change", event => {
    const file = event.target.files && event.target.files[0];
    if (file) loadBackup(file);
    event.target.value = "";
  });
  // Синхронизация между вкладками с открытыми книгами и с игрой (выучила слово — на полях оно позеленеет).
  window.addEventListener("storage", event => {
    if (event.key === GAME_KEY || event.key === LEVEL_KEY) { loadGame(); refreshAll(); return; }
    if (event.key !== STORE_KEY) return;
    loadDeck();
    refreshAll();
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { loadGame(); refreshAll(); } });
  for (const b of document.querySelectorAll("[data-lf]")) b.addEventListener("click", () => { levelFilter = b.dataset.lf; renderDeckList(); });
  const levelSelect = $("#my-level");
  if (levelSelect) levelSelect.addEventListener("change", () => {
    try { localStorage.setItem(LEVEL_KEY, levelSelect.value); } catch (error) { /* не сохранится — не страшно */ }
    refreshAll();
  });
  }

  window.GreekReader = { start, fail, myLevel: () => { loadGame(); return myLevel(); } };
  // Самодостаточный файл: данные уже на странице.
  if (window.GREEK_BOOK_DATA) start(window.GREEK_BOOK_DATA);
})();
