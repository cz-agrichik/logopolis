'use strict';
// ============================================================
//  Интерфейс для ПК: верхняя панель, карта, вкладки, окна.
//  Правила игры — в core/, тексты — в content/ru/, рисунки — в assets/ и ui/common/looks.js.
// ============================================================

const UI = {
  tab: 'build',
  placing: null,
  dev: /[?&]dev\b/.test(location.search),

  init() {
    document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => this.setTab(b.dataset.tab)));
    // телефон: та же вкладка ещё раз — убрать панель, другая — переключить и показать
    document.querySelectorAll('#rail button[data-tab]').forEach(b => b.addEventListener('click', () => {
      const same = this.tab === b.dataset.tab && this.drawerOpen();
      this.setTab(b.dataset.tab);
      this.drawer(!same);
    }));
    $('#mapWrap').addEventListener('click', e => { if (this.compact() && this.drawerOpen() && !e.target.closest('#map')) this.drawer(false); });
    $('#placeHint').addEventListener('click', e => {
      if (e.target.closest('[data-cancel-place]')) return this.cancelPlacing();
      const r = e.target.closest('[data-place-repeat]');
      if (r) { this.placeRepeat = !this.placeRepeat; r.classList.toggle('on', this.placeRepeat); }
    });
    this.measureTop = () => document.documentElement.style.setProperty('--top-h', $('#topbar').offsetHeight + 'px');
    this.measureTop(); window.addEventListener('resize', () => { this.fitRes(true); this.measureTop(); });
    $('#map').addEventListener('click', e => this.onMapClick(e));
    $('#map').addEventListener('contextmenu', e => { if (this.placing) { e.preventDefault(); this.cancelPlacing(); } });
    // в новой игре сначала спрашиваем, что учить (если игрок ещё не ответил)
    $('#studyBtn').addEventListener('click', () => Game.state.planPending ? this.showLearnPlan(true) : Study.start());
    $('#pediaBtn').addEventListener('click', () => Pedia.open());
    $('#schoolBtn').addEventListener('click', () => School.open());
    $('#logosMedal').addEventListener('click', () => Pedia.open('a:logos'));
    $('#resources').addEventListener('click', () => { Pedia.open('a:top'); if (Game.tutorialOn()) Tutorial.ack('res'); });
    $('#popbox').addEventListener('click', () => Pedia.open('a:pop'));
    $('#panel').addEventListener('click', e => this.onPanelClick(e));
    this.folds = {};
    $('#panel').addEventListener('toggle', e => {
      const d = e.target.closest && e.target.closest('details[data-fold]');
      if (d) { this.folds[d.dataset.fold] = d.open; this.lastPanel = null; }
    }, true);
    // запас на складе (окно гавани): ползунок — сразу в игру
    $('#modal').addEventListener('input', e => {
      const r = e.target.closest('[data-keep]');
      if (!r || !Game.setKeep(r.dataset.keep, +r.value)) return;
      const out = r.parentNode.querySelector('output');
      if (out) out.textContent = Game.keepPct(r.dataset.keep) + '%';
    });
    $('#modal').addEventListener('click', e => {
      if (e.target.id === 'modal') return this.modalSticky ? null : this.closeModal();
      const a = e.target.closest('[data-action], [data-pedia]');
      if (a && a.dataset.pedia) { this.closeModal(); return Pedia.open(a.dataset.pedia); }
      if (a) this.onModalAction(a);
    });
    document.addEventListener('keydown', e => {
      if (!$('#study').classList.contains('hidden')) return;
      if (e.key === 'Escape') {
        if (!$('#modal').classList.contains('hidden')) { if (!this.modalSticky) this.closeModal(); }
        else if (!$('#pedia').classList.contains('hidden')) Pedia.close();
        else if (School.isOpen()) School.close();
        else this.cancelPlacing();
      }
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if (e.key === 'F1' || e.key === '?') { e.preventDefault(); Pedia.open(); }
    });
    // события ядра
    Bus.on('log', e => { this.renderLog(); this.trackLog(e && e.entry); });
    Bus.on('raid', r => Game.studyView() ? null : this.toast(r.shielded ? '🧱 Циклопические стены отразили набег «народов моря»!'
      : r.tribute ? Msg.tributeLine(r) + '.'
      : `⚔️ Набег «народов моря»! Унесли ${Math.round(r.pct * 100)}% всех запасов. Защитят только Циклопические стены.`));
    // корабль эллинского Кипра: пришёл — тост; плашка над картой и сам корабль у гавани открывают окно
    Bus.on('ship', () => { this.shipCameAt = performance.now(); });   // корабль входит в гавань (анимация в renderMap)
    Bus.on('ship', sh => Game.studyView() ? null : this.toast(`${Cat.ship.icon} В гавань пришёл корабль: ${Game.shipOffers(sh).map(o => `«${esc(Cat.ship.packs[o.pack][0])}»`).join(' или ')}. Ждёт, пока не отправите, — нажмите на него.`));
    $('#buffbar').addEventListener('click', e => { if (e.target.closest('[data-ship]')) this.showShip(); });
    this.renderMap();
    this.renderAll();
  },

  // ---------------- Метрика (platform/metrika.js): действия в городе — счётчиками, новая эпоха — целью ----------------
  /** Запись летописи → событие Метрики «Город → …». Только то, что делает сам игрок (не события и не досчёт «пока вас не было»). */
  trackLog(e) {
    if (!e) return;
    const p = e.p || {}, name = t => (Cat.bld[t] || {}).name || t;
    const simple = { upgraded: 'улучшений', goat: 'поймано коз и вакханок', shipLoaded: 'корабли загружены', sold: 'продано зданий',
      rebuilt: 'перестроено зданий', demolished: 'снесено зданий', stashed: 'чудеса — на склад' };
    if (e.k === 'built') Metrika.event('Город', 'построено', name(p.type));
    else if (e.k === 'wonderBuilt') Metrika.event('Город', 'чудеса', name(p.type));
    else if (e.k === 'tech') Metrika.event('Город', 'знания', p.mode === 'labor' ? 'через силу' : 'с умом');
    else if (e.k === 'rite') Metrika.event('Город', 'обряды', (Cat.rite[p.id] || {}).name || p.id);
    else if (e.k === 'epoch') { Metrika.event('Город', 'новая эпоха', (Cat.epochs[p.epoch] || {}).name || p.epoch); this.trackUser(); }
    else if (simple[e.k]) Metrika.event('Город', simple[e.k]);
  },
  /** Кто играет (параметры посетителя): режим, вход, набор слов, эпоха, обучение — для сегментов; без личных данных. */
  trackUser() {
    const s = Game.state, t = s.tutorial || {}, a = Account.state || {}, plan = Learn.state && Decks.planOf(Learn.state);
    Metrika.user({
      'Режим': Game.studyView() ? 'только учёба' : 'игра',
      'Вход': Account.signedIn() ? ({ google: 'Google', telegram: 'Telegram' }[a.provider] || a.provider) : 'без входа',
      'Набор слов': plan ? Cat.plans[plan].name : 'свой набор колод',
      'Эпоха': (Cat.epochs[s.epoch] || {}).name || String(s.epoch),
      'Обучение': t.on ? 'идёт' : t.finished ? 'пройдено' : t.skipped ? 'пропущено' : t.offer ? (t.deferred ? 'отложено (только учёба)' : 'не начато') : t.veteran ? 'новая игра' : '—',
    });
  },

  setTab(tab) {
    this.tab = tab;
    document.querySelectorAll('.tabs button, #rail button[data-tab]').forEach(x => x.classList.toggle('active', x.dataset.tab === tab));
    const rb = $(`#rail button[data-tab="${tab}"]`);
    if (rb) $('#sideTitle').innerHTML = rb.innerHTML;   // телефон: «🔨 Строить» над выдвинутой панелью — видно, откуда она
    this.lastPanel = null;
    this.renderPanel();
  },
  /** Телефон (вертикально): карта во всю высоту, вкладки — внизу, панель — листом снизу (ui/desktop/phone.css). */
  compact() { return matchMedia('(max-width: 600px)').matches; },
  drawerOpen() { return document.body.classList.contains('drawer-open'); },
  drawer(open) { document.body.classList.toggle('drawer-open', !!open); },
  /** Сенсорный экран (телефон, планшет): нет наведения мыши и Shift. */
  touch: matchMedia('(pointer: coarse)').matches,

  renderAll() {
    this.renderTop();
    this.renderPanel();
    this.renderLog();
  },

  // ---------------- верхняя панель ----------------
  renderTop() {
    const s = Game.state, E = Cat.epochs[s.epoch];
    document.body.dataset.epoch = s.epoch;
    const study = Game.studyView();   // «Только учёба»: город не виден — в шапке λ, кнопки и «Учиться» (ui/desktop/dash.js)
    $('#epochName').textContent = study ? Cat.views.study.name : E.name;
    $('#brand').title = study ? `${Cat.views.study.name}: город (${E.name}) живёт сам, λ копятся. Переключить — кнопка 👤` : `${E.name} · ${E.sub} — подробнее во вкладке «Эпоха»`;   // годы — в подсказке: шапка нужна ресурсам

    // λ — на почётном месте, сразу после названия эпохи
    const lm = Math.round((Game.logosMult() - 1) * 100);
    morph($('#logosMedal'), `<span class="lm-sign">λ</span><span class="lm-v"><b>${fmt(s.logos)}</b><small>${lm ? `Логос · +${lm}%` : 'Логос'}</small></span>`);
    if (study) return this.renderStudyBtn();

    // ресурсы: светлая плашка, фиксированные ячейки, полоска заполнения склада
    const buffed = Game.buffedRes();
    let html = '';
    for (const k of RES_KEYS) {
      if (!Game.resVisible(k)) continue;
      const r = Game.rates[k] || 0, v = s.res[k], fill = Math.min(100, 100 * v / Game.storage);
      const full = v >= Game.storage - 0.5, falling = r < -0.05;
      html += `<div class="rs ${full ? 'full' : ''} ${falling ? 'falling' : ''} ${buffed.has(k) ? 'buffed' : ''}" title="${Cat.res[k].name}: ${Math.floor(v)} из ${Game.storage} (вместимость складов)${Math.abs(r) > 0.05 ? `, ${fmtRate(r)} в секунду` : ''}${full ? ' — склад полон!' : ''}${falling ? ` — запас тает${r < 0 && v > 0 ? `, хватит примерно на ${fmtDur(v / -r * 1000)}` : ''}` : ''}${buffed.has(k) ? ' · под благословением' : ''}">
        <span class="rs-ic">${Art.res(k)}</span><span class="rs-v"><b>${fmt(v)}</b><small class="${falling ? 'neg' : ''}">${Math.abs(r) > 0.05 ? (falling ? '▼ ' : '') + fmtRate(r) : '&nbsp;'}</small></span>
        <i class="rs-bar"><i style="width:${fill.toFixed(0)}%"></i></i></div>`;
    }
    morph($('#resources'), html);   // не пересоздаём ячейки: подсказка под мышью не мигает

    // жители и работники — отдельным блоком
    const { short, hands } = Game.labor();
    morph($('#popbox'), `<div title="Жители: ${s.pop}, мест в домах: ${Game.cap}. Жители прибывают, пока есть места и зерно."><span>👥</span><b>${s.pop}</b><small>/ ${Game.cap}<span class="wide-only"> мест</span></small></div>
      <div class="${short ? 'short' : ''}" title="${short ? `Не хватает работников! Зданиям нужно ${Game.need}, а рук ${hands}. Сначала руки идут на поля и загоны: зерно — ${Math.round(Game.effFood * 100)}%. Остальные здания работают на ${Math.round(Game.effOther * 100)}%. Нужны жилища и зерно — или «Всей семьёй».` : `Зданиям нужно ${Game.need} работников — рук хватает (${hands}).`}"><span>${short ? '⚠' : '⚒'}</span>${short
        ? `<b>${hands} / ${Game.need}</b><small class="wide-only">мало рук · ${Game.effFood < 0.999 ? `даже зерно ${Math.round(Game.effFood * 100)}%` : `прочее ${Math.round(Game.effOther * 100)}%`}</small>`
        : `<b>${Game.need}</b><small class="wide-only">${plural(Game.need, 'работник', 'работника', 'работников')}</small>`}</div>`);

    // благословения — полоса над картой: место под неё есть всегда, и она никогда не переносится на вторую строку
    const buffs = Object.entries(s.buffs || {}).filter(([id]) => Cat.rite[id]);
    const bar = $('#buffbar');
    const pills = buffs.map(([id, left]) => {
      const R = Cat.rite[id];
      return `<span class="bf" title="${esc(R.name)}: ${esc(Looks.riteDesc(R))}">${this.riteIcon(R).replace('class="ico', 'class="ico inl')}<b>${esc(R.name)}</b><small>${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}</small></span>`;
    }).join('');
    const free = Math.max(0, BALANCE.maxBuffs - buffs.length);
    const slots = Array.from({ length: free }, () => `<span class="bf-slot" title="Свободное место для благословения (одновременно — до ${BALANCE.maxBuffs})"></span>`).join('');
    // набег «народов моря» (бронзовый век) или дань империи (железный): срок известен заранее — обратный отсчёт справа
    const raidIn = Game.raidIn();
    let raid = '';
    if (raidIn != null) {
      const shield = (Game.fx || Game.effects()).raidShield, mm = `${Math.floor(raidIn / 60)}:${String(Math.floor(raidIn % 60)).padStart(2, '0')}`;
      const [a, b] = BALANCE.raidLoot;
      const lord = Game.overlord(), due = Game.tributeDue();
      if (lord === 'rome') {   // Римский Кипр: откупщики и ростовщики — сумма видна заранее
        const P = BALANCE.publicani, have = Math.floor(Game.state.res.silver), fixed = (Game.fx || Game.effects()).publicani, coin = Msg.silverOf(due);
        raid = `<span class="bf raid ${have >= due ? 'safe' : raidIn < 60 ? 'soon' : ''}" title="Откупщики и ростовщики придут через ${mm}: ${due} ${coin} (${fixed
          ? `после «${esc(Cat.tech.cicero.name)}» — всегда ${fixed}`
          : `каждый раз своя сумма — от ${P.due[0]} до ${P.due[1]}, эта уже названа; «${esc(Cat.tech.cicero.name)}» сделает её твёрдой — ${TECH_BY_ID.cicero.effect.publicani}`}).
          ${have >= due ? 'Монет хватает.' : `Монет пока ${have} — не хватит: недоимку возьмут остальными запасами (кроме папируса) по ценнику, но вдвое дешевле — одной долей из каждого.`}">
          <i class="bf-ic">${Cat.lords.rome.icon}</i><b>Откупщики</b><small>${Art.res('silver', 'inl')} ${due} · ${mm}</small></span>`;
      } else if (lord && due != null) {   // Египет и Персия: дань серебром — сумма видна заранее
        const L = Cat.lords[lord], have = Math.floor(Game.state.res.silver), cut = (Game.fx || Game.effects()).tributeCut;
        const how = lord === 'egypt' ? `как средний ассирийский грабёж, но серебром: ${(BALANCE.raidLoot[0] + BALANCE.raidLoot[1]) / 2 * 100 / (shield ? 2 : 1)}% остальных запасов по ценнику — сумма растёт вместе с запасами` : 'твёрдая подать: сумма посчитана при присяге и не растёт вместе с городом';
        const miss = lord === 'egypt' ? `недостающее доберут грабежом${shield ? ' (Циклопические стены — вдвое)' : ''}` : 'недоимку возьмут другими запасами ровно по ценнику';
        const sv = Msg.silverOf(5), Sv = sv[0].toUpperCase() + sv.slice(1);   // «серебра» или, после «Серебряной монеты», «монет»
        raid = `<span class="bf raid ${have >= due ? 'safe' : raidIn < 60 ? 'soon' : ''}" title="Дань ${L.to} через ${mm}: ${due} ${Msg.silverOf(due)} (${how}${cut ? `; «Флот царей» −${Math.round(cut * 100)}%` : ''}).
          ${have >= due ? `${Sv} хватает.` : `${Sv} пока ${have} — не хватит: ${miss}.`}">
          <i class="bf-ic">${L.icon}</i><b>Дань ${L.to}</b><small>${Art.res('silver', 'inl')} ${due} · ${mm}</small></span>`;
      } else if (lord) {
        raid = `<span class="bf raid ${raidIn < 60 ? 'soon' : ''}" title="Сборщики дани Ассирии придут через ${mm}: заберут от ${a * 100}% до ${b * 100}% всех запасов${shield
          ? ' — Циклопические стены уменьшат дань вдвое' : '. Циклопические стены уменьшили бы дань вдвое'}. Успейте потратить! Знание «Дань фараону» сменит грабёж данью серебром.">
          <i class="bf-ic">🏹</i><b>Дань Ассирии</b><small>${mm}</small></span>`;
      } else {
        raid = `<span class="bf raid ${shield ? 'safe' : raidIn < 60 ? 'soon' : ''}" title="${shield
          ? `Набег «народов моря» через ${mm}. Циклопические стены его отразят.`
          : `Набег «народов моря» через ${mm}: унесут от ${a * 100}% до ${b * 100}% всех запасов. Успейте потратить! Защитят только Циклопические стены.`}">
          <i class="bf-ic">${shield ? '🧱' : '⚔️'}</i><b>Народы моря</b><small>${mm}</small></span>`;
      }
    }
    // корабль у причала (эллинский Кипр): сколько ещё ждёт; нажать — окно корабля
    // корабль эллинского Кипра: у причала — сколько сделок осталось (нажать — окно корабля); в пути — через сколько придёт
    const shipIn = Game.shipIn(), st = Game.shipStatus(), mmss = x => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;
    const ship = st ? `<span class="bf ship ${st.any ? 'ready' : ''}" data-ship title="${esc(Cat.ship.name)} у причала и ждёт, пока не отправите: просит ${st.offers.map(o => `«${esc(Cat.ship.packs[o.pack][0])}» (${esc(Msg.wantList(o.want))})`).join(' или ')} за ${esc(Msg.wantList(st.ship.give))}; то же — за ${esc(Msg.wantList(st.buy.cost))}. Сделок осталось ${st.deals.left} из ${st.deals.max}. Нажмите — торговать или отправить.">
        <i class="bf-ic">${Cat.ship.icon}</i><b>Корабль</b><small>${Art.res('papyrus', 'inl')} ${st.ship.give.papyrus} · ${st.deals.left}/${st.deals.max}</small></span>`
      : shipIn == null ? '' : `<span class="bf ship wait" title="Следующий корабль придёт через ${mmss(shipIn)} — корабли приходят через ${Game.shipRules().every / 60} ${plural(Game.shipRules().every / 60, 'минуту', 'минуты', 'минут')} после того, как ушёл прежний (время идёт и без вас).">
        <i class="bf-ic">${Cat.ship.icon}</i><b>Корабль</b><small>через ${mmss(shipIn)}</small></span>`;
    const bhtml = pills + slots + (buffs.length ? '' : `<span class="bf-empty">благословения — во вкладке «Обряды»</span>`) + ship + raid;
    if (bhtml !== this.lastBuffs) {
      this.lastBuffs = bhtml;
      bar.classList.remove('hidden', 'compact');
      morph(bar, bhtml);   // таймеры тикают каждую секунду: меняем только текст — подсказка у дани и благословений не мигает
      if (bar.scrollWidth > bar.clientWidth + 1) bar.classList.add('compact');   // тесно — только значки и таймеры
    }

    this.renderStudyBtn();
    this.fitRes();   // в самом конце: ширину ресурсам оставляют жители и кнопка «Учиться»
  },
  /** Кнопка «Учиться»: что ждёт в раунде — в подсказке; нечего повторять и учить — кнопка не мерцает. */
  renderStudyBtn() {
    const p = Decks.roundPreview(Learn.state), newNow = p.newNow, key = p.due + '/' + newNow + '/' + p.inRotation;
    if (key !== this.lastStudyKey) {
      this.lastStudyKey = key;
      $('#studyBtn').title = `Раунд карточек — единственный источник λ.\n${p.due ? `Пора повторить: ${p.due} ${plural(p.due, 'слово', 'слова', 'слов')}.` : 'Сейчас повторять нечего — можно повторить досрочно (λ меньше).'}\n${newNow ? `Новых слов в раунде: ${newNow}.` : p.pool && p.fresh && p.inRotation >= p.pool ? `Новых пока нет: заучивается ${p.inRotation} ${plural(p.inRotation, 'слово', 'слова', 'слов')} — новые придут, когда они выучатся.` : 'Новых слов нет: все уже в работе или колоды выключены.'}`;
      $('#studyBtn').classList.toggle('quiet', !p.due && !newNow);
    }
  },

  /** Ресурсы не помещаются в шапку — ячейки плотнее (data-fit 1–3, см. styles.css). Обратно к крупным — только при смене
   *  ширины окна или числа ресурсов: так шапка не дёргается, когда в числе прибавляется цифра. */
  fitRes(reset) {
    const bar = $('#resources'), n = bar.children.length;
    if (reset || n !== this.resN) { this.resN = n; this.resFit = 0; }
    const was = bar.dataset.fit;
    bar.dataset.fit = this.resFit;
    while (this.resFit < 3 && bar.scrollWidth > bar.clientWidth + 1) bar.dataset.fit = ++this.resFit;
    if (bar.dataset.fit !== was && this.measureTop) this.measureTop();
  },

  // ---------------- карта ----------------
  renderMap() {
    const map = $('#map');
    map.style.gridTemplateColumns = `repeat(${MAP_W}, 1fr)`;
    Land.apply(map);   // «живая земля»: остров-подложка под прозрачными клетками (ui/common/land.js)
    let html = '';
    const shipAt = Game.shipSpot();
    for (const t of Game.map) {
      const b = Game.buildingAt(t.x, t.y);
      const cls = ['tile', 't-' + t.t];
      if (t.coast) cls.push('coast');
      if ((t.x + t.y) % 2) cls.push('alt');
      let inner = '', title = Cat.terrain[t.t].name;
      if (b) {
        const B = Cat.bld[b.type], F = Cat.form(b.type), ic = Looks.icons(b.type, b.level);
        cls.push('has-b');
        if (B.special) cls.push('special');
        if (b.idle) cls.push('idle');
        if (!B.special && Game.obsoleteType(b.type)) cls.push('obsolete');   // устарело: перестроить или продать
        if (!B.special && (Game.obsoleteType(b.type) || Game.sunsetType(b.type))) cls.push('retired');   // номер уровня — красный
        if (B.near && !Game.served(b)) cls.push('alone');   // римский дом без терм — не работает
        else if (b.cold) cls.push('cold');                  // термы холодные — дом без налогов
        if (B.special) inner = `<span class="b">${Art.svg(b.type)}</span>`;
        else {
          cls.push('stage-' + Looks.stage(b.level), 'n' + ic.length, 'bt-' + b.type);
          // поле с 5-го уровня (один рисунок, без пары): канал полосой по левому краю — каналы соседних полей смыкаются
          if (b.type === 'field' && ic.length === 1 && b.level >= 5) cls.push('canal');
          inner = `<span class="bw">${ic[2] ? `<span class="b b3">${Art.svg(ic[2])}</span>` : ''}${ic[1] ? `<span class="b b2">${Art.svg(ic[1])}</span>` : ''}<span class="b b1">${Art.svg(ic[0])}</span></span><span class="lvl">${b.level}</span>`;
        }
        const nm = B.special ? F.name : Looks.name(b.type, b.level);
        title = B.special ? nm : Game.obsoleteType(b.type) ? `${nm} · ур. ${b.level} — устарело: перестройте или продайте`
          : Game.sunsetType(b.type) ? `${nm} · ур. ${b.level} — доживает: лучше продать`
          : B.near && !Game.served(b) ? `${nm} · ур. ${b.level} — без терм рядом не работает`
          : b.cold ? `${nm} · ур. ${b.level} — ${b.type === 'thermae' ? 'топка холодная: нет дерева или рук' : 'термы рядом холодные — налогов нет'}`
          : `${nm} · ур. ${b.level}${this.touch ? '' : ' (Shift+клик — улучшить)'}`;
        if (this.upMode) { const u = this.upClass(b); if (u) cls.push(...u.split(' ')); }
      } else inner = Land.deco(t);   // роща в лесу, бугры на холме
      if (shipAt && shipAt.x === t.x && shipAt.y === t.y) {
        cls.push('ship-here');
        // только что пришёл — входит в гавань (без повтора при следующих перерисовках: задержка — сколько уже прошло)
        const since = this.shipCameAt ? (performance.now() - this.shipCameAt) / 1000 : 99;
        inner = `<span class="ship-ic"${since < 4 ? ` style="animation: shipIn 4s ease-out ${(-since).toFixed(2)}s both, shipBob 2.4s ease-in-out infinite"` : ''}>${Art.svg('ship')}</span>`;
        title = `${Cat.ship.name} у причала — нажмите`;
      }
      if (Game.goat && Game.goat.x === t.x && Game.goat.y === t.y) {
        cls.push('goat');
        // прибегает, скачет (вакханка танцует), за пару секунд до конца срока убегает: задержки — от срока, поэтому перерисовка их не сбивает
        const G = Game.goat, age = Math.max(0, (G.ttl0 || 14) - G.ttl), left = Math.max(0, G.ttl - 2.5);
        inner = `<span class="goat-ic k-${G.kind === 'maenad' ? 'maenad' : 'goat'}" style="animation-delay:${(-age).toFixed(2)}s, ${left.toFixed(2)}s"><span class="g-move"><span class="g-turn">${Art.svg(G.kind === 'maenad' ? 'maenad' : 'goat')}</span></span></span>`;
        title = 'Беглая коза! Поймайте её';
      }
      if (this.placing && t.t !== 'sea') cls.push(Game.canPlaceOn(this.placing, t) ? 'valid' : 'invalid');
      html += `<div class="${cls.join(' ')}" data-x="${t.x}" data-y="${t.y}" title="${esc(title)}">${inner}</div>`;
    }
    // клетки — заново, слой жизни (ui/common/life.js) — остаётся на месте: его анимации не начинаются сначала
    const life = map.querySelector(':scope > .life');
    for (const n of [...map.children]) if (n !== life) n.remove();
    map.insertAdjacentHTML('afterbegin', html);
    Life.ensure(map);
    if (typeof Tutorial !== 'undefined') Tutorial.update();   // клетки пересозданы — стрелку обучения на новую
  },

  /** Режим улучшения (телефон): можно ли улучшить здание прямо сейчас — up-ok / up-no / up-max, up-l — уровень за λ; чудеса не в счёт. */
  upClass(b) {
    if (Cat.bld[b.type].special) return '';
    if (Game.obsoleteType(b.type)) return 'up-no';
    const u = Game.upgradeInfo(b);
    return !u || u.capped ? 'up-max' : (u.ok ? 'up-ok' : 'up-no') + (u.logos ? ' up-l' : '');
  },

  onMapClick(e) {
    const el = e.target.closest('.tile');
    if (!el) return;
    if (this.compact() && this.drawerOpen()) return this.drawer(false);
    const tile = Game.tile(+el.dataset.x, +el.dataset.y);
    const shipAt = Game.shipSpot();
    if (shipAt && shipAt.x === tile.x && shipAt.y === tile.y && !this.placing) return this.showShip();
    if (Game.goat && Game.goat.x === tile.x && Game.goat.y === tile.y) {
      const g = Game.catchGoat(), m = g.kind === 'maenad';
      Life.caught(tile.x, tile.y, g.kind);
      this.floatText(el, m ? '🍇!' : '🐐!', 'gold');
      this.toast(`${m ? '🍇' : '🐐'} ${esc(m ? Msg.maenadLine(g.roll) : Msg.goatLine(g.roll))} <b>${Msg.resList(g.gains) || 'склады полны'}</b>`);
      this.renderMap(); this.renderTop();
      return;
    }
    if (this.placing) {
      if (Game.build(this.placing, tile.x, tile.y, this.placingMode)) {
        const keep = (e.shiftKey || this.placeRepeat) && Game.buildStatus(this.placing, this.placingMode).ok;   // Shift или 🔁 на телефоне — строить ещё
        if (!keep) this.cancelPlacing(); else this.renderMap();
        this.renderAll();
      } else {
        const st = Game.buildStatus(this.placing, this.placingMode);
        this.toast(!st.ok ? esc(Msg.reason(st.reason)) : this.placeHintText(this.placing, tile));
      }
      return;
    }
    const b = Game.buildingAt(tile.x, tile.y);
    if (b) {
      if ((e.shiftKey || this.upMode) && !Cat.bld[b.type].special) {   // Shift+клик или режим ⏫ на телефоне
        const up = Game.upgradeInfo(b);
        const newLook = up && !up.capped && Looks.newLook(b.type, up.target);
        if (Game.upgrade(b)) { this.floatText(el, newLook ? `✨ ур. ${b.level}` : `ур. ${b.level}`, 'gold'); this.renderMap(); this.renderAll(); }
        else this.toast(up && up.reason ? esc(Msg.reason(up.reason)) : 'Нельзя улучшить');
        return;
      }
      return this.showBuilding(b);
    }
    const g = Game.gather(tile);
    if (g) {
      Metrika.event('Город', 'собрано руками');
      this.floatText(el, `+${g.amt} ${Cat.res[g.res].icon}`);
      el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse');
      this.renderTop();
      Tutorial.tick();   // счётчик «Жми сюда · 2/3» — сразу
    }
  },

  placeHintText(type, tile) {
    const B = Cat.bld[type];
    if (Game.buildingAt(tile.x, tile.y)) return 'Клетка уже занята';
    if (tile.t === 'sea') return 'Это море';
    const where = B.terrain.map(t => Cat.terrain[t].name.toLowerCase()).join(' или ');
    if (!B.terrain.includes(tile.t)) return `Здесь ${Cat.terrain[tile.t].name.toLowerCase()}, а нужна ${where}`;
    if (B.coast && !tile.coast) return 'Нужна клетка у самого моря';
    return 'Сюда нельзя';
  },

  startPlacing(type, mode = 'logos') {
    this.placing = type;
    this.placingMode = mode;
    const B = Cat.bld[type];
    const where = B.terrain.map(t => Cat.terrain[t].name.toLowerCase()).join(' или ') + (B.coast ? ' у моря' : '');
    $('#placeHint').innerHTML = `<span>Куда поставить «${esc(Looks.name(type, 1))}»? Подходит: ${where}.<span class="desk-only"> <b>Esc</b> или правый клик — отмена, <b>Shift</b> — строить ещё.</span></span>
      <button class="btn small ghost mob-only rep ${this.placeRepeat ? 'on' : ''}" data-place-repeat title="Строить ещё такие же, пока хватает ресурсов (как Shift на компьютере)">🔁 ещё</button>
      <button class="btn small mob-only" data-cancel-place>Отмена</button>`;
    $('#placeHint').classList.remove('hidden');
    if (this.compact()) this.drawer(false);   // на телефоне панель уезжает — видна вся карта
    document.body.classList.add('placing');
    this.renderMap();
  },
  cancelPlacing() {
    if (!this.placing) return;
    this.placing = null;
    this.placingMode = 'logos';
    $('#placeHint').classList.add('hidden');
    document.body.classList.remove('placing');
    this.renderMap();
    this.renderPanel();
  },

  floatText(anchor, text, cls = '') {
    const r = anchor.getBoundingClientRect();
    const f = document.createElement('div');
    f.className = 'float ' + cls;
    f.textContent = text;
    f.style.left = (r.left + r.width / 2) + 'px';
    f.style.top = (r.top) + 'px';
    document.body.appendChild(f);
    setTimeout(() => f.remove(), 1000);
  },

  toast(msg) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = msg;
    let box = document.getElementById('toasts');
    if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
    box.appendChild(t);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => t.classList.add('out'), 3200);
    setTimeout(() => t.remove(), 3700);
  },

  // ---------------- общие фрагменты ----------------
  /** Показывать ли «⏳ станет обычным зданием»: уход по знанию — только когда эпоха этого знания уже наступила (не раскрывать будущее). */
  retireShown(B) { const r = B.retire; return !!r && (!r.tech || TECH_BY_ID[r.tech].epoch <= Game.state.epoch); },
  /** Что игрок получает (продажа здания): зелёные фишки «+N», без проверки «хватает ли». */
  gainHtml(res, logos = 0) {
    return Object.entries(res || {}).filter(([, v]) => v > 0).map(([k, v]) => `<span class="chip good" title="${Cat.res[k].name}: получите ${v}"><i>${Art.res(k)}</i>+${fmt(v)}</span>`).join('')
      + (logos ? `<span class="chip good logos" title="Логос: получите ${logos}"><i>λ</i>+${fmt(logos)}</span>` : '');
  },
  /** Термы и римский дом в окне здания: сколько домов у терм, тёплые ли; работает ли дом. */
  bathsHtml(b) {
    const B = BUILDINGS[b.type];
    if (b.type === 'thermae') {
      const n = Game.housesAround(b);
      return `<p class="small">Римских домов вокруг: <b>${n}</b> из 4 — их строят стороной к термам, не углом.</p>`
        + (b.cold ? `<p class="warn">Топка холодная: не хватает дерева или рук — дома вокруг не платят налогов.</p>` : '');
    }
    if (!B.near) return '';
    if (!Game.served(b)) return `<p class="warn">Без терм рядом дом не работает: в нём не живут и налогов не платят. Постройте термы стороной к нему.</p>`;
    return b.cold ? `<p class="warn">Термы рядом холодные — налогов нет, жители остаются. Нужны дерево и руки для топки.</p>` : '';
  },
  /** Предупреждения к продаже: что не поместится в склад (пропадёт) и какие дома перестанут работать (термы). */
  sellWarnHtml(sl) {
    const out = [];
    if (sl.over && Object.keys(sl.over).length) out.push(`Не поместится в склад и пропадёт: ${esc(Msg.resList(Object.entries(sl.over), ''))}.`);
    if (sl.orphans) out.push(`Римских домов рядом перестанут работать: ${sl.orphans} — без терм в них не живут и налогов не платят.`);
    return out.map(t => `<p class="warn small">⚠ ${t}</p>`).join('');
  },
  costHtml(cost, logos = 0) {
    const s = Game.state;
    let h = '';
    for (const [k, v] of Object.entries(cost || {})) {
      const have = Math.floor(s.res[k] || 0), lack = have < v;
      h += `<span class="chip cost ${lack ? 'lack' : ''}" title="${Cat.res[k].name}: нужно ${v}, есть ${have}${lack ? ` — не хватает ${Math.ceil(v - have)}` : ''}"><i>${Art.res(k)}</i>${fmt(v)}</span>`;
    }
    if (logos) {
      const lack = s.logos < logos;
      h += `<span class="chip cost logos ${lack ? 'lack' : ''}" title="Логос: нужно ${logos}, есть ${Math.floor(s.logos)}${lack ? ` — не хватает ${Math.ceil(logos - s.logos)}. Логос дают карточки.` : ''}"><i>λ</i>${fmt(logos)}</span>`;
    }
    return h;
  },
  prodChips(p) {
    let h = '';
    for (const [k, v] of Object.entries(p)) h += `<span class="chip ${v < 0 ? 'bad' : 'good'}" title="${Cat.res[k].name}: ${v < 0 ? 'расход' : 'производство'} ${num(Math.abs(v))} в секунду"><i>${Art.res(k)}</i>${v > 0 ? '+' : ''}${num(v)}/с</span>`;
    return h;
  },
  /** Что изменится при улучшении: «было → станет» по каждому выпуску, местам, складу, работникам. */
  upgradeDeltaHtml(b, target) {
    const B = Cat.bld[b.type], fx = Game.fx || Game.effects();
    const now = Game.prodOf(b, fx), next = Game.prodOf(b, fx, target);
    const chip = (cls, ic, a, z, unit = '') => `<span class="chip ${cls}"><i>${ic}</i>${a} → <b>${z}</b>${unit}</span>`;
    let h = '';
    for (const k of Object.keys(next)) h += chip(next[k] < 0 ? 'bad' : 'good', Art.res(k), num(now[k] || 0), num(next[k]), '/с');
    if (B.cap) h += chip('good', '👥', Game.houseCapOf(b, fx), Game.houseCapOf(b, fx, target), ' мест');
    if (B.storage) h += chip('good', Art.svg('store0'), '+' + Game.storageOf(b), '+' + Game.storageOf(b, target), ' склад');
    if (B.logosBonus) { const lb = L => Math.round((B.logosBonus + (B.logosBonusPerLevel || 0) * (L - 1)) * 100); h += chip('good', 'λ', '+' + lb(b.level) + '%', '+' + lb(target) + '%', ' за карточки'); }
    const w0 = Game.workersOf(b), w1 = Game.workersOf({ type: b.type, level: target });
    if (w1 !== w0) h += chip('muted', '⚒', w0, w1, ' ' + plural(w1, 'работник', 'работника', 'работников'));
    return h;
  },
  /** Что даёт здание на уровне L (с учётом бонусов). */
  outputHtml(b, level = b.level) {
    const B = Cat.bld[b.type];
    const fx = Game.fx || Game.effects();
    let h = this.prodChips(Game.prodOf(b, fx, level));
    const tr = Game.tradeOf(b, fx, level);
    if (tr) h += `<span class="chip trade" title="${esc(Cat.bld[b.type].tradeNote || '')}">⇄ ${Object.entries(tr).map(([k, v]) => `<i>${Art.res(k)}</i>${v > 0 ? '+' : ''}${num(v)}`).join(' ')}/с</span>`;
    if (B.fuel) h += Object.entries(B.fuel).map(([k, v]) => `<span class="chip" title="Топка гипокауста: ${esc(Cat.res[k].name.toLowerCase())} в секунду (по силе рук)"><i>🔥</i><i>${Art.res(k)}</i>−${num(v)}/с</span>`).join('');
    if (B.cap) h += `<span class="chip good" title="Места для жителей"><i>👥</i>${Game.houseCapOf(b, fx, level)} мест</span>`;
    if (B.storage) h += `<span class="chip good" title="Прибавка к вместимости складов"><i>${Art.svg('store0')}</i>+${Game.storageOf(b, level)}</span>`;
    if (B.logosBonus) h += `<span class="chip good" title="Бонус к Логосу за карточки"><i>λ</i>+${Math.round((B.logosBonus + (B.logosBonusPerLevel || 0) * (level - 1)) * 100)}% за карточки</span>`;
    if (B.workers && Game.workersOf({ type: b.type, level })) { const w = Game.workersOf({ type: b.type, level }); h += `<span class="chip muted" title="Сколько жителей нужно, чтобы здание работало в полную силу"><i>⚒</i>${w} ${plural(w, 'работник', 'работника', 'работников')}</span>`; }
    return h;
  },
  riteIcon(R) { return Looks.riteIcon(R); },
  techIcon(T) { return Looks.techIcon(T); },
  reasonHtml(st) { return st && st.reason && !st.ok ? `<div class="item-lock">${esc(Msg.reason(st.reason))}</div>` : ''; },
  pediaBtn(id) { return `<button class="q" data-pedia="${id}" title="Кипропедия">?</button>`; },
  /** «?» с подписью — справка обо всём разделе, а не о соседней карточке. */
  pediaAbout(id, text) { return `<button class="q q-wide" data-pedia="${id}" title="Кипропедия">? ${esc(text)}</button>`; },
  /** Описание знания или обряда: рассказ и что даёт — отдельно (на телефоне рассказа нет, а «что даёт» — целиком). */
  descHtml(lore, fx) { return `<div class="item-desc">${lore ? `<span class="d-lore">${esc(lore)} </span>` : ''}<span class="d-fx">${esc(fx)}</span></div>`; },
  /** Какое изученное знание сделало здание этого типа устаревшим. */
  retiringTechName(type) {
    const T = Game.retiringTech(type);
    return T ? Cat.tech[T.id].name : '';
  },

  // ---------------- боковая панель ----------------
  renderPanel() {
    const p = $('#panel');
    const html = this['panel_' + this.tab]();
    if (html === this.lastPanel) return;   // без лишних перерисовок — клики не теряются
    this.lastPanel = html;
    const scroll = p.scrollTop;
    p.dataset.tab = this.tab;
    p.innerHTML = html;
    p.scrollTop = scroll;
    if (typeof Tutorial !== 'undefined') Tutorial.update();   // кнопка под стрелкой обучения пересоздана
  },

  panel_build() {
    let normal = '', specials = '';
    for (const [type, B] of Object.entries(Cat.bld)) {
      const st = Game.buildStatus(type);
      if (st.hidden) continue;
      const icon = Looks.icons(type, 1)[0], name = Looks.name(type, 1);
      const n = Game.count(type);
      const head = `<div class="item-ic">${Art.svg(icon)}</div><div class="item-body">
          <div class="item-title">${esc(name)}${!B.special && n ? ` <small>×${n}</small>` : ''} ${this.pediaBtn('b:' + type)}</div>`;
      if (B.special) {
        let body;
        if (st.locked) body = `<div class="item-lock">🔒 ${esc(Msg.reason(st.reason))}</div>`;
        else if (st.done) body = `<div class="item-done">✓ Построено</div>`;
        else if (st.stashed && st.into) body = `<div class="item-stash">📦 На складе. Эпоха чуда прошла — поставить можно бесплатно, но уже как «${esc(Cat.form(st.into).name)}» ${st.level}-го уровня.</div>`;
        else if (st.stashed) body = `<div class="item-stash">📦 На складе — бонус не действует, пока чудо не стоит в городе. Поставить можно бесплатно.</div>`;
        else if (st.upgrade) {
          body = `<div class="item-effect">${esc(B.desc)}</div>
            <div class="chips">${this.costHtml(st.cost, st.logos)}${st.logos ? '' : '<span class="chip muted">без λ</span>'}</div>
            ${this.reasonHtml(st)}`;
        }
        else {
          // эффект чуда иконками не передать — здесь текст нужен
          body = `<div class="item-effect">${esc(B.desc)}</div>
            <div class="chips">${this.costHtml(st.cost, st.logos)}${st.logos ? '' : '<span class="chip muted">без λ</span>'}</div>
            ${this.reasonHtml(st)}`;
        }
        if (this.retireShown(B) && !st.locked && !st.into) body += `<div class="item-retire">⏳ ${esc(Msg.retireNote(B.retire))}</div>`;
        specials += `<div class="item sp ${st.ok || st.done ? '' : 'disabled'} ${this.placing === type ? 'selected' : ''}" data-sp="${type}">${head}${body}</div>
          ${st.locked || st.done ? '' : `<button class="btn small gold ${st.ok ? '' : 'off'}" data-build="${type}">${st.stashed ? 'Поставить' : st.upgrade ? 'Улучшить' : 'Строить'}</button>`}</div>`;
      } else {
        normal += `<div class="item ${st.ok ? '' : 'disabled'} ${this.placing === type ? 'selected' : ''}">${head}
          ${B.note ? `<div class="item-note">${esc(B.note)}</div>` : ''}
          ${st.locked ? `<div class="item-lock">🔒 ${esc(Msg.reason(st.reason))}</div>` :
            `<div class="chips">${this.costHtml(st.cost)}</div><div class="chips">${this.outputHtml({ type, level: 1 })}</div>${this.reasonHtml(st)}`}
          </div>
          ${st.locked ? '' : `<button class="btn small ${st.ok ? '' : 'off'}" data-build="${type}">Строить</button>`}
        </div>`;
      }
    }
    return `${normal}<h3>Чудеса древнего Кипра <small>по одному каждого</small></h3>${specials}`;
  },

  /** Раскрывающийся блок, который помнит, открыт ли он. */
  fold(id, title, inner, defOpen = false) {
    const open = id in this.folds ? this.folds[id] : defOpen;
    return `<details class="fold" data-fold="${id}" ${open ? 'open' : ''}><summary>${title}</summary><div class="fold-body">${inner}</div></details>`;
  },

  techCard(T) {
    const s = Game.state, st = Game.techStatus(T);
    let body;
    if (st.learned) {
      const how = (s.techPath || {})[T.id];
      body = `<div class="item-done">✓ ${how && T.paths ? esc(T.paths[how][0]) : 'Изучено'}</div>`;
    } else if (st.locked) body = `<div class="item-lock">🔒 ${esc(Msg.reason(st.reason))}</div>`;
    else {
      const lab = Game.techStatus(T, 'labor');
      const P = T.paths || { logos: ['За λ', ''], labor: ['Трудом', ''] };
      const opt = (mode, tag, cls, stt, btn) => `<div class="fork-opt ${cls} ${stt.ok ? '' : 'poor'}">
          <div class="fork-h"><span class="fork-tag">${tag}</span><b>${esc(P[mode][0])}</b></div>
          ${P[mode][1] ? `<div class="fork-d">${esc(P[mode][1])}</div>` : ''}
          <div class="fork-row"><div class="chips">${this.costHtml(stt.cost, stt.logos)}</div>
            <button class="btn small ${mode === 'logos' ? 'gold' : ''} ${stt.ok ? '' : 'off'}" data-tech="${T.id}" data-mode="${mode}">${btn}</button></div>
        </div>`;
      body = `<div class="fork">${opt('logos', '🧠<span class="ft-w"> С умом</span>', 'wise', st, 'Изучить')}<div class="fork-or">или</div>${opt('labor', '💪<span class="ft-w"> Через силу</span>', 'force', lab, 'Осилить')}</div>`;
    }
    return `<div class="item tech ${st.learned ? 'learned' : ''}">
      <div class="item-ic">${this.techIcon(T)}</div>
      <div class="item-body"><div class="item-title">${esc(T.name)} ${this.pediaBtn('t:' + T.id)}</div>${st.learned ? '' : this.descHtml(T.lore, T.fx)}${body}</div>
    </div>`;
  },

  panel_tech() {
    const s = Game.state;
    // сверху — текущая эпоха: что можно изучить, потом закрытое; изученное и прошлые эпохи — внизу, под катом
    const cur = Cat.techs.filter(t => t.epoch === s.epoch);
    const rank = T => { const st = Game.techStatus(T); return st.learned ? 2 : st.locked ? 1 : 0; };
    const open = cur.filter(T => rank(T) < 2).sort((a, b) => rank(a) - rank(b));
    const done = cur.filter(T => rank(T) === 2);
    let h = `<h3>${esc(Cat.epochs[s.epoch].name)} <small>${done.length}/${cur.length}</small> ${this.pediaBtn('a:techs')}</h3>`;
    h += open.map(T => this.techCard(T)).join('') || '<div class="item-done">✓ Все знания эпохи изучены</div>';
    if (done.length) h += this.fold('done' + s.epoch, `Изучено в эту эпоху · ${done.length}`, done.map(T => this.techCard(T)).join(''));
    for (let e = s.epoch - 1; e >= 0; e--) {
      const list = Cat.techs.filter(t => t.epoch === e);
      if (list.length) h += this.fold('past' + e, `${esc(Cat.epochs[e].name)} · ${list.filter(t => Game.hasTech(t.id)).length}/${list.length}`, list.map(T => this.techCard(T)).join(''));
    }
    return h;
  },

  riteCard(R) {
    const s = Game.state, st = Game.ritualStatus(R), left = s.buffs[R.id];
    const btn = st.cd ? `<button class="btn small off" data-rite="${R.id}" title="Можно снова через ${fmtWait(st.cd)}">⏳ ${fmtWait(st.cd)}</button>`
      : R.buff && left ? `<button class="btn small extend ${st.ok ? '' : 'off'}" data-rite="${R.id}">＋${Math.round(Game.ritualDur(R) / 60)} мин</button>`
      : `<button class="btn small gold ${st.ok ? '' : 'off'}" data-rite="${R.id}">${R.instant ? 'Собрать' : 'Начать'}</button>`;
    const mm = left ? `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}` : '';
    return `<div class="item rite ${left ? 'active' : ''} ${st.ok || left ? '' : 'disabled'}">
      <div class="item-ic">${this.riteIcon(R)}</div>
      <div class="item-body"><div class="item-title">${esc(R.name)}${left ? ` <span class="rite-live">идёт · ${mm}</span>` : ''}</div>
        ${this.descHtml(Looks.riteDesc(R, 'lore'), Looks.riteDesc(R, 'fx'))}
        ${st.hidden ? `<div class="item-lock">Обряд сменился новым — идущее благословение доиграет до конца</div>`
          : st.locked ? `<div class="item-lock">🔒 ${esc(Msg.reason(st.reason))}</div>` : `<div class="chips">${this.costHtml(st.cost, st.logos)}${!st.logos ? '<span class="chip muted">без λ</span>' : ''}</div>
        ${st.cd ? '' : this.reasonHtml(st)}`}</div>
      ${st.locked || st.hidden ? '' : btn}
    </div>`;
  },

  panel_rites() {
    const s = Game.state;
    // «Сбор припасов» — не благословение, а мгновенная выдача: отдельно и сверху
    let h = `<div class="supply">${this.riteCard(Cat.rite.elders)}</div>`;
    h += `<h3>Обряды <small>благословения на время</small> ${this.pediaAbout('a:religion', 'об обрядах')}</h3>`;
    for (let e = s.epoch; e >= 0; e--) {
      // обряды, которые сменились новыми (стада → праздник лозы и оливы, звёзды → Утренняя звезда), прячем — если только они не идут прямо сейчас
      const list = Cat.rites.filter(r => r.epoch === e && !r.instant && (!Game.ritualStatus(r).hidden || s.buffs[r.id]));
      if (!list.length) continue;
      if (s.epoch > 0) h += `<div class="sub-h">${esc(Cat.epochs[e].name)}</div>`;
      h += list.map(R => this.riteCard(R)).join('');
    }
    return h;
  },

  panel_epoch() {
    const s = Game.state, E = Cat.epochs[s.epoch];
    const intro = this.compact() ? this.fold('intro' + s.epoch, '📜 Об эпохе', `<p>${E.intro}</p>`) : `<p>${E.intro}</p>`;   // телефон: длинный рассказ — под катом
    let h = `<div class="epoch-card"><div class="epoch-title">${esc(E.name)}</div><div class="epoch-years">${esc(E.sub)}</div>
      ${intro}${E.maxLevel ? `<div class="dim">Предел улучшения зданий в эту эпоху: ${E.maxLevel}-й уровень.</div>` : ''}</div>`;
    const reqs = Game.epochReqs();
    if (!reqs && !E.locked) h += `<div class="item-retire">⏳ Эпоха описана пока не вся: остальные знания и чудеса и переход дальше — в следующей версии. Пока растите город до ${E.maxLevel}-го уровня и осваивайте новые знания.</div>`;
    if (reqs) {
      const next = Cat.epochs[s.epoch + 1];
      const done = reqs.filter(r => r.ok).length;
      h += `<h3>Переход: ${esc(next.name)} <small>${done}/${reqs.length}</small></h3><ul class="reqs">`;
      for (const r of reqs) { const t = Msg.req(r); h += `<li class="${r.ok ? 'ok' : ''}"><span>${r.ok ? '✓' : '○'} ${esc(t.label)}</span><small>${esc(t.have)}</small></li>`; }
      h += `</ul>`;
      const retiring = Game.retiringNext();
      if (retiring.length) h += `<div class="item-retire">⏳ При переходе чудеса этой эпохи станут обычными зданиями: ${retiring.map(([t, into, level, stashed]) =>
        `«${esc(Cat.bld[t].name)}» → ${esc(Msg.formName(into, s.epoch + 1).toLowerCase())} ${level}-го уровня${stashed ? ' (со склада — когда поставите)' : ''}`).join('; ')}. Бонусы чудес пропадут.</div>`;
      h += `<button class="btn wide gold" data-advance ${reqs.every(r => r.ok) ? '' : 'disabled'}>${next.locked ? 'Завершить эпоху' : 'Перейти в новую эпоху'}</button>
        <div class="hint dim">Ресурсы и λ за переход списываются. Цены выше вместимости складов требуют больших складов.</div>`;
    }
    h += `<h3>Хронология</h3><ol class="timeline">`;
    Cat.epochs.forEach((ep, i) => {
      h += `<li class="${i < s.epoch ? 'past' : i === s.epoch ? 'now' : ''} ${ep.locked ? 'future' : ''}"><b>${esc(ep.name)}${ep.locked ? ' · скоро' : ''}</b><small>${esc(ep.sub)}</small></li>`;
    });
    h += `<li class="future"><b>Византия и дальше…</b><small>дальше по истории Кипра</small></li></ol>`;
    const st = s.stats;
    h += `<h3>Летопись</h3><div class="statline">Логоса заработано в этой игре: <b>${Math.floor(s.logosEarned)}</b> · поймано коз и вакханок: <b>${st.goats || 0}</b> · слов выучено: <b>${Decks.learnedCount(Learn.state)}</b>
      <button class="link" data-school="ov">📚 подробнее об учёбе</button></div>
      <h3>Игра</h3>${s.tutorial && !s.tutorial.on && !s.tutorial.offer && !s.tutorial.finished ? `<button class="btn small ghost" data-tut-restart>🎓 Пройти обучение «${esc(Cat.tutorial.name)}»</button> ` : ''}<button class="btn small ghost" data-school="reset">🏛️ Новая игра…</button>
      <div class="hint dim">Город начнётся заново, а колоды и выученные слова сохранятся.</div>`;
    if (this.dev) h += `<div class="dev"><b>dev:</b> <button class="btn small" data-dev="logos">+500 λ</button> <button class="btn small" data-dev="res">+1000 ресурсов</button> <button class="btn small" data-dev="goat">коза</button> <button class="btn small" data-dev="raid">набег</button></div>`;
    return h;
  },

  onPanelClick(e) {
    let t = e.target.closest('button'), fromCard = false;
    if (!t && this.compact()) {   // телефон: вся карточка здания или чуда — кнопка «Строить»
      const it = e.target.closest('.item');
      t = it && it.querySelector('[data-build]');
      fromCard = !!t;
    }
    if (!t) return;
    if (t.dataset.pedia) return Pedia.open(t.dataset.pedia);
    if (t.dataset.build) {
      const type = t.dataset.build, mode = t.dataset.mode || 'logos';
      const st = Game.buildStatus(type, mode);
      if (!st.ok) return this.toast(esc(Msg.reason(st.reason) || 'Нельзя построить'));
      if (st.upgrade) {   // улучшение чуда встаёт на место старого — клетку выбирать не нужно
        if (fromCard) {   // телефон: касание карточки не тратит ресурсы — сначала окно чуда с ценой и кнопкой «Улучшить»
          const from = BUILDINGS[type].upgradeOf, base = Game.state.buildings.find(b => b.type === from);
          if (base) return this.showBuilding(base);
          return this.confirmModal(`Улучшить «${esc(Cat.bld[from].name)}» (оно на складе) до «${esc(Cat.bld[type].name)}»?</p>
            <p>${esc(Cat.bld[type].desc)}</p><div class="chips">${this.costHtml(st.cost, st.logos)}</div><p>`, 'Улучшить',
            () => { if (Game.upgradeWonder(type)) { this.toast(`✨ ${esc(Cat.bld[type].name)}!`); this.renderMap(); this.renderAll(); } });
        }
        if (Game.upgradeWonder(type)) { this.toast(`✨ ${esc(Cat.bld[type].name)}!`); this.renderMap(); this.renderAll(); }
        return;
      }
      // на компьютере второй клик по выбранному отменяет; на телефоне панель уехала — касание всегда «строить»
      if (this.placing === type && this.placingMode === mode && !this.compact()) this.cancelPlacing(); else this.startPlacing(type, mode);
      return this.renderPanel();
    }
    if (t.dataset.rite) {
      const st = Game.ritualStatus(Cat.rite[t.dataset.rite]);
      if (!st.ok) return this.toast(esc(Msg.reason(st.reason) || 'Сейчас нельзя'));
      const r = Game.perform(t.dataset.rite);
      if (r != null) { const R = Cat.rite[t.dataset.rite]; this.toast(`${R.icon} ${esc(R.name)}: <b>${esc(Msg.riteResult(r))}</b>`); this.renderMap(); this.renderAll(); }
      return;
    }
    if (t.dataset.tech) {
      const mode = t.dataset.mode || 'logos';
      const st = Game.techStatus(Cat.tech[t.dataset.tech], mode);
      if (!st.ok) return this.toast(esc(Msg.reason(st.reason) || 'Нельзя изучить'));
      if (Game.research(t.dataset.tech, mode)) { this.toast(`📜 Изучено: ${esc(Cat.tech[t.dataset.tech].name)}`); this.renderMap(); this.renderAll(); }
      return;
    }
    if (t.hasAttribute('data-advance')) {
      if (Game.advanceEpoch()) { this.renderMap(); this.renderAll(); this.showEpoch(); }
      return;
    }
    if (t.dataset.school) return School.open(t.dataset.school);
    if (t.hasAttribute('data-tut-restart')) { Tutorial.start(); this.lastPanel = null; return this.renderPanel(); }
    if (t.dataset.dev === 'logos') Game.addLogos(500);
    if (t.dataset.dev === 'res') for (const k of RES_KEYS) Game.state.res[k] += 1000;
    if (t.dataset.dev === 'goat') Game.state.timers.goat = 0;
    if (t.dataset.dev === 'raid') Game.raid();
    if (t.dataset.dev) this.renderAll();
  },

  renderLog() {
    const el = $('#log');
    if (!el) return;
    el.innerHTML = Game.state.log.slice(0, 4).map(l => `<span>${esc(this.logText(l))}</span>`).join('');
  },
  /** Текст записи летописи. */
  logText(e) {
    return Msg.log(e, { newLook: (type, level, epoch) => Looks.newLook(type, level, epoch), name: (type, level, epoch) => Looks.name(type, level, epoch) });
  },

  // ---------------- окна ----------------
  /** sticky — окно закрывается только своими кнопками (не кликом мимо и не Esc): первый экран нового игрока. */
  showModal(html, { small = false, noX = false, sticky = false } = {}) {
    if (this.modalLocked) return;   // вкладка остановлена — поверх ничего не открываем
    this.modalSticky = sticky;
    $('#modalBox').className = 'modal-box' + (small ? ' small' : '');
    // телефон: окно на весь экран, закрыть — крестиком в углу (на компьютере крестика нет: там Esc и клик мимо)
    $('#modalBox').innerHTML = (noX ? '' : '<button class="m-x mob-only" data-action="close" title="Закрыть">✕</button>') + html;
    $('#modal').classList.remove('hidden');
  },
  closeModal() {
    if (this.modalLocked) return;
    $('#modal').classList.add('hidden'); this.modalBuilding = null;
    const next = this.afterModal; this.afterModal = null;
    if (next) next();
    if (typeof Tutorial !== 'undefined') Tutorial.afterOverlay();   // финал обучения, если он ждал, пока закроют окно
  },

  showBuilding(b) {
    this.modalBuilding = b;
    const B = Cat.bld[b.type];
    const icon = Looks.icons(b.type, b.level)[0];
    let h = `<div class="mb-head"><div class="mb-ic">${Art.svg(icon)}</div><div><h2>${esc(Looks.name(b.type, b.level))} ${this.pediaBtn('b:' + b.type)}</h2>
      <div class="dim">${B.special ? 'Чудо древнего Кипра' : `Уровень ${b.level} из ${Game.maxLevel(b.type)} возможных в эту эпоху`}</div></div></div>`;
    if (B.special) {
      const upT = Object.keys(BUILDINGS).find(t => BUILDINGS[t].upgradeOf === b.type), upSt = upT && Game.buildStatus(upT);
      h += `<p>${esc(B.desc)}</p>${this.retireShown(B) ? `<p class="item-retire">⏳ ${esc(Msg.retireNote(B.retire))}</p>` : ''}`;
      if (upSt && !upSt.hidden) h += `<div class="upgrade lv-logos"><div class="up-head"><b>✨ Улучшить до «${esc(Cat.bld[upT].name)}»</b></div>
          <div class="small">${esc(Cat.bld[upT].desc)}</div>
          ${upSt.locked ? `<div class="item-lock">🔒 ${esc(Msg.reason(upSt.reason))}</div>` : `<div class="up-cost"><span class="dim">Цена</span> <span class="chips">${this.costHtml(upSt.cost, upSt.logos)}</span></div>
          ${upSt.reason ? `<div class="item-lock">${esc(Msg.reason(upSt.reason))}</div>` : ''}
          <button class="btn gold" data-action="wonder-up" data-type="${upT}" ${upSt.ok ? '' : 'disabled'}>Улучшить</button>`}</div>`;
      h += `<p class="lore">${B.lore}</p>
        <p class="dim small">Чудо можно убрать на склад и поставить в другое место бесплатно. Пока оно на складе, его бонус не действует.</p>`;
    } else {
      const rb = Game.rebuildInfo(b), sl = Game.sellInfo(b);
      h += '<div class="mb-cols"><div class="mb-col">';
      if (rb) {
        h += `<div class="upgrade obsolete"><div class="up-head"><b>🔄 Устарело</b></div>
          <p class="small">После знания «${esc(this.retiringTechName(b.type))}» это здание больше не работает. Перестройте его — уровень сохранится — или продайте.
          <a href="#" data-pedia="a:epochs">Как устроены перемены</a></p>
          <div class="up-cost"><span class="dim">Перестроить в «${esc(Msg.formName(rb.into, Game.state.epoch))}» ${b.level}-го уровня</span> <span class="chips">${this.costHtml(rb.cost, 0)}</span></div>
          ${rb.reason ? `<div class="item-lock">${esc(Msg.reason(rb.reason))}</div>` : ''}
          <p class="small fate-tip">🔄 Его судьба — перестройка: уровень сохранится.</p>
          <div class="mb-actions"><button class="btn gold rebuild-loud" data-action="rebuild" ${rb.ok ? '' : 'disabled'}>🔄 Перестроить</button>
          <button class="btn ghost" data-action="sell">Продать: <span class="chips">${this.gainHtml(sl.res, sl.logos)}</span></button></div>${this.sellWarnHtml(sl)}</div>`;
      } else if (Game.sunsetType(b.type)) {   // доживает: работает, но не улучшается — можно продать
        h += `<div class="upgrade obsolete sunset"><div class="up-head"><b>⏳ Доживает</b></div>
          <p class="small">После знания «${esc(this.retiringTechName(b.type))}» здание ещё работает${Game.scaleOf(b.type) < 1 ? ', но слабее' : ''}; новых таких не строят, а это не улучшается. Его можно продать.${b.type === 'house' ? ' Новое жильё — римские дома у терм.' : ''}
          <a href="#" data-pedia="a:epochs">Как устроены перемены</a></p>
          <p class="small fate-tip">💰 Его судьба — продажа: вернётся весь λ уровней и половина ресурсов.</p>
          <div class="mb-actions"><button class="btn sell-loud" data-action="sell">💰 Продать: <span class="chips">${this.gainHtml(sl.res, sl.logos)}</span></button></div>${this.sellWarnHtml(sl)}</div>`;
      }
      h += `<div class="sect">Сейчас</div><div class="chips">${this.outputHtml(b)}</div>`;
      h += this.bathsHtml(b);
      if (b.idle) h += `<p class="warn">Простаивает: не хватает сырья.</p>`;
      if (b.rest === 'full') h += `<p class="rest">Отдыхает: всё, что здание даёт, уже не помещается в склады — сырьё не тратится.</p>`;
      if (b.rest === 'part') h += `<p class="rest">Часть того, что здание даёт, уже не помещается в склады — сырья уходит меньше.</p>`;
      if (b.rest === 'wait') { const ins = Object.keys(Game.baseProd(b.type)).filter(k => Game.baseProd(b.type)[k] < 0);
        h += `<p class="rest">Ждёт излишка: ${esc(ins.map(k => `${Cat.res[k].name.toLowerCase()} берёт, только пока на складе больше ${Game.keepPct(k)}% вместимости`).join('; '))}.</p>`; }
      h += this.keepHtml(b);
      h += '</div><div class="mb-col">';
      const up = rb ? null : Game.upgradeInfo(b);
      if (up) {
        h += `<div class="upgrade ${up.logos ? 'lv-logos' : ''}">`;
        if (up.capped) h += `<div class="dim">${esc(Msg.reason(up.reason))}</div>`;
        else {
          h += `<div class="up-head"><b>Улучшение до ${up.target}-го уровня</b> <span class="up-x" title="Во сколько раз вырастет выпуск">×${num(Game.levelStepOf(b.type, up.target))}</span></div>
            <div class="chips">${this.upgradeDeltaHtml(b, up.target)}</div>
            <div class="up-cost"><span class="dim">Цена</span> <span class="chips">${this.costHtml(up.cost, up.logos)}</span></div>
            ${up.reason ? `<div class="item-lock">${esc(Msg.reason(up.reason))}</div>` : ''}
            <button class="btn ${up.logos ? 'gold' : ''}" data-action="upgrade" ${up.ok ? '' : 'disabled'}>Улучшить <kbd>U</kbd></button>`;
        }
        h += `</div>`;
      }
      h += '</div></div>';
    }
    // устаревшее и доживающее здание продают кнопкой выше; рабочее — внизу, с подтверждением (вернётся только половина ресурсов)
    const plainSell = !B.special && !Game.obsoleteType(b.type) && !Game.sunsetType(b.type);
    h += `<div class="mb-actions">${B.special ? '<button class="btn ghost small" data-action="stash">📦 Убрать на склад</button>' : plainSell ? '<button class="btn ghost danger small" data-action="sell-ask">💰 Продать…</button>' : ''}
      <button class="btn ghost small" data-action="close">Закрыть</button></div>`;
    this.showModal(h);
  },

  /** «Запас на складе» в окне гавани: сколько меди и амфор (KEEP_RES) гавань не трогает — по ползунку на ресурс, который она сейчас берёт. */
  keepHtml(b) {
    const B = BUILDINGS[b.type], p = Game.baseProd(b.type), ks = [];
    if (B.inKeep) for (const k of Object.keys(p)) if (p[k] < 0 && KEEP_RES.includes(k)) ks.push(k);
    if (B.trade && B.trade.keep && Game.state.techs.includes(B.trade.tech)) for (const k of Object.keys(B.trade.in)) if (KEEP_RES.includes(k) && !ks.includes(k)) ks.push(k);
    if (!ks.length) return '';
    const what = { copper: 'медь вывозит', amphora: 'амфоры продаёт' };
    return `<div class="sect">Запас на складе</div>
      <p class="small dim">Этот запас гавань не трогает: ${ks.map(k => what[k]).join(', а ')}, только когда на складе больше. По умолчанию — ${BALANCE.keepPct}% вместимости.</p>
      ${ks.map(k => `<label class="keep-row"><i>${Art.res(k)}</i><span>${esc(Cat.res[k].name)}</span>
        <input type="range" min="0" max="100" step="5" value="${Game.keepPct(k)}" data-keep="${k}" aria-label="Запас: ${esc(Cat.res[k].name)}"><output>${Game.keepPct(k)}%</output></label>`).join('')}`;
  },
  /** Игру в этом браузере перезаписала другая вкладка: здесь всё остановлено, осталась одна кнопка — загрузить свежую. */
  showTakenOver() {
    this.lockWith(`<div class="epoch-modal"><h2>🗂️ Игра открыта в другой вкладке</h2>
      <p>В другой вкладке этого браузера игра ушла вперёд — или там начали новую. Эта вкладка остановлена
      и больше ничего не сохраняет, чтобы не затереть свежую игру старой.</p>
      <div class="em-actions"><button class="btn gold" data-action="reload">Загрузить свежую игру</button></div></div>`);
  },
  /** Окно, которое не закрыть: поверх всего, учёба закрыта, остаются только его кнопки (другая вкладка, «браузер устарел»). */
  lockWith(html) {
    if (this.modalLocked) return;
    if (Study.open) { Study.open = false; clearTimeout(Study.timer); $('#study').classList.add('hidden'); }
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    this.modalBuilding = null; this.afterModal = null;
    this.showModal(html, { small: true, noX: true });
    this.modalLocked = true;
  },

  showAway(a) {
    const mins = Math.round(a.seconds / 60);
    const dur = mins >= 60 ? `${Math.floor(mins / 60)} ч ${mins % 60} мин` : `${Math.max(1, mins)} мин`;
    const list = Object.entries(a.gained).map(([k, v]) => `<span class="chip good"><i>${Art.res(k)}</i>+${fmt(v)}</span>`).join(' ');
    this.showModal(`<div class="epoch-modal"><h2>С возвращением!</h2>
      <p>Вас не было ${dur}. Поселение продолжало работать${a.halved ? `: первые ${a.fullMin || 5} минут — в полную силу, потом — ${!a.rate || a.rate === .5 ? 'вполовину' : `на ${Math.round(a.rate * 100)}%`}` : ''}.</p>
      ${list ? `<div class="chips away">${list}</div>` : '<p class="dim">Ничего не прибавилось: склады полны или производить пока нечему.</p>'}
      ${a.pop > 0 ? `<p>👥 Пришло жителей: ${a.pop}</p>` : ''}
      ${Game.state.ship ? `<p>${Cat.ship.icon} У причала ждёт ${a.ship ? 'пришедший без вас ' : ''}купеческий корабль — нажмите на него на карте.</p>` : ''}
      ${a.ended && a.ended.length ? `<p class="dim">✨ Закончились благословения: ${a.ended.map(id => esc(Cat.rite[id] ? Cat.rite[id].name : id)).join(', ')}.</p>` : ''}
      ${a.raid ? (a.raid.shielded ? '<p class="how">🧱 Пока вас не было, налетели «народы моря», но Циклопические стены их отбили.</p>'
        : `<p class="how">${a.raid.tribute ? `Под конец: ${Msg.tributeLine(a.raid, false)}${a.raid.lost.length ? ':' : '.'}`
          : `⚔️ Под конец налетели «народы моря» и унесли ${Math.round(a.raid.pct * 100)}% запасов:`}</p>
          <div class="chips away">${a.raid.lost.map(([k, v]) => `<span class="chip bad"><i>${Art.res(k)}</i>−${fmt(v)}</span>`).join(' ')}</div>`) : ''}
      <div class="em-actions"><button class="btn gold" data-action="close">Продолжить</button></div></div>`);
  },

  /** Окно корабля: что просит, что даёт; сделки (груз или монеты) — до shipRules().deals за стоянку, «Отправление». */
  showShip() {
    const st = Game.shipStatus();
    if (!st) return this.toast('Корабль уже ушёл');
    const sh = st.ship, give = Object.entries(sh.give).map(([k, v]) => `<span class="chip good"><i>${Art.res(k)}</i>+${fmt(v)}</span>`).join('');
    const lock = (ok, reason) => ok ? '' : `<div class="item-lock">${esc(Msg.reason(reason))}</div>`;
    // груз (или несколько на выбор — с Гаванью Нового Пафоса и Сараями Китиона) и монеты: у каждого своя строка и своя кнопка
    // строка груза: название и кнопка — сверху, пояснение, потом «что отдаём → что получаем» (на узком экране кнопка не съезжает вниз)
    const pack = (name, about, cost, btn) => `<div class="ship-pack">
        <div class="sp-head"><b>${name}</b>${btn}</div><div class="sp-about dim">${about}</div>
        <div class="ship-deal"><span class="chips">${cost}</span><span class="arrow">→</span><span class="chips">${give}</span></div>`;
    const deal = (o, i) => { const P = Cat.ship.packs[o.pack];
      return pack(esc(P[0]), esc(P[1]) + '.', this.costHtml(o.want), `<button class="btn gold small" data-action="ship-load" data-alt="${i}" ${o.ok ? '' : 'disabled'}>Отгрузить</button>`)
        + `${lock(o.ok, o.reason)}</div>`; };
    const nOff = st.offers.length;
    const n = st.deals.left, done = st.deals.done;
    this.showModal(`<div class="ship-modal"><div class="dim">Гавань · ${esc(Cat.ship.name)}</div>
      <h2>${Art.svg('ship', 'inl')} ${nOff > 1 ? `${['', '', 'Два', 'Три', 'Четыре', 'Пять'][nOff]} груза на выбор` : esc(Cat.ship.packs[sh.pack][0])} ${this.pediaBtn('a:ships')}</h2>
      <p>Кормчий платит папирусом — его на Кипре не делают, его везут из Египта. Ждёт, пока не отправите.
        Сделок осталось: <b>${n} из ${st.deals.max}</b>${done ? ` (уже ${done})` : ''} — после последней корабль отчалит сам.</p>
      ${st.offers.map(deal).join('')}
      ${pack('Купить у кормчего', `те же ${fmt(sh.give.papyrus)} папируса — за монеты.`, this.costHtml(st.buy.cost),
        `<button class="btn small" data-action="ship-buy" ${st.buy.ok ? '' : 'disabled'}>Купить</button>`)}${lock(st.buy.ok, st.buy.reason)}</div>
      <div class="em-actions"><button class="btn ${done ? 'gold' : 'ghost'}" data-action="ship-off">⛵ Отправление</button></div>
      <div class="hint dim">${done ? '' : 'Отправить без сделок — без штрафа. '}Следующий корабль придёт через ${Game.shipRules().every / 60} ${plural(Game.shipRules().every / 60, 'минуту', 'минуты', 'минут')} после отправления.</div></div>`, { small: true });
  },

  /** Окно эпохи: новая эпоха — или first: новая игра поверх прежней (игрок игру уже знает — только рассказ о начале пути;
   *  совсем новому игроку — другой первый экран, Tutorial.showWelcome). */
  showEpoch(first = false) {
    const s = Game.state, E = Cat.epochs[s.epoch];
    // картинки эпохи: круглая хижина, поле, козий загон и крестообразный идол на алтаре (святилище богини плодородия)
    const vignette = first ? `<div class="em-vignette">${['house', 'field', 'goatpen'].map(t => Art.svg(Looks.icons(t, 1)[0])).join('')}${Art.svg('shrine1')}</div>` : '';
    let h = `<div class="epoch-modal"><div class="meander"></div>
      <div class="dim">${first ? 'Новая игра · начало пути' : 'Новая эпоха'}</div>
      <h2>${esc(E.name)}</h2><div class="epoch-years">${esc(E.sub)}</div>${vignette}
      ${first ? `<p class="story">${esc(Cat.tutorial.story)}</p>` : ''}<p>${E.intro}</p>`;
    if (first) h += `<p class="how">📚 Город начинается заново, а выученные слова, колоды и настройки учёбы — с вами.</p>`;
    const retired = first ? [] : (s.log || []).filter(e => e.k === 'retired' && e.p.epoch === s.epoch);
    if (retired.length) h += `<p class="how">🏛️ ${retired.map(e => esc(Msg.retiredLine(e.p.from, e.p.into, e.p.level, e.p.epoch))).join('; ')}. Бонусы этих чудес больше не действуют.</p>`;
    if (!first && !E.locked && s.epoch === 1) h += `<p class="how">Здания с 5-го уровня сменили облик на бронзовый, предел улучшения поднят до ${E.maxLevel}-го уровня, открыты новые знания и спецстроения.
      Берегитесь набегов «народов моря» — от них спасут только Циклопические стены.</p>`;
    if (!first && !E.locked && s.epoch >= 4) h += `<p class="how">Дани больше нет: раз в ${BALANCE.publicani.every / 60} минут приходят <b>откупщики и ростовщики</b>.
      Сколько монет они потребуют, видно заранее на плашке над картой — от ${BALANCE.publicani.due[0]} до ${BALANCE.publicani.due[1]};
      монет не хватит — недоимку возьмут остальными запасами, кроме папируса, по полцены. «${esc(Cat.tech.cicero.name)}» сделает побор твёрдым.
      Уровни зданий — прежние, до ${E.maxLevel}-го; остальная эпоха — в следующей версии.</p>`;
    else if (!first && !E.locked && s.epoch >= 3) h += `<p class="how">Предел улучшения поднят до ${E.maxLevel}-го уровня; на 12-м и 15-м у зданий эллинский облик,
      15-й, как и 12-й, — за λ, 13-й и 14-й — за ресурсы, и они просят монет: сначала нужно знание «${esc(Cat.tech[BALANCE.coinTech].name)}».
      После «${esc(Cat.tech.piraeus.name)}» в гавань начнут заходить корабли: они просят груз и платят папирусом. Дань царю царей Кипр платит по-прежнему.</p>`;
    else if (!first && !E.locked && s.epoch >= 2) h += `<p class="how">Предел улучшения поднят до ${E.maxLevel}-го уровня; 10-й и 11-й — за ресурсы и просят железо, 12-й — за λ, а на 9-м и 12-м у зданий железный облик.
      Земли больше не прибавится — город растёт вверх, а старое уходит по ходу эпохи: знания меняют ресурсы и здания (${'<a href="#" data-pedia="a:epochs">как это устроено</a>'}).
      «Народы моря» осели на берегах — теперь срок приходит для <b>дани Ассирии</b>, и Циклопические стены уменьшают её только вдвое.</p>`;
    if (E.locked) h += `<p class="how"><b>Это конец прототипа.</b> Вы провели Кипр от медно-каменного века до Рима. Спасибо!</p>`;
    h += `<div class="em-actions"><button class="btn gold" data-action="${first ? 'plan' : 'close'}">${first ? 'В путь →' : 'Дальше'}</button></div></div>`;
    this.showModal(h);
  },

  /** «Что будем учить?» — в начале каждой новой игры и из «Обучения». thenStudy — после выбора сразу начать раунд. */
  showLearnPlan(thenStudy = false) {
    const s = Learn.state, cur = Decks.planOf(s);
    const started = Object.keys(s.progress).length > 0, tutRound = TUTORIAL_STEPS.find(S => S.round);
    this.planThenStudy = thenStudy;
    let h = `<div class="plan-modal"><div class="dim">Учёба</div><h2>Что будем учить?</h2>
      <p>Логос дают за карточки. Выберите, какие слова пойдут в раунды, — поменять можно в любой момент в «📚 Обучении».
      ${started ? 'Прогресс по всем словам сохранится, что бы вы ни выбрали.' : ''}</p>
      ${started ? '' : `<p class="plan-help">Греческий с нуля — «${esc(Cat.plans.a1start.name)}». Знаете алфавит и самые частые слова — «${esc(Cat.plans.a1.name)}» или A2,
        читаете и объясняетесь на бытовые темы — B1. Уже знакомые слова игра быстро отпустит.</p>`}
      ${tutRound && Game.tutorialOn() && !Game.state.tutorial.done.includes(tutRound.id)
        ? `<p class="plan-help">🎓 В обучении первый раунд короткий — ${tutRound.round} ${plural(tutRound.round, 'карточка', 'карточки', 'карточек')} из выбранных слов.</p>` : ''}
      <div class="plans">`;
    for (const id of Decks.plans(s)) {
      const P = Cat.plans[id], st = Decks.planStats(s, id);
      const mark = started && id === cur, tip = !started && id === 'a1start';   // новичку — подсказка, с чего начать
      h += `<button class="plan ${mark || tip ? 'cur' : ''}" data-action="plan-pick" data-plan="${id}">
        <span class="plan-ico">${P.icon}</span>
        <span class="plan-txt"><span class="plan-title"><b>${esc(P.name)}</b>${mark ? '<span class="badge">сейчас</span>' : tip ? '<span class="badge">с нуля</span>' : ''}</span>
          <span class="plan-desc">${esc(P.desc)}</span>
          <span class="plan-meta">${st.words} ${plural(st.words, 'слово', 'слова', 'слов')}${st.learned ? ` · выучено ${st.learned}` : ''}</span></span>
      </button>`;
    }
    h += `</div><div class="em-actions">
      <button class="btn ghost small" data-action="plan-manual">Выбрать колоды вручную</button>
      ${started ? `<button class="btn small" data-action="plan-keep">Оставить как сейчас${cur ? '' : ' (свой набор)'}</button>` : ''}
      </div></div>`;
    this.showModal(h);
  },
  pickPlan(id) {
    const s = Learn.state;
    Metrika.event('Учёба', 'набор слов', id === 'keep' ? 'оставили как было' : (Cat.plans[id] || {}).name || id);
    delete Game.state.planPending;
    if (id !== 'keep') {
      Decks.applyPlan(s, id); Learn.save();
      const st = Decks.planStats(s, id);
      this.toast(`🎯 Учим: ${esc(Cat.plans[id].name)} — ${st.words} ${plural(st.words, 'слово', 'слова', 'слов')}`);
    }
    const study = this.planThenStudy; this.planThenStudy = false;
    this.closeModal(); this.renderTop(); this.trackUser();
    if (School.isOpen()) School.render(true);
    Dash.render(true);
    if (study) Study.start();
  },

  /** Подтверждение внутри игры (без window.confirm — он может быть заблокирован). */
  confirmModal(text, yesLabel, onYes) {
    this.pendingConfirm = onYes;
    this.modalBuilding = null;
    this.showModal(`<h2>Вы уверены?</h2><p>${text}</p>
      <div class="mb-actions"><button class="btn ghost small" data-action="close">Отмена</button>
      <button class="btn danger-fill" data-action="confirm-yes">${esc(yesLabel)}</button></div>`, { small: true });
  },

  onModalAction(a) {
    const act = a.dataset.action;
    if (act === 'reload') return BrowserIO.restart();
    if (act === 'confirm-yes') { const f = this.pendingConfirm; this.pendingConfirm = null; this.closeModal(); if (f) f(); return; }
    if (act === 'close') return this.closeModal();
    if (act === 'plan') return this.showLearnPlan();
    if (act === 'auth') return AccountUI.signIn(a.dataset.provider, a.dataset.ctx);
    if (act === 'auth-guest') return AccountUI.guest(a.dataset.ctx);
    if (act === 'auth-out') return AccountUI.signOut();
    if (act === 'acc-name-edit') { AccountUI.showPanel(true); const i = $('#modalBox [data-acc-name] input'); if (i) { i.focus(); i.select(); } return; }
    if (act === 'acc-name-cancel') return AccountUI.showPanel();
    if (act === 'acc-pick') return AccountUI.pick(a.dataset.pick);
    if (act === 'acc-adopt') return AccountUI.adopt();
    if (act === 'acc-back') return AccountUI.back();
    if (act === 'acc-confirm') return AccountUI.confirm();
    if (act === 'welcome-tut') return Tutorial.welcome(true);
    if (act === 'welcome-skip') return Tutorial.welcome(false);
    if (act === 'welcome-study') return Tutorial.welcome('study');
    if (act === 'intro-tut') return Tutorial.start();
    if (act === 'intro-skip') { Tutorial.skip(); return UI.toast('🎓 Обучение пропущено. Вернуть его можно во вкладке «Эпоха».'); }
    if (act === 'acc-view') return AccountUI.setView(a.dataset.view);
    if (act === 'plan-pick') return this.pickPlan(a.dataset.plan);
    if (act === 'plan-keep') return this.pickPlan('keep');
    if (act === 'plan-manual') { Metrika.event('Учёба', 'набор слов', 'колоды вручную'); delete Game.state.planPending; this.planThenStudy = false; this.closeModal(); return School.open('decks'); }
    if (act === 'ship-load' || act === 'ship-buy') {
      const spot = Game.shipSpot();
      const r = act === 'ship-load' ? Game.shipLoad(+a.dataset.alt || 0) : Game.shipBuy();
      if (r && r.sailed) Life.sailed(spot);   // трюм полон — корабль уплывает
      if (r) {
        this.toast(`${Cat.ship.icon} ${r.how === 'buy' ? 'Папирус куплен' : 'Корабль загружен'}: <b>${Msg.resList(r.got) || 'склады полны'}</b>${r.sailed ? ' — трюм полон, корабль отчалил' : ''}`);
        this.renderMap(); this.renderAll();
        if (r.sailed) this.closeModal(); else this.showShip();   // ещё есть сделки — окно остаётся
      } else { this.closeModal(); this.toast(Game.state.ship ? 'Не хватает ресурсов' : 'Корабль уже ушёл'); }
      return;
    }
    if (act === 'ship-off') { const spot = Game.shipSpot(); Game.shipDepart(); Life.sailed(spot); this.closeModal(); this.renderMap(); this.renderAll(); return; }
    const b = this.modalBuilding;
    if (act === 'upgrade' && b) { if (Game.upgrade(b)) { this.renderMap(); this.renderAll(); this.showBuilding(b); } }
    if (act === 'wonder-up') { if (Game.upgradeWonder(a.dataset.type)) { this.closeModal(); this.renderMap(); this.renderAll(); this.toast(`✨ ${esc(Cat.bld[a.dataset.type].name)}!`); } return; }
    if (act === 'rebuild' && b) { if (Game.rebuild(b)) { this.renderMap(); this.renderAll(); this.showBuilding(b); } return; }
    if (act === 'sell' && b) { if (Game.sell(b)) { this.closeModal(); this.renderMap(); this.renderAll(); } return; }
    if (act === 'sell-ask' && b) {
      const sl = Game.sellInfo(b);
      if (!sl) return;
      return this.confirmModal(`Продать «${esc(Looks.name(b.type, b.level))}» ${b.level}-го уровня? Вернётся весь λ его уровней за Логос
        и половина ресурсов постройки и улучшений:</p><p class="chips">${this.gainHtml(sl.res, sl.logos)}</p>${this.sellWarnHtml(sl)}<p>`, 'Продать',
        () => { if (Game.sell(b)) { this.renderMap(); this.renderAll(); } });
    }
    if (act === 'stash' && b) {
      if (Game.stashWonder(b)) { this.closeModal(); this.renderMap(); this.renderAll(); this.toast(`📦 ${esc(Cat.bld[b.type].name)} — на складе. Поставить снова: вкладка «Строить» → «Чудеса».`); }
    }
  },
};

// U в окне здания — улучшить
document.addEventListener('keydown', e => {
  if ((e.key === 'u' || e.key === 'U' || e.key === 'г' || e.key === 'Г') && UI.modalBuilding && !$('#modal').classList.contains('hidden')) {
    e.stopImmediatePropagation();
    const b = UI.modalBuilding;
    if (Game.upgrade(b)) { UI.renderMap(); UI.renderAll(); UI.showBuilding(b); }
  }
}, true);
