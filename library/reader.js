// Читалка библиотеки — только страница: текст книги (library/books/<id>.js) или своего текста, карточка слова и оборота,
// заметки на полях, панель «Мои карточки», экспорт. Что считается без страницы — в core/reading/: данные книги и индексы —
// book.js (ReaderBook), карточки и переводы — cards.js (ReaderCards), файлы экспорта — export.js (ReaderExport), ключи
// и уровни — words.js (ReaderWords), хранилище — store.js (ReaderStore); тексты — content/ru/library.js (LibText).
// Запуск — GreekReader.start(данные); самодостаточный файл (bookconverter.py --html) запускается сам: данные лежат
// в window.GREEK_BOOK_DATA.
(() => {
  "use strict";

  // Тексты читалки — content/ru/library.js (LibText): подключается раньше этого файла.
  const T = LibText.reader;
  // хранилище читалки — core/reading/store.js (ReaderStore): ключи и форматы знает только оно
  const store = ReaderStore((() => { try { return window.localStorage || null; } catch (error) { return null; } })());
  const W = ReaderWords;
  const $ = selector => document.querySelector(selector);
  const book = $("#book");
  // Яндекс Метрика (platform/metrika.js); нет её — заглушка
  const metrika = (typeof Metrika !== "undefined" && Metrika) || { goal() {}, event() {} };
  const KIND = { word: "слово", form: "форму", phrase: "оборот" };
  const FORMAT = { anki: "Anki", quizlet: "Quizlet", brainscape: "Brainscape", csv: "таблица CSV" };

  // ───────────────────── Признаки разбора ─────────────────────

  // подписи признаков разбора — content/ru/library.js; null — признак известен, но в подсказке не нужен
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

  // ───────────── Игра: что уже учится и выучено, мой уровень ─────────────
  // Игра и библиотека — один сайт, у них общее хранилище браузера. Обучение игры читаем (не пишем): ReaderStore.game.
  // Прогресс в игре — у слова (ключ — ReaderWords.wordKey, как Decks.wordKey): выучили слово в любой колоде,
  // в том числе в «Словах из чтения», — оно «выучено в игре» и здесь.
  const game = { words: new Map(), level: "" };
  function loadGame() { Object.assign(game, store.game()); }
  const gameStatus = head => game.words.get(W.wordKey(head)) || "";
  const GAME_STATUS = T.game;
  const myLevel = () => store.level.get() || game.level || "A1";

  // ───────────────────── Колода (ReaderStore) ─────────────────────

  let cards = {};
  let storageError = "";

  function loadDeck() {
    try {
      const got = store.deck.load();
      if (got && got.legacy) {   // переезд со старой версии: там хранился только список лемм
        Object.assign(cards, got.cards);
        persist(cards);
      } else if (got) cards = got.cards;
    } catch (error) {
      storageError = T.storageRead;
    }
  }

  function persist(next) {
    try {
      store.deck.save(next);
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

  let data = null;      // книга (ReaderBook.open): слова, предложения, обороты, индексы
  let cardKit = null;   // карточки этой книги (ReaderCards): переводы, новые карточки, вид для показа
  const wordElements = [];                 // номер слова → его элемент
  const phraseWords = i => data.phrases[i].w.map(w => wordElements[w]).filter(Boolean);
  const phraseIndex = phrase => data.phrases.indexOf(phrase);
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
    wordElements[index] = element;
    return element;
  }

  const chapterSections = [];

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

    advance(0);
    if (data.nested) {   // каждое слово — внутри своего предложения: текст по предложениям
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


  // Уровень (CEFR; в греческой сертификации Α1–Γ2): "B1", "A2–B1" — на границе, "?" — не ясен, "" — нет данных.
  // prefix — T.level.form («форма …») или T.level.word («слово …»)
  function showLevel(chip, level, prefix = "") {
    chip.hidden = !level;
    chip.textContent = (prefix ? prefix + " " : "") + (level === "?" ? (prefix ? "?" : T.level.unknown) : level);
    chip.title = (prefix === T.level.form ? T.level.formTip : prefix === T.level.word ? T.level.wordTip : "") + T.level.tip;
  }

  const wiktionary = value => `https://en.wiktionary.org/wiki/${encodeURIComponent(String(value).toLocaleLowerCase("el"))}#Greek`;

  // ───────────────────── Подсветка и счётчики ─────────────────────

  const deckButton = $("#deck-button");
  const deckCount = $("#deck-count");

  const learningCard = key => cards[key] && cards[key].status !== "learned";

  function refreshHighlights() {
    const lit = new Set();
    for (const [key, list] of data.wordsByKey) if (learningCard(key)) for (const i of list) lit.add(wordElements[i]);
    for (const [key, list] of data.phrasesByKey) if (learningCard(key)) for (const i of list) for (const element of phraseWords(i)) lit.add(element);
    for (const [key, list] of data.formsByKey) if (learningCard(key)) for (const i of list) lit.add(wordElements[i]);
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
    const known = cardKit.inDeck(cards);
    const parts = [];
    const n = data.chapters.length;
    if (n > 1) parts.push(T.meta.chapters(n));
    parts.push(T.meta.words(data.words.length), T.meta.lemmas(data.wordsByKey.size));
    if (data.phrasesByKey.size) parts.push(T.meta.phrases(data.phrasesByKey.size));
    if (known) parts.push(T.meta.inDeck(known));
    $("#book-meta").textContent = parts.join(" · ");
  }

  // Уровень текста (OwnText.textLevel — тот же расчёт, что у полки) — блок над текстом, в колонке текста: уровень, сколько
  // слов знакомо на каждом уровне, у своего текста — сколько слов не распознано; «подробнее» — лесенка, критерии, источники.
  let textLevel = null;
  const LV = T.levels;
  const levelCard = document.createElement("section");
  levelCard.className = "level-card";
  levelCard.id = "level-card";
  levelCard.hidden = true;
  levelCard.setAttribute("aria-label", LV.aria);
  book.before(levelCard);
  function renderLevelCard() {
    const own = Boolean(data && data.meta.source === "own");
    levelCard.textContent = "";
    levelCard.hidden = !textLevel && !own;
    if (levelCard.hidden) return;
    const el = (parent, tag, className, text) => {
      const node = document.createElement(tag);
      node.className = className;
      if (text) node.textContent = text;
      parent.append(node);
      return node;
    };
    if (textLevel) {
      el(levelCard, "div", "level-card__title", LV.title(textLevel));
      el(levelCard, "div", "level-card__summary", LV.summary(textLevel));
    }
    if (own) el(levelCard, "div", "level-card__unknown", LV.unknown(data.meta));
    const more = el(levelCard, "button", "level-card__more link-button", LV.more);
    more.type = "button";
    more.setAttribute("aria-expanded", "false");
    more.setAttribute("aria-controls", "level-card-details");
    const details = el(levelCard, "div", "level-card__details");
    details.id = "level-card-details";
    details.hidden = true;
    more.addEventListener("click", () => {
      details.hidden = !details.hidden;
      more.textContent = details.hidden ? LV.more : LV.less;
      more.setAttribute("aria-expanded", String(!details.hidden));
    });
    if (textLevel) {
      el(details, "div", "level-card__head", LV.ladderTitle);
      const ladder = el(details, "ul", "level-card__list");
      for (const r of [...textLevel.ladder].reverse()) {   // сверху — уровень, с которого читается легко, ниже — предыдущие
        const li = el(ladder, "li", "level-card__row level-card__row--" + r.ease);
        el(li, "b", "", r.level);
        li.append(" — " + LV.row(r, LV.pct, LV.ease[r.ease]));
      }
      // критерии рядом с уровнем текста: «A1 / A1+ / A2» (у A1 — те же; у B1+ — B1 / B1+ / B2)
      const i = Math.max(1, W.LEVELS.indexOf(textLevel.level));
      el(details, "div", "level-card__head", LV.rulesTitle);
      const rules = el(details, "ul", "level-card__rules");
      for (const [label, rule] of LV.rules(W.LEVELS[i - 1], W.LEVELS[i])) {
        const li = el(rules, "li", "level-card__rule" + (label === textLevel.label ? " level-card__rule--this" : ""));
        el(li, "b", "", label);
        li.append(" — " + rule);
      }
      el(details, "p", "level-card__note", LV.rulesNote);
      el(details, "p", "level-card__note", LV.note);
    }
    if (own) el(details, "p", "level-card__note", LV.own(data.meta));
  }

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
  let marginEnabled = store.margin.on();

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
      const once = `${unit ? unit.key : data.words[index].key}|${data.paragraphOfWord[index]}`;
      if (seen.has(id) || seen.has(once)) return;
      seen.add(id);
      seen.add(once);
      const element = wordElements[index];
      items.push({ element, index, unit, top: inline ? index : element.getBoundingClientRect().top - originTop });
    };
    for (const [key, list] of data.wordsByKey) {
      if (!learningCard(key)) continue;
      for (const index of list) {
        const unit = data.phraseOfWord(index);
        add(unit ? unit.w[0] : index, unit);
      }
    }
    for (const [key, list] of data.phrasesByKey) {
      if (!learningCard(key)) continue;
      for (const i of list) add(data.phrases[i].w[0], data.phrases[i]);
    }
    for (const [key, list] of data.formsByKey) {
      if (!learningCard(key)) continue;
      for (const i of list) add(i, data.phraseOfWord(i));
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
        const info = cardKit.wordInfo(word);
        gloss = info.gloss;
        if (info.inflected) {
          const what = (info.gram.split(",")[0] || T.margin.defaultWhat).trim();
          below = T.margin.formOf(what, W.bareHead(info.head)) + (gloss ? "" : info.meaning ? ` (${info.meaning.split(";")[0]})` : "");
        }
      }
      // Служебные слова («(артикль)», «(частица)») на полях — только шум.
      if ((!gloss && !below) || (gloss && gloss.startsWith("("))) continue;
      const note = document.createElement("button");
      note.type = "button";
      note.className = item.unit ? "margin-note margin-note--phrase" : "margin-note";
      // уже выучено в игре — пометка зелёным: подсказка на полях для связности, учить не нужно
      const known = item.unit ? gameStatus(item.unit.head) : cardKit.wordInfo(word).game;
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
        notesBlockFor(data.paragraphOfWord[item.index], blocks).appendChild(note);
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
    for (let i = 0; i < data.paragraphOfWord.length; i += 1) if (data.paragraphOfWord[i] === paragraph) last = i;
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

  // ───────────────────── Озвучка ─────────────────────
  // Голос системы (Web Speech API), греческий. Слово звучит само, как только на него нажали (галочка «произносить сразу»
  // внизу карточки слова, ReaderStore.say: по умолчанию включена), и по кнопке 🔊 рядом со словом и с оборотом. Греческого голоса нет — само молчит,
  // по кнопке и при первой попытке на странице — подсказка, как его поставить.
  const speech = (() => {
    const synth = "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined" ? window.speechSynthesis : null;
    let voice = null;
    let voicesKnown = false;   // список голосов уже пришёл (в Chrome — не сразу); пока не пришёл, просим по языку el-GR
    let warned = false;
    function pick() {
      const voices = synth.getVoices() || [];
      voicesKnown = voices.length > 0;
      const greek = voices.filter(v => /^el(-|_|$)/i.test(v.lang || ""));
      voice = greek.find(v => /natural|online|premium|enhanced/i.test(v.name || "")) || greek[0] || null;
    }
    if (synth) {
      try { pick(); } catch (error) { /* голоса придут позже */ }
      if (synth.addEventListener) synth.addEventListener("voiceschanged", pick);
      else synth.onvoiceschanged = pick;
    }
    return {
      ok: Boolean(synth),
      /** auto — сама, при нажатии на слово: без голоса подсказка только один раз. */
      say(text, auto = false) {
        if (!synth || !text) return;
        if (!voice && voicesKnown) {
          if (!auto || !warned) toast(T.popover.noVoice);
          warned = true;
          return;
        }
        try {
          synth.cancel();
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.lang = voice ? voice.lang : "el-GR";
          if (voice) utterance.voice = voice;
          utterance.rate = 0.9;
          synth.speak(utterance);
        } catch (error) { /* без звука */ }
      },
    };
  })();
  let sayEnabled = store.say.on();
  /** Кнопка 🔊: произносит то, что вернёт what(). */
  function sayButton(label, what) {
    const node = document.createElement("button");
    node.type = "button";
    node.className = "popover__say";
    node.title = label;
    node.setAttribute("aria-label", label);
    node.hidden = !speech.ok;
    node.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.2L12 5.8v12.4l-4.8-3.7H4z"></path>'
      + '<path d="M15.6 9.2a4 4 0 0 1 0 5.6"></path><path d="M18.2 6.6a7.6 7.6 0 0 1 0 10.8"></path></svg>';
    node.addEventListener("click", () => {
      metrika.event("Читалка", "нажали 🔊");
      speech.say(what());
    });
    return node;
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
  pPhraseTop.append(sayButton(T.popover.sayPhrase, () => currentPhrase && currentPhrase.head));
  const pPhraseChip = el("span", "chip popover__pos popover__phrase-chip", pPhraseTop);
  pPhraseChip.textContent = T.popover.phraseChip;
  const pPhraseLevel = el("span", "chip chip--level", pPhraseTop);
  const pPhraseRu = el("div", "popover__gloss", pPhrase);
  const pWordLabel = el("div", "popover__label", popover);
  pWordLabel.textContent = T.popover.wordInPhrase;
  const pTop = el("div", "popover__top", popover);
  const pForm = el("span", "popover__form", pTop);
  pTop.append(sayButton(T.popover.say, () => currentWord && currentWord.form));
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
  // галочка «произносить сразу» — здесь, а не в шапке: на телефоне в шапке нет места (название книги и так еле видно)
  const pSayAuto = el("label", "popover__say-auto", popover);
  pSayAuto.hidden = !speech.ok;
  const pSayAutoBox = el("input", "", pSayAuto);
  pSayAutoBox.type = "checkbox";
  pSayAutoBox.checked = sayEnabled;
  pSayAuto.append(T.popover.sayAuto);
  pSayAutoBox.addEventListener("change", () => {
    sayEnabled = pSayAutoBox.checked;
    metrika.event("Читалка", "произносить сразу", sayEnabled ? "включили" : "выключили");
    try { store.say.set(sayEnabled); } catch (error) { /* не сохранится — не страшно */ }
  });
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
    if (showSentence) metrika.event("Читалка", "перевод предложения");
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
    const info = cardKit.wordInfo(currentWord);
    const units = [];
    const P = T.popover;
    if (currentPhrase) units.push({ key: currentPhrase.key, make: () => cardKit.fromPhrase(currentPhrase), what: P.phrase, button: P.rememberPhrase, link: "" });
    units.push({ key: currentWord.key, make: () => cardKit.fromWord(currentWord), what: P.word,
      button: info.inflected ? P.rememberWord : P.remember, link: P.onlyWord(W.bareHead(info.head)) });
    if (info.inflected) units.push({ key: W.formCardKey(currentWord), make: () => cardKit.fromForm(currentWord), what: P.form,
      button: "", link: P.onlyForm(currentWord.form) });
    const [main, ...rest] = units;
    const card = cards[main.key];
    pActions.replaceChildren();
    const kindOf = unit => unit.what === P.phrase ? "phrase" : unit.what === P.form ? "form" : "word";
    if (!card) {
      pActions.append(button(main.button, "button", () => {
        const rect = currentElement.getBoundingClientRect();
        const fresh = main.make();
        if (updateCards(next => { next[fresh.key] = fresh; })) {
          flyToDeck(rect, cardKit.view(fresh));
          lastAddedKey = fresh.key;
          metrika.goal("library_word"); metrika.event("Читалка", "запомнили", KIND[kindOf(main)]);
        }
      }));
    } else if (card.status !== "learned") {
      const status = el("span", "popover__status");
      status.textContent = P.inCards(main.what);
      pActions.append(
        status,
        button(P.learnedBtn, "button button--quiet", () => {
          metrika.event("Читалка", "отметили «Выучил»");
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
      if (cards[unit.key]) extra.textContent = P.alsoInCards(unit.what, cardKit.view(cards[unit.key]).head);
      else extra.append(button(unit.link, "link-button", () => {
        const rect = currentElement.getBoundingClientRect();
        const fresh = unit.make();
        if (updateCards(next => { next[fresh.key] = fresh; })) { flyToDeck(rect, cardKit.view(fresh)); lastAddedKey = fresh.key; metrika.goal("library_word"); metrika.event("Читалка", "запомнили", KIND[kindOf(unit)]); }
      }));
    }
    pError.textContent = storageError;
    pError.hidden = !storageError;
  }

  function showPopover(element) {
    const word = data.words[Number(element.dataset.i)];
    if (!word) return;
    metrika.event("Читалка", "нажали", data.phraseOfWord(Number(element.dataset.i)) ? "оборот" : "слово");
    const info = cardKit.wordInfo(word);

    if (currentElement) currentElement.classList.remove("word--selected");
    setActiveSentence(word.s);
    currentWord = word;
    currentElement = element;
    element.classList.add("word--selected");

    // оборот: самый длинный из тех, куда входит слово, — главная единица карточки, все его слова подсвечены
    const index = Number(element.dataset.i);
    const phrase = data.phraseOfWord(index);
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
    if (sayEnabled) speech.say(word.form, true);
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
  const cardBucket = card => ReaderCards.bucket(card, myLevel());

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

  function renderDeckList() {
    const query = deckSearch.value.trim().toLocaleLowerCase("ru");
    const tabCards = Object.values(cards).map(cardKit.view).filter(card => (activeTab === "learned") === (card.status === "learned"));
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
      .filter(card => ReaderCards.matches(card, query))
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
      if (W.isFormKey(card.key) && card.lemmaHead) {
        const form = el("div", "card__form", item);
        form.append([card.formGram, LibText.from(W.bareHead(card.lemmaHead), card.lemmaMeaning)].filter(Boolean).join(" · "));
        if (card.formLevel) { const chip = el("span", "chip chip--level", form); showLevel(chip, card.formLevel, T.level.form); }
        if (card.lemmaLevel) { const chip = el("span", "chip chip--level", form); showLevel(chip, card.lemmaLevel, T.level.word); }
      }
      // слово встретилось в изменённой форме — она тоже в карточке, но вторым планом
      if (ReaderCards.inflected(card)) {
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
      if (data.has(card.key)) {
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
    const element = wordElements[data.firstWord(key)];
    if (!element) return;
    closeDeck();
    element.scrollIntoView({ block: "center", behavior: reduceMotion() ? "auto" : "smooth" });
    setTimeout(() => showPopover(element), reduceMotion() ? 0 : 450);
  }

  // ───────────────────── Экспорт ─────────────────────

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
    const exporter = ReaderExport.FORMATS[kind];
    const list = ReaderExport.select(Object.values(cards).map(cardKit.view), $("#export-learned").checked);
    if (!list.length) {
      toast(T.export.none);
      return;
    }
    const content = ReaderExport.build(kind, list, LibText.exportLabels);
    download(exporter.filename, content, exporter.bom);
    metrika.event("Читалка", "экспорт карточек", FORMAT[kind] || kind);
    if (exporter.copy) await copyText(content);
    const hint = $("#export-hint");
    hint.innerHTML = `${T.export.hints[kind]}<br><span style="opacity:.75">${T.export.count(list.length)}</span>`;
    hint.hidden = false;
  }

  function saveBackup() {
    metrika.event("Читалка", "резервная копия карточек");
    const stamp = new Date().toISOString().slice(0, 10);
    download(`greek-cards-backup-${stamp}.json`, ReaderStore.deckBackup(cards));
    toast(T.export.backupSaved);
  }

  function loadBackup(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const { add, added } = ReaderStore.deckRestore(cards, reader.result);
        updateCards(next => { Object.assign(next, add); });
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
  // options.notice — своя строка в плашке над текстом (свой текст не сохранился); options.toast — всплывающее «сохранено»
  function start(raw, options = {}) {
  if (started) return;
  started = true;
  try {
    data = ReaderBook.open(raw);
  } catch (error) {
    fail(T.badData(error.code === "badPositions" ? T.badPositions : error.message));
    return;
  }
  if (!data) {
    fail(T.noData);
    return;
  }

  cardKit = ReaderCards(data, { lang: LibText.cardLang, gameStatus });
  loadDeck();
  loadGame();
  renderBook();
  textLevel = typeof OwnText !== "undefined" ? OwnText.textLevel(raw) : null;
  renderLevelCard();
  setupChapters();
  // старые карточки — к нынешней модели, переводы — свежие из этой книги
  const fresh = cardKit.refresh(cards);
  if (fresh.changed) persist(fresh.cards);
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
  if (options.toast) toast(options.toast);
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
    metrika.event("Читалка", "нажали заметку на полях");
    event.stopPropagation();
    const element = book.querySelector(`.word[data-i="${note.dataset.i}"]`);
    if (element) showPopover(element);
  });
  marginToggle.addEventListener("click", () => {
    marginEnabled = !marginEnabled;
    metrika.event("Читалка", "поля", marginEnabled ? "включили" : "выключили");
    try { store.margin.set(marginEnabled); } catch (error) { /* ок */ }
    renderMarginNotes();
  });

  deckButton.addEventListener("click", event => {
    event.stopPropagation();
    metrika.event("Читалка", "открыли «Карточки»");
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
    if (event.key === ReaderStore.GAME_KEY || event.key === ReaderStore.KEYS.level) { loadGame(); refreshAll(); return; }
    if (event.key !== ReaderStore.KEYS.deck) return;
    loadDeck();
    refreshAll();
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { loadGame(); refreshAll(); } });
  for (const b of document.querySelectorAll("[data-lf]")) b.addEventListener("click", () => { levelFilter = b.dataset.lf; renderDeckList(); });
  const levelSelect = $("#my-level");
  if (levelSelect) levelSelect.addEventListener("change", () => {
    try { store.level.set(levelSelect.value); } catch (error) { /* не сохранится — не страшно */ }
    metrika.event("Читалка", "мой уровень", levelSelect.value);
    refreshAll();
  });
  }

  /** Слово для тура по читалке (library/tour.js): изменённая форма глагола с переводом — карточка покажет и форму, и словарное
   *  слово (έχει — от έχω); нет такой — любая изменённая форма, потом — первое слово. Не в обороте и ближе к началу. */
  function tourWord() {
    if (!data) return null;
    let pick = -1;
    for (let i = 0; i < data.words.length && i < 600; i++) {
      const word = data.words[i];
      if (data.phrasesOfWord.has(i) || word.unknown || !word.ru || /PROPN|AUX/.test(word.upos) || cards[word.key]) continue;
      if (!cardKit.wordInfo(word).inflected) continue;
      if (word.upos === "VERB") { pick = i; break; }
      if (pick < 0) pick = i;
    }
    return wordElements[pick] || book.querySelector(".word");
  }

  window.GreekReader = { start, fail, myLevel: () => { loadGame(); return myLevel(); }, tourWord, ready: () => started && Boolean(data) };
  // Самодостаточный файл: данные уже на странице.
  if (window.GREEK_BOOK_DATA) start(window.GREEK_BOOK_DATA);
})();
