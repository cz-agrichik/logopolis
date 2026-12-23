'use strict';
// Запуск игры
(function () {
  Game.genMap();
  // на сайте у игры один адрес — без «index.html»: от адреса страницы зависит вход через Telegram (адрес возврата
  // должен совпадать с Allowed URLs бота), а grecheskiy.com/ и grecheskiy.com/index.html — для него разные адреса. С диска не трогаем.
  if (/^https?:$/.test(location.protocol) && /\/index\.html$/.test(location.pathname))
    history.replaceState(null, '', location.pathname.replace(/index\.html$/, '') + location.search + location.hash);
  // index.html?reset — аварийный сброс сохранения
  if (/[?&]reset\b/.test(location.search)) {
    Session.clear(BrowserIO);
    history.replaceState(null, '', location.pathname);
  }
  // город и обучение хранятся отдельно; старое общее сохранение переносится само
  const boot = Session.start(Account.wrapIO(BrowserIO));   // обучение поменялось — вошедшим оно уходит и в аккаунт
  Session.onLost = () => UI.showTakenOver();   // игру перезаписала другая вкладка — эту останавливаем
  const saved = boot.cityLoaded;
  if (saved && boot.decksAdded) Game.state.log.unshift({ t: Date.now(), k: 'decksAdded', p: { n: boot.decksAdded } });
  Game.tick(0);
  // слова, запомненные в читалке библиотеки, — в колоду «Слова из чтения»
  const syncReading = () => { if (!Session.lost && Reading.sync()) { Learn.save(); if (School.isOpen()) School.render(true); Dash.render(true); } };
  syncReading();

  const away = saved ? Game.catchUp() : null;
  Speech.init();
  UI.init();
  Phone.init();   // телефон: подсказки по долгому нажатию, полный экран, режим улучшения
  Tutorial.init();   // обучение «Первые шаги»: карточка задания и стрелка (новой игре его предложат после вступления)
  Account.load();   // вход: гость этого браузера или Google / Telegram (platform/account.js)
  AccountUI.init();
  Dash.init();   // «Только учёба» (Game.state.view): дэшборд учёбы вместо города — город при этом работает как обычно
  UI.trackUser();   // Метрика: режим, вход, что учим, эпоха (platform/metrika.js)
  // Метрика: нажали ссылку на поддержку (supportLink) — откуда
  document.addEventListener('click', e => { const a = e.target.closest('a[data-support]'); if (a) Metrika.event('Справка и настройки', 'поддержка', a.dataset.support); });

  // Первый экран. Совсем новый игрок: в чём игра и обучение (Tutorial.showWelcome) → «Где хранить прогресс?» (вход, AccountUI) →
  // «Что будем учить?» → игра с обучением или без.
  // Новая игра поверх прежней (игру уже знают): рассказ о начале пути в медно-каменном веке → «Что будем учить?» → игра.
  const firstScreen = () => {
    const t = Game.state.tutorial;
    if (Game.state.introPending) {
      delete Game.state.introPending;
      Game.state.planPending = true;   // «Что будем учить?» — после вступления или перед первым раундом
      Game.log('hintGather');
      Game.log('hintLogos');
      Game.log('newGameKept');
      if (!Game.studyView()) UI.showEpoch(true);   // в «Только учёбе» рассказ об эпохе не нужен — город не виден
    } else if (!saved || (t && t.offer && !t.deferred)) {   // новый игрок — или он ещё не ответил на первом экране (перезагрузил страницу)
      if (!saved) { Game.state.planPending = true; Game.log('hintGather'); Game.log('hintLogos'); }
      Tutorial.showWelcome();
    } else if (away && !Game.studyView()) UI.showAway(away);   // «С возвращением!» — про город; в «Только учёбе» он не виден
  };
  firstScreen();

  let last = performance.now(), sinceRender = 0, sinceSave = 0;
  setInterval(() => {
    if (Game.paused) { last = performance.now(); return; }
    const now = performance.now();
    const dt = Math.min(1, (now - last) / 1000);
    last = now;
    const popBefore = Game.state.pop;
    const idleBefore = Game.state.buildings.map(b => b.idle).join();
    Game.tick(dt);
    const mapChanged = Game.events(dt);
    UI.renderTop();
    Tutorial.tick();
    sinceRender += dt; sinceSave += dt;
    if (Game.studyView()) Dash.tick(dt);   // «Только учёба»: город крутится, а рисуется дэшборд — карту и панель не трогаем
    else {
      if (mapChanged || Game.state.buildings.map(b => b.idle).join() !== idleBefore) UI.renderMap();
      if (sinceRender >= 1 || Game.state.pop !== popBefore) {
        sinceRender = 0;
        UI.renderPanel();
        Phone.tick();
      }
    }
    if (sinceSave >= 5) { sinceSave = 0; Session.saveAll(); }
  }, 250);

  window.addEventListener('beforeunload', () => Session.saveAll());
  // другая вкладка записала сохранение — сверяем штампы (событие приходит только в чужие вкладки)
  window.addEventListener('storage', e => {
    if (!e.key || e.key.endsWith(Session.STAMP)) Session.check();
    if (e.key === ReaderStore.KEYS.deck || e.key === ReaderStore.KEYS.level) syncReading();   // в соседней вкладке читалки запомнили слово
  });
  // во фоне игра «спит», а при возвращении досчитывает офлайн-прогресс по общим правилам
  document.addEventListener('visibilitychange', () => {
    // прячут — сохранить и сразу дописать в аккаунт (не ждать PUSH_EVERY: на телефоне вкладку могут и не вернуть)
    if (document.hidden) { Session.saveAll(); Game.paused = true; Account.libraryCheck(); Account.flush(); return; }
    if (Session.check()) return;   // пока нас не было, в другой вкладке игра ушла вперёд
    if (Account.stale) return;   // под аккаунтом играют в другом браузере — этот город устарел, не крутим
    syncReading();
    const a = Game.catchUp();
    Game.paused = false; last = performance.now();
    if (Game.studyView()) Dash.render(true);
    else if (a) { UI.renderMap(); UI.renderAll(); UI.showAway(a); }
  });
})();
