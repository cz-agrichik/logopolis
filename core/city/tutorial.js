'use strict';
// ============================================================
//  Обучение игре — первые шаги: какие шаги, когда шаг пройден, награда.
//  Тексты шагов — в content/ru/lexicon.js (Lex.tutorial), стрелки и карточка задания — в ui/desktop/tutorial.js.
//
//  Game.state.tutorial:
//    { offer: true }                           — новая игра: обучение предложат (старые сохранения — без поля, им не предлагаем)
//    { on: true, done: [...], g0, r0, ri0, t0 } — идёт; g0 — сколько чего собрано руками ({ food, wood, stone }),
//                                                 r0/ri0/t0 — сколько было раундов, обрядов и знаний на старте
//    { on: false, skipped | finished, done }   — пропущено или пройдено
//    { on: false, veteran: true, done: [] }    — новая игра поверх прежней: игру уже знают, обучение не предлагаем
//  Шаг можно пройти и раньше очереди (например, сначала знание, потом поле) — он засчитается, когда до него дойдёт проверка.
// ============================================================

/** Шаги по порядку. each — собрать руками каждый из ресурсов; info — пояснение без задания (закрывает игрок, без награды);
 *  mark — действие в интерфейсе, о котором сообщает интерфейс (открыть Кипропедию; с наградой);
 *  build — здание, count — сколько их нужно в городе; round — сколько заданий в раунде карточек этого шага (короткий первый раунд). */
const TUTORIAL_STEPS = [
  { id: 'gather', each: ['wood', 'stone', 'food'] },
  { id: 'res', info: true },
  { id: 'field', build: 'field' },
  { id: 'flow', info: true, res: 'food' },   // поле построено — смотрим, как зерно прибывает само
  { id: 'lumber', build: 'lumber' },
  { id: 'quarry', build: 'quarry' },
  { id: 'house', build: 'house', count: 2 },   // зданиям не хватает рук — сначала хижина, потом учёба
  { id: 'study', round: 4 },
  { id: 'rite', rite: 'elders' },
  { id: 'tech' },
  { id: 'pedia', mark: true },     // где искать подробности
  // куда игра ведёт дальше и что в ней ещё есть — пояснения, без награды
  { id: 'wonder', info: true },    // чудеса: главное чудо эпохи (вкладка «Строить»)
  { id: 'epoch', info: true },     // цель — пройти эпоху: что нужно для перехода (вкладка «Эпоха»)
  { id: 'newgame', info: true },   // там же — «Новая игра…»
  { id: 'school', info: true },    // учёбу можно настроить: «📚 Обучение»
  { id: 'library', info: true },   // библиотека — на будущее: какие там рассказы и свой текст (заходить сейчас не нужно)
];

