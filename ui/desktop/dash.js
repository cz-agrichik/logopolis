'use strict';
// ============================================================
//  📚 Дэшборд «Только учёбы»: вместо карты, ресурсов и вкладок — учёба на одном экране.
//  Город при этом работает как обычно (main.js крутит его, λ копятся) — его просто не видно. Вид — Game.state.view
//  (core/city/tutorial.js), переключатель — окно «Вход и прогресс» (ui/desktop/account.js).
//  Цифры — из ядра (Decks.totals, groupStats, memory, days, streak, hardest — core/learning/journal.js), книги — из каталога
//  библиотеки (library/catalog.js: подгружается, когда дэшборд впервые показан), карточки читалки — ReaderStore.
//  Места, на которые показывает тур по учёбе, помечены data-tour-at (ui/desktop/tutorial.js).
// ============================================================

const DASH_GREEK_DAYS = ['Κυριακή', 'Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο'];
/** Группы колод в прогрессе — по порядку; подписи короткие (полные — в «Обучении»). */
const DASH_GROUPS = [['start', 'Старт'], ['A1', 'A1'], ['A2', 'A2'], ['B1', 'B1'], ['reading', '📖 Из чтения'], ['own', 'Свои']];

const Dash = {
  since: 0,

  init() {
    const root = $('#dash');
    root.addEventListener('click', e => this.onClick(e));
    root.addEventListener('change', e => this.onChange(e));
    // столбики журнала: подсказка при наведении (на телефоне — по касанию)
    root.addEventListener('mouseover', e => { const b = e.target.closest('[data-tip]'); if (b) this.tip(b); });
    root.addEventListener('mouseout', e => { if (e.target.closest('[data-tip]')) this.tip(null); });
    root.addEventListener('scroll', () => { this.tip(null); if (typeof Tutorial !== 'undefined') Tutorial.place(); }, { passive: true });
    this.apply();
  },

  /** Показать дэшборд или город — по виду из сохранения. */
  apply() {
    const on = Game.studyView();
    document.body.classList.toggle('view-study', on);
    $('#dash').classList.toggle('hidden', !on);
    if (on) { UI.cancelPlacing(); UI.drawer(false); this.loadCatalog(); this.render(); }
    if (UI.measureTop) UI.measureTop();
    UI.lastStudyKey = null; UI.renderTop();
  },

  /** Каждые 250 мс из main.js: раз в 30 секунд обновить сроки («через 2 ч»), если игрок ничего не выбирает в списке. */
  tick(dt) {
    this.since += dt;
    if (this.since < 30) return;
    this.since = 0;
    const a = document.activeElement;
    if (!(a && a.closest && a.closest('#dash select'))) this.render(true);
  },

  /** Каталог книг библиотеки — один раз, по требованию (на странице игры его нет). */
  loadCatalog() {
    if (window.GREEK_LIBRARY || this.catLoading) return;
    this.catLoading = true;
    const el = document.createElement('script');
    el.src = 'library/catalog.js';
    el.onload = () => { if (Game.studyView()) this.render(true); };
    el.onerror = () => { this.catLoading = false; el.remove(); };
    document.head.appendChild(el);
  },

  render(keep) {
    if (!Game.studyView() || !Learn.state) return;
    const root = $('#dash'), top = root.scrollTop;
    root.innerHTML = `<div class="dash-grid">${this.hero()}${this.logos()}${this.progress()}${this.memory()}${this.activity()}${this.hard()}${this.library()}${this.pace()}</div>
      <div class="dash-foot dim small">${esc(Cat.views.note)} <button class="link" data-dash="game">${esc(Cat.views.game.icon)} Перейти в игру</button>
        ${Game.tourOn() ? '' : ` · <button class="link" data-dash="tour">🎓 ${esc(Cat.studyTour.name)}</button>`}</div>`;
    root.scrollTop = keep ? top : root.scrollTop;
    this.since = 0;
  },

  // ---------------- карточки ----------------
  cap(greek, ru) { return `<div class="d-cap"><span class="greek">${greek}</span><small>${ru}</small></div>`; },
  tile(v, label, title = '') { return `<div class="kpi" ${title ? `title="${esc(title)}"` : ''}><b>${v}</b><small>${label}</small></div>`; },
  pct(r, a) { return a ? Math.round(100 * r / a) + '%' : '—'; },

  /** Приветствие, дата по-гречески, «Учиться» с составом раунда, серия и сегодняшний день. */
  hero() {
    const s = Learn.state, p = Decks.roundPreview(s), st = Decks.streak(s), today = (s.learnLog || {})[dayKey()] || {};
    const now = new Date(), h = now.getHours(), name = Account.state && Account.state.name;
    const hello = h >= 5 && h < 13 ? 'Καλημέρα' : 'Καλησπέρα';
    const date = now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
    const next = Decks.nextDue(s), soon = Decks.dueWithin(s, DAY);
    const what = School.roundText(p, p.newNow);
    const when = p.due ? 'Слова ждут — самое время.' : next < Infinity ? `Следующее повторение — через ${fmtDur(next - Date.now())}.` : 'Повторять пока нечего — начните с новых слов.';
    const fire = st.days ? `<b>${st.days}</b><small>${plural(st.days, 'день', 'дня', 'дней')} подряд${st.today ? '' : ' — продолжите сегодня'}</small>` : '<b>0</b><small>дней подряд — начните серию</small>';
    return `<section class="d-card d-hero" data-tour-at="dash">
      <div class="d-hello"><span class="greek d-hi">${hello}${name ? ', ' + esc(name) : ''}!</span>
        <small><span class="greek">${DASH_GREEK_DAYS[now.getDay()]}</span> · ${esc(date)}</small></div>
      <div class="d-go">
        <button class="study-btn d-go-btn ${p.due || p.newNow ? '' : 'quiet'}" id="dashGo" data-dash="study">📜 Учиться</button>
        <div class="d-go-what"><b>${esc(what[0].toUpperCase() + what.slice(1))}</b><small>${when}${soon ? ` За сутки подойдёт срок ещё у ${soon} ${plural(soon, 'слова', 'слов', 'слов')}.` : ''}</small></div>
      </div>
      <div class="d-today">
        <div class="d-streak ${st.today ? 'on' : ''}" title="Дни подряд, когда вы отвечали на карточки"><span class="d-fire">🔥</span>${fire}</div>
        <div class="kpis small">${this.tile(today.a || 0, 'ответов сегодня')}${this.tile(this.pct(today.r || 0, today.a || 0), 'верно')}
          ${this.tile(today.n || 0, 'новых слов')}${this.tile(today.l || 0, 'выучено')}</div>
      </div>
    </section>`;
  },

  /** λ — «ради λ»: сколько накоплено и сегодня; город живёт сам — ссылка в игру. */
  logos() {
    const g = Game.state, today = (Learn.state.learnLog || {})[dayKey()] || {};
    const houses = g.buildings.length;
    return `<section class="d-card d-logos">
      ${this.cap('Λόγος', 'накоплено')}
      <div class="d-lnum"><span class="lm-sign">λ</span><b>${Math.floor(g.logos).toLocaleString('ru-RU')}</b></div>
      <p>Логос — за каждый верный ответ${today.x ? `, сегодня <b>+${today.x}</b>` : ''}. Здесь он копится просто так, для счёта.</p>
      <p class="dim small">А город тем временем живёт сам: 👥 ${g.pop} ${plural(g.pop, 'житель', 'жителя', 'жителей')}, ${houses} ${plural(houses, 'постройка', 'постройки', 'построек')}.
        Захочется потратить λ на знания и чудеса — <button class="link" data-dash="game">${esc(Cat.views.game.icon)} перейти в игру</button>.</p>
    </section>`;
  },

  /** Прогресс: что учим, полоса и плитки, по уровням (группы колод). */
  progress() {
    const s = Learn.state, t = Decks.totals(s), plan = Decks.planOf(s);
    const rows = DASH_GROUPS.map(([key, label]) => {
      const decks = s.decks.filter(d => Decks.groupOf(d) === key);
      if (!decks.length) return '';
      const g = Decks.groupStats(s, decks), on = decks.some(d => d.active);
      if (!g.words) return '';
      return `<div class="d-lv ${on ? '' : 'off'}" title="${esc(label)}: ${g.words} ${plural(g.words, 'слово', 'слова', 'слов')} — выучено ${g.learned}, учатся ${g.learning}, новых ${g.fresh}${on ? '' : ' · колоды выключены'}">
        <span class="d-lv-name">${esc(label)}</span>${School.bar({ learned: g.learned, learning: g.learning, fresh: g.fresh })}
        <span class="d-lv-n"><b>${g.learned}</b> / ${g.words}</span><span class="d-lv-pct">${Math.round(100 * g.learned / g.words)}%</span></div>`;
    }).join('');
    return `<section class="d-card d-progress" data-tour-at="progress">
      ${this.cap('Πρόοδος', 'прогресс')}
      <div class="d-plan">🎯 Учим: <b>${plan ? esc(Cat.plans[plan].name) : 'свой набор колод'}</b> <button class="link" data-dash="plan">Сменить</button></div>
      ${School.bar(t, true)}
      <div class="kpis">${this.tile(t.learned, 'выучено', 'Слово выучено: верно отвечено нужное число раз и хотя бы раз набрано')}
        ${this.tile(t.learning, 'учатся', 'Знакомые слова, которые ещё заучиваются')}${this.tile(t.fresh, 'новых', 'Слова включённых колод, которых вы ещё не видели')}
        ${this.tile(t.due, 'пора повторить', 'Слова, у которых подошёл срок повторения')}</div>
      <div class="d-levels">${rows}</div>
      <div class="dim small">Бледные строки — выключенные колоды: включить — «Колоды» внизу справа.</div>
    </section>`;
  },

  /** Память: сколько слов заучивается и на какой ступени повторения выученные (одна шкала, один оттенок — от светлого к тёмному). */
  memory() {
    const s = Learn.state, m = Decks.memory(s);
    const rows = [{ n: m.learning, label: 'заучиваются', cls: 'm-learn', tip: 'Слова, которые вы начали, но ещё не выучили' }]
      .concat(m.levels.map((n, i) => ({ n, label: `${i === m.levels.length - 1 ? 'от ' : ''}${fmtDur(m.intervals[i])}`, cls: 'm-' + Math.min(i, 3),
        tip: i === m.levels.length - 1 ? `Выучены прочно: повторяются раз в ${fmtDur(m.intervals[i])}` : `Выучены: следующее повторение примерно через ${fmtDur(m.intervals[i])}` })));
    const max = Math.max(1, ...rows.map(r => r.n)), all = m.learning + m.levels.reduce((a, b) => a + b, 0);
    return `<section class="d-card d-memory">
      ${this.cap('Μνήμη', 'память')}
      <p class="dim small">Каждое верное повторение отодвигает следующее — слово ступенька за ступенькой уходит в долгую память.</p>
      ${all ? `<div class="d-mem">${rows.map(r => `<div class="d-mrow" title="${esc(r.tip)}: ${r.n}"><span class="d-mlab">${esc(r.label)}</span>
          <span class="d-mbar"><i class="${r.cls}" style="width:${r.n ? Math.max(2, 100 * r.n / max) : 0}%"></i></span><b>${r.n}</b></div>`).join('')}</div>
        <div class="dim small">Выученные — по сроку следующего повторения.</div>`
      : '<p class="d-empty">Пока пусто: пройдите первый раунд — и здесь появятся ваши слова.</p>'}
    </section>`;
  },

  /** Журнал: 14 дней столбиками (ответов за день), итоги двух недель и всего. */
  activity() {
    const s = Learn.state, days = Decks.days(s, 14), max = Math.max(1, ...days.map(d => d.a));
    const sum = days.reduce((a, d) => ({ a: a.a + d.a, r: a.r + d.r, n: a.n + d.n, l: a.l + d.l, on: a.on + (d.a > 0 ? 1 : 0) }), { a: 0, r: 0, n: 0, l: 0, on: 0 });
    const wd = t => new Date(t).toLocaleDateString('ru-RU', { weekday: 'short' }).replace('.', '');
    const label = (d, i) => i === days.length - 1 ? 'сегодня' : i === days.length - 2 ? 'вчера' : new Date(d.t).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' });
    const bars = days.map((d, i) => {
      const tip = d.a ? `${label(d, i)}: ${d.a} ${plural(d.a, 'ответ', 'ответа', 'ответов')}, верно ${this.pct(d.r, d.a)}${d.n ? `, новых ${d.n}` : ''}${d.l ? `, выучено ${d.l}` : ''}${d.x ? ` · λ ${d.x}` : ''}` : `${label(d, i)}: без занятий`;
      const peak = d.a && d.a === max;
      return `<div class="d-col ${i === days.length - 1 ? 'now' : ''}" data-tip="${esc(tip)}">
        <span class="d-bar-v">${peak || (i === days.length - 1 && d.a) ? d.a : ''}</span>
        <span class="d-bar" style="height:${d.a ? Math.max(4, 100 * d.a / max) : 0}%"></span>${d.a ? '' : '<span class="d-bar-0"></span>'}
        <small>${esc(wd(d.t))}</small></div>`;
    }).join('');
    const allA = s.stats.right + s.stats.wrong;
    return `<section class="d-card d-activity">
      ${this.cap('Ημερολόγιο', 'дни занятий · ответов за день')}
      <div class="d-chart" role="img" aria-label="Ответов по дням за две недели: ${days.map(d => d.a).join(', ')}">${bars}<div class="d-tip hidden"></div></div>
      <div class="statline">За 2 недели: <b>${sum.a}</b> ${plural(sum.a, 'ответ', 'ответа', 'ответов')} · верно <b>${this.pct(sum.r, sum.a)}</b> · новых слов <b>${sum.n}</b> · выучено <b>${sum.l}</b> · дней с занятиями <b>${sum.on}</b> из 14</div>
      <div class="dim small">За всё время: ответов ${allA} · верно ${this.pct(s.stats.right, allA)} · раундов ${s.stats.rounds} · слов выучено сейчас ${Decks.learnedCount(s)}.</div>
    </section>`;
  },

  /** Трудные слова — где больше всего ошибок. */
  hard() {
    const list = Decks.hardest(Learn.state, 6);
    return `<section class="d-card d-hard">
      ${this.cap('Δύσκολες λέξεις', 'трудные слова')}
      ${list.length ? `<div class="d-hw-list">${list.map(({ card, p }) => `<div class="d-hw"><b class="greek">${esc(card.front)}</b><span>${esc(card.back)}</span>
          <small title="верно / ошибок"><span class="ok-n">✓${p.right || 0}</span> <span class="bad-n">✗${p.wrong}</span></small></div>`).join('')}</div>
        <button class="link" data-dash-school="words" data-filter="hard">Все трудные слова →</button>`
      : '<p class="d-empty">Ошибок пока нет. Слова, на которых вы спотыкаетесь, появятся здесь — их полезно повторить отдельно.</p>'}
    </section>`;
  },

  /** Библиотека: книги из каталога, свой текст, карточки читалки — и как выглядит чтение (картинка для тура). */
  library() {
    const cat = window.GREEK_LIBRARY, books = cat && cat.books ? cat.books.slice(0, 5) : [];   // остальные — «Все книги»
    const reader = readerStore(), cards = Object.values(reader.deck.cards());
    const learning = cards.filter(c => c.status !== 'learned').length, learned = cards.length - learning;
    const rd = Learn.state.decks.find(d => d.reading), inGame = rd ? rd.cards.length : 0;
    const book = b => `<a class="d-book" href="library/read.html?book=${encodeURIComponent(b.id)}">
        <span class="d-book-t greek" lang="el">${esc(b.title)}</span>
        <span class="d-book-m"><span class="d-lvl">${esc(b.level || '?')}</span>${b.chapters} ${plural(b.chapters, 'глава', 'главы', 'глав')} · ${(b.words || 0).toLocaleString('ru-RU')} слов</span>
        ${b.about ? `<span class="d-book-a">${esc(b.about)}</span>` : ''}</a>`;
    return `<section class="d-card d-lib">
      ${this.cap('Βιβλιοθήκη', 'библиотека')}
      <div class="d-lib-grid">
        <div class="d-books" data-tour-at="library">
          ${books.length ? books.map(book).join('') : '<p class="dim">Рассказы на греческом с переводом по нажатию — от A1.</p>'}
          <div class="d-lib-acts"><a class="btn small" href="library/index.html">📖 Все книги</a>
            <a class="btn small ghost" href="library/read.html?own" data-tour-at="own">📝 Свой текст</a></div>
          <div class="dim small">Карточки читалки: учу <b>${learning}</b> · выучил <b>${learned}</b> · мой уровень ${esc(readingLevel())}.
            ${inGame ? `В раундах — колода «📖 Слова из чтения»: ${inGame} ${plural(inGame, 'слово', 'слова', 'слов')}.` : 'Слова вашего уровня отсюда сами попадут в раунды.'}</div>
        </div>
        <div class="d-mock" aria-hidden="true" title="Так выглядит чтение в библиотеке">
          <div class="mk-page">
            <p class="greek" lang="el">Η Ζωή <span class="mk-w">ξύπνησε</span> νωρίς και κοίταξε τη <span class="mk-known">θάλασσα</span>. Ήταν <span class="mk-ph">μια χαρά</span> μέρα.</p>
            <div class="mk-pop" data-tour-at="cards">
              <div class="mk-h"><b class="greek">ξύπνησε</b> — проснулась</div>
              <small>аорист, 3 л. ед. ч. · <i>форма A2</i></small>
              <small>от <span class="greek">ξυπνάω</span> — просыпаться · <i>слово A1</i></small>
              <small class="mk-s">Перевод предложения: Зои проснулась рано и посмотрела на море.</small>
              <span class="mk-btn">Запомнить</span>
            </div>
          </div>
          <div class="mk-margin" data-tour-at="margin"><span class="greek">ξύπνησε</span> — проснулась<small>аорист от <span class="greek">ξυπνάω</span></small></div>
        </div>
      </div>
    </section>`;
  },

  /** Темп — те же настройки, что в «Обучении» → «Темп и награды»; ссылки в разделы «Обучения». */
  pace() {
    const set = Decks.settings(Learn.state);
    const opt = (name, cur, vals) => `<select data-setting="${name}">${vals.map(([v, l]) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    return `<section class="d-card d-pace" data-tour-at="pace">
      ${this.cap('Ρυθμός', 'темп')}
      <div class="settings d-set">
        <label><span>Заданий в раунде</span>${opt('roundSize', set.roundSize, [[6, '6'], [8, '8'], [12, '12'], [16, '16']])}</label>
        <label><span>Новых слов в заучивании</span>${opt('learnPool', set.learnPool, [[0, '0 — только повторение'], [3, '3'], [5, '5'], [8, '8'], [12, '12'], [16, '16']])}</label>
        <label><span>Верных ответов до «выучено»</span>${opt('learnSteps', set.learnSteps, [[2, '2 — быстро'], [3, '3 — обычно'], [4, '4'], [5, '5 — основательно']])}</label>
        <label><span>Повторять выученное</span>${opt('appetite', set.appetite, Object.entries(Cat.appetites).map(([k, a]) => [k, a.name]))}</label>
      </div>
      <div class="d-links">
        <button class="d-link" data-dash-school="decks">🗂️ Колоды</button>
        <button class="d-link" data-dash-school="words">🔤 Все слова</button>
        <button class="d-link" data-dash-school="io" data-tour-at="export">📦 Импорт и экспорт</button>
        <button class="d-link" data-dash-school="reset">♻️ Сброс</button>
        <button class="d-link" data-pedia="a:study">? Как устроена учёба</button>
      </div>
    </section>`;
  },

  // ---------------- действия ----------------
  onClick(e) {
    const a = e.target.closest('[data-dash], [data-dash-school], [data-pedia], [data-tip]');
    if (!a) return;
    if (a.dataset.tip != null && UI.touch) return this.tip(a);   // телефон: подсказка столбика — по касанию
    if (a.dataset.pedia) return Pedia.open(a.dataset.pedia);
    if (a.dataset.dashSchool) {
      if (a.dataset.filter) School.filter = { deck: 'all', st: a.dataset.filter, q: '' };
      return School.open(a.dataset.dashSchool);
    }
    const act = a.dataset.dash;
    if (act === 'study') return Game.state.planPending ? UI.showLearnPlan(true) : Study.start();
    if (act === 'plan') return UI.showLearnPlan();
    if (act === 'game') return AccountUI.setView('game');
    if (act === 'tour') return Tutorial.tourAgain();
  },
  onChange(e) {
    const t = e.target;
    if (!t.dataset.setting) return;
    Learn.state.settings[t.dataset.setting] = /^\d+$/.test(t.value) ? +t.value : t.value;
    Learn.save(); UI.renderTop(); this.render(true);
    UI.toast('⚙️ Темп учёбы сохранён');
  },
  /** Подсказка над столбиком журнала (null — спрятать). */
  tip(el) {
    const box = $('#dash .d-tip');
    if (!box) return;
    if (!el) { box.classList.add('hidden'); return; }
    const chart = el.closest('.d-chart'), r = el.getBoundingClientRect(), c = chart.getBoundingClientRect();
    box.textContent = el.dataset.tip;
    box.classList.remove('hidden');
    const w = box.offsetWidth, x = Math.max(0, Math.min(c.width - w, r.left - c.left + r.width / 2 - w / 2));
    box.style.left = x + 'px';
  },
};
