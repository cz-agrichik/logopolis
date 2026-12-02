'use strict';
// ============================================================
//  Тексты библиотеки и читалки (library/): подписи грамматики, сообщения, уведомления, подсказки экспорта,
//  полка и «Мои тексты», окно «Этот браузер устарел» — и правила русского языка (склонение после чисел,
//  «перевод — инфинитив?») — для логики читалки (core/reading/: cardLang, exportLabels, коды ошибок → текст).
//  Страницы — library/*.js; план переделки читалки по слоям — library/DESIGN.md.
//  Подключают страницы библиотеки (index.html, read.html) и самодостаточная читалка (bookconverter.py --html);
//  в Node (тесты) — require.
// ============================================================

const LibText = (() => {
  /** Русское множественное число: plural(5, 'слово', 'слова', 'слов'). */
  const plural = (n, one, few, many) => {
    const a = Math.abs(n) % 100, b = a % 10;
    return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many;
  };
  const num = value => Number(value || 0).toLocaleString('ru');
  const date = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('ru', { day: 'numeric', month: 'short', year: 'numeric' }); };
  const pct = x => `${Math.round(x * 100)}%`;
  /** «от πίνω — пить» (форма слова и её лемма). */
  const from = (head, meaning) => `от ${head}${meaning ? ` — ${meaning}` : ''}`;

  // Перевод личной формы глагола в инфинитиве («ξυπνούσε — просыпаться», «αγοράσει — купить») — это перевод леммы,
  // а не формы. Инфинитив — «купить», «не знать», «быть в состоянии», но не «терпеть не может» и не «у нас есть»
  // (как ru_infinitive() в tools/library/bookconverter.py).
  const RU_INF = /(ть|ться|ти|тись|чь|чься)$/;
  const RU_FIN = /(ет|ёт|ит|ют|ят|ут|ат|ем|ём|им|ешь|ёшь|ишь|ете|ёте|ите|ал|ял|ел|ил|ыл|ла|ло|ли)$/;

  const texts = {
    plural, num, date, from,

    /** Правила русского языка, нужные логике читалки. */
    ru: {
      /** Перевод — русский инфинитив? */
      infinitive(gloss) {
        let words = String(gloss || '').split(/[;,(]/)[0].trim().toLowerCase().split(/\s+/).filter(Boolean);
        if (words[0] === 'не') words = words.slice(1);
        if (!words.length || words[0] === 'есть' || !RU_INF.test(words[0])) return false;
        return !words.slice(1).some(w => RU_FIN.test(w));
      },
      /** Грамматика формы («3 л. ед. ч.», «повелит.») говорит, что форма личная (не инфинитив, не причастие). */
      personalGram: gram => /\d\s*л\.|повелит/i.test(gram || '') && !/инфинитив|причаст|деепр/i.test(gram || ''),
    },

    // ---------- грамматика: подписи разбора (части речи и признаки Universal Dependencies) ----------
    UPOS: {
      NOUN: 'сущ.', PROPN: 'имя собств.', VERB: 'гл.', AUX: 'вспом. гл.', ADJ: 'прил.',
      ADV: 'нареч.', PRON: 'мест.', DET: 'арт.', ADP: 'предл.', CCONJ: 'союз',
      SCONJ: 'союз', PART: 'част.', NUM: 'числ.', INTJ: 'межд.', X: '',
    },
    // null — признак известен, но в подсказке не нужен.
    FEATURES: {
      Case: { Nom: 'им. падеж', Gen: 'род. падеж', Acc: 'вин. падеж', Dat: 'дат. падеж', Voc: 'зват. падеж' },
      Gender: { Masc: 'муж. род', Fem: 'жен. род', Neut: 'ср. род' },
      Number: { Sing: 'ед. число', Plur: 'мн. число', Dual: 'двойств. число' },
      Person: { 1: '1-е лицо', 2: '2-е лицо', 3: '3-е лицо' },
      Tense: { Pres: 'наст. время', Past: 'прош. время', Fut: 'буд. время' },
      Aspect: { Imp: 'несоверш. вид', Perf: 'соверш. вид' },
      Mood: { Ind: 'изъявит.', Imp: 'повелит.', Sub: 'сослагат.' },
      Voice: { Act: 'действ. залог', Pass: 'страд. залог' },
      VerbForm: { Fin: null, Inf: 'инфинитив', Part: 'причастие', Conv: 'деепричастие', Ger: 'герундий' },
      Degree: { Pos: null, Cmp: 'сравнит. степень', Sup: 'превосх. степень' },
      Definite: { Def: 'определённый', Ind: 'неопределённый' },
      PronType: {
        Art: 'артикль', Prs: 'личное', Dem: 'указательное', Rel: 'относительное', Int: 'вопросительное',
        Ind: 'неопределённое', Tot: 'обобщающее', Neg: 'отрицательное', Emp: 'усилительное',
      },
      Poss: { Yes: 'притяжательное' },
      Reflex: { Yes: 'возвратное' },
      NumType: { Card: 'количественное', Ord: 'порядковое', Mult: 'кратное' },
      Polarity: { Neg: 'отрицание' },
      Foreign: { Yes: 'иностранное слово' },
      Abbr: { Yes: 'сокращение' },
    },

    // ---------- читалка (library/reader.js) ----------
    reader: {
      game: { learned: '✓ выучено в игре', learning: 'учится в игре', new: 'есть в колодах игры' },
      gamePhrase: ' (оборот)',
      marginKnown: 'Выучено в игре',
      storageRead: 'Браузер не дал прочитать сохранённые карточки. Проверь настройки хранилища.',
      storageWrite: 'Не удалось сохранить: браузер запретил запись. Сделай резервную копию колоды.',
      badPositions: 'неверные позиции слов',
      chapter: n => `Глава ${n}`,
      // уровень (CEFR; в греческой сертификации Α1–Γ2): "B1", "A2–B1" — на границе, "?" — не ясен
      level: {
        tip: 'Уровень по шкале CEFR (в Греции — Α1…Γ2). «A2–B1» — на границе двух уровней, «?» — уровень не ясен. '
          + 'Слова из колод игры — уровень учебника, остальные — оценка языковой модели.',
        unknown: 'уровень ?',
        form: 'форма', word: 'слово',
        formTip: 'Уровень этой формы (аорист неправильного глагола — позже, чем правильного). ',
        wordTip: 'Уровень самого слова (леммы). ',
      },
      /** Часть речи карточки формы и оборота (хранится в карточке). */
      pos: { form: 'форма', phrase: 'оборот' },
      deckLabel: (learning, learned) => `Карточки: ${learning} учу, ${learned} выучил`,
      meta: {
        chapters: n => `${n} ${plural(n, 'глава', 'главы', 'глав')}`,
        words: n => `${num(n)} слов`,
        lemmas: n => `${num(n)} лемм`,
        phrases: n => `${num(n)} ${plural(n, 'оборот', 'оборота', 'оборотов')}`,
        inDeck: n => `в колоде ${n}`,
      },
      // уровень текста по словарю (OwnText.textLevel): лесенка от A1 до уровня, с которого читается легко
      // доля знакомых слов — вниз до целого: 98,6% → 98% (порог 98% «легко» — не раньше, чем его видно)
      levels: {
        pct: c => `${Math.floor(c * 100 + 1e-9)}%`,
        /** Сверху, в строке книги: уровень текста и те, что ниже, — «уровень A2 (98%) · A1 94%». */
        line: (t, pct) => [`уровень ${t.level} (${pct(t.coverage[t.level])})`,
          ...t.ladder.slice(0, t.ladder.findIndex(r => r.level === t.level)).reverse().map(r => `${r.level} ${pct(r.coverage)}`)].join(' · '),
        button: 'Уровень текста: насколько он понятен на каждом уровне',
        title: level => `Уровень текста по словарю — ${level}`,
        /** Строка лесенки: «A1 — знакомо 94% слов, незнакомо каждое 19-е: читается с трудом — …». */
        row: (r, pct, ease) => `знакомо ${pct(r.coverage)} слов`
          + (r.every ? `, незнакомо ${r.every < 20 ? '' : 'примерно '}каждое ${r.every}-е` : '') + `: ${ease}`,
        ease: {
          easy: 'читается легко — редкое незнакомое слово подскажет контекст',
          fair: 'читается с небольшим усилием — сюжет понятен, словарь нужен изредка',
          hard: 'читается с трудом — общий смысл ясен, детали ускользают',
          gist: 'читается через силу — понятны тема и отдельные фразы',
          none: 'не читается — знакомы в основном служебные слова: артикли, предлоги, «и», «быть»',
        },
        note: 'Чем больше знакомых слов, тем легче читать, резкого порога нет. Ориентиры исследований: при 98% знакомых слов '
          + 'большинство читателей понимают текст без словаря, при 95% — меньшинство, при 90% — немногие, при 80% — никто '
          + '(Hu & Nation, 2000; Schmitt, Jiang & Grabe, 2011). Уровень слова и его формы — по словарю сайта (его ставит '
          + 'языковая модель, бывает, ошибается); имена и слова без уровня не считаются.',
      },
      // поля: под изменённой формой мелко — «аорист от ξυπνάω»
      margin: { defaultWhat: 'форма', formOf: (what, head) => `${what} от ${head}` },
      popover: {
        aria: 'Слово',
        phraseChip: 'оборот',
        wordInPhrase: 'Слово в обороте',
        sentence: 'Перевод предложения',
        phrase: 'Оборот', word: 'Слово', form: 'Форма',
        rememberPhrase: 'Запомнить оборот', rememberWord: 'Запомнить слово', remember: 'Запомнить',
        onlyWord: head => `или только слово «${head}»`,
        onlyForm: form => `или эту форму «${form}»`,
        inCards: what => `✓ ${what} в карточках`,
        learned: what => `✓ ${what} — выучено`,
        learnedBtn: 'Выучил',
        again: 'Снова учить',
        movedToLearned: 'Отлично! Карточка перенесена в «Выучил».',
        alsoInCards: (what, head) => `${what.toLowerCase()} «${head}» тоже в карточках`,
        notInDict: 'нет в словаре сайта', formUnknown: 'перевод этой формы неизвестен', noTranslation: 'нет перевода',
        lemmaFrom: 'от ',
        seen: s => `в книгах переводили: ${s}`,
        wiktionary: 'Викисловарь ↗',
        noAccents: 'найдено без учёта ударений',
      },
      deck: {
        nothingFound: 'Ничего не найдено.',
        noneMine: level => `Карточек вашего уровня (${level} и ниже) пока нет — они в «выше» или без уровня.`,
        noneAbove: 'Карточек выше вашего уровня нет.',
        emptyLearningHtml: 'Пока пусто. Нажми на любое слово в тексте и выбери <b>«Запомнить»</b> — карточка появится здесь.',
        emptyLearnedHtml: 'Здесь будут слова, которые ты отметил как <b>выученные</b>.',
        toGame: '→ в игре: «Слова из чтения»',
        toGameTip: inGame => 'Карточки вашего уровня и ниже сами попадают в колоду игры «📖 Слова из чтения».'
          + (inGame ? ' Это слово есть и в колодах игры — прогресс у него общий.' : ''),
        again: 'Снова учить',
        learned: 'Выучил ✓',
        find: 'Найти в тексте',
        remove: 'Удалить',
        removed: head => `«${head}» удалено`,
        undo: 'Вернуть',
        fromBook: book => `из «${book}»`,
      },
      export: {
        inText: form => `; в тексте: ${form}`,
        formLevel: level => 'форма ' + level,
        ankiDeck: 'Греческий из книг',
        hints: {
          anki: '<b>Anki:</b> Файл → Импорт → выбери скачанный файл. Колода «Греческий из книг» создастся сама; тип записей — «Basic» («Основная»).',
          quizlet: '<b>Quizlet:</b> текст уже скопирован (и скачан файлом).<ol><li>Создать → Учебный модуль → «Импорт».</li><li>Вставь текст (Ctrl+V).</li><li>Между термином и определением — <b>Tab</b>, между карточками — <b>новая строка</b>.</li></ol>',
          brainscape: '<b>Brainscape:</b> в колоде (deck) → Add cards → Import → загрузи скачанный CSV. Первый столбец — вопрос, второй — ответ.',
          csv: '<b>Таблица CSV</b> (UTF-8, разделитель — запятая). Если Excel показывает всё в одной колонке: Данные → Из текста/CSV.',
        },
        count: n => `Карточек: ${n}.`,
        none: 'Нет карточек для экспорта.',
        backupSaved: 'Резервная копия сохранена в «Загрузки».',
        backupAdded: n => `Добавлено карточек: ${n}.`,
        backupBad: 'Это не похоже на резервную копию колоды.',
      },
      badData: message => `Ошибка в данных книги: ${message}. Пересобери её: python tools/library/bookconverter.py <id>.`,
      noData: 'Нет данных книги. Собери её: python tools/library/bookconverter.py <id>.',
      oldFormat: 'Книга в старом формате: нет перевода предложений и словарных значений. Пересобери её конвертером (tools/library).',
      incomplete: 'Перевод неполный: провайдер упёрся в лимит. Запусти конвертер ещё раз — он продолжит с того же места.',
    },

    // ---------- полка (library/library.js) ----------
    shelf: {
      noBooks: 'Книг пока нет.',
      chapters: n => `${n} ${plural(n, 'глава', 'главы', 'глав')}`,
      words: n => `${num(n)} ${plural(n, 'слово', 'слова', 'слов')}`,
      phrases: n => `${num(n)} ${plural(n, 'оборот', 'оборота', 'оборотов')}`,
      estimateTip: (level, fluent) => `Уровень по словарю: при ${level} знакомы 95% слов текста, свободно (98%) — с ${fluent}`,
      estimate: level => `по словарю ≈ ${level}`,
      incomplete: 'перевод неполный',
      localTip: 'Лежит в library/local/ — на сайт не попадает',
      local: 'только у вас',
      dictStats: (forms, lemmas, phrases) => `Словарь сайта: ${num(forms)} ${plural(forms, 'форма', 'формы', 'форм')} слов, `
        + `${num(lemmas)} ${plural(lemmas, 'лемма', 'леммы', 'лемм')}, `
        + `${num(phrases)} ${plural(phrases, 'оборот', 'оборота', 'оборотов')}.`,
      notInCatalog: id => `Книги «${id}» нет в каталоге. Вернитесь в библиотеку.`,
      loadFail: 'Не удалось загрузить книгу.',
    },

    // ---------- «Мои тексты» (library/library.js, core/reading/store.js) ----------
    own: {
      untitled: 'Свой текст',
      known: share => `знакомо ${share}%`,
      level: l => `уровень ≈ ${l}`,
      changed: iso => `изменён ${date(iso)}`,
      edit: 'Править',
      remove: 'Удалить',
      newTitle: '＋ Новый текст',
      newAbout: 'Вставьте греческий текст или откройте файл .txt — он разберётся по словарю сайта и сохранится здесь.',
      undo: 'Вернуть',
      removed: title => `«${title}» удалён.`,
      cantChange: 'Браузер не дал изменить сохранённые тексты.',
      cantRead: 'Не удалось прочитать сохранённые тексты.',
      copySaved: 'Копия сохранена в «Загрузки».',
      imported: { added: n => `Добавлено: ${n}.`, updated: n => `Обновлено: ${n}.`, skipped: n => `Уже были: ${n}.`,
        limited: (n, max) => `Не поместились: ${n} — своих текстов не больше ${max}, каждый до 100 000 знаков.` },
      nothingAdded: 'Ничего не добавлено.',
      // ошибки хранилища читалки: ReaderStore (core/reading/store.js) бросает код (error.code) — здесь его текст
      errors: {
        tooLong: 'Текст длиннее 100 000 знаков — разбейте его на части.',
        tooMany: e => `Своих текстов — не больше ${e.max}: удалите ненужные.`,
        notBackupJson: 'Это не копия «Моих текстов»: файл не читается как JSON.',
        notBackup: 'Это не копия «Моих текстов».',
        noGreek: e => `В файле «${e.file}» нет греческого текста.`,
        noStorage: 'нет хранилища',
      },
      /** Текст ошибки хранилища по коду; чужая ошибка (браузер не дал записать) — её сообщение. */
      errorText(error) {
        const text = error && OWN_ERRORS[error.code];
        return typeof text === 'function' ? text(error) : text || String((error && error.message) || '');
      },
      summary: (meta, phrases, level) => {
        const share = meta.total ? Math.round(meta.known / meta.total * 100) : 0;
        return (level ? `Уровень текста ≈ ${level.level}: при ${level.level} знакомы ${Math.round(level.coverage[level.level] * 100)}% слов`
          + (level.fluent !== level.level ? `, свободно — с ${level.fluent}. ` : '. ') : '')
          + `Свой текст разобран по словарю сайта: знакомо ${num(meta.known)} из ${num(meta.total)} ${plural(meta.total, 'слова', 'слов', 'слов')} (${share}%)`
          + (meta.guessed ? `, из них ${num(meta.guessed)} — без учёта ударений` : '')
          + `; оборотов: ${num(phrases)}. Перевода предложений нет — его делает только конвертер книг.`
          + ' Незнакомые слова подчёркнуты пунктиром.';
      },
      editTitle: 'Править текст',
      newText: 'Новый текст',
      heading: 'Свой текст',
      saveOpen: 'Сохранить и открыть',
      noSuchText: 'Такого текста в этом браузере нет — можно вставить новый.',
      loadingDict: 'Загружаю словарь…',
      dictFail: 'Не удалось загрузить словарь сайта.',
      pasteGreek: 'Вставьте текст на греческом.',
      savedAccount: 'Сохранено в «Мои тексты» — и в вашем аккаунте.',
      savedHere: 'Сохранено в «Мои тексты» (только в этом браузере).',
      notSaved: message => `${message} Текст открыт, но не сохранён.`,
      storageFail: 'Браузер не дал сохранить текст (приватный режим или нет места) — он открыт, но не сохранён.',
    },

    // ---------- аккаунт на странице читалки (library/sync.js) ----------
    sync: {
      staleHtml: `<h2 id="acc-stale-h">🔄 Этот браузер устарел</h2>
      <p>Под вашим аккаунтом зашли в игру в другом браузере или на другом устройстве — главная версия теперь в аккаунте,
        а здесь устаревшая. Откройте игру: она загрузит версию из аккаунта, и можно будет продолжить здесь.</p>
      <a class="acc-stale__btn" href="../index.html">Открыть игру</a>`,
    },
  };
  const OWN_ERRORS = texts.own.errors;
  /** Подпись части речи разбора: «гл.», «сущ. + арт.». */
  texts.uposLabel = upos => String(upos || '').split('+').map(tag => texts.UPOS[tag] || '').filter(Boolean).join(' + ');
  /** «Русские» правила и подписи для карточек читалки (core/reading/cards.js: ReaderCards(book, { lang })). */
  texts.cardLang = { infinitive: texts.ru.infinitive, personalGram: texts.ru.personalGram, uposLabel: texts.uposLabel,
    formPos: texts.reader.pos.form, phrasePos: texts.reader.pos.phrase };
  /** Подписи экспорта (core/reading/export.js). */
  texts.exportLabels = { inText: texts.reader.export.inText, formLevel: texts.reader.export.formLevel,
    ankiDeck: texts.reader.export.ankiDeck, from };
  return texts;
})();

if (typeof module !== 'undefined' && module.exports) module.exports = LibText;
