// Библиотека: список книг и «Мои тексты» (index.html), открытие книги или своего текста в читалке (read.html).
// Каталог — catalog.js (книги сайта); личная полка — local/catalog.js, есть только на своём
// компьютере (library/local/ в .gitignore) и подключается только при запуске с диска.
// «Мои тексты» хранятся в браузере посетителя (ReaderStore — core/reading/store.js) — на сайт не уходят.
(() => {
  "use strict";

  // тексты — content/ru/library.js (LibText): подключается раньше этого файла
  const S = LibText.shelf, O = LibText.own;
  const $ = selector => document.querySelector(selector);
  const esc = value => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const storage = (() => { try { return window.localStorage || null; } catch (error) { return null; } })();
  const store = ReaderStore(storage).texts;   // нет хранилища — запись бросит noStorage
  try { if (store) store.migrate(); } catch (error) { /* хранилище недоступно */ }

  const site = (window.GREEK_LIBRARY && window.GREEK_LIBRARY.books) || [];
  const local = ((window.GREEK_LIBRARY_LOCAL && window.GREEK_LIBRARY_LOCAL.books) || []).map(b => ({ ...b, local: true }));
  // уровень книги — тот же расчёт, что в читалке (OwnText.levelOf): по числу слов каждого уровня, которое конвертер
  // пишет в каталог (levels); «A1+» — между A1 и A2. Нет чисел (каталог старый) — уровня нет, до пересборки.
  const levelOf = b => OwnText.levelOf(b.levels);
  const labelOf = b => { const t = levelOf(b); return t ? t.label : ""; };
  // полка — по уровню: A1, A1+, A2…; без уровня — в конце; внутри уровня — как в каталоге, сайт раньше личной
  const rank = b => { const r = OwnText.labelRank(labelOf(b)); return r < 0 ? 99 : r; };
  const books = [...site, ...local].sort((a, b) => rank(a) - rank(b));
  const dictStats = (window.GREEK_LIBRARY && window.GREEK_LIBRARY.dict) || {};
  // отметка словаря сайта (меняется при каждой пересборке книг): адрес dict.js для кеша браузера и свежесть сводок «Моих текстов»
  const dictVersion = String(dictStats.stamp || dictStats.forms || "");
  const dictUrl = `dict.js?v=${encodeURIComponent(dictVersion)}`;
  /** Сводка своего текста для полки: те же числа, по которым читалка считает уровень (OwnText.countLevels), и чей словарь. */
  const ownStats = data => ({ known: data.meta.known, total: data.meta.total, phrases: data.phrases.length,
    levels: OwnText.countLevels(data), dict: dictVersion });

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = () => reject(new Error(src));
      document.head.appendChild(script);
    });
  }

  // ───────────── index.html: полка ─────────────
  function renderShelf() {
    const shelf = $("#shelf");
    if (!books.length) {
      shelf.innerHTML = `<p class="shelf__empty">${S.noBooks}</p>`;
    } else {
      shelf.innerHTML = books.map(b => {
        const facts = [
          levelOf(b) && `<span class="chip" title="${esc(S.levelTip(levelOf(b)))}">${esc(S.level(labelOf(b)))}</span>`,
          b.chapters > 1 && S.chapters(b.chapters),
          S.words(b.words),
          b.phrases && S.phrases(b.phrases),
          !b.complete && S.incomplete,
          b.local && `<span class="chip chip--local" title="${S.localTip}">${S.local}</span>`,
        ].filter(Boolean).join(" · ");
        return `<a class="book-card" href="read.html?book=${encodeURIComponent(b.id)}">
          <span class="book-card__title" lang="el">${esc(b.title)}</span>
          ${b.author ? `<span class="book-card__author">${esc(b.author)}</span>` : ""}
          ${b.about ? `<span class="book-card__about">${esc(b.about)}</span>` : ""}
          <span class="book-card__facts">${facts}</span>
        </a>`;
      }).join("");
    }
    const stats = $("#dict-stats");
    if (stats && dictStats.forms) {
      stats.textContent = S.dictStats(dictStats.forms, dictStats.lemmas, dictStats.phrases);
    }
  }

  // ───────────── index.html: «Мои тексты» ─────────────
  let undoItem = null;
  function renderOwnShelf(message) {
    const shelf = $("#own-shelf");
    let list = [];
    try { list = store ? store.list() : []; } catch (error) { list = []; }
    const card = t => {
      const st = t.stats || {}, level = OwnText.levelOf(st.levels);
      const excerpt = Array.from(t.text.replace(/\s+/g, " ").trim()).slice(0, 140).join("");
      const facts = [
        st.total != null && S.words(st.total),
        st.total && O.known(Math.round(st.known / st.total * 100)),
        level && `<span class="chip" title="${esc(S.levelTip(level))}">${esc(O.level(level.label))}</span>`,
        st.phrases && S.phrases(st.phrases),
        O.changed(t.updated),
      ].filter(Boolean).join(" · ");
      return `<article class="book-card book-card--mine">
        <a class="book-card__title book-card__open" href="read.html?own=${encodeURIComponent(t.id)}" lang="el">${esc(t.title)}</a>
        <span class="book-card__about" lang="el">${esc(excerpt)}${excerpt.length >= 140 ? "…" : ""}</span>
        <span class="book-card__facts">${facts}</span>
        <span class="book-card__actions">
          <a class="link-button" href="read.html?own=${encodeURIComponent(t.id)}&amp;edit">${O.edit}</a>
          <button type="button" class="link-button link-button--danger" data-own-del="${esc(t.id)}">${O.remove}</button>
        </span>
      </article>`;
    };
    shelf.innerHTML = `<a class="book-card book-card--own" href="read.html?own">
        <span class="book-card__title">${O.newTitle}</span>
        <span class="book-card__about">${O.newAbout}</span>
      </a>` + list.map(card).join("");
    const status = $("#own-tools-status");
    status.replaceChildren();
    if (message) status.append(message);
    if (undoItem) {
      const undo = document.createElement("button");
      undo.type = "button";
      undo.className = "link-button";
      undo.textContent = O.undo;
      undo.addEventListener("click", () => {
        try { store.restore(undoItem); } catch (error) { /* не вышло — ничего */ }
        undoItem = null;
        renderOwnShelf();
      });
      status.append(" ", undo);
    }
  }

  // словарь сайта сменился (книги пересобраны) или сводка старая — пересчитать её, как посчитает читалка
  async function refreshOwnStats() {
    let stale = [];
    try { stale = store.list().filter(t => !t.stats || t.stats.dict !== dictVersion); } catch (error) { return; }
    if (!stale.length || !dictVersion) return;
    try { await loadScript(dictUrl); } catch (error) { return; }
    try {
      for (const t of stale) store.setStats(t.id, ownStats(OwnText.build(t.text, window.GREEK_DICT, t.title, O.untitled)));
    } catch (error) { return; }
    renderOwnShelf();
  }

  function setupOwnShelf() {
    if (!store) return;
    renderOwnShelf();
    refreshOwnStats();
    $("#own-shelf").addEventListener("click", event => {
      const del = event.target.closest("[data-own-del]");
      if (!del) return;
      try {
        undoItem = store.remove(del.dataset.ownDel);
        renderOwnShelf(undoItem ? O.removed(undoItem.title) : "");
      } catch (error) {
        renderOwnShelf(O.cantChange);
      }
    });
    $("#own-export").addEventListener("click", () => {
      let content;
      try { content = store.exportJson(); } catch (error) { renderOwnShelf(O.cantRead); return; }
      const blob = new Blob([content], { type: "application/json;charset=utf-8" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `logos-moi-teksty-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 2000);
      undoItem = null;
      renderOwnShelf(O.copySaved);
    });
    $("#own-import").addEventListener("click", () => $("#own-import-file").click());
    $("#own-import-file").addEventListener("change", async event => {
      const files = [...(event.target.files || [])];
      event.target.value = "";
      const total = { added: 0, updated: 0, skipped: 0, limited: 0 };
      const errors = [];
      for (const file of files) {
        try {
          const r = store.importFile(file.name, await file.text());
          for (const k of Object.keys(total)) total[k] += r[k] || 0;
        } catch (error) {
          errors.push(O.errorText(error));
        }
      }
      undoItem = null;
      renderOwnShelf([
        total.added && O.imported.added(total.added),
        total.updated && O.imported.updated(total.updated),
        total.skipped && O.imported.skipped(total.skipped),
        total.limited && O.imported.limited(total.limited, ReaderStore.LIMITS.texts),
        ...errors,
      ].filter(Boolean).join(" ") || O.nothingAdded);
    });
  }

  // Яндекс Метрика (platform/metrika.js); нет её — заглушка
  const metrika = (typeof Metrika !== "undefined" && Metrika) || { goal() {}, event() {} };
  // нажали ссылку на поддержку (подвал полки и читалки, data-support — откуда)
  document.addEventListener("click", event => { const a = event.target.closest("a[data-support]"); if (a) metrika.event("Библиотека", "поддержка", a.dataset.support); });
  const fromTour = new URLSearchParams(location.search).has("tour");   // открыли из тура по учёбе (tour.js потом уберёт ?tour из адреса)

  // ───────────── read.html: книга ─────────────
  async function openBook(id) {
    const entry = books.find(b => b.id === id);
    if (!entry) {
      window.GreekReader.fail(S.notInCatalog(id));
      return;
    }
    try {
      await loadScript(`${entry.local ? "local/books" : "books"}/${encodeURIComponent(id)}.js?v=${encodeURIComponent(entry.updated || "")}`);
    } catch (error) {
      window.GreekReader.fail(S.loadFail);
      return;
    }
    const data = window.GREEK_BOOK_DATA;
    if (data && entry.title) data.title = entry.title;
    window.GreekReader.start(data);
    metrika.event("Читалка", fromTour ? "открыли книгу из тура" : "открыли книгу", entry.title || id);
  }

  // ───────────── read.html: свой текст ─────────────
  // ?own — новый текст, ?own=<id> — сохранённый (сразу в читалку), ?own=<id>&edit — править
  async function openOwn(params) {
    document.body.classList.add("ym-hide-content");   // свой текст — личный: в Вебвизор не записываем (только что нажимали)
    const id = params.get("own");
    const saved = id && store ? (() => { try { return store.get(id); } catch (error) { return null; } })() : null;
    const editing = !saved || params.has("edit");
    const area = $("#own-text");
    const name = $("#own-name");
    const go = $("#own-go");
    const status = $("#own-status");
    if (editing) {
      document.body.classList.add("own-mode");
      $("#own").hidden = false;
      $("#book-title").textContent = saved ? O.editTitle : O.newText;
      $("#own-heading").textContent = saved ? O.editTitle : O.heading;
      if (saved) { area.value = saved.text; name.value = saved.title; go.textContent = O.saveOpen; }
      if (id && !saved) status.textContent = O.noSuchText;
    }
    go.disabled = true;
    const ready = loadScript(dictUrl);
    if (editing) status.textContent = status.textContent || O.loadingDict;
    try {
      await ready;
    } catch (error) {
      if (editing) status.textContent = O.dictFail;
      else window.GreekReader.fail(O.dictFail);
      return;
    }
    go.disabled = false;
    if (status.textContent === O.loadingDict) status.textContent = "";

    // note — «сохранено» (всплывает и уходит); warning — текст не сохранился (плашка над текстом остаётся)
    const read = (item, note, warning) => {
      const data = OwnText.build(item.text, window.GREEK_DICT, item.title, O.untitled);
      $("#own").hidden = true;
      document.body.classList.remove("own-mode");
      const again = $("#own-again");
      if (item.id) { again.href = `read.html?own=${encodeURIComponent(item.id)}&edit`; again.hidden = false; }
      window.GreekReader.start(data, { toast: note, notice: warning });
      window.scrollTo(0, 0);
      return data;
    };
    if (!editing) { read(saved); metrika.event("Читалка", "открыли свой текст"); return; }

    $("#own-file").addEventListener("change", event => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        area.value = String(reader.result);
        if (!name.value.trim()) name.value = file.name.replace(/\.[^.]+$/, "");
        area.focus();
      };
      reader.readAsText(file, "utf-8");
      event.target.value = "";
    });
    go.addEventListener("click", () => {
      const text = area.value;
      if (!OwnText.hasGreek(text)) {
        status.textContent = O.pasteGreek;
        area.focus();
        return;
      }
      const draft = { id: saved ? saved.id : null, title: name.value, text };
      const data = OwnText.build(text, window.GREEK_DICT, name.value.trim() || undefined, O.untitled);
      const stats = ownStats(data);
      let item = null;
      let note = "", warning = "";
      try {
        item = store.put({ ...draft, stats });
        history.replaceState(null, "", `read.html?own=${encodeURIComponent(item.id)}`);
        note = window.LibrarySync && window.LibrarySync.signedIn() ? O.savedAccount : O.savedHere;
      } catch (error) {
        warning = error && error.limit ? O.notSaved(O.errorText(error)) : O.storageFail;
      }
      read(item || { title: data.title, text }, note, warning);
      metrika.event("Читалка", "разобрали свой текст", saved ? "правка" : "новый");
    });
  }

  if ($("#shelf")) { renderShelf(); setupOwnShelf(); }
  if ($("#book")) {
    const params = new URLSearchParams(location.search);
    if (params.has("book")) openBook(params.get("book"));
    else if (params.has("own")) openOwn(params);
    else location.replace("index.html");
  }
})();
