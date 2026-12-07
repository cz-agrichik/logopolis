'use strict';
// ============================================================
//  Яндекс Метрика (счётчик 114153547): что происходит в игре и в библиотеке. Схема «для жизни»:
//    • 5 целей — 5 вопросов (ym reachGoal, GOALS): начали учиться? учатся? прошли обучение? сохранили прогресс? читают?
//      Их надо завести в Метрике: тип «JavaScript-событие», условие «совпадает» = идентификатор (руками или tools/metrika/goals.js).
//      Смотреть — Отчёты → Конверсии.
//    • Всё остальное — события одним деревом по-русски (ym params, ничего заводить не нужно): «Обучение „Первые шаги“ →
//      шаги → 03 Постройте поле», «Город → построено → Каменоломня», «Читалка → запомнили → оборот». Копятся в памяти
//      и уходят пачкой раз в минуту и когда вкладку прячут; числа Метрика складывает — сколько раз всего и в скольких визитах.
//      Смотреть — Отчёты → Содержание → Параметры визитов.
//    • Кто играет (ym userParams): режим, вход, набор слов, эпоха, обучение — для сегментов. Отчёты → Посетители →
//      Параметры посетителей (появляются с задержкой в несколько часов).
//  Пределы Метрики: до 1000 событий за визит (своих — не больше MAX), одна цель — не чаще раза в секунду (одинаковые подряд —
//  с паузой), до 200 целей. Счётчик включается только по https (код — в <head> index.html и страниц библиотеки): с диска и в тестах
//  ym нет — всё молча ничего не делает. ?_ym_debug=1 в адресе — в консоли видно, что отправлено.
//  Личного не шлём: ни имени, ни почты, ни номера Telegram, ни текстов — только что за действие и сколько раз.
// ============================================================

const Metrika = {
  ID: 114153547,
  /** Цели — по одной на вопрос; идентификатор → название в Метрике. Новая цель — сюда, в README («Метрика») и в Метрику. */
  GOALS: {
    first_round: '1. Начали учиться — первый раунд карточек',
    round: '2. Учатся — раунд карточек пройден',
    onboarding: '3. Обучение пройдено до конца',
    signin: '4. Сохранили прогресс — вход в аккаунт',
    library_word: '5. Читают — слово из книги в карточки',
  },
  MAX: 700,            // своих событий за загрузку страницы — ниже предела Метрики (1000 за визит)
  FLUSH_EVERY: 60000,  // события — пачкой раз в минуту
  GAP: 1100,           // одна и та же цель — не чаще раза в секунду
  QUEUE_KEY: 'logos.metrika.queue',   // события перед перезагрузкой страницы — уйдут после неё
  sent: 0,
  last: {},
  counts: {},
  timer: null,
  lastUser: null,
  debug: typeof location !== 'undefined' && /[?&]_ym_debug=1\b/.test(location.search),

  /** Счётчик на странице есть (https, не заблокирован). */
  on() { return typeof ym === 'function'; },
  send(method, ...args) {
    if (this.debug && typeof console !== 'undefined') console.info('[Метрика]', method, ...args);
    if (!this.on() || this.sent >= this.MAX) return false;
    this.sent++;
    try { ym(this.ID, method, ...args); } catch (e) { /* счётчик сломан или заблокирован — игре не мешаем */ }
    return true;
  },

  /** Цель (ключ GOALS). Одинаковые цели подряд — с паузой в GAP. */
  goal(id) {
    if (!this.GOALS[id] && this.debug && typeof console !== 'undefined') console.warn('[Метрика] нет такой цели:', id);
    const now = Date.now(), at = Math.max(now, (this.last[id] || 0) + this.GAP);
    this.last[id] = at;
    const go = () => this.send('reachGoal', id);
    if (at > now) setTimeout(go, at - now); else go();
  },

  /** Событие: ветка дерева по-русски — event('Город', 'построено', 'Каменоломня') — +1. Уходит пачкой (flush). */
  event(...keys) { this.add(keys, 1); },
  /** +n к ветке keys (массив подписей). */
  add(keys, n = 1) {
    keys = keys.map(k => String(k == null ? '' : k).slice(0, 100)).filter(Boolean);
    if (!keys.length || !n) return;
    let o = this.counts;
    for (const k of keys.slice(0, -1)) o = (o[k] && typeof o[k] === 'object') ? o[k] : (o[k] = {});
    const k = keys[keys.length - 1];
    o[k] = (typeof o[k] === 'number' ? o[k] : 0) + n;
    if (!this.timer) {
      this.timer = setTimeout(() => this.flush(), this.FLUSH_EVERY);
      if (this.timer && this.timer.unref) this.timer.unref();   // в тестах (Node) не держать процесс
    }
  },
  /** Отправить накопленные события сейчас (раз в минуту, вкладку прячут или закрывают). */
  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!Object.keys(this.counts).length) return;
    const c = this.counts;
    this.counts = {};
    this.send('params', c);
  },
  /** Событие, после которого страница перезагрузится (новая игра): запоминаем и отправляем после загрузки (resume). */
  eventAfterReload(...keys) {
    try {
      const q = JSON.parse(localStorage.getItem(this.QUEUE_KEY) || '[]');
      q.push(keys);
      localStorage.setItem(this.QUEUE_KEY, JSON.stringify(q.slice(-10)));
    } catch (e) { this.event(...keys); this.flush(); }
  },
  resume() {
    let q = [];
    try { q = JSON.parse(localStorage.getItem(this.QUEUE_KEY) || '[]'); localStorage.removeItem(this.QUEUE_KEY); } catch (e) { q = []; }
    for (const keys of Array.isArray(q) ? q : []) if (Array.isArray(keys)) this.event(...keys);
  },

  /** Кто играет — только если поменялось с прошлой отправки. */
  user(params) {
    const key = JSON.stringify(params);
    if (key === this.lastUser) return;
    this.lastUser = key;
    this.send('userParams', params);
  },
};

if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('pagehide', () => Metrika.flush());
  document.addEventListener('visibilitychange', () => { if (document.hidden) Metrika.flush(); });
  window.addEventListener('load', () => Metrika.resume());
}
if (typeof module !== 'undefined' && module.exports) module.exports = Metrika;
