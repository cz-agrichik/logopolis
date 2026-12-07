'use strict';
// ============================================================
//  Первый экран нового игрока (в чём игра + обучение + второй путь — «Только учёба») и обучение «Первые шаги»: карточка задания
//  над картой и стрелка «жми сюда». В «Только учёбе» (Game.studyView) — тур по дэшборду учёбы: своя карточка в углу экрана,
//  та же стрелка (STUDY_TOUR_STEPS, тексты — Cat.studyTour; цели — места дэшборда с data-tour-at, ui/desktop/dash.js).
//  Библиотеку тур показывает в самой книге: шаг «Библиотека — в деле» открывает рассказ с туром по читалке (library/tour.js),
//  а когда тот пройден или пропущен (ReaderStore().tour.over()), шаг засчитывается сам.
//  Шаги, проверка и награда — в ядре (core/city/tutorial.js), тексты шагов — Cat.tutorial (content/ru/lexicon.js).
//  Стрелка и рамка висят поверх страницы (position: fixed) и не ловят клики; их место пересчитывается
//  каждые 250 мс (main.js), после перерисовки панели и карты, при прокрутке и смене размера окна.
// ============================================================

const Tutorial = {
  folded: false,    // карточка свёрнута до заголовка
  finishPending: false,
  tileFor: null, tileXY: null,   // клетка под стрелкой: держим её, пока годится, — стрелка не прыгает по карте
  lastKey: null, lastCard: null,

  init() {
    const mk = (id, cls, parent) => { const d = document.createElement('div'); d.id = id; d.className = cls + ' hidden'; parent.appendChild(d); return d; };
    this.card = mk('tutCard', 'tut-card', $('#mapWrap'));
    this.tourCard = mk('tourCard', 'tut-card tour-card', document.body);   // тур по учёбе — поверх дэшборда, в углу экрана
    this.tourCard.addEventListener('click', e => this.onTourCard(e));
    this.ring = mk('tutRing', 'tut-ring', document.body);
    this.arrow = mk('tutArrow', 'tut-arrow', document.body);
    this.arrow.innerHTML = `<span class="tut-say"></span><svg viewBox="0 0 48 60" aria-hidden="true"><path d="M17 2h14v30h13L24 58 4 32h13z"/></svg>`;
    this.card.addEventListener('click', e => this.onCard(e));
    const upd = () => this.place();
    window.addEventListener('resize', upd);
    $('#mapScroll').addEventListener('scroll', upd, { passive: true });
    $('#panel').addEventListener('scroll', upd, { passive: true });
    this.update();
  },

  rounds() { return (Learn.state && Learn.state.stats.rounds) || 0; },
  /** Открыто что-то поверх игры: окно, раунд, Кипропедия, «Обучение». */
  overlay() {
    return !$('#modal').classList.contains('hidden') || !$('#study').classList.contains('hidden')
      || !$('#pedia').classList.contains('hidden') || School.isOpen();
  },

  // ---------- первый экран, старт, пропуск, финал ----------
  /** Первый экран совсем нового игрока: в чём игра — и предложение обучения. Дальше — «Что будем учить?», потом игра.
   *  (Новая игра поверх прежней — другой экран: рассказ об эпохе, UI.showEpoch(true).) Закрыть мимо кнопок нельзя. */
  showWelcome() {
    const T = Cat.tutorial;
    const words = Math.floor(new Set(WORD_DECKS.flatMap(d => d.cards.map(c => c[0]))).size / 100) * 100;
    const ic = {
      city: Art.svg(Looks.icons('house', 1)[0]), logos: '<b class="wc-l">λ</b>', words: '<span class="wc-e">📜</span>',
      books: '<span class="wc-e">📖</span>', history: Art.svg('shrine1'),
    };
    UI.showModal(`<div class="welcome"><div class="meander"></div>
      <div class="tut-hello">Καλημέρα!</div><h2>Λόγος · Кипр сквозь эпохи</h2><div class="wc-tag">${esc(T.tagline)}</div>
      <p class="wc-lead">${esc(T.lead)}</p>
      <p class="story">${esc(T.story)}</p>
      <ul class="wc-points">${T.points.map(([k, b, t]) => `<li><span class="wc-ic">${ic[k]}</span><span><b>${esc(b.replace('{words}', words))}</b> — ${esc(t)}</span></li>`).join('')}</ul>
      <div class="wc-offer"><b>🎓 ${esc(T.name)}.</b> ${esc(T.offer.replace('{r}', BALANCE.tutorialReward))}</div>
      <div class="wc-study"><div class="wc-study-t"><b>📚 ${esc(T.studyPath.title)}</b><span>${esc(T.studyPath.text)}</span>
        <small>⚠️ ${esc(T.studyPath.caveat)}</small></div>
        <button class="btn small ghost" data-action="welcome-study">${esc(T.studyPath.button)}</button></div>
      <div class="em-actions"><button class="btn ghost" data-action="welcome-skip">Пропустить обучение</button>
      <button class="btn gold" data-action="welcome-tut">Начать с обучением →</button></div></div>`, { noX: true, sticky: true });
    this.update();   // карточка «Показать первые шаги?» под окном не нужна
  },
  /** Ответ на первом экране: с обучением, без — или путь «Только учёба» ('study': обучение игре — потом, тур по учёбе — сейчас).
   *  Дальше — вход и выбор колод (если их ещё не было). */
  welcome(go) {
    Metrika.event('Первый экран', 'выбрали', go === 'study' ? 'только учёбу' : go ? 'игру с обучением' : 'игру без обучения');
    if (go === 'study') { Game.studyPath(this.rounds()); this.tourFolded = false; Dash.apply(); }
    else if (go) { Game.tutorialStart(this.rounds()); this.folded = false; } else Game.tutorialSkip();
    AccountUI.startNext();   // дальше — вход (если ещё не решали), «Что будем учить?», игра
    UI.lastPanel = null; UI.renderPanel();
    this.update();
  },
  /** Впервые в игре после пути «Только учёба»: город уже живёт, λ накоплены — обучение «Первые шаги», которое тогда отложили. */
  showGameIntro() {
    const T = Cat.tutorial, G = T.gameIntro;
    UI.showModal(`<div class="tut-modal"><div class="tut-hello">Καλώς ήρθατε!</div><h2>${esc(G.title)}</h2>
      <p>${esc(G.text.replace('{logos}', Math.floor(Game.state.logos)))}</p>
      <div class="wc-offer"><b>🎓 ${esc(T.name)}.</b> ${esc(T.offer.replace('{r}', BALANCE.tutorialReward))}</div>
      <div class="em-actions"><button class="btn ghost" data-action="intro-skip">Пропустить обучение</button>
      <button class="btn gold" data-action="intro-tut">Начать с обучением →</button></div></div>`, { small: true, noX: true, sticky: true });
  },
  start() {
    Metrika.event('Обучение «Первые шаги»', 'начали не с первого экрана');   // заново из «Эпохи» или из окна «Добро пожаловать в город»
    Game.tutorialStart(this.rounds());
    this.folded = false;
    if (!$('#modal').classList.contains('hidden')) UI.closeModal();
    this.tick();
  },
  /** Пропустить. confirm — спросить (из карточки, когда обучение уже идёт). */
  skip(confirm = false) {
    if (confirm) return UI.confirmModal('Обучение закончится, а λ за оставшиеся шаги вы не получите. Вернуть его можно во вкладке «Эпоха».',
      'Пропустить', () => { this.skip(); UI.toast('🎓 Обучение пропущено. Всё об игре — в Кипропедии «?».'); });
    const cur = Game.tutorialCurrent();
    Metrika.event('Обучение «Первые шаги»', 'пропустили на шаге', cur ? this.stepLabel(TUTORIAL_STEPS, Cat.tutorial, cur.id) : 'до начала');
    Game.tutorialSkip();
    if (!$('#modal').classList.contains('hidden')) UI.closeModal();
    UI.lastPanel = null; UI.renderPanel();   // во вкладке «Эпоха» появится «Пройти обучение»
    this.update();
  },
  ack(id) {
    const got = Game.tutorialAck(id, this.rounds());
    if (got.length) this.reward(got);
    this.update();
  },
  showFinish() {
    const sum = TUTORIAL_STEPS.reduce((a, S) => a + Game.tutorialReward(S), 0);
    UI.showModal(`<div class="tut-modal"><div class="tut-hello">Εύγε!</div><h2>${esc(Cat.tutorial.name)} пройдены</h2>
      <p>За обучение — <b>λ +${sum}</b>. Дальше — сами: улучшайте здания (клик по зданию покажет, что даст новый уровень),
      ловите беглых коз, копите Логос на знания и чудеса. Что нужно для бронзового века — во вкладке «Эпоха».</p>
      ${AccountUI.finishOfferHtml()}
      <div class="em-actions"><button class="btn ghost" data-pedia="a:basics">? Кипропедия</button>
      <button class="btn gold" data-action="close">Играть дальше →</button></div></div>`, { small: true });
  },
  /** После закрытия окна (UI.closeModal): финал, если его ещё не показали. */
  afterOverlay() {
    if (this.overlay()) return;
    if (this.finishPending && !Game.studyView()) { this.finishPending = false; this.showFinish(); return; }
    if (this.tourFinishPending && Game.studyView()) { this.tourFinishPending = false; this.showTourFinish(); return; }
    this.update();
  },

  // ---------- тур по учёбе («Только учёба») ----------
  tourFolded: false,
  onTourCard(e) {
    const b = e.target.closest('[data-tour]');
    if (!b) return;
    const a = b.dataset.tour;
    if (a === 'later') Metrika.event('Тур по учёбе', 'библиотека — «потом»');
    if (a === 'ack' || a === 'later') { const got = Game.tourAck(b.dataset.step, this.rounds()); if (got.length) this.tourReward(got); return this.update(); }
    if (a === 'fold') { this.tourFolded = !this.tourFolded; return this.update(); }
    if (a === 'skip') {
      const cur = Game.tourCurrent();
      Metrika.event('Тур по учёбе', 'пропустили на шаге', cur ? this.stepLabel(STUDY_TOUR_STEPS, Cat.studyTour, cur.id) : '—');
      Game.tourSkip(); this.update(); Dash.render(true);
      UI.toast('🎓 Тур пропущен. Показать снова — внизу экрана; всё об учёбе — в Кипропедии «?».');
    }
  },
  /** Тур ещё раз с начала (кнопка внизу дэшборда). */
  tourAgain() {
    Metrika.event('Тур по учёбе', 'начали заново');
    Game.tourStart(this.rounds(), true);
    readerStore().tour.set(null);   // и тур по читалке — заново
    this.tourFolded = false; this.lastKey = null;
    $('#dash').scrollTop = 0;
    Dash.render(true); this.update();
  },
  tourReward(got) {
    for (const id of got) Metrika.event('Тур по учёбе', 'шаги', this.stepLabel(STUDY_TOUR_STEPS, Cat.studyTour, id));
    if (Game.state.tour && Game.state.tour.finished) { Metrika.event('Тур по учёбе', 'пройден до конца'); Metrika.goal('onboarding'); }
    for (const id of got) if (id === 'round') UI.toast(`🎓 ${esc(Cat.studyTour.steps.round.title)} — пройден!`);
    if (Game.state.tour && Game.state.tour.finished) { if (this.overlay()) this.tourFinishPending = true; else this.showTourFinish(); }
  },
  showTourFinish() {
    const T = Cat.studyTour;
    UI.showModal(`<div class="tut-modal"><div class="tut-hello">Εύγε!</div><h2>${esc(T.name)} — готово</h2>
      <p>${esc(T.finish)}</p>
      <div class="em-actions"><button class="btn ghost" data-pedia="a:library">? Библиотека</button>
      <button class="btn gold" data-action="close">Учиться дальше →</button></div></div>`, { small: true });
    Dash.render(true);
  },
  /** Карточка тура: шаг, точки, «Понятно». */
  tourHtml() {
    const S = Game.tourCurrent();
    if (!S || this.overlay()) return '';   // поверх окна, раунда или «Обучения» карточка тура не нужна
    const T = Cat.studyTour, L = T.steps[S.id], t = Game.state.tour, folded = this.tourFolded;
    const dots = STUDY_TOUR_STEPS.map(x => `<i class="${t.done.includes(x.id) ? 'ok' : x === S ? 'now' : ''}" title="${esc(T.steps[x.id].title)}"></i>`).join('');
    return `<div class="tut-head"><b>🎓 ${esc(T.name)}</b><span class="tut-dots">${dots}</span>
        <button class="tut-btn" data-tour="fold" title="${folded ? 'Развернуть' : 'Свернуть'}">${folded ? '▸' : '▾'}</button>
        <button class="tut-btn" data-tour="skip" title="Пропустить тур">✕</button></div>
      <div class="tut-body">
        <div class="tut-title"><span class="tut-ic">${L.icon}</span><span>${esc(L.title)}</span>${folded && S.info
          ? `<button class="btn small gold tut-ack-inline" data-tour="ack" data-step="${S.id}">Понятно →</button>`
          : folded && S.mark ? `<a class="btn small gold tut-ack-inline" href="library/read.html?book=${encodeURIComponent(Dash.tourBook())}&amp;tour">${esc(L.go)}</a>` : ''}</div>
        ${folded ? '' : `<div class="tut-text">${esc(L.text)}</div>
        ${S.info ? `<div class="tut-acts"><button class="btn small gold" data-tour="ack" data-step="${S.id}">Понятно →</button></div>`
          : S.mark ? `<div class="tut-acts"><a class="btn small gold" href="library/read.html?book=${encodeURIComponent(Dash.tourBook())}&amp;tour">${esc(L.go)}</a>
            <button class="link" data-tour="later" data-step="${S.id}">${esc(L.later)}</button></div>`
          : `<div class="tut-extra">Жмите «📜 Учиться» — ${S.round} ${plural(S.round, 'карточка', 'карточки', 'карточек')}.</div>`}`}
      </div>`;
  },
  /** Куда показывает стрелка тура: место дэшборда (data-tour-at) или кнопка в шапке. */
  tourTarget(S) {
    // целая карточка дэшборда — только рамка (стрелка над ней закрыла бы соседнюю); кнопка или место поменьше — и стрелка
    const at = (sel, say, ring = false) => { const el = $(`#dash [data-tour-at="${sel}"]`); return el ? { el, say, ring, key: 'tour:' + S.id } : null; };
    switch (S.id) {
      case 'dash': return at('dash', 'Ваш кабинет', true);
      case 'round': return { el: $('#dashGo') || $('#studyBtn'), say: 'Жми — 4 карточки', key: 'tour:round' };
      case 'progress': return at('progress', 'Прогресс', true);
      case 'pace': return at('pace', 'Темп', true);
      case 'library': return at('library', 'Книги', true);
      case 'export': return at('export', 'Импорт и экспорт');
      case 'game': return { el: $('#accountBtn'), say: 'Режим — здесь', key: 'tour:game' };
    }
    return null;
  },

  /** Шаг для Метрики: «03 Постройте поле» — с номером, чтобы шаги в отчёте шли по порядку (воронка). */
  stepLabel(steps, texts, id) {
    const i = steps.findIndex(S => S.id === id), L = texts.steps[id];
    return `${String(i + 1).padStart(2, '0')} ${L ? L.title : id}`;
  },

  /** Каждые 250 мс: проверить шаги, наградить, обновить карточку и стрелку. */
  tick() {
    if (!Game.state || !this.card) return;
    if (Game.studyView()) {   // «Только учёба»: идёт только тур по учёбе (обучение игре ждёт, пока вернутся в город)
      const cur = Game.tourCurrent();
      const marked = cur && cur.mark && readerStore().tour.over() ? Game.tourAck(cur.id, this.rounds()) : [];   // тур по читалке пройден — дальше
      const got = marked.concat(Game.tourCheck(this.rounds()));
      if (got.length) this.tourReward(got);
      if (!this.overlay() && this.tourFinishPending) { this.tourFinishPending = false; this.showTourFinish(); }
      return this.update();
    }
    if (!this.overlay() && this.finishPending) { this.finishPending = false; this.showFinish(); }
    const got = Game.tutorialCheck(this.rounds());
    if (got.length) this.reward(got);
    this.update();
  },
  reward(got) {
    let sum = 0;
    for (const g of got) Metrika.event('Обучение «Первые шаги»', 'шаги', this.stepLabel(TUTORIAL_STEPS, Cat.tutorial, g.id));
    if (Game.state.tutorial && Game.state.tutorial.finished) { Metrika.event('Обучение «Первые шаги»', 'пройдено до конца'); Metrika.goal('onboarding'); }
    for (const g of got) {
      if (!g.logos) continue;
      sum += g.logos;
      UI.toast(`🎓 ${esc(Cat.tutorial.steps[g.id].done)} · <b>λ +${g.logos}</b>`);
    }
    if (sum) UI.floatText($('#logosMedal'), `λ +${sum}`, 'gold');
    UI.renderTop(); UI.renderPanel();
    if (Game.state.tutorial && Game.state.tutorial.finished) { if (this.overlay()) this.finishPending = true; else this.showFinish(); }
  },

  // ---------- карточка задания ----------
  onCard(e) {
    const b = e.target.closest('[data-tut]');
    if (!b) return;
    const a = b.dataset.tut;
    if (a === 'go') return this.start();
    if (a === 'skip') return this.skip(Game.tutorialOn());
    if (a === 'ack') return this.ack(b.dataset.step);
    if (a === 'fold') { this.folded = !this.folded; this.update(); }
  },
  /** Разметка карточки (без живой строки — её обновляет update, чтобы кнопки не пересоздавались каждую секунду). */
  cardHtml() {
    const t = Game.state.tutorial, T = Cat.tutorial;
    if (t && t.offer && !t.on) {
      if (!$('#modal').classList.contains('hidden')) return '';   // строчка «Показать?» — если на первом экране не ответили (окно закрыли кодом)
      return `<div class="tut-head"><b>🎓 ${esc(T.name)}</b></div><div class="tut-body">
        <div class="tut-text">Показать, с чего начать? За каждый шаг — λ ${BALANCE.tutorialReward}.</div>
        <div class="tut-acts"><button class="btn small gold" data-tut="go">Показать</button><button class="link" data-tut="skip">не нужно</button></div></div>`;
    }
    const S = Game.tutorialCurrent();
    if (!S) return '';
    const L = T.steps[S.id], prize = Game.tutorialReward(S);
    // телефон: пока выбирают клетку, карточка — одной строкой; панель открыта на пояснении (чудо, «Эпоха») — тоже одной строкой,
    // с «Понятно» в ней: иначе кнопку закрыла бы панель (текст игрок прочитал, пока панель была закрыта)
    const sheet = UI.compact() && S.info && UI.drawerOpen();
    const folded = this.folded || (UI.compact() && !!UI.placing) || sheet;
    const dots = TUTORIAL_STEPS.map(x => `<i class="${t.done.includes(x.id) ? 'ok' : x === S ? 'now' : ''}" title="${esc(T.steps[x.id].title)}"></i>`).join('');
    return `<div class="tut-head"><b>🎓 ${esc(T.name)}</b><span class="tut-dots">${dots}</span>
        <button class="tut-btn" data-tut="fold" title="${this.folded ? 'Развернуть' : 'Свернуть'}">${this.folded ? '▸' : '▾'}</button>
        <button class="tut-btn" data-tut="skip" title="Пропустить обучение">✕</button></div>
      <div class="tut-body">
        <div class="tut-title"><span class="tut-ic">${L.icon}</span><span>${esc(L.title)}</span>${prize ? `<span class="tut-prize">λ +${prize}</span>` : ''}${sheet && !this.folded
          ? `<button class="btn small gold tut-ack-inline" data-tut="ack" data-step="${S.id}">Понятно →</button>` : ''}</div>
        ${folded ? '' : `<div class="tut-text">${esc(L.text)}</div><div class="tut-extra"></div>
        ${S.info ? `<div class="tut-acts"><button class="btn small gold" data-tut="ack" data-step="${S.id}">Понятно →</button></div>` : ''}`}
      </div>`;
  },
  /** Живая строка под заданием: счётчик, чего не хватает, сколько рук. */
  extra(S) {
    const s = Game.state;
    if (S.each) {   // по ресурсу на каждый вид клеток: 🪵 ✓ · 🪨 ○ · 🌾 ○
      const got = Game.tutorialGathered(S);
      return 'Собрано: ' + S.each.map(k => `${Cat.res[k].icon} ${got.includes(k) ? '<b>✓</b>' : '○'}`).join(' · ');
    }
    if (S.id === 'flow') {
      const r = Game.rates[S.res] || 0;
      return `${Cat.res[S.res].icon} ${Math.floor(s.res[S.res])} — ${r > 0.05 ? `и прибавляется по ${fmtRate(r).slice(1)} в секунду` : 'скоро начнёт прибывать'}.`;
    }
    if (S.build) {
      if (UI.placing === S.build) return 'Теперь — клик по клетке со стрелкой.';
      const st = Game.buildStatus(S.build);
      // хижина: сколько рук не хватает (жители прибывают, пока есть места)
      const hands = S.build !== 'house' || Game.need <= s.pop ? ''
        : s.pop >= Game.cap ? `Все ${Game.cap} мест заняты, а работы — на ${Game.need}. ` : `Работы — на ${Game.need}, жителей — ${s.pop} из ${Game.cap} мест. `;
      return hands + (st.ok ? '' : this.lackText(st.reason));
    }
    if (S.rite) {
      const st = Game.ritualStatus(Cat.rite[S.rite]);
      return st.ok ? `Цена — λ ${st.logos}.` : st.cd ? esc(Msg.reason(st.reason)) + '.' : this.lackText(st.reason);
    }
    if (S.id === 'tech') {
      const p = this.techPick();
      return p ? `Например, «${esc(p.T.name)}». ${p.st.ok ? '' : this.lackText(p.st.reason)}` : '';
    }
    if (S.id === 'wonder') {   // чудо этой эпохи и его цена в λ
      const sp = this.wonderPick();
      if (!sp) return '';
      const st = Game.buildStatus(sp);
      return `Чудо этой эпохи — «${esc(Cat.bld[sp].name)}»${st.done ? ' — уже стоит в городе!' : st.logos ? `: λ ${st.logos}.` : '.'}`;
    }
    if (S.id === 'epoch') {   // сколько условий перехода уже выполнено
      const reqs = Game.epochReqs();
      return reqs ? `Выполнено условий: ${reqs.filter(r => r.ok).length} из ${reqs.length}.` : '';
    }
    return '';
  },
  /** Главное чудо текущей эпохи (нужно для перехода): первое, которого ещё нет; все есть — первое из нужных; нет перехода — null. */
  wonderPick() {
    const a = EPOCHS[Game.state.epoch].advance, list = (a && a.specials) || [];
    return list.find(t => !Game.owned(t)) || list[0] || null;
  },
  lackText(r) {
    if (!r) return '';
    const txt = esc(Msg.reason(r));
    if (r.code !== 'lack') return txt + '.';
    if (r.logos) return `${txt} — λ дают карточки: «📜 Учиться».`;
    return `${txt} — соберите руками или подождите.`;
  },

  update() {
    if (!this.card) return;
    const study = Game.studyView();
    const html = study ? '' : this.cardHtml();   // в «Только учёбе» карточки обучения игре нет — там свой тур
    if (html !== this.lastCard) { this.lastCard = html; this.card.innerHTML = html; this.card.classList.toggle('hidden', !html); }
    const ex = this.card.querySelector('.tut-extra'), S = Game.tutorialCurrent();
    if (ex && S && !study) { const h = this.extra(S); if (ex.innerHTML !== h) ex.innerHTML = h; ex.classList.toggle('hidden', !h); }
    const th = study ? this.tourHtml() : '';
    if (th !== this.lastTour) { this.lastTour = th; this.tourCard.innerHTML = th; this.tourCard.classList.toggle('hidden', !th); }
    this.place();
  },

  /** Длина раунда карточек, если его начинают из обучения (шаг «Добудьте Логос» — короткий раунд), иначе null. */
  roundSize() {
    const S = Game.state && (Game.studyView() ? Game.tourCurrent() : Game.tutorialCurrent());
    return (S && S.round) || null;
  },
  /** Ячейка ресурса в шапке. */
  resCell(k) { return $('#resources').children[RES_KEYS.filter(x => Game.resVisible(x)).indexOf(k)]; },

  // ---------- куда показывать ----------
  /** Знание для шага «Первое знание»: доступное за λ, иначе — через силу, иначе — первое открытое (покажем, чего не хватает). */
  techPick() {
    const open = Cat.techs.filter(T => T.epoch === Game.state.epoch && !Game.hasTech(T.id)).filter(T => { const st = Game.techStatus(T); return !st.locked && !st.hidden; });
    for (const mode of ['logos', 'labor']) for (const T of open) { const st = Game.techStatus(T, mode); if (st.ok) return { T, mode, st }; }
    return open.length ? { T: open[0], mode: 'logos', st: Game.techStatus(open[0]) } : null;
  },
  /** Клетка карты для стрелки: ближайшая к первой хижине из подходящих (pred), сначала — из видимых. key — для чего ищем. */
  tileEl(key, pred) {
    const s = Game.state, home = s.buildings.find(b => b.type === 'house') || { x: 10, y: 5 };
    const free = t => t && t.t !== 'sea' && !Game.buildingAt(t.x, t.y) && !(Game.goat && Game.goat.x === t.x && Game.goat.y === t.y) && pred(t);
    const el = t => $(`#map .tile[data-x="${t.x}"][data-y="${t.y}"]`);
    const box = $('#mapScroll').getBoundingClientRect();
    const card = this.card.classList.contains('hidden') ? null : this.card.getBoundingClientRect();   // клетки под карточкой задания не годятся
    const seen = t => {
      const e = el(t), r = e && e.getBoundingClientRect();
      if (!r || r.left < box.left - 2 || r.right > box.right + 2 || r.top < box.top - 2 || r.bottom > box.bottom + 2) return false;
      return !card || r.right <= card.left || r.left >= card.right || r.bottom <= card.top || r.top >= card.bottom;
    };
    const was = this.tileFor === key && this.tileXY && Game.tile(this.tileXY.x, this.tileXY.y);
    if (was && free(was) && seen(was)) return el(was);
    const list = Game.map.filter(free).sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y));
    const t = list.find(seen) || list[0];
    this.tileFor = key; this.tileXY = t ? { x: t.x, y: t.y } : null;
    return t ? el(t) : null;
  },
  /** Не хватает: λ — к «Учиться»; немного ресурса — на клетку, где его собирают; много — на число в шапке (оно копится). */
  lackTarget(r) {
    if (!r || r.code !== 'lack') return null;
    if (r.logos) return { el: $('#studyBtn'), say: `Нужно λ ${r.logos}`, key: 'lack:logos' };
    const [k, d] = r.items[0], ter = Object.keys(TERRAIN).find(x => TERRAIN[x].gather === k);
    if (ter && d <= 25) return { el: this.tileEl('gather:' + ter, t => t.t === ter), say: `Собери ${Cat.res[k].icon} ${d}`, key: 'lack:' + k };
    return { el: this.resCell(k), say: `${Cat.res[k].icon} копится…`, key: 'wait:' + k };
  },
  /** Куда показывает стрелка: { el, say, key } или null. */
  target(S) {
    const phone = UI.compact();
    const inTab = (tab, sel, say) => {
      if (UI.tab === tab && !(phone && !UI.drawerOpen())) return { el: $('#panel ' + sel), say, key: 'panel:' + sel };
      const el = $(phone ? `#rail button[data-tab="${tab}"]` : `.tabs button[data-tab="${tab}"]`);
      return { el, say: `Жми «${(el.querySelector('span') || el).textContent.trim()}»`, key: 'tab:' + tab };
    };
    if (S.each) {   // следующий несобранный ресурс — на клетку, где он добывается
      const got = Game.tutorialGathered(S), k = S.each.find(x => !got.includes(x)) || S.each[0];
      const ter = Object.keys(TERRAIN).find(x => TERRAIN[x].gather === k);
      return { el: this.tileEl('gather:' + ter, t => t.t === ter), say: `${Cat.terrain[ter].name} — жми сюда`, key: 'gather:' + ter };
    }
    if (S.id === 'flow') { const r = Game.rates[S.res] || 0; return { el: this.resCell(S.res), say: r > 0.05 ? `${fmtRate(r)} в секунду — само!` : 'Смотри сюда', key: 'flow' }; }
    if (S.id === 'pedia') return { el: $('#pediaBtn'), say: 'Жми «?»', key: 'pedia' };
    if (S.id === 'wonder') {   // главное чудо эпохи — карточка во вкладке «Строить»
      const sp = this.wonderPick();
      return sp ? inTab('build', `[data-sp="${sp}"]`, 'Чудо эпохи') : null;
    }
    if (S.id === 'epoch') return inTab('epoch', Game.epochReqs() ? '.reqs' : '.epoch-card', 'Цель эпохи');
    if (S.id === 'newgame') return inTab('epoch', '[data-school="reset"]', 'Новая игра');
    if (S.id === 'school') return { el: $('#schoolBtn'), say: 'Учёба — здесь', key: 'school' };
    if (S.id === 'library') return { el: $('#libBtn'), say: 'Библиотека — на потом', key: 'library' };
    if (S.info) return { el: $('#resources'), say: 'Ваши запасы', key: 'res' };
    if (S.build) {
      if (UI.placing === S.build) return { el: this.tileEl('place:' + S.build, t => Game.canPlaceOn(S.build, t)), say: 'Ставь сюда', key: 'place' };
      const st = Game.buildStatus(S.build);
      return st.ok ? inTab('build', `[data-build="${S.build}"]`, 'Жми «Строить»') : this.lackTarget(st.reason);
    }
    if (S.id === 'study') return { el: $('#studyBtn'), say: 'Жми сюда', key: 'study' };
    if (S.rite) {
      const st = Game.ritualStatus(Cat.rite[S.rite]);
      return st.ok ? inTab('rites', `[data-rite="${S.rite}"]`, 'Жми «Собрать»') : st.cd ? null : this.lackTarget(st.reason);
    }
    if (S.id === 'tech') {
      const p = this.techPick();
      if (!p) return null;
      return p.st.ok ? inTab('tech', `[data-tech="${p.T.id}"][data-mode="${p.mode}"]`, p.mode === 'logos' ? 'Жми «Изучить»' : 'Жми «Осилить»') : this.lackTarget(p.st.reason);
    }
    return null;
  },

  /** Поставить рамку и стрелку к цели текущего шага (или спрятать). */
  place() {
    if (!this.arrow) return;
    const study = Game.studyView();
    const S = this.overlay() ? null : study ? Game.tourCurrent() : Game.tutorialOn() ? Game.tutorialCurrent() : null;
    const tg = S && (study ? this.tourTarget(S) : this.target(S));
    let el = tg && tg.el, r = el && el.getBoundingClientRect();
    // телефон: кнопки «Строить» спрятаны — кнопка там вся карточка здания
    if (r && !r.width && el.closest('.item')) { el = el.closest('.item'); r = el.getBoundingClientRect(); }
    if (!r || !r.width) { this.ring.classList.add('hidden'); this.arrow.classList.add('hidden'); this.lastKey = null; return; }
    // цель в панели прокручена из виду — один раз, когда цель сменилась, докручиваем панель
    if (tg.key !== this.lastKey) {
      this.lastKey = tg.key;
      this.dashTries = 6;
      const box = el.closest('#panel');
      if (box) { const b = box.getBoundingClientRect(); if (r.top < b.top || r.bottom > b.bottom) { el.scrollIntoView({ block: 'nearest' }); r = el.getBoundingClientRect(); } }
    }
    // дэшборд: место тура не видно или его закрывает карточка тура — прокрутить так, чтобы оно встало над карточкой
    // (несколько попыток подряд, пока шаг тот же: дэшборд мог перерисоваться сразу после раунда); видно — больше не трогаем
    const dash = this.dashTries > 0 && el.closest('#dash');
    if (dash) {
      const b = dash.getBoundingClientRect(), c = this.tourCard.getBoundingClientRect(), low = c.height ? Math.min(b.bottom, c.top) : b.bottom;
      const room = low - b.top - 16;
      if (r.top < b.top + 4 || r.bottom > low - 4) {
        this.dashTries--;
        dash.scrollTop += r.height > room ? r.top - b.top - 8 : r.top - b.top - 8 - (room - r.height) / 2;
        r = el.getBoundingClientRect();
      } else this.dashTries = 0;
    }
    const pad = 4, W = innerWidth, H = innerHeight;
    Object.assign(this.ring.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + 2 * pad + 'px', height: r.height + 2 * pad + 'px' });
    this.ring.classList.toggle('tile-ring', el.classList.contains('tile'));
    this.ring.classList.remove('hidden');
    if (tg.ring) { this.arrow.classList.add('hidden'); return; }
    // стрелка: к панели справа (вкладки, кнопки, полоска вкладок на телефоне) — слева, остриём вправо, чтобы не закрывать
    // соседние кнопки; у верхнего края экрана — снизу, остриём вверх; иначе — сверху, остриём вниз
    // (на телефоне вкладки — внизу экрана: к ним стрелка сверху)
    const dir = el.closest('#side, #rail') && r.left > 120 && !UI.compact() ? 'left' : r.top < 110 && r.bottom + 100 < H ? 'up' : 'down';
    const say = this.arrow.firstChild;
    if (say.textContent !== tg.say) say.textContent = tg.say;
    this.arrow.classList.toggle('up', dir === 'up');
    this.arrow.classList.toggle('left', dir === 'left');
    this.arrow.classList.remove('hidden');
    let shift = 0;
    if (dir === 'left') {   // повёрнутая стрелка — 60×48 вокруг того же центра; остриё — в 6 px от цели
      const cy = r.top + r.height / 2;
      this.arrow.style.left = r.left - 6 - 30 - 24 + 'px';
      this.arrow.style.top = cy - 30 + 'px';
    } else {
      const cx = Math.max(26, Math.min(W - 26, r.left + r.width / 2));
      this.arrow.style.left = cx - 24 + 'px';
      this.arrow.style.top = (dir === 'up' ? r.bottom + 6 : r.top - 6 - 60) + 'px';
      const sw = say.offsetWidth;   // подпись не вылезает за край экрана
      shift = Math.min(0, W - 6 - (cx + sw / 2)) + Math.max(0, 6 - (cx - sw / 2));
    }
    say.style.setProperty('--shift', shift + 'px');
  },
};
