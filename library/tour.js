// Тур по читалке — в самой книге. Его открывает тур по учёбе в игре («Только учёба», ui/desktop/tutorial.js) ссылкой
// read.html?book=<id>&tour. Шаги идут по настоящей странице: нажать слово → карточка слова → «Запомнить» → заметки на полях →
// обороты → панель «Карточки» → мой уровень → экспорт → все книги и свой текст → назад к учёбе.
// Состояние — ReaderStore().tour (core/reading/store.js): тур можно прервать (уйти в игру, перезагрузить) и продолжить; пройден или
// пропущен — игра засчитывает свой шаг «Библиотека — в деле». Как устроена читалка, тур не знает: смотрит на страницу (классы
// читалки), раз в 250 мс ставит рамку и стрелку; слово для показа подсказывает читалка (GreekReader.tourWord).
// Тексты — LibText.tour (content/ru/library.js), оформление — reader.css («Тур по читалке»).
(() => {
  "use strict";

  const T = LibText.tour;
  const metrika = (typeof Metrika !== "undefined" && Metrika) || { goal() {}, event() {} };   // Яндекс Метрика (platform/metrika.js)
  /** Шаг для Метрики: «03 Запомните слово» — с номером, чтобы шаги шли по порядку (воронка). */
  const label = S => `${String(STEPS.indexOf(S) + 1).padStart(2, "0")} ${T.steps[S.id].title}`;
  const store = ReaderStore((() => { try { return window.localStorage || null; } catch (error) { return null; } })());
  const $ = selector => document.querySelector(selector);
  /** Шаги по порядку; action — засчитывается сам, когда сделано (остальные закрывает «Понятно»). */
  const STEPS = [
    { id: "word", action: () => popoverOpen() },
    { id: "popover" },
    { id: "remember", action: () => cardCount() > (state.n0 || 0) },
    { id: "margin" },
    { id: "phrase", skip: () => !$("#book .word--phrase") },   // в книге нет оборотов — шаг не нужен
    { id: "deck", action: () => deckOpen() },
    { id: "level" },
    { id: "export" },
    { id: "own" },
    { id: "back" },
  ];

  const isPhone = () => window.matchMedia("(max-width: 600px)").matches;
  const visible = el => Boolean(el) && !el.hidden && el.getClientRects().length > 0;
  const popoverOpen = () => visible($(".popover"));
  const deckOpen = () => visible($("#deck"));
  const cardCount = () => Object.keys(store.deck.cards()).length;

  let state = store.tour.get();
  let final = false;        // тур пройден, на экране — последняя карточка «Вот и всё»
  let word = null;          // слово, которое показываем
  let lastKey = null, scrolledFor = null;

  // ?tour — начать (или продолжить); без него — продолжить, если тур идёт
  const params = new URLSearchParams(location.search);
  if (params.has("tour")) {
    if (!(state && state.on)) state = { on: true, done: [], n0: null };
    store.tour.set(state);
    params.delete("tour");
    const q = params.toString();
    history.replaceState(null, "", location.pathname + (q ? "?" + q : "") + location.hash);
  }
  if (!(state && state.on)) return;

  // ---------- карточка, рамка, стрелка ----------
  const make = (cls, parent = document.body) => { const d = document.createElement("div"); d.className = cls; d.hidden = true; parent.appendChild(d); return d; };
  const card = make("rtour-card");
  const ring = make("rtour-ring");
  const arrow = make("rtour-arrow");
  arrow.innerHTML = `<span class="rtour-say"></span><svg viewBox="0 0 48 60" aria-hidden="true"><path d="M17 2h14v30h13L24 58 4 32h13z"/></svg>`;
  // клики по карточке не закрывают карточку слова и панель (читалка закрывает их по клику мимо)
  card.addEventListener("click", event => { event.stopPropagation(); onCard(event); });

  function save() { store.tour.set(state); }
  function current() {
    if (final) return STEPS[STEPS.length - 1];
    for (const S of STEPS) if (!state.done.includes(S.id) && !(S.skip && S.skip())) return S;
    return null;
  }
  function complete(S) {
    if (!state.done.includes(S.id)) { state.done.push(S.id); metrika.event("Тур по читалке", "шаги", label(S)); }
    const next = current();
    if (next && next.id === "back") {   // последний шаг — тур пройден: игра засчитает «Библиотеку», даже если уйти по ссылке в шапке
      final = true;
      state = { finished: true };
      metrika.event("Тур по читалке", "пройден до конца");
    }
    save();
    // карточка слова своё отслужила — убрать её (Esc читалки), чтобы не закрывала поля и текст; ссылка «Библиотека» — в шапке
    if (next && ["margin", "phrase", "deck"].includes(next.id) && popoverOpen()) document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    if (next && next.id === "own" && deckOpen()) { const x = $("#deck-close"); if (x) x.click(); }
  }
  function onCard(event) {
    const b = event.target.closest("[data-rt]");
    if (!b) return;
    const a = b.dataset.rt;
    if (a === "ok") { const S = current(); if (S) complete(S); }
    if (a === "skip") { const S = current(); metrika.event("Тур по читалке", "пропустили на шаге", S ? label(S) : "—"); state = { skipped: true }; save(); return hide(); }
    if (a === "stay") return hide();
    update();
  }
  function hide() {
    final = false;
    state = store.tour.get() || state;
    card.hidden = ring.hidden = arrow.hidden = true;
    clearInterval(timer);
  }

  function cardHtml(S) {
    const L = T.steps[S.id];
    const shown = STEPS.filter(x => !(x.skip && x.skip()));
    const dots = shown.map(x => `<i class="${final || state.done.includes(x.id) ? "ok" : x === S ? "now" : ""}"></i>`).join("");
    const acts = S.id === "back"
      ? `<a class="button rtour-go" href="../index.html">${L.go}</a><button type="button" class="link-button" data-rt="stay">${L.stay}</button>`
      : S.action ? "" : `<button type="button" class="button" data-rt="ok">${T.ok}</button>`;
    return `<div class="rtour-head"><b>🎓 ${T.name}</b><span class="rtour-dots">${dots}</span>
        ${final ? "" : `<button type="button" class="rtour-x" data-rt="skip" title="${T.skip}" aria-label="${T.skip}">✕</button>`}</div>
      <div class="rtour-title"><span>${L.icon}</span>${L.title}</div>
      <div class="rtour-text">${L.text}</div>${acts ? `<div class="rtour-acts">${acts}</div>` : ""}`;
  }

  /** Куда показывать: { el, say, ring: только рамка, scroll: докрутить страницу }. */
  function target(S) {
    const L = T.steps[S.id];
    if (!word || !word.isConnected) word = window.GreekReader && GreekReader.tourWord();
    switch (S.id) {
      case "word": return word && { el: word, say: L.say, scroll: true };
      case "popover": return popoverOpen() ? { el: $(".popover"), say: L.say, ring: true } : word && { el: word, say: T.steps.remember.again, scroll: true };
      case "remember": {
        const btn = popoverOpen() && $(".popover .popover__actions .button");
        return btn ? { el: btn, say: L.say } : word && { el: word, say: L.again, scroll: true };
      }
      case "margin": {
        const notes = [...document.querySelectorAll(isPhone() ? "#book .para-notes .margin-note" : "#margin .margin-note")].filter(visible);
        return notes.length ? { el: notes[0], say: L.say, scroll: true } : { el: $("#margin-toggle"), say: L.sayToggle };
      }
      case "phrase": return { el: $("#book .word--phrase"), say: L.say, scroll: true };
      case "deck": return { el: $("#deck-button"), say: L.say };
      case "level": return deckOpen() ? { el: $(".deck__level"), say: L.say, ring: true } : { el: $("#deck-button"), say: T.steps.deck.say };
      case "export": return deckOpen() ? { el: $(".deck__export"), say: L.say, ring: true } : { el: $("#deck-button"), say: T.steps.deck.say };
      case "own": return { el: $(".back-link"), say: L.say };
      case "back": return { el: $(".game-link"), say: L.say };
    }
    return null;
  }

  function update() {
    if (!(window.GreekReader && GreekReader.ready())) return;   // книга ещё грузится
    if (state.on && state.n0 == null) { state.n0 = cardCount(); save(); }   // сколько карточек было до тура
    let S = current();
    if (S && S.action && S.action()) { complete(S); S = current(); }
    if (!S) return hide();
    const html = cardHtml(S);
    if (html !== card.dataset.html) { card.dataset.html = html; card.innerHTML = html; }
    card.hidden = false;
    place(S);
  }

  function place(S) {
    const tg = target(S);
    const el = tg && tg.el;
    let r = el && el.getBoundingClientRect();
    if (!r || !r.width) { ring.hidden = arrow.hidden = true; lastKey = null; return; }
    // телефон: карточка — в той половине экрана, где нет цели (карточка слова там — шторка снизу)
    const H = innerHeight, W = innerWidth;
    if (isPhone()) card.classList.toggle("rtour-card--top", r.top + r.height / 2 > H / 2 || popoverOpen());
    // слово, заметка, оборот не видны (или их закрывает карточка) — докрутить страницу; один раз на шаг
    const key = S.id;
    if (key !== lastKey) { lastKey = key; scrolledFor = null; }
    if (tg.scroll && scrolledFor !== key) {
      const bar = $(".topbar"), c = card.getBoundingClientRect();
      let top = bar ? bar.getBoundingClientRect().bottom + 8 : 8, bottom = H - 8;
      if (c.height) { if (c.top > H / 2) bottom = Math.min(bottom, c.top - 8); else top = Math.max(top, c.bottom + 8); }
      if (r.top < top || r.bottom > bottom) { window.scrollBy(0, r.top + r.height / 2 - (top + bottom) / 2); r = el.getBoundingClientRect(); }
      scrolledFor = key;
    }
    const pad = 4;
    Object.assign(ring.style, { left: r.left - pad + "px", top: r.top - pad + "px", width: r.width + 2 * pad + "px", height: r.height + 2 * pad + "px" });
    ring.hidden = false;
    if (tg.ring) { arrow.hidden = true; return; }
    const say = arrow.firstChild;
    if (say.textContent !== tg.say) say.textContent = tg.say;
    const up = r.top < 120 && r.bottom + 100 < H;   // у верхнего края (шапка) — стрелка снизу, остриём вверх
    arrow.classList.toggle("rtour-arrow--up", up);
    const cx = Math.max(26, Math.min(W - 26, r.left + r.width / 2));
    arrow.style.left = cx - 24 + "px";
    arrow.style.top = (up ? r.bottom + 6 : r.top - 6 - 60) + "px";
    arrow.hidden = false;
    const sw = say.offsetWidth;   // подпись не вылезает за край экрана
    say.style.setProperty("--shift", Math.min(0, W - 6 - (cx + sw / 2)) + Math.max(0, 6 - (cx - sw / 2)) + "px");
  }

  const timer = setInterval(update, 250);
  window.addEventListener("scroll", () => { const S = current(); if (S && !card.hidden) place(S); }, { passive: true });
  window.addEventListener("resize", () => { const S = current(); if (S && !card.hidden) place(S); });
})();