Object.assign(Game, {
  /** Шаг по id. */
  tutorialStep(id) { return TUTORIAL_STEPS.find(S => S.id === id); },
  /** Обучение идёт сейчас. */
  tutorialOn() { const t = this.state.tutorial; return !!(t && t.on); },
  /** Награда за шаг в λ (пояснения — без награды). */
  tutorialReward(S) { return S.info ? 0 : BALANCE.tutorialReward; },

  /** Начать обучение. rounds — сколько раундов карточек пройдено к этому моменту (обучение хранится отдельно от города). */
  tutorialStart(rounds = 0) {
    const s = this.state, prev = s.tutorial || {};
    // заново после «Пропустить» — пройденные шаги остаются пройденными: награда за шаг одна на игру
    s.tutorial = { on: true, done: prev.done || [], g0: Object.assign({}, s.stats.gathered), r0: rounds, ri0: s.stats.rites || 0, t0: s.techs.length };
    this.save();
  },
  /** Пропустить: больше не предлагать и не показывать. */
  tutorialSkip() {
    const t = this.state.tutorial || {};
    this.state.tutorial = { on: false, skipped: true, done: t.done || [] };
    this.save();
  },
  /** Игрок прочитал пояснение (info) или сделал действие в интерфейсе (mark) — только в свою очередь: «Ресурсы идут сами» нельзя закрыть,
   *  пока нет поля. rounds — как в tutorialCheck. */
  tutorialAck(id, rounds = 0) {
    const t = this.state.tutorial, S = this.tutorialStep(id);
    if (!t || !t.on || !S || !(S.info || S.mark) || this.tutorialCurrent() !== S) return [];
    t.ack = t.ack || [];
    if (!t.ack.includes(id)) t.ack.push(id);
    return this.tutorialCheck(rounds);
  },

  /** Ресурсы шага «собрать руками каждый», которые уже собраны после старта обучения. */
  tutorialGathered(S) {
    const got = this.state.stats.gathered || {}, g0 = (this.state.tutorial || {}).g0 || {};
    return S.each.filter(k => (got[k] || 0) > (g0[k] || 0));
  },
  /** Сколько сделано для шага-счётчика (сбор руками, здания): { have, need } или null. */
  tutorialCount(S) {
    if (S.each) return { have: this.tutorialGathered(S).length, need: S.each.length };
    if (S.build) return { have: Math.min(S.count || 1, this.count(S.build)), need: S.count || 1 };
    return null;
  },
  /** Выполнено ли условие шага прямо сейчас. */
  tutorialMet(S, rounds = 0) {
    const s = this.state, t = s.tutorial;
    if (S.info || S.mark) return (t.ack || []).includes(S.id);
    if (S.each) return this.tutorialGathered(S).length >= S.each.length;
    if (S.build) return this.count(S.build) >= (S.count || 1);
    if (S.id === 'study') return rounds > t.r0;
    if (S.rite) return (s.stats.rites || 0) > t.ri0;
    if (S.id === 'tech') return s.techs.length > t.t0;
    return false;
  },
  /** Текущий шаг — первый не пройденный (или null). */
  tutorialCurrent() {
    const t = this.state.tutorial;
    if (!t || !t.on) return null;
    return TUTORIAL_STEPS.find(S => !t.done.includes(S.id)) || null;
  },

  /**
   * Проверить шаги: пройденные отметить и наградить (BALANCE.tutorialReward λ за шаг).
   * Возвращает [{ id, logos }] — что пройдено сейчас; когда пройдены все, обучение заканчивается (state.tutorial.finished).
   */
  tutorialCheck(rounds = 0) {
    const t = this.state.tutorial;
    if (!t || !t.on) return [];
    const got = [];
    for (const S of TUTORIAL_STEPS) {
      if (t.done.includes(S.id) || !this.tutorialMet(S, rounds)) continue;
      t.done.push(S.id);
      const logos = this.tutorialReward(S);
      if (logos) this.addLogos(logos);
      got.push({ id: S.id, logos });
      if (logos) this.log('tutorialStep', { id: S.id, logos });
    }
    if (got.length && TUTORIAL_STEPS.every(S => t.done.includes(S.id))) {
      const logos = TUTORIAL_STEPS.reduce((a, S) => a + this.tutorialReward(S), 0);
      this.state.tutorial = { on: false, finished: true, done: t.done };
      this.log('tutorialDone', { logos });
    }
    if (got.length) this.save();
    return got;
  },
});

// ============================================================
//  Вид «Только учёба» и тур по нему.
//  Game.state.view: нет поля — «Игра» (город на экране); 'study' — «Только учёба»: город работает как обычно (здания добывают,
//    λ за карточки копятся), но интерфейс его не показывает — вместо города дэшборд учёбы (ui/desktop/dash.js).
//    Это вид, а не другая игра: переключается в окне «Вход и прогресс» в обе стороны, город остаётся тем же.
//  Путь нового игрока выбирают на первом экране: «Игра» (с обучением «Первые шаги» или без) или «Только учёба».
//    Выбрал учёбу — обучение игре положено потом: tutorial = { offer: true, deferred: true }, его предложат, когда он впервые
//    переключится в игру. Выбрал игру — положен тур по учёбе (STUDY_TOUR_STEPS): при первом входе в «Только учёбу».
//  Game.state.tour — тур по дэшборду учёбы:
//    нет поля или { offer: true } — ещё не показывали (начнётся при входе в «Только учёбу»);
//    { on: true, done, ack, r0 } — идёт (r0 — сколько было раундов на старте); { on: false, skipped | finished, done } — всё.
//  Наград за тур нет: в «Только учёбе» λ и так копятся за каждый ответ. «Новая игра» вид и тур не трогает (Game.newGame).
// ============================================================

