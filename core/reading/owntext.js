'use strict';
// ============================================================
//  «Свой текст»: разбор любого греческого текста прямо в браузере по словарю сайта (library/dict.js).
//  Текст никуда не отправляется. Словарь собирает tools/library/bookconverter.py из всех разобранных
//  книг: форма → [лемма, часть речи, грамматика, как форму переводили], лемма → значения, обороты.
//  Здесь — только поиск: форма как есть, потом без ударений; обороты — по леммам, с промежутком до 2 слов.
//  И уровень текста по словарю (для книг и своих текстов). Без страницы и русского текста.
// ============================================================

const OwnText = (() => {
  // ключи и уровни — core/reading/words.js; название по умолчанию и «есть ли греческий» — core/reading/store.js (в Node — require)
  const W = typeof ReaderWords !== "undefined" ? ReaderWords : require("./words.js");
  const RS = typeof ReaderStore !== "undefined" ? ReaderStore : require("./store.js");

  // Ключ формы — так же, как fold() в bookconverter.py: NFC, строчные, ς → σ, ’ → '.
  const fold = value => String(value).normalize("NFC").toLowerCase().replace(/ς/g, "σ").replace(/’/g, "'");
  const bare = value => value.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC");
  // Слово: греческие буквы (с ударениями), внутренний апостроф (σ'αγαπώ), конечный — элизия (απ', σ').
  const WORD = /[\p{Script=Greek}\p{M}]+(?:['’][\p{Script=Greek}\p{M}]+)*['’]?/gu;
  const END = new Set([".", "!", "?", ";", "…"]);
  const CLOSE = new Set(["»", "\"", "”", "’", ")", "'"]);
  const MAX_GAP = 2;
  // Частые элизии: если самой формы с апострофом нет в словаре, ищем полную.
  const ELISION = { "σ'": "σε", "απ'": "από", "μ'": "με", "γι'": "για", "θ'": "θα", "ν'": "να", "π'": "που", "τ'": "το", "κάτ'": "κάτω", "όπ'": "όπου" };   // сколько чужих слов может стоять внутри оборота («έριξε μια γρήγορη ματιά»)

  /** Индексы словаря (один раз на словарь): форма без ударений → форма (если однозначно), оборот по первой лемме. */
  function indexes(dict) {
    if (dict._loose) return dict;
    const loose = new Map();
    for (const form of Object.keys(dict.forms || {})) {
      const key = bare(form);
      loose.set(key, loose.has(key) && loose.get(key) !== form ? null : form);
    }
    const byFirst = new Map();
    (dict.phrases || []).forEach((phrase, i) => {
      const first = phrase[0][0];
      if (!byFirst.has(first)) byFirst.set(first, []);
      byFirst.get(first).push(i);
    });
    Object.defineProperty(dict, "_loose", { value: loose });
    Object.defineProperty(dict, "_byFirst", { value: byFirst });
    return dict;
  }

  function lookup(dict, form) {
    let key = fold(form);
    let found = dict.forms[key];
    if (!found && ELISION[key]) found = dict.forms[ELISION[key]];
    if (!found && key.endsWith("'")) found = dict.forms[key.slice(0, -1)];
    if (found) return { a: found, guess: false };
    const alt = dict._loose.get(bare(key));
    return alt ? { a: dict.forms[alt], guess: true } : null;
  }

  /** Границы предложений в символах (code points): точка, !, ?, греческий вопрос ;, многоточие или конец строки. */
  function splitSentences(chars) {
    const out = [];
    let start = -1;
    let last = -1;
    for (let i = 0; i < chars.length; i += 1) {
      const ch = chars[i];
      if (ch === "\n") {
        if (start >= 0) out.push([start, last + 1]);
        start = -1;
        continue;
      }
      if (/\s/u.test(ch)) continue;
      if (start < 0) start = i;
      last = i;
      if (END.has(ch)) {
        let j = i + 1;
        while (j < chars.length && (END.has(chars[j]) || CLOSE.has(chars[j]))) j += 1;
        if (j >= chars.length || /\s/u.test(chars[j])) {
          out.push([start, j]);
          start = -1;
          last = j - 1;
          i = j - 1;
        }
      }
    }
    if (start >= 0) out.push([start, last + 1]);
    return out;
  }

  /** Обороты словаря в тексте: леммы оборота по порядку внутри одного предложения, между соседними — до MAX_GAP слов. */
  function matchPhrases(words, sentenceCount, dict) {
    const bySentence = Array.from({ length: sentenceCount }, () => []);
    words.forEach((word, i) => { if (word.s >= 0) bySentence[word.s].push(i); });
    const found = [];
    const seen = new Set();
    for (const list of bySentence) {
      for (let a = 0; a < list.length; a += 1) {
        for (const p of dict._byFirst.get(words[list[a]].key) || []) {
          const [keys, head, ru, level] = dict.phrases[p];
          const got = [a];
          for (let k = 1; k < keys.length; k += 1) {
            const from = got[got.length - 1];
            let hit = -1;
            for (let b = from + 1; b < list.length && b <= from + 1 + MAX_GAP; b += 1) {
              if (words[list[b]].key === keys[k]) { hit = b; break; }
            }
            if (hit < 0) break;
            got.push(hit);
          }
          if (got.length !== keys.length) continue;
          const w = got.map(b => list[b]);
          const id = `${p}:${w[0]}`;
          if (!seen.has(id)) { seen.add(id); found.push([w, head, ru, level || ""]); }
        }
      }
    }
    return found;
  }

  /** Данные для GreekReader.start — тот же формат, что у книги (версия 3), плюс сводка в meta.
   *  untitled — название, когда его нет и в тексте ни одной непустой строки (и название единственной главы). */
  function build(input, dict, title, untitled = "") {
    indexes(dict);
    const text = String(input || "").normalize("NFC").replace(/\r\n?/g, "\n").replace(/^\n+|\s+$/g, "");
    const chars = Array.from(text);
    // позиция в UTF-16 (как у RegExp) → номер символа (как в книгах)
    const cp = new Map();
    let unit = 0;
    chars.forEach((ch, i) => { cp.set(unit, i); unit += ch.length; });
    cp.set(unit, chars.length);

    const spans = splitSentences(chars);
    const words = [];
    const lemmas = {};
    let s = 0;
    let known = 0;
    let guessed = 0;
    for (const match of text.matchAll(WORD)) {
      const start = cp.get(match.index);
      const end = cp.get(match.index + match[0].length);
      while (s < spans.length - 1 && start >= spans[s][1]) s += 1;
      const inside = spans[s] && start >= spans[s][0] && end <= spans[s][1];
      const form = match[0];
      const hit = lookup(dict, form);
      const word = { start, end, s: inside ? s : -1 };
      if (hit) {
        const [key, upos, feats, seen, gram, formRu, formLevel] = hit.a;
        const entry = dict.lemmas[key];
        if (entry) lemmas[key] = entry;
        Object.assign(word, { lemma: (entry && entry.head) || key, key, upos, feats, seen, guess: hit.guess,
          gram: gram || "", formRu: formRu || "", formLevel: formLevel || "" });
        known += 1;
        if (hit.guess) guessed += 1;
      } else {
        Object.assign(word, { lemma: form, key: fold(form).replace(/'$/, ""), unknown: true });
      }
      words.push(word);
    }
    const phrases = matchPhrases(words, spans.length, dict);
    return {
      version: 3,
      title: title || RS.titleOf(text) || untitled,
      text,
      chapters: [{ title: untitled, start: 0, end: chars.length }],
      sentences: spans.map(([a, b]) => [a, b, ""]),
      lemmas,
      words,
      phrases,
      meta: { source: "own", complete: true, known, guessed, total: words.length },
    };
  }

  // ───────────── Уровень текста по словарю ─────────────
  // Ципф: даже в тексте C1 большинство слов — частые A1–A2. Поэтому уровень текста — по покрытию: самый низкий
  // уровень, на котором знакомо 97% слов текста — тогда текст читается почти без словаря (исследования дают ~98%:
  // Hu & Nation 2000; Nation 2006; порог взят чуть ниже). Если уже на уровне ниже знакомо 93–97% — текст «между» (P+):
  // с словарём понятен, без него — нет. Ниже 93% — не P.
  // Уровень слова в тексте — наибольший из уровня леммы и уровня её формы (аорист, род. п. мн. ч.…).
  // Имена, незнакомые словарю слова и слова без уровня (нет ответа, «?») не считаются.
  const LEVELS = W.LEVELS, levelTop = W.levelTop;
  /** Сколько слов текста какого уровня: { A1: 350, A2: 18, … }. Так же считает конвертер для полки (level_counts
   *  в tools/library/bookconverter.py → levels в каталоге), tests/library.test.js сверяет оба счёта по всем книгам. */
  function countLevels(raw) {
    const chars = Array.from(String(raw && raw.text || ""));
    const lemmas = raw.lemmas || {}, forms = raw.forms || {};
    const counts = {};
    for (const w of raw.words || []) {
      if (w.unknown || /PROPN/.test(w.upos || "")) continue;
      const lemma = levelTop((lemmas[w.key] || {}).level);
      if (lemma < 0) continue;
      const form = chars.slice(w.start, w.end).join("");
      const formLevel = levelTop(w.formLevel || (forms[`${W.foldForm(form)}|${w.key}`] || [])[2]);
      const L = LEVELS[Math.max(lemma, formLevel)];
      counts[L] = (counts[L] || 0) + 1;
    }
    return counts;
  }
  /** Уровень текста по числу слов каждого уровня — один расчёт для полки и читалки. Меньше 15 слов с уровнем — null.
   *  { level — самый низкий уровень с 97% знакомых слов, label — «A1+» и т. п., coverage — доля знакомых до уровня L,
   *    ladder — от A1 до level, total }. */
  function levelOf(counts) {
    const c = counts || {};
    const total = LEVELS.reduce((sum, L) => sum + (c[L] || 0), 0);
    if (total < 15) return null;
    let acc = 0, level = "";
    const coverage = {};
    LEVELS.forEach(L => {
      acc += c[L] || 0;
      coverage[L] = acc / total;
      if (!level && coverage[L] >= CLEAR_FROM) level = L;
    });
    level = level || "C2";
    // лесенка: от A1 до уровня текста — сколько знакомо на каждом и каково читать
    const ladder = LEVELS.slice(0, LEVELS.indexOf(level) + 1).map(L => ({ level: L, coverage: coverage[L], ease: ease(coverage[L]), every: every(coverage[L]) }));
    return { level, label: levelLabel(coverage, level), coverage, ladder, total };
  }
  /** Уровень разобранного текста (книги или своего) — levelOf(countLevels(raw)). */
  const textLevel = raw => levelOf(countLevels(raw));

  // Уровень с плюсом — «посерединке»: текст набирает 97% знакомых слов только на уровне X, но уже на уровне ниже (P)
  // знакомо 93–97% — это «P+» (между P и X: с словарём понятен, без него — нет). Ниже 93% на P — просто «X».
  const CLEAR_FROM = 0.97, PLUS_FROM = 0.93;
  /** Метка уровня текста по доле знакомых слов: { A1: 0.96, A2: 1 } и уровень A2 → «A1+». */
  function levelLabel(coverage, level) {
    const i = LEVELS.indexOf(level), prev = i > 0 ? LEVELS[i - 1] : null;
    return prev && (coverage || {})[prev] >= PLUS_FROM ? prev + "+" : level;
  }
  /** Место метки на шкале (для сортировки полки): A1 — 0, A1+ — 0.5, A2 — 1…; не уровень — -1. */
  function labelRank(label) {
    const m = /^(A1|A2|B1|B2|C1|C2)(\+)?$/.exec(String(label || ""));
    return m ? LEVELS.indexOf(m[1]) + (m[2] ? 0.5 : 0) : -1;
  }

  // Каково читать, когда знакома такая доля слов текста (лексическое покрытие). Резкого порога нет — понимание растёт
  // с покрытием (Schmitt, Jiang, Grabe 2011). Ориентиры Hu & Nation 2000: ~98% — без словаря, ~95% — с помощью словаря,
  // ниже 95% чтение становится трудным даже с ним (Nation 2006). Границы сдвинуты так же, как пороги уровней: 97% и 93%.
  const EASE = [[0.97, "easy"], [0.93, "fair"], [0.90, "hard"], [0.80, "gist"], [0, "none"]];
  /** Каково читать при покрытии c: 'easy' (≥97%) | 'fair' (93–97%) | 'hard' (90–93%) | 'gist' (80–90%) | 'none' (<80%). */
  const ease = c => EASE.find(([min]) => c >= min)[1];
  /** Незнакомо каждое N-е слово (округлённо: до 20 — точно, до 100 — до 5, дальше — до 10); null — знакомы все. */
  function every(c) {
    if (c >= 0.9995) return null;
    const n = 1 / (1 - c);
    return n < 20 ? Math.max(2, Math.round(n)) : n < 100 ? Math.round(n / 5) * 5 : Math.round(n / 10) * 10;
  }

  // «Мои тексты» хранит ReaderStore (core/reading/store.js): ключи, формат, пределы, копия.
  return { build, fold, splitSentences, hasGreek: RS.hasGreek, countLevels, levelOf, textLevel, levelLabel, labelRank, ease, every, EASE, CLEAR_FROM, PLUS_FROM };
})();

if (typeof module !== "undefined" && module.exports) module.exports = OwnText;