/** Шаги тура по учёбе: info — пояснение (закрывает игрок); round — пройти раунд карточек такой длины;
 *  mark — о шаге сообщает интерфейс: библиотеку показывает тур по читалке в самой книге (library/tour.js), а игра видит, что он пройден. */
const STUDY_TOUR_STEPS = [
  { id: 'dash', info: true },       // что это за экран: город работает сам, здесь — только учёба
  { id: 'round', round: 4 },        // первый раунд — короткий
  { id: 'progress', info: true },   // прогресс: выучено, уровни, память
  { id: 'pace', info: true },       // что учим и в каком темпе
  { id: 'library', mark: true },    // библиотека — в деле: открыть рассказ, там свой тур (слово, «Запомнить», поля, обороты, карточки, экспорт)
  { id: 'export', info: true },     // экспорт и импорт колод игры, копия обучения
  { id: 'game', info: true },       // захочется игры — 👤 → «Игра»
];

Object.assign(Game, {
  /** Сейчас вид «Только учёба». */
  studyView() { return !!this.state && this.state.view === 'study'; },
  /** Переключить вид ('game' | 'study'). rounds — сколько раундов пройдено (для тура).
   *  Возвращает { tour } — начался тур по учёбе (первый вход в «Только учёбу»), { tutorial } — игроку положено обучение игре
   *  (он пришёл путём «Только учёба» и впервые в игре: интерфейс его предложит). */
  setView(view, rounds = 0) {
    const s = this.state;
    if (view === 'study') s.view = 'study'; else delete s.view;
    let tour = false;
    if (view === 'study' && this.tourPending()) { this.tourStart(rounds); tour = true; }
    this.save();
    return { tour, tutorial: view !== 'study' && !!(s.tutorial && s.tutorial.offer && !s.tutorial.on) };
  },
  /** Путь «Только учёба» с первого экрана: обучение игре — потом, тур по учёбе — сейчас. */
  studyPath(rounds = 0) {
    this.state.tutorial = { offer: true, deferred: true };
    return this.setView('study', rounds);
  },

  tourStep(id) { return STUDY_TOUR_STEPS.find(S => S.id === id); },
  tourOn() { const t = this.state.tour; return !!(t && t.on); },
  /** Тур ещё не показывали. */
  tourPending() { const t = this.state.tour; return !t || !!t.offer; },
  /** Начать тур; again — ещё раз с начала (кнопка на дэшборде), иначе пройденные шаги остаются пройденными. */
  tourStart(rounds = 0, again = false) {
    const prev = this.state.tour || {};
    this.state.tour = { on: true, done: again ? [] : prev.done || [], ack: [], r0: rounds };
    this.save();
  },
  tourSkip() {
    const t = this.state.tour || {};
    this.state.tour = { on: false, skipped: true, done: t.done || [] };
    this.save();
  },
  tourCurrent() {
    const t = this.state.tour;
    if (!t || !t.on) return null;
    return STUDY_TOUR_STEPS.find(S => !t.done.includes(S.id)) || null;
  },
  tourMet(S, rounds = 0) {
    const t = this.state.tour;
    if (S.info || S.mark) return (t.ack || []).includes(S.id);
    if (S.round) return rounds > (t.r0 || 0);
    return false;
  },
  /** Игрок прочитал пояснение (info) или интерфейс сообщил о шаге (mark: тур по читалке пройден или пропущен) — только в свою очередь. */
  tourAck(id, rounds = 0) {
    const t = this.state.tour, S = this.tourStep(id);
    if (!t || !t.on || !S || !(S.info || S.mark) || this.tourCurrent() !== S) return [];
    t.ack = t.ack || [];
    if (!t.ack.includes(id)) t.ack.push(id);
    return this.tourCheck(rounds);
  },
  /** Отметить пройденные шаги по порядку (раунд — и вне очереди). Возвращает id пройденных сейчас; все — тур закончен. */
  tourCheck(rounds = 0) {
    const t = this.state.tour;
    if (!t || !t.on) return [];
    const got = [];
    for (const S of STUDY_TOUR_STEPS) {
      if (t.done.includes(S.id) || !this.tourMet(S, rounds)) continue;
      t.done.push(S.id);
      got.push(S.id);
    }
    if (got.length && STUDY_TOUR_STEPS.every(S => t.done.includes(S.id))) this.state.tour = { on: false, finished: true, done: t.done };
    if (got.length) this.save();
    return got;
  },
});
