'use strict';
// Тесты ядра без браузера: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCore, memoryIO } = require('./load-core');

/** Ядро с новой игрой и новым обучением. */
function fresh(opts) {
  const C = loadCore(opts);
  C.run('Game.genMap(); Game.state = Game.newState(); Learn.state = Learn.newState(); Game.tick(0);');
  return C;
}

test('город: поля дают зерно, жители растут', () => {
  const C = fresh();
  const G = C.get('Game');
  const food0 = G.state.res.food;
  for (let i = 0; i < 60; i++) G.tick(1);
  assert.ok(G.state.pop > 2, 'пришли жители');
  assert.notEqual(G.state.res.food, food0);
});

test('город без прогресса (для входа в аккаунт): только начатый — да; эпоха, знание, Логос, постройка, уровень — уже нет', () => {
  const G = fresh().get('Game');
  const s = () => JSON.parse(JSON.stringify(G.newState()));
  assert.ok(G.isNewCity(G.state) && G.isNewCity(s()) && G.isNewCity(null));
  for (const f of [x => { x.epoch = 1; }, x => { x.techs.push('granary'); }, x => { x.logos = 5; }, x => { x.logosEarned = 1; },
    x => { x.buildings.push({ id: 9, type: 'field', level: 1, x: 1, y: 1 }); }, x => { x.buildings[0].level = 2; }, x => { x.stash.push('sp_lemba'); }]) {
    const x = s(); f(x); assert.ok(!G.isNewCity(x));
  }
  const x = s(); x.res.food = 500; assert.ok(G.isNewCity(x), 'собранные руками ресурсы — не прогресс');
});

test('обряды: благословения на один ресурс складываются (×2 и ×2 = ×3)', () => {
  const G = fresh().get('Game');
  const field = G.state.buildings.find(b => b.type === 'field') || (G.state.buildings.push({ id: 900, type: 'field', level: 1, x: 0, y: 0 }), G.state.buildings.at(-1));
  const base = G.prodOf(field, G.effects()).food;
  G.state.buffs = { harvest: 300, festival: 600 };
  assert.ok(Math.abs(G.prodOf(field, G.effects()).food - base * 3) < 1e-9);
});

test('обряды: «Сбор припасов» — 3 минуты выпуска без благословений, раз в 2 минуты', () => {
  const G = fresh().get('Game');
  const s = G.state;
  s.buildings.push({ id: 901, type: 'lumber', level: 3, x: 0, y: 0 });
  s.pop = 20; s.logos = 100; s.res.wood = 0;
  s.buffs = { hearth: 300 }; G.tick(0.001);
  const plain = G.plainRates().wood;
  assert.ok(G.rates.wood > plain * 1.9, 'благословение действует на обычный выпуск');
  const r = G.perform('elders');
  const got = (r.gains.find(([k]) => k === 'wood') || [])[1];
  assert.equal(got, Math.floor(Math.max(30, plain * 180)));
  assert.equal(s.cooldowns.elders, 120);
});

test('обряды: «Сбор припасов» считает выпуск зданий без вычета расхода — продажа амфор и кузницы его не обнуляют', () => {
  const C = fresh(), G = ironAge(C), s = G.state;
  s.techs.push('iron', 'phoenicians', 'viticulture');
  const put = (type, n) => { for (let i = 0; i < n; i++) { const t = G.map.find(t => !G.buildingAt(t.x, t.y) && G.canPlaceOn(type, t)); s.buildings.push({ id: 700 + s.buildings.length, type, level: 5, x: t.x, y: t.y }); } };
  put('vineyard', 2); put('port', 2); put('lumber', 1); put('forge', 3); put('field', 2);
  G.tick(0.001);
  for (const k of Object.keys(s.res)) s.res[k] = Math.floor(G.storage * 0.7);   // выше половины склада — гавани продают амфоры
  G.tick(0.001); s.pop = 400;   // такт подрезает жителей под дома — рук ставим с запасом после него
  const net = G.plainRates(), gross = G.grossRates();
  assert.ok(net.amphora <= 1e-9, 'чистый выпуск амфор нулевой: всё сверх половины склада уходит гаваням');
  assert.ok(net.wood < 0, 'кузницы жгут дерева больше, чем дают лесорубы');
  assert.ok(gross.amphora > 0 && gross.wood > 0 && gross.food > net.food);
  const before = { ...s.res }, r = G.perform('elders'), got = Object.fromEntries(r.gains), sec = G.suppliesSec();
  assert.equal(sec, 300, 'в железном веке — 5 минут выпуска');
  assert.equal(got.amphora, Math.floor(gross.amphora * sec));
  assert.equal(got.wood, Math.floor(Math.max(90, gross.wood * sec)));
  assert.equal(got.iron, Math.floor(gross.iron * sec));
  assert.ok(!('bronze' in got) && !('cheese' in got), 'ушедшие ресурсы не выдаются');
  assert.equal(s.res.wood, before.wood + got.wood, 'и дерево за это не списывается');
  assert.equal(Math.floor(G.suppliesNow().iron), got.iron, 'справка «сейчас дал бы» считает так же');
});

test('эпохи: Лемба и Мастера Суской в бронзовом веке становятся домом и мастерской 5-го уровня', () => {
  const G = fresh().get('Game');
  const s = G.state;
  s.buildings.push({ id: 700, type: 'sp_lemba', level: 1, x: 3, y: 3 }, { id: 701, type: 'sp_souskiou', level: 1, x: 4, y: 3 }, { id: 702, type: 'shrine1', level: 1, x: 5, y: 3 });
  const houseCost = G.buildCost('house').wood;
  assert.deepEqual(JSON.parse(JSON.stringify(G.retiringNext().map(r => r.slice(0, 3)))), [['sp_lemba', 'house', 5], ['sp_souskiou', 'workshop', 5]]);
  s.epoch = 1;
  const out = G.retireWonders();
  assert.equal(out.length, 2);
  const lemba = s.buildings.find(b => b.id === 700), sous = s.buildings.find(b => b.id === 701);
  assert.equal(lemba.type, 'house'); assert.equal(lemba.level, 5); assert.equal(lemba.from, 'sp_lemba');
  assert.equal(sous.type, 'workshop'); assert.equal(sous.level, 5);
  assert.ok(s.buildings.some(b => b.type === 'shrine1'), 'святилище богини не устаревает');
  assert.equal(G.buildCost('house').wood, houseCost, 'подарок не дорожит следующий дом');
  assert.ok(G.buildStatus('sp_lemba').hidden, 'устаревшее чудо больше не строится');
});

test('эпохи: чудо эпохи со склада в новой эпохе ставится обычным зданием', () => {
  const G = fresh().get('Game');
  const s = G.state;
  s.stash = ['sp_lemba']; s.epoch = 1;
  const t = G.map.find(t => !G.buildingAt(t.x, t.y) && G.canPlaceOn('sp_lemba', t));
  assert.ok(G.build('sp_lemba', t.x, t.y));
  const b = G.buildingAt(t.x, t.y);
  assert.equal(b.type, 'house'); assert.equal(b.level, 5);
  assert.equal(s.stash.length, 0);
});

test('обряды: λ-благословения — раз в 4 и 8 часов по настоящим часам', () => {
  const C = fresh(), G = C.get('Game'), s = G.state;
  s.buildings.push({ id: 800, type: 'shrine1', level: 1, x: 2, y: 2 });
  for (const k of Object.keys(s.res)) s.res[k] = 1000;
  assert.ok(G.perform('vigil'));
  assert.equal(G.effects().logos, 1 + 0.1 + 0.5);
  const R = C.run("RITUAL_BY_ID.vigil");
  assert.equal(G.ritualStatus(R).reason.code, 'cooldown');
  C.clock.now += 4 * 3600e3 - 60e3;
  assert.ok(G.ritualWait(R) > 0 && G.ritualWait(R) <= 60);
  C.clock.now += 61e3;
  assert.equal(G.ritualWait(R), 0);
  assert.equal(C.run("RITUAL_BY_ID.hornedfeast").buff.logos, 0.75);
});

test('события: набег через 5–30 минут, срок виден заранее, уносит 10–50%; стены защищают', () => {
  const G = fresh().get('Game'), s = G.state;
  assert.equal(G.raidIn(), null, 'в медно-каменном веке набегов нет');
  s.epoch = 1; G.events(0.01);
  const t = G.raidIn();
  assert.ok(t >= 300 - 1 && t <= 1800, 'срок набега известен');
  for (const k of Object.keys(s.res)) s.res[k] = 1000;
  G.events(t + 0.1);
  const pct = 1 - s.res.wood / 1000;
  assert.ok(pct >= 0.1 - 1e-9 && pct <= 0.5 + 1e-9, 'унесли 10–50%');
  assert.ok(G.raidIn() >= 300 - 1 && G.raidIn() <= 1800, 'новый срок');
  s.buildings.push({ id: 880, type: 'sp_walls', level: 1, x: 1, y: 1 }); G.fx = G.effects();
  for (const k of Object.keys(s.res)) s.res[k] = 1000;
  G.raid();
  assert.equal(s.res.wood, 1000, 'стены отразили');
});

test('офлайн: благословения истекают по настоящему времени', () => {
  const C = fresh(), G = C.get('Game'), s = G.state;
  s.buffs = { harvest: 600, hearth: 9000 }; s.cooldowns = { elders: 100 };
  s.lastSave = C.clock.now - 400e3;                 // 400 секунд: 300 в полную силу + 100 вполовину
  const r = G.catchUp();
  assert.ok(Math.abs(s.buffs.harvest - 200) < 1e-6, 'прошло ровно 400 секунд благословения');
  assert.equal(s.cooldowns.elders, undefined, 'перерыв «Сбора припасов» тоже прошёл');
  s.lastSave = C.clock.now - 3 * 3600e3;
  const r2 = G.catchUp();
  assert.deepEqual([...r2.ended].sort(), ['harvest', 'hearth']);
  assert.deepEqual(s.buffs, {});
  assert.equal(r.raid, null, 'в медно-каменном веке набегов нет');
});

test('офлайн: набег, срок которого подошёл, — ровно один, в конце, по накопленному; потом отсчёт заново', () => {
  const C = fresh(), G = C.get('Game'), s = G.state;
  s.epoch = 1; G.events(0.01);
  s.timers.raid = 600;
  for (const k of Object.keys(s.res)) s.res[k] = 100;
  s.buildings.push({ id: 881, type: 'lumber', level: 3, x: 2, y: 2 }); s.pop = 20;
  const raidsBefore = s.log.filter(e => e.k === 'raid').length;
  s.lastSave = C.clock.now - 3 * 3600e3;            // за 3 часа срок прошёл бы много раз
  const r = G.catchUp();
  assert.equal(s.log.filter(e => e.k === 'raid').length, raidsBefore + 1, 'набег один');
  assert.ok(r.raid && !r.raid.shielded && r.raid.pct >= 0.1 - 1e-9 && r.raid.pct <= 0.5 + 1e-9);
  const lostWood = (r.raid.lost.find(([k]) => k === 'wood') || [])[1] || 0;
  assert.ok(r.gained.wood > 0 && lostWood > 0, 'сначала прибавка, потом потери');
  assert.ok(Math.abs(lostWood - Math.floor((s.res.wood + lostWood) * r.raid.pct)) <= 1, 'уносят долю от накопленного к концу');
  assert.ok(G.raidIn() >= 300 - 1 && G.raidIn() <= 1800, 'после возвращения — новый отсчёт');
  // срок ещё не подошёл — набега нет, отсчёт уменьшился на время отсутствия
  s.timers.raid = 3000; s.lastSave = C.clock.now - 1000e3;
  const r2 = G.catchUp();
  assert.equal(r2.raid, null);
  assert.ok(Math.abs(G.raidIn() - 2000) < 1e-6);
  // стены отбивают и офлайн
  s.buildings.push({ id: 882, type: 'sp_walls', level: 1, x: 3, y: 3 }); G.fx = G.effects();
  s.timers.raid = 10; s.lastSave = C.clock.now - 600e3;
  const before = s.res.wood;
  const r3 = G.catchUp();
  assert.ok(r3.raid && r3.raid.shielded);
  assert.ok(s.res.wood >= before, 'ничего не унесли');
});

/** Город в начале железного века: бронзовый век пройден. */
function ironAge(C) {
  const G = C.get('Game'), s = G.state;
  s.epoch = 2;
  s.techs.push(...C.get('TECHS').filter(t => t.epoch < 2).map(t => t.id));
  s.pop = 60; s.logos = 5000;
  for (const k of Object.keys(s.res)) s.res[k] = 3000;
  s.buildings.push({ id: 870, type: 'storehouse', level: 9, x: 5, y: 7 }, { id: 871, type: 'storehouse', level: 9, x: 6, y: 7 });
  G.tick(0.001);
  return G;
}

test('железный век: предел 12; 10-й и 11-й — за ресурсы с железом, 12-й — λ, 4 «базы» (9-й — 3)', () => {
  const C = fresh(), G = ironAge(C), s = G.state, B = C.get('BUILDINGS');
  assert.equal(G.maxLevel(), 12);
  for (const L of [10, 11]) {
    const up = G.upgradeCost('house', L);
    assert.ok(up.cost.iron > 0 && !up.cost.bronze && !up.logos, L + '-й — ресурсы, железо вместо бронзы');
  }
  assert.equal(G.upgradeCost('house', 12).logos, 4 * B.house.lp); assert.equal(G.upgradeCost('house', 9).logos, 3 * B.house.lp);
  assert.ok(G.upgradeCost('house', 12).cost && !Object.keys(G.upgradeCost('house', 12).cost).length, '12-й — только λ');
  // работников — на один больше на каждом уровне мудрости: 3, 5, 7, 9, 12
  const f = { type: 'field', level: 11 }; assert.equal(G.workersOf(f), B.field.workers + 4);
  f.level = 12; assert.equal(G.workersOf(f), B.field.workers + 5);
  const b = { id: 872, type: 'field', level: 9, x: 7, y: 7 }; s.buildings.push(b);
  s.res.iron = 0;
  assert.deepEqual([...G.upgradeInfo(b).reason.items.map(x => x[0])], ['iron'], 'без железа 10-й не взять');
  // склады с 10-го растут резче обычного: ×1.2 за ресурсный уровень, ×1.5 — за уровень мудрости
  assert.deepEqual([10, 11, 12].map(L => Math.round(G.storeMult(L) / G.storeMult(L - 1) * 100) / 100), [1.2, 1.2, 1.5]);
  assert.deepEqual([10, 11, 12].map(L => Math.round(G.levelMult(L) / G.levelMult(L - 1) * 100) / 100), [1.15, 1.15, 1.4]);
});

test('железный век: «Железо» — бронза пропадает совсем, литейня устаревает; перестроить или продать', () => {
  const C = fresh(), G = ironAge(C), s = G.state;
  const foundry = { id: 880, type: 'foundry', level: 9, x: 8, y: 8 }, other = { id: 881, type: 'foundry', level: 4, x: 9, y: 8 };
  s.buildings.push(foundry, other);
  s.res.bronze = 700; s.res.iron = 0;
  const bronzeCost = G.ritualStatus(C.get('RITUAL_BY_ID').bullmask).cost;   // цены без бронзы — не меняются
  assert.ok(G.research('iron'));
  assert.equal(s.res.bronze, 0);
  assert.equal(s.res.iron, 0, 'запасы бронзы пропали, в железо не перешли');
  assert.equal(G.resVisible('bronze'), false, 'бронза пропала из шапки');
  assert.deepEqual({ ...G.liveCost({ bronze: 100, stone: 5 }) }, { iron: 100, stone: 5 }, 'цены с бронзой — теперь в железе');
  assert.deepEqual({ ...G.ritualStatus(C.get('RITUAL_BY_ID').bullmask).cost }, { ...bronzeCost });
  assert.deepEqual(Object.keys(G.prodOf(foundry)).length, 0, 'литейня встала и медь не ест');
  assert.equal(G.buildStatus('foundry').hidden, true, 'новые литейни не строят');
  assert.equal(G.buildStatus('forge').ok, true);
  assert.equal(G.upgradeInfo(foundry), null, 'устаревшее не улучшают');
  // перестроить: тот же уровень, теперь кузница
  const rb = G.rebuildInfo(foundry);
  assert.equal(rb.into, 'forge');
  assert.ok(G.rebuild(foundry));
  assert.equal(foundry.type, 'forge'); assert.equal(foundry.level, 9);
  assert.ok(G.prodOf(foundry).iron > 0 && G.prodOf(foundry).wood < 0);
  // продать: весь λ уровней за Логос (3-й) и половина ресурсов
  const logos0 = s.logos, sell = G.sellInfo(other);
  assert.equal(sell.logos, G.upgradeLogos('foundry', 3));
  assert.ok(G.sell(other));
  assert.equal(s.logos, logos0 + sell.logos);
  assert.ok(!s.buildings.includes(other));
  assert.equal(G.rebuildInfo(foundry), null, 'кузница не устарела');
});

test('железный век: дань Ассирии вместо набегов; стены уменьшают её вдвое', () => {
  const C = fresh(), G = ironAge(C), s = G.state;
  assert.equal(G.raidKind(), 'tribute');
  for (const k of Object.keys(s.res)) s.res[k] = 1000;
  const r = G.raid(true);
  assert.ok(r.tribute && !r.halved && r.pct >= 0.1 - 1e-9 && r.pct <= 0.5 + 1e-9);
  s.buildings.push({ id: 890, type: 'sp_walls', level: 1, x: 3, y: 3 }); G.fx = G.effects();
  for (const k of Object.keys(s.res)) s.res[k] = 1000;
  const r2 = G.raid(true);
  assert.ok(r2.tribute && r2.halved && !r2.shielded);
  assert.ok(r2.pct >= 0.05 - 1e-9 && r2.pct <= 0.25 + 1e-9, 'вдвое меньше');
  assert.ok(s.res.wood < 1000, 'стены больше не спасают полностью');
});

test('железный век: «Финикийцы» — ремёсла уходят в серебро 5:1; мастерские и гавани дают серебро; серебро +50%', () => {
  const C = fresh(), G = ironAge(C), s = G.state;
  const ws = { id: 900, type: 'workshop', level: 1, x: 8, y: 9 }; s.buildings.push(ws);
  const goodsBefore = G.prodOf(ws).goods;
  s.res.goods = 3500; s.res.silver = 0;
  assert.ok(G.research('phoenicians'));   // «с умом» — 1500 ремёсел из 3500
  assert.equal(s.res.goods, 0); assert.equal(s.res.silver, 400, 'оставшиеся 2000 ремёсел → 400 серебра');
  assert.equal(G.resVisible('goods'), false);
  const bb = G.effects().bbonus.workshop || 0;
  assert.ok(Math.abs(G.prodOf(ws).silver - 0.1 / 5 * (1 + 0.5 + bb)) < 1e-9, 'мастерская: серебро = ремёсла / 5, и +50% от финикийцев');
  assert.ok(G.prodOf(ws).silver > goodsBefore / 5);
  assert.equal(G.buildCost('scribe').silver, Math.ceil(BUILDING_GOODS(C) / 5), 'цены в ремёслах — теперь в серебре');
  assert.ok(G.techStatus(C.get('TECH_BY_ID').viticulture).ok !== undefined, '«Виноградарство» открылось после финикийцев');
});
const BUILDING_GOODS = C => C.get('BUILDINGS').scribe.cost.goods * Math.pow(C.get('BALANCE').buildCostGrowth, 0);

test('железный век: «Виноградарство» — сыр в амфоры, загоны в виноградники и рощи, вакханки вместо коз', () => {
  const C = fresh(), G = ironAge(C), s = G.state;
  const T = C.get('TECH_BY_ID');
  assert.equal(G.techStatus(T.viticulture).locked, true, 'сначала финикийцы');
  s.techs.push('phoenicians');
  const hill = G.map.find(t => t.t === 'hill' && !G.buildingAt(t.x, t.y)), forest = G.map.find(t => t.t === 'forest' && !G.buildingAt(t.x, t.y));
  const penH = { id: 910, type: 'goatpen', level: 7, x: hill.x, y: hill.y }, penF = { id: 911, type: 'goatpen', level: 3, x: forest.x, y: forest.y };
  s.buildings.push(penH, penF);
  const R = C.get('RITUAL_BY_ID');
  assert.equal(G.ritualStatus(R.herds).hidden, undefined); assert.equal(G.ritualStatus(R.vintage).hidden, true);
  assert.equal(G.ritualStatus(R.harvest).hidden, true, 'пока есть загоны, поля благословляют вместе со стадами');
  s.res.cheese = 900; s.res.amphora = 0; s.res.food = 6000; s.res.wood = 6000; s.res.stone = 6000;
  assert.ok(G.research('viticulture'));
  assert.equal(s.res.amphora, 450, '2 сыра = 1 амфора');
  assert.equal(Object.keys(G.prodOf(penH)).length, 0, 'старый загон стоит');
  assert.equal(G.ritualStatus(R.herds).hidden, true); assert.notEqual(G.ritualStatus(R.vintage).hidden, true);
  assert.notEqual(G.ritualStatus(R.harvest).hidden, true, 'загонов нет — у полей снова свой «Обряд урожая»');
  assert.equal(G.rebuildInfo(penH).into, 'vineyard'); assert.equal(G.rebuildInfo(penF).into, 'olivegrove');
  assert.ok(G.rebuild(penH) && G.rebuild(penF));
  assert.equal(penH.type, 'vineyard'); assert.equal(penH.level, 7);
  assert.ok(G.prodOf(penH).amphora > 0 && G.prodOf(penF).amphora > 0);
  // обряды платят амфорами вместо сыра
  const fest = G.liveCost(R.festival.cost);
  assert.ok(fest.amphora > 0 && !fest.cheese && fest.silver > 0 && !fest.goods);
  // вакханки
  s.timers.goat = 0; G.goat = null; G.events(0.1);
  assert.equal(G.goat.kind, 'maenad');
});

test('железный век: гавань продаёт амфоры за серебро сверх обычной работы — только то, что сверх запаса (по умолчанию половина склада)', () => {
  const C = fresh(), G = ironAge(C), s = G.state;
  s.techs.push('phoenicians', 'viticulture');
  const coast = G.map.find(t => t.coast && t.t === 'plain' && !G.buildingAt(t.x, t.y));
  const port = { id: 920, type: 'port', level: 1, x: coast.x, y: coast.y }; s.buildings.push(port);
  for (const k of Object.keys(s.res)) s.res[k] = 500;
  s.res.amphora = 0; G.tick(1); s.res.copper = G.storageCap(G.effects()) * 0.6;   // медь — сверх полсклада: гавань вывозит
  const fx = G.effects(), noAmph = G.production(fx, 100, 1).rates;
  const cap = G.storageCap(fx);
  s.res.amphora = Math.floor(cap * 0.5) - 1;
  const half = G.production(fx, 100, 1).rates;
  assert.equal(half.silver, noAmph.silver, 'до половины склада амфоры копятся, а не продаются');
  s.res.amphora = Math.floor(cap * 0.5) + 50;
  const withAmph = G.production(fx, 100, 1).rates;
  assert.ok(withAmph.silver > noAmph.silver, 'сверх половины — серебра больше');
  assert.ok(withAmph.amphora < noAmph.amphora, 'амфоры уходят');
  assert.ok(noAmph.silver > 0 && noAmph.copper < 0, 'без амфор гавань работает как обычно');
  // медь гавань тоже берёт только сверх половины склада: меньше — ждёт (и зерна с серебром не даёт), а амфоры продаёт всё равно
  s.res.copper = Math.floor(cap * 0.5) - 1;
  const lowCu = G.production(fx, 100, 1, true).rates;
  assert.equal(lowCu.copper, 0, 'меди меньше половины склада — гавань её не трогает');
  assert.equal(port.rest, 'wait'); assert.ok(!port.idle, 'это ожидание, а не простой без сырья');
  assert.ok(lowCu.silver > 0 && lowCu.amphora < 0, 'амфоры продаются и без меди');
  s.res.copper = Math.floor(cap * 0.5) + 50;
  assert.ok(G.production(fx, 100, 1, true).rates.copper < 0 && !port.rest, 'сверх половины — снова вывозит медь');

  // запас задаёт игрок: по умолчанию 50 %, у меди и амфор — свой
  assert.equal(G.keepPct('copper'), 50); assert.equal(G.keepPct('amphora'), 50);
  s.res.copper = Math.floor(cap * 0.4); s.res.amphora = Math.floor(cap * 0.4);
  let r = G.production(fx, 100, 1, true).rates;
  assert.ok(r.copper === 0 && !(r.amphora < 0), 'при 50 % — 40 % ни меди, ни амфор не трогает');
  assert.ok(G.setKeep('copper', 30) && G.setKeep('amphora', 30));
  r = G.production(fx, 100, 1, true).rates;
  assert.ok(r.copper < 0 && r.amphora < 0 && !port.rest, 'запас 30 % — 40 % уже излишек: и медь вывозит, и амфоры продаёт');
  G.setKeep('amphora', 90);
  r = G.production(fx, 100, 1, true).rates;
  assert.ok(r.copper < 0 && r.amphora === 0, 'амфоры — свой запас: 90 %');
  assert.equal(G.setKeep('wood', 10), false, 'запас — только у меди и амфор');
  G.setKeep('copper', 150); assert.equal(G.keepPct('copper'), 100);
  G.setKeep('copper', -5); assert.equal(G.keepPct('copper'), 0);
  assert.deepEqual(JSON.parse(JSON.stringify(s.keep)), { copper: 0, amphora: 90 }, 'хранится в городе (сохранение)');
});

test('железный век: святилища улучшаются на своём месте, «золотые часы» сменяются', () => {
  const C = fresh(), G = ironAge(C), s = G.state, R = C.get('RITUAL_BY_ID');
  const sh1 = { id: 930, type: 'shrine1', level: 1, x: 9, y: 9 }, sh2 = { id: 931, type: 'shrine2', level: 1, x: 10, y: 9 };
  s.buildings.push(sh1, sh2);
  assert.notEqual(G.ritualStatus(R.vigil).hidden, true); assert.equal(G.ritualStatus(R.morningstar).locked, true);
  assert.equal(G.buildStatus('sp_aphrodite').reason.code, 'needTech', 'Афродита — после финикийцев');
  assert.equal(G.buildStatus('sp_apollo').reason.code, 'needTech', 'Аполлон — после слогового письма');
  s.techs.push('phoenicians', 'syllabary'); s.res.iron = 3000;
  for (const k of ['stone', 'copper']) s.res[k] = 4500;
  s.buildings.push({ id: 932, type: 'storehouse', level: 12, x: 11, y: 9 }, { id: 933, type: 'storehouse', level: 12, x: 12, y: 9 }); G.tick(0.001);
  s.res.stone = 15000; s.res.copper = 5000; s.res.cheese = 9000;   // Афродите — сыр (после «Виноградарства» — амфоры) и медь, без серебра
  assert.ok(G.upgradeWonder('sp_aphrodite'));
  assert.equal(sh1.type, 'sp_aphrodite'); assert.deepEqual([sh1.x, sh1.y], [9, 9]);
  assert.equal(G.buildStatus('shrine1').hidden, true, 'старое святилище заново не строится');
  assert.equal(G.ritualStatus(R.vigil).hidden, true);
  assert.equal(G.ritualStatus(R.morningstar).locked, undefined);
  assert.equal(R.morningstar.buff.logos, 1); assert.equal(R.morningstar.cooldown, 8 * 3600);
  assert.notEqual(G.ritualStatus(R.festival).locked, true, 'праздник плодородия работает и при Афродите');
  s.res.stone = 15000; s.res.copper = 5000;
  assert.ok(G.upgradeWonder('sp_apollo'));
  assert.equal(G.ritualStatus(R.hornedfeast).hidden, true);
  assert.equal(R.gnomon.buff.logos, 0.75); assert.equal(R.gnomon.cooldown, 4 * 3600);
  assert.equal(G.buildStatus('sp_troodos2').locked, true, 'Троодос — после «Виноградарства» и только если есть старый');
  // λ святилищ: улучшение сохраняет λ-бонус старого чуда; Аполлон без λ, но очень дорог
  const B = C.get('BUILDINGS');
  for (const W of Object.values(B).filter(W => W.upgradeOf))
    assert.ok(((W.effect || {}).logos || 0) >= ((B[W.upgradeOf].effect || {}).logos || 0), 'улучшение чуда не отнимает λ');
  assert.equal(B.sp_aphrodite.effect.logos, 0.1); assert.equal(B.sp_apollo.effect.logos, 0.2);
  assert.equal(B.sp_apollo.logos, 0); assert.ok(B.sp_salamis.logos > 0, 'новое λ-чудо — гробницы Саламина');
});

test('железный век: писцам 10-й уровень — только после «Кипрского слогового письма»; цены уровней — по общим правилам', () => {
  const C = fresh(), G = ironAge(C), s = G.state;
  const sc = { id: 940, type: 'scribe', level: 9, x: 12, y: 10 }; s.buildings.push(sc);
  assert.equal(G.upgradeInfo(sc).reason.code, 'needTech');
  s.techs.push('syllabary');
  assert.notEqual((G.upgradeInfo(sc).reason || {}).code, 'needTech');
  const k8 = G.upgradeCost('house', 8).cost.wood, k10 = G.upgradeCost('house', 10).cost.wood, g = C.get('BALANCE').upCostGrowth;
  assert.ok(Math.abs(k10 / k8 - g * g) < 0.01, '×upCostGrowth за уровень, без особой наценки на 10-м');
  assert.equal(G.upgradeCost('house', 10).cost.iron, 30);
});

test('переход в железный век: Хала-Султан-Текке — гавань 7-го уровня, Бог на слитке — бронзолитейня 9-го', () => {
  const C = fresh(), G = C.get('Game'), s = G.state;
  s.epoch = 1;
  s.buildings.push({ id: 895, type: 'sp_halasultan', level: 1, x: 2, y: 2 }, { id: 896, type: 'sp_ingot', level: 1, x: 3, y: 2 });
  s.epoch = 2;
  const out = G.retireWonders();
  assert.deepEqual([...out.map(x => [...x])], [['sp_halasultan', 'port', 7], ['sp_ingot', 'foundry', 9]]);
  assert.equal(s.buildings.find(b => b.id === 895).type, 'port');
  assert.equal(s.buildings.find(b => b.id === 896).level, 9);
});

test('город: каждая следующая постройка дороже в 1.25 раза', () => {
  const G = fresh().get('Game');
  const c1 = G.buildCost('field').wood;
  G.state.res.wood = 1000;
  const t = G.map.find(t => !G.buildingAt(t.x, t.y) && G.canPlaceOn('field', t));
  assert.ok(G.build('field', t.x, t.y));
  assert.equal(G.buildCost('field').wood, Math.ceil(25 * 1.25));
  assert.equal(c1, 25);
});

test('город: уровни мудрости 3, 5, 7, 9 — только за λ; 3-й и 7-й символические', () => {
  const G = fresh().get('Game');
  for (const L of [3, 5, 7, 9]) { const u = G.upgradeCost('field', L); assert.equal(JSON.stringify(u.cost), '{}'); assert.ok(u.logos > 0); }
  for (const L of [2, 4, 6, 8, 10]) assert.equal(G.upgradeCost('field', L).logos, 0);
  assert.equal(G.upgradeCost('field', 3).logos, G.upgradeCost('mine', 3).logos);
  assert.ok(G.upgradeCost('field', 9).logos > G.upgradeCost('field', 5).logos);
  assert.ok(G.upgradeCost('field', 6).cost.copper > 0 && !G.upgradeCost('field', 5).cost.copper);
  assert.ok(G.upgradeCost('field', 8).cost.bronze > 0 && !G.upgradeCost('field', 6).cost.bronze);
  // выпуск: ×1.15 за уровень труда, ×1.25 / ×1.4 за уровни мудрости
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  assert.ok(near(G.levelMult(2), 1.15) && near(G.levelMult(3), 1.15 * 1.25) && near(G.levelMult(5), 1.15 * 1.25 * 1.15 * 1.4));
});

test('город: при нехватке рук сначала работает зерно', () => {
  const G = fresh().get('Game');
  const s = G.state, plain = G.map.filter(t => t.t === 'plain' && !G.buildingAt(t.x, t.y)), hills = G.map.filter(t => t.t === 'hill' && !G.buildingAt(t.x, t.y));
  s.buildings.push({ id: 50, type: 'field', level: 1, x: plain[0].x, y: plain[0].y }, { id: 51, type: 'field', level: 1, x: plain[1].x, y: plain[1].y });
  for (let i = 0; i < 3; i++) s.buildings.push({ id: 60 + i, type: 'quarry', level: 1, x: hills[i].x, y: hills[i].y });
  s.pop = 5; G.tick(0.001);
  assert.equal(G.effFood, 1);
  assert.equal(G.effOther, 0);
  assert.equal(G.labor().short, true);
});

test('город: гавань не тратит медь, когда зерно и товары не помещаются', () => {
  const G = fresh().get('Game');
  const s = G.state; s.epoch = 1;
  const coast = G.map.find(t => t.t === 'plain' && t.coast && !G.buildingAt(t.x, t.y));
  s.buildings.push({ id: 80, type: 'port', level: 1, x: coast.x, y: coast.y });
  s.pop = 100; s.res.copper = 500;
  const cap = G.storageCap(G.effects());
  s.res.food = cap; s.res.goods = cap; G.tick(0.001);
  assert.equal(s.buildings.find(b => b.type === 'port').rest, 'full');
  s.res.goods = 0; G.tick(0.001);
  assert.equal(s.buildings.find(b => b.type === 'port').rest, 'part');
});

test('город: не больше 5 благословений; причина — кодом', () => {
  const G = fresh().get('Game');
  G.addLogos(1000); for (const k of Object.keys(G.state.res)) G.state.res[k] = 250;
  G.state.buffs = { settlers: 100, harvest: 100, hearth: 100, herds: 100, festival: 100 };
  // шестое благословение (условный обряд без требований)
  const st = G.ritualStatus({ id: 'test', epoch: 0, logos: 0, buff: { logos: 0.5 }, cost: {} });
  assert.equal(st.ok, false);
  assert.equal(st.reason.code, 'buffsFull');
  // продлить уже идущее можно
  assert.notEqual((G.ritualStatus(C_get(G, 'harvest')).reason || {}).code, 'buffsFull');
});
function C_get(G, id) { return { id, epoch: 0, logos: 12, cost: { food: 20 }, buff: { mult: { food: 1 } }, dur: 300 }; }

test('город: чудо убирается на склад и ставится бесплатно', () => {
  const G = fresh().get('Game');
  const s = G.state, t = G.map.find(t => t.t === 'plain' && !G.buildingAt(t.x, t.y));
  s.buildings.push({ id: 90, type: 'sp_lemba', level: 1, x: t.x, y: t.y });
  assert.ok(G.stashWonder(s.buildings.find(b => b.type === 'sp_lemba')));
  assert.equal(s.stash.join(), 'sp_lemba');
  const logos = s.logos;
  assert.ok(G.build('sp_lemba', t.x, t.y));
  assert.equal(s.logos, logos);
  assert.equal(s.stash.length, 0);
});

test('город: летопись пишет коды, а не фразы', () => {
  const G = fresh().get('Game');
  G.log('starve');
  assert.equal(G.state.log[0].k, 'starve');
  assert.equal(typeof G.state.log[0].msg, 'undefined');
});

test('обучение: шагов до «выучено» ровно столько, сколько в настройках; последний — набор', () => {
  const C = fresh(); const D = C.get('Decks'), L = C.get('Learn');
  for (const steps of [2, 3]) {
    L.state.settings.learnSteps = steps; L.state.progress = {};
    const card = L.state.decks[0].cards[0];
    let ev = null, n = 0;
    while (ev !== 'learned' && n < 10) {
      n++;
      const task = D.needsBuild(L.state, card) ? 'build' : 'gr2ru';
      ev = D.grade(L.state, card, true, 'due', task);
    }
    assert.equal(n, steps, `при ${steps} шагах`);
  }
});

test('обучение: срок повтора выученного — ступень × случайно 10–190%; старые сроки разбрасываются один раз', () => {
  const C = fresh(); const D = C.get('Decks'), L = C.get('Learn'), [lo, hi] = C.get('DUE_SPREAD');
  const s = L.state; s.settings.learnSteps = 2;
  const iv = D.intervals(s), ks = [];
  for (const card of s.decks[0].cards.slice(0, 20)) {
    for (let i = 0; i < 3; i++) D.grade(s, card, true, 'due', D.needsBuild(s, card) ? 'build' : 'gr2ru');   // выучено и один повтор
    const p = D.prog(s, card);
    assert.equal(p.rev, 1);
    ks.push((p.due - p.last) / iv[1]);
  }
  assert.ok(ks.every(k => k >= lo - 1e-9 && k <= hi + 1e-9), 'в пределах разброса');
  assert.ok(new Set(ks.map(k => k.toFixed(3))).size > 15, 'сроки разные — не одной волной');
  // сохранение до разброса: у всех один и тот же срок — после загрузки он разный, а часть уже «пора»
  const now = Date.now();
  for (const p of Object.values(s.progress)) { p.last = now; p.due = now + iv[p.rev]; }
  const raw = JSON.parse(JSON.stringify(s)); delete raw.spread;
  L.migrate(raw);
  const dues = Object.values(raw.progress).map(p => p.due);
  assert.equal(raw.spread, 1);
  assert.ok(new Set(dues).size > 15 && dues.every(d => d >= now + iv[1] * lo - 1 && d <= now + iv[1] * hi + 1));
  const again = JSON.stringify(raw.progress); L.migrate(raw);
  assert.equal(JSON.stringify(raw.progress), again, 'второй раз не разбрасывает');
  // копия обучения: старая (без разброса) при восстановлении разбрасывается, новая — нет
  const old = D.backup(s); delete old.spread;
  for (const p of Object.values(old.progress)) p.due = now + iv[p.rev];
  D.restore(s, JSON.parse(JSON.stringify(old)));
  assert.ok(new Set(Object.values(s.progress).map(p => p.due)).size > 15 && s.spread === 1);
  const fresh2 = D.backup(s), before = JSON.stringify(s.progress);
  D.restore(s, JSON.parse(JSON.stringify(fresh2)));
  assert.equal(JSON.stringify(s.progress), before, 'копия с разбросом восстанавливается как есть');
});

test('раунд: ровно roundSize заданий; новые — пока в заучивании меньше learnPool, не больше половины раунда, вперемешку с повторением', () => {
  const C = fresh(); const D = C.get('Decks'), L = C.get('Learn'), Lesson = C.get('Lesson');
  const s = L.state; s.progress = {}; Object.assign(s.settings, { roundSize: 8, learnPool: 8 });
  const tasks = () => Lesson.buildTasks(s, D.activeCards(s), D.selectRound(s));
  const kinds = picks => picks.reduce((o, p) => (o[p.kind] = (o[p.kind] || 0) + 1, o), {});
  // первый раунд: 4 новых — знакомство и проверка, итого 8 заданий
  let picks = D.selectRound(s);
  assert.deepEqual(kinds(picks), { new: 4 });
  assert.equal(Lesson.buildTasks(s, D.activeCards(s), picks).length, 8);
  for (const p of picks) D.grade(s, p.card, true, 'new', 'gr2ru');
  for (const p of Object.values(s.progress)) p.due = 0;   // прошло 30 секунд
  // второй: 4 заучиваемых + 2 новых (место в заучивании есть, а в раунде — на двоих)
  picks = D.selectRound(s);
  assert.deepEqual(kinds(picks), { due: 4, new: 2 });
  assert.ok(tasks().length <= 8);
  assert.equal(D.roundPreview(s).newNow, 2);
  // в заучивании уже 8 — новых нет, пока не выучатся
  for (const c of D.activeCards(s).slice(10, 14)) D.grade(s, c, true, 'new', 'gr2ru');
  for (const p of Object.values(s.progress)) p.due = Date.now() + 1e9;
  assert.equal(D.roundPlan(s).inRotation, 8);
  assert.equal(D.roundPlan(s).newCount, 0);
  // много выученных пора повторить: половина раунда — повторению, остальное — новым
  s.progress = {};
  for (const c of D.activeCards(s).slice(0, 10)) s.progress[D.pkey(c)] = { step: 3, rev: 1, due: 0, right: 3, wrong: 0, built: true };
  assert.deepEqual(kinds(D.selectRound(s)), { new: 2, due: 4 });
  // только повторение
  s.settings.learnPool = 0;
  assert.deepEqual(kinds(D.selectRound(s)), { due: 8 });
  // старое сохранение: «новых за раунд» становится «в заучивании одновременно»
  const old = JSON.parse(JSON.stringify(s)); old.settings = { learnSteps: 3, appetite: 'normal', newPerRound: 5, roundSize: 12 };
  L.migrate(old);
  assert.ok(old.settings.learnPool === 5 && !('newPerRound' in old.settings) && old.settings.roundSize === 12);
});

test('обучение: ошибка в написании не откатывает шаг', () => {
  const C = fresh(); const D = C.get('Decks'), L = C.get('Learn');
  const card = L.state.decks[0].cards[0];
  D.grade(L.state, card, true, 'new', 'gr2ru');
  D.grade(L.state, card, true, 'due', 'gr2ru');
  const step = D.prog(L.state, card).step;
  D.grade(L.state, card, false, 'due', 'spell');
  assert.equal(D.prog(L.state, card).step, step);
  D.grade(L.state, card, false, 'due', 'gr2ru');
  assert.equal(D.prog(L.state, card).step, step - 1);
});

test('обучение: награды по типу задания, серии не влияют', () => {
  const C = fresh(); const Ls = C.get('Lesson');
  const p = { kind: 'due' };
  assert.equal(Ls.reward('build', p), 12);
  assert.equal(Ls.reward('ru2gr', p), 7);
  assert.equal(Ls.reward('spell', p), 6);
  assert.equal(Ls.reward('flip', p), 1);
  assert.equal(Ls.reward('match', p), 3);
  assert.equal(Ls.reward('build', { kind: 'early' }), 5);
  assert.equal(Ls.reward('build', p, 1.5), 18);
});

test('обучение: раунд повторяется при том же seed', () => {
  const plan = seed => { const C = fresh({ seed }); const r = C.get('Lesson').plan(C.get('Learn').state); return r.tasks.map(t => t.type + ':' + (t.p ? t.p.card.front : '')).join(','); };
  assert.equal(plan(7), plan(7));
});

test('обучение: набор с ошибкой — подсветка по кускам', () => {
  const C = fresh(); const Ls = C.get('Lesson'), L = C.get('Learn');
  const card = L.state.decks[0].cards[0];   // σπίτι
  const t = { type: 'build', p: { card, kind: 'due', lvl: 2 } };
  Ls.prepare(L.state, C.get('Decks').activeCards(L.state), t);
  const wrongIdx = t.tiles.findIndex(x => !t.target.includes(x.ch));
  t.target.forEach((pc, i) => { const k = i === 1 && wrongIdx >= 0 ? wrongIdx : t.tiles.findIndex(x => !x.used && x.ch === pc); Ls.tapTile(t, k); });
  const r = Ls.checkBuild(t);
  assert.equal(r.ok, false);
  assert.equal(r.marks.filter(m => m !== 'ok').length, 1);
});

test('слоги и трудные места', () => {
  const C = fresh();
  assert.equal(C.get('Syl').split('θάλασσα').join('|'), 'θά|λασ|σα');
  assert.equal(C.get('spellSpots')('σπίτι').map(s => s.from).join('|'), 'ί|ι');
});

test('импорт колоды: разные разделители', () => {
  const D = fresh().get('Decks');
  const r = D.parse('σπίτι\tдом\nνερό; вода\nψωμί — хлеб\n# комментарий');
  assert.equal(r.cards.length, 3);
  assert.equal(r.cards[2].back, 'хлеб');
});

test('колоды: A1 включены с первого дня, A2 и B1 приходят выключенными', () => {
  const C = fresh();
  const L = C.get('Learn'), D = C.get('Decks');
  const lvl = l => L.state.decks.filter(d => D.levelOf(d) === l);
  assert.ok(lvl('A1').length >= 8 && lvl('A1').every(d => d.active));
  assert.ok(lvl('A2').length >= 5 && lvl('A2').every(d => !d.active));
  assert.ok(lvl('B1').length >= 5 && lvl('B1').every(d => !d.active));
  const fronts = new Set(D.activeCards(L.state).map(c => c.front));
  assert.ok(!fronts.has('ξενώνας'), 'слово из A2 не попадает в раунды, пока колода выключена');
  // греческое слово встречается во встроенных колодах A1–B1 один раз
  const seen = new Map();
  for (const d of L.state.decks) if (D.levelOf(d)) for (const c of d.cards) {
    assert.ok(!seen.has(c.front), `${c.front}: ${seen.get(c.front)} и ${d.id}`);
    seen.set(c.front, d.id);
  }
});

test('«Что будем учить?»: подборка включает свои колоды, остальные выключает; прогресс не трогается', () => {
  const C = fresh();
  const L = C.get('Learn'), D = C.get('Decks'), s = L.state;
  const PL = C.get('LEARN_PLANS');
  for (const P of Object.values(PL)) for (const id of P.decks || []) assert.ok(s.decks.some(d => d.id === id), `колода ${id} существует`);
  assert.equal(D.planOf(s), 'a1', 'новое обучение — весь A1 (A1+)');
  assert.deepEqual([...D.plans(s)], ['a1start', 'a1', 'a2', 'b1', 'verbs'], 'без своих колод «Свои колоды» не предлагаем');
  const a1card = s.decks.find(d => d.id === 'a1-family').cards[0];
  s.progress[D.pkey(a1card)] = { step: 3, rev: 0, due: 0, right: 3, wrong: 0, built: true };
  D.applyPlan(s, 'a1start');
  assert.equal(D.planOf(s), 'a1start');
  assert.ok(D.planStats(s, 'a1start').words < D.planStats(s, 'a1').words);
  D.applyPlan(s, 'a2');
  assert.equal(D.planOf(s), 'a2');
  assert.ok(s.decks.every(d => d.active === (D.levelOf(d) === 'A2')));
  assert.ok(D.prog(s, a1card), 'прогресс A1 на месте');
  assert.ok(D.selectRound(s).every(p => D.levelOf(D.deckOfCard(s, p.card.id)) === 'A2'));
  D.applyPlan(s, 'verbs');
  assert.ok(D.activeCards(s).length > 200 && s.decks.filter(d => d.active).every(d => /omega|contr|mid|verbs/.test(d.id)));
  assert.ok(s.decks.filter(d => /omega|contr|mid|verbs/.test(d.id)).every(d => d.active), 'все колоды глаголов — в подборке, и новые половины тоже');
  s.decks.find(d => d.id === 'a2-verbs').active = false;
  assert.equal(D.planOf(s), null, 'выключили колоду вручную — свой набор');
  s.decks.push(D.makeDeck('Моя', [{ front: 'νερό', back: 'вода' }]));
  assert.ok(D.plans(s).includes('own'));
  D.applyPlan(s, 'own');
  assert.deepEqual([...s.decks.filter(d => d.active).map(d => d.name)], ['Моя']);
});

test('выключенные колоды: «на паузе» — ни новых, ни повторения; «без новых слов» — начатое доучивается и повторяется', () => {
  const C = fresh();
  const L = C.get('Learn'), D = C.get('Decks'), s = L.state;
  assert.equal(D.settings(s).offDecks, 'pause', 'по умолчанию — как раньше');
  const a1 = s.decks.find(d => d.id === 'a1-family'), [learned, learning, untouched] = a1.cards;
  s.progress[D.pkey(learned)] = { step: 3, rev: 1, due: 0, right: 3, wrong: 0, built: true };
  s.progress[D.pkey(learning)] = { step: 1, rev: -1, due: 0, right: 1, wrong: 0 };
  D.applyPlan(s, 'a2');
  const keys = () => new Set(D.activeCards(s).map(c => D.pkey(c)));
  assert.ok(!keys().has(D.pkey(learned)) && !keys().has(D.pkey(learning)), 'на паузе: слов выключенной колоды нет в раундах');
  assert.equal(D.offDeckCount(s), 0);
  s.settings.offDecks = 'review';
  const k = keys();
  assert.ok(k.has(D.pkey(learned)) && k.has(D.pkey(learning)), 'без новых слов: начатое из выключенной колоды — в раундах');
  assert.ok(!k.has(D.pkey(untouched)), 'нетронутое слово выключенной колоды новым не приходит');
  assert.equal(D.offDeckCount(s), 2);
  const plan = D.roundPlan(s);
  assert.ok(plan.learning.includes(learning) && plan.due.includes(learned), 'заучиваемое и выученное из A1 идут в раунд');
  assert.ok(plan.fresh.every(c => D.levelOf(D.deckOfCard(s, c.id)) === 'A2'), 'новые — только из включённых колод');
  assert.equal(plan.inRotation, 1, 'заучиваемое из выключенной колоды занимает место в заучивании');
  assert.equal(C.get('Decks').fixSettings({}).offDecks, 'pause', 'старое сохранение без настройки — на паузе');
});

test('колоды: встроенная колода, которой больше нет, уходит из сохранения вместе с прогрессом слов, которых больше нигде нет', () => {
  const C = fresh();
  const L = C.get('Learn'), D = C.get('Decks'), s = L.state;
  const gone = D.makeDeck('B1 · Фразы для письма', [{ front: 'Φιλιά,', back: 'Целую,' }, { front: 'Αγαπητέ μου,', back: 'Дорогой мой,' }], { id: 'b1-phr', builtin: true });
  const mine = D.makeDeck('Мои фразы', [{ front: 'Φιλιά,', back: 'Целую,' }]);
  s.decks.push(gone, mine);
  for (const c of gone.cards) s.progress[D.pkey(c)] = { step: 1, rev: -1, due: 0, right: 1, wrong: 0 };
  D.ensureBuiltins(s);
  assert.ok(!s.decks.some(d => d.id === 'b1-phr'));
  assert.equal(D.prog(s, gone.cards[1]), null, 'слова больше нигде нет — прогресс ушёл');
  assert.ok(s.decks.includes(mine) && D.prog(s, mine.cards[0]), 'слово есть в своей колоде — прогресс остался');
});

test('колоды: слово переехало из A1 в A2 — прогресс идёт за ним', () => {
  const C = fresh();
  const L = C.get('Learn'), D = C.get('Decks');
  const s = L.state;
  // сохранение со старыми колодами (v2): «ξενώνας» ещё в A1, колод A2/B1 нет
  const cur = s.decks.find(d => d.id === 'a1-city');
  const old = D.makeDeck(cur.name, [...cur.cards, { front: 'ξενώνας', back: 'гостевой дом', hint: 'ο ξενώνας' }], { id: 'a1-city', builtin: true });
  old.ver = 2;
  s.decks = s.decks.filter(d => !/^(a2|b1)-/.test(d.id)).map(d => d.id === 'a1-city' ? old : d);
  const was = old.cards.at(-1), stay = old.cards[0];
  s.progress[D.pkey(was)] = { step: 3, rev: 2, due: 0, right: 5, wrong: 1, built: true };
  s.progress[D.pkey(stay)] = { step: 1, rev: -1, due: 0, right: 1, wrong: 0 };
  const learned = D.learnedCount(s);
  const added = D.ensureBuiltins(s);
  assert.ok(added >= 10, 'добавились колоды A2 и B1');
  const a2 = s.decks.find(d => D.levelOf(d) === 'A2' && d.cards.some(c => c.front === 'ξενώνας')), moved = a2.cards.find(c => c.front === 'ξενώνας');   // в v6 — «Путешествия»
  assert.equal(a2.active, false);
  assert.deepEqual({ ...D.prog(s, moved) }, { step: 3, rev: 2, due: 0, right: 5, wrong: 1, built: true });
  assert.ok(D.prog(s, s.decks.find(d => d.id === 'a1-city').cards[0]), 'прогресс оставшихся в A1 слов не трогается');
  assert.ok(!s.decks.find(d => d.id === 'a1-city').cards.some(c => c.front === 'ξενώνας'));
  assert.equal(D.learnedCount(s), learned, 'выученных слов не стало меньше');
  assert.equal(D.ensureBuiltins(s), 0, 'повторный запуск ничего не меняет');
});

test('колоды v4: большую колоду A1 поделили надвое — прогресс переехавших слов идёт за ними; новые колоды A1 включены', () => {
  const C = fresh();
  const L = C.get('Learn'), D = C.get('Decks'), s = L.state;
  // сохранение со старыми колодами: в «a1-food» лежат и слова «a1-home», колод «a1-home», «a1-shop», «a1-adj», «a1-conn» ещё нет
  // (так в v4 поделили ж. р. A1; в v10 A1 пересобран по темам — механизм тот же)
  const f1 = s.decks.find(d => d.id === 'a1-food'), f2 = s.decks.find(d => d.id === 'a1-home');
  const old = D.makeDeck('A1 · Еда и дом', [...f1.cards, ...f2.cards], { id: 'a1-food', builtin: true });
  old.ver = 3;
  s.decks = s.decks.filter(d => !['a1-home', 'a1-shop', 'a1-adj', 'a1-conn'].includes(d.id)).map(d => d.id === 'a1-food' ? old : d);
  const was = old.cards.at(-1), stay = old.cards[0];
  s.progress[D.pkey(was)] = { step: 3, rev: 2, due: 0, right: 5, wrong: 1, built: true };
  s.progress[D.pkey(stay)] = { step: 1, rev: -1, due: 0, right: 1, wrong: 0 };
  const learned = D.learnedCount(s);
  assert.equal(D.ensureBuiltins(s), 4, 'добавились a1-home, a1-shop, a1-adj, a1-conn');
  const moved = s.decks.find(d => d.id === 'a1-home').cards.find(c => c.front === was.front);
  assert.ok(D.prog(s, moved) && D.prog(s, moved).right === 5);
  assert.ok(D.prog(s, s.decks.find(d => d.id === 'a1-food').cards[0]), 'прогресс оставшихся слов на месте');
  assert.equal(D.learnedCount(s), learned, 'выученных слов не стало меньше');
  assert.ok(['a1-home', 'a1-shop', 'a1-adj', 'a1-conn'].every(id => s.decks.find(d => d.id === id).active), 'новые колоды A1 включены');
  // колоды по 15–70 слов; в версиях 5 и 6 — ещё по 100 новых слов (и реквалификация: в v6 в A1 — 3 из A2 и 4 из B1, в A2 — 2 из B1), в v7 — 100 в B1, в v8 — 224 слова из библиотеки (A1 73, A2 65, B1 86), в v9 — 228 свежих слов читалки (A1 69, A2 56, B1 103);
  // в v10 A1 пересобран по темам: 631 слово (ядро; 40 новых), остальное — в A2 и B1
  // в v11 — по 100 слов учебника в A1, A2 и B1
  // в v12 — чистка A1 по tools/words/LEVELS.md: 66 слов учебника, не прошедших «тест взрослого новичка», — в A2
  // в v13 — весь остаток A1 учебника (316 слов): A1 15 (+2 сотни для полноты ряда), A2 127 (+1), B1 40, отсеяно 134
  // в v14 — слова наших рассказов библиотеки (tools/words/additions_v14.py): A1 3, A2 42, B1 32; ещё 10 правок — подсказки и перевод
  // в v15 — новая редакция «Ποιον να διαλέξω;» (additions_v15.py): A2 8, B1 9; 4 подсказки
  const lvl = l => s.decks.filter(d => D.levelOf(d) === l).reduce((t, d) => t + d.cards.length, 0);
  assert.deepEqual([lvl('A1'), lvl('A2'), lvl('B1')], [685, 1326, 1324]);
  assert.ok(s.decks.filter(d => D.levelOf(d)).every(d => d.cards.length >= 15 && d.cards.length <= 70));
});

test('колоды v5: числа ушли в свою колоду, ότι — из A2 в A1, φθηνός убран (есть φτηνός); прогресс идёт за словом', () => {
  const C = fresh();
  const L = C.get('Learn'), D = C.get('Decks'), s = L.state;
  // сохранение v4: числа в «a1-adv», ότι в «a2-conn», φθηνός в «a2-adj», колод «a1-num» и «a1-pron» ещё нет
  const card = (front, back, hint = '') => ({ front, back, hint });
  const adv = s.decks.find(d => d.id === 'a1-adv'), conn2 = s.decks.find(d => d.id === 'a2-conn'), adj2 = s.decks.find(d => d.id === 'a2-adj');
  const oldAdv = D.makeDeck('A1 · Числа и наречия места', [...adv.cards, card('δύο', 'два')], { id: 'a1-adv', builtin: true });
  const oldConn = D.makeDeck('A2 · Связки и наречия', [...conn2.cards, card('ότι', 'что (союз)', 'ξέρω ότι…')], { id: 'a2-conn', builtin: true });
  const oldAdj = D.makeDeck('A2 · Прилагательные', [...adj2.cards, card('φθηνός', 'дешёвый')], { id: 'a2-adj', builtin: true });
  for (const d of [oldAdv, oldConn, oldAdj]) d.ver = 4;
  oldConn.active = true;
  const swap = { 'a1-adv': oldAdv, 'a2-conn': oldConn, 'a2-adj': oldAdj };
  s.decks = s.decks.filter(d => !['a1-num', 'a1-pron'].includes(d.id)).map(d => swap[d.id] || d);
  const two = oldAdv.cards.at(-1), oti = oldConn.cards.at(-1);
  s.progress[D.pkey(two)] = { step: 3, rev: 2, due: 0, right: 5, wrong: 1, built: true };
  s.progress[D.pkey(oti)] = { step: 2, rev: 1, due: 0, right: 3, wrong: 0, built: true };
  assert.equal(D.ensureBuiltins(s), 2, 'добавились «Числа» и «Местоимения и вопросы»');
  const num = s.decks.find(d => d.id === 'a1-num'), pron = s.decks.find(d => d.id === 'a1-pron');
  assert.ok(num.active && pron.active, 'новые колоды A1 включены');
  assert.deepEqual([...num.cards.slice(0, 3).map(c => c.front)], ['μηδέν', 'ένα', 'δύο'], 'числа — по порядку');
  assert.equal(D.prog(s, num.cards.find(c => c.front === 'δύο')).right, 5, 'прогресс «δύο» — в «Числах»');
  const oti1 = s.decks.find(d => d.id === 'a1-conn').cards.find(c => c.front === 'ότι');
  assert.equal(D.prog(s, oti1).right, 3, 'прогресс «ότι» — в A1');
  assert.ok(!s.decks.find(d => d.id === 'a2-conn').cards.some(c => c.front === 'ότι'));
  assert.ok(!s.decks.some(d => d.cards.some(c => c.front === 'φθηνός')), 'φθηνός — только как φτηνός в A1');
  assert.equal(s.decks.find(d => d.id === 'a1-adv').name, 'A1 · Наречия: где? когда?');
  assert.ok(['a1-num', 'a1-pron'].every(id => C.get('LEARN_PLANS').a1start.decks.includes(id)), '«A1 · начинающий» — с числами и местоимениями');
});

test('колоды v6: тематические колоды — слова своей темы переезжают туда с прогрессом; новая колода уровня — как остальные колоды уровня', () => {
  const C = fresh();
  const L = C.get('Learn'), D = C.get('Decks'), s = L.state;
  const THEME = ['a1-time', 'a1-food', 'a1-home', 'a1-body', 'a1-city', 'a2-health', 'a2-travel', 'a2-leisure', 'b1-work', 'b1-society', 'b1-eco'];
  // сохранение v5: καφές — в другой колоде A1 (тогда — «a1-masc», здесь — «a1-things»), στόμα — в «a2-neut»; тематических колод ещё нет; игрок включил A2, B1 выключен
  const card = (front, back, hint = '') => ({ front, back, hint });
  const masc = s.decks.find(d => d.id === 'a1-things'), neut2 = s.decks.find(d => d.id === 'a2-neut');
  const oldMasc = D.makeDeck(masc.name, [...masc.cards, card('καφές', 'кофе', 'ο καφές')], { id: 'a1-things', builtin: true });
  const oldNeut = D.makeDeck(neut2.name, [...neut2.cards, card('στόμα', 'рот', 'το στόμα · τα στόματα')], { id: 'a2-neut', builtin: true });
  for (const d of [oldMasc, oldNeut]) d.ver = 5;
  const swap = { 'a1-things': oldMasc, 'a2-neut': oldNeut };
  s.decks = s.decks.filter(d => !THEME.includes(d.id)).map(d => swap[d.id] || d);
  for (const d of s.decks) if (D.levelOf(d) === 'A2') d.active = true;
  const kafes = oldMasc.cards.at(-1), stoma = oldNeut.cards.at(-1);
  s.progress[D.pkey(kafes)] = { step: 3, rev: 2, due: 0, right: 6, wrong: 0, built: true };
  s.progress[D.pkey(stoma)] = { step: 2, rev: 1, due: 0, right: 2, wrong: 1 };
  assert.equal(D.ensureBuiltins(s), THEME.length, 'добавились все тематические колоды');
  const deck = id => s.decks.find(d => d.id === id), has = (id, w) => deck(id).cards.find(c => c.front === w);
  assert.equal(D.prog(s, has('a1-food', 'καφές')).right, 6, 'прогресс «καφές» — в «Еде и напитках»');
  assert.equal(D.prog(s, has('a1-body', 'στόμα')).right, 2, 'στόμα переехал из A2 в A1 вместе с прогрессом');
  assert.ok(!has('a1-things', 'καφές') && !has('a2-neut', 'στόμα'));
  assert.ok(['a1-time', 'a1-food', 'a1-body'].every(id => deck(id).active), 'новые колоды A1 включены, как остальные A1');
  assert.ok(['a2-health', 'a2-travel', 'a2-leisure'].every(id => deck(id).active), 'A2 включён — новые колоды A2 тоже');
  assert.ok(['b1-work', 'b1-society', 'b1-eco'].every(id => !deck(id).active), 'B1 выключен — новые колоды B1 тоже');
  assert.deepEqual([...deck('a1-time').cards.slice(0, 3).map(c => c.front)], ['Δευτέρα', 'Τρίτη', 'Τετάρτη'], 'дни — по порядку');
  assert.ok(['a1-time', 'a1-food', 'a1-home', 'a1-body', 'a1-city'].every(id => C.get('LEARN_PLANS').a1start.decks.includes(id)), '«A1 · начинающий» — с тематическими колодами');
});

test('колоды v7: +100 слов B1 и четыре тематические колоды B1; включённый B1 — новые колоды тоже включены', () => {
  const C = fresh();
  const L = C.get('Learn'), D = C.get('Decks'), s = L.state;
  const NEWD = ['b1-edu', 'b1-media', 'b1-feel', 'b1-law'];
  // сохранение v6: новых колод B1 ещё нет, игрок включил B1
  s.decks = s.decks.filter(d => !NEWD.includes(d.id));
  for (const d of s.decks) if (D.levelOf(d) === 'B1') d.active = true;
  assert.equal(D.ensureBuiltins(s), NEWD.length, 'добавились все новые колоды B1');
  const deck = id => s.decks.find(d => d.id === id);
  assert.ok(NEWD.every(id => deck(id).active && D.levelOf(deck(id)) === 'B1'), 'B1 включён — новые колоды B1 тоже');
  assert.deepEqual(NEWD.map(id => deck(id).cards.length), [31, 19, 40, 19]);   // в v8, v9, v11, v13, v14, v16 и v17 — ещё слова из библиотеки и учебника
  assert.ok(deck('b1-verbs').cards.some(c => c.front === 'αναλύω') && [deck('b1-conn'), deck('b1-conn2')].some(d => d.cards.some(c => c.front === 'σύμφωνα με')));
});

test('сохранение: старое общее сохранение делится на город и обучение', () => {
  const C = loadCore();
  C.run('Game.genMap();');
  const old = C.run('(() => { const s = Game.newState(); s.decks = Learn.newState().decks; s.progress = { x: { step: 1, rev: -1, due: 0, right: 1, wrong: 0 } }; s.settings = { learnSteps: 4 }; s.learnLog = {}; s.stats = { right: 5, wrong: 1, rounds: 2, learned: 0, goats: 3 }; s.logos = 77; return JSON.stringify(s); })()');
  const io = memoryIO({ 'greekgame.save.v2': old });
  const boot = C.get('Session').start(io);
  assert.equal(boot.migrated, true);
  assert.equal(C.get('Game').state.logos, 77);
  assert.equal(C.get('Game').state.stats.goats, 3);
  assert.equal(C.get('Learn').state.settings.learnSteps, 4);
  assert.equal(C.get('Learn').state.stats.right, 5);
  assert.ok(io.data['greekgame.city.v1'] && io.data['greekgame.learn.v1'] && io.data['greekgame.save.v2.bak']);
  assert.equal(io.data['greekgame.save.v2'], undefined);
});

test('сохранение: новая игра не трогает обучение', () => {
  const C = loadCore(); C.run('Game.genMap();');
  const io = memoryIO();
  C.get('Session').start(io);
  const L = C.get('Learn'), G = C.get('Game');
  L.state.progress.a = { step: 2, rev: -1, due: 0, right: 2, wrong: 0 }; L.save();
  G.state.logos = 100; G.save();
  G.newGame();
  assert.ok(io.restarted);
  const C2 = loadCore(); C2.run('Game.genMap();');
  C2.get('Session').start(io);
  assert.equal(C2.get('Game').state.logos, 0);
  assert.ok(C2.get('Learn').state.progress.a);
  // игру уже знают: вместо приветствия новичка — рассказ о начале пути, обучение не предлагается (пройти можно во вкладке «Эпоха»)
  const t = C2.get('Game').state.tutorial;
  assert.ok(C2.get('Game').state.introPending && t.veteran && !t.offer && !t.on);
});

test('две вкладки: старая не затирает новую игру — «отставшая» вкладка больше ничего не пишет', () => {
  const io = memoryIO(), CITY = 'greekgame.city.v1', LEARN = 'greekgame.learn.v1';
  const tab = seed => { const C = loadCore({ seed }); C.run('Game.genMap();'); C.get('Session').start(io); return C; };
  // вкладка A: давняя игра в железном веке
  const A = tab(1), SA = A.get('Session'); let lostA = 0; SA.onLost = () => lostA++;
  A.get('Game').state.epoch = 2; SA.saveAll(); SA.saveAll();
  assert.equal(lostA, 0, 'свои записи подряд — не помеха');
  // вкладка B открыла ту же игру и начала новую
  const B = tab(2);
  assert.equal(B.get('Game').state.epoch, 2);
  B.get('Game').newGame();
  assert.equal(JSON.parse(io.data[CITY]).epoch, 0);
  // A ушла в фон и вернулась (или закрывается браузер — beforeunload): ничего не пишет и останавливается
  SA.saveAll();
  assert.equal(JSON.parse(io.data[CITY]).epoch, 0, 'старый железный век не вернулся');
  assert.equal(lostA, 1);
  assert.equal(A.get('Game').paused, true);
  assert.equal(SA.check(), true); SA.saveAll(); assert.equal(lostA, 1, 'onLost — один раз');
  const learnBefore = io.data[LEARN];
  A.get('Learn').state.stats.right = 999; A.get('Learn').save();
  assert.equal(io.data[LEARN], learnBefore, 'и обучение старая вкладка не трогает');
  // B после перезагрузки пишет как обычно
  const B2 = tab(3), SB2 = B2.get('Session'); let lostB = 0; SB2.onLost = () => lostB++;
  B2.get('Game').state.logos = 7; SB2.saveAll();
  assert.equal(JSON.parse(io.data[CITY]).logos, 7); assert.equal(lostB, 0);
  // полный сброс стирает и штампы — открытая вкладка тоже отстаёт
  const C = tab(4); C.get('Session').wipe();
  assert.equal(io.data[CITY + '.stamp'], undefined);
  assert.equal(SB2.check(), true);
  // без хранилища (приватный режим) — играем без сохранения, но и без ложной тревоги
  const none = { load: () => null, save() {}, remove() {}, restart() {} };
  const D = loadCore({ seed: 5 }); D.run('Game.genMap();'); const SD = D.get('Session'); SD.start(none);
  let lostD = 0; SD.onLost = () => lostD++; SD.saveAll(); SD.saveAll();
  assert.equal(lostD, 0); assert.equal(SD.check(), false);
});

test('дань: Ассирия грабит, Египет — как средний грабёж, но серебром, Персия — твёрдую сумму с присяги; стены и флот', () => {
  const C = fresh(), G = ironAge(C), s = G.state, BAL = C.get('BALANCE');
  assert.equal(G.overlord(), 'assyria'); assert.equal(G.tributeDue(), null);
  s.techs.push('iron', 'phoenicians', 'viticulture', 'pharaoh'); G.tick(0.001); s.pop = 100;   // такт сам подрежет жителей под дома — число ставим после
  assert.equal(G.overlord(), 'egypt');
  // Египет: столько, сколько в среднем унесли бы ассирийцы (30% ценности остальных запасов), — но серебром
  for (const k of Object.keys(s.res)) s.res[k] = k === 'brick' ? 0 : 1000;   // кирпича в железном веке ещё нет
  const W = BAL.worth, other = ['food', 'wood', 'stone', 'copper', 'iron', 'amphora'].reduce((t, k) => t + 1000 * W[k], 0);
  const due = Math.ceil(other * 0.3 / W.silver);
  assert.equal(G.tributeDue(), due);
  s.res.silver = 5000;
  let r = G.raid(true);
  assert.equal(r.lord, 'egypt'); assert.equal(r.paid, due); assert.equal(r.short, 0);
  assert.equal(s.res.silver, 5000 - due); assert.equal(s.res.stone, 1000, 'остальное не тронули');
  // серебра не хватает — недостающую долю добирают грабежом
  s.res.silver = 50; const due2 = G.tributeDue(); r = G.raid(true);
  assert.equal(r.paid, 50); assert.equal(r.short, due2 - 50); assert.equal(s.res.silver, 0);
  assert.ok(r.pct > 0 && r.pct <= 0.5 * (due2 - 50) / due2 + 1e-9, 'грабят только недоплаченную долю');
  // стены: вдвое меньше; флот: ещё −25%
  for (const k of Object.keys(s.res)) s.res[k] = k === 'brick' ? 0 : 1000;
  s.buildings.push({ id: 960, type: 'sp_walls', level: 1, x: 4, y: 1 }); G.tick(0.001); s.pop = 100;
  for (const k of Object.keys(s.res)) s.res[k] = k === 'brick' ? 0 : 1000;
  assert.equal(G.tributeDue(), Math.ceil(other * 0.15 / W.silver));
  s.techs.push('fleet'); G.tick(0.001); s.pop = 100;
  for (const k of Object.keys(s.res)) s.res[k] = k === 'brick' ? 0 : 1000;
  assert.equal(G.tributeDue(), Math.ceil(Math.ceil(other * 0.15 / W.silver) * 0.75));
  // присяга Персии: сумма считается один раз и не растёт с городом
  s.res.silver = 3000; s.res.stone = 3000; s.res.amphora = 3000; s.logos = 5000;
  assert.ok(G.research('gifts'));
  assert.equal(G.overlord(), 'persia'); assert.equal(s.tributeFixed, 100 * BAL.tribute.persia);
  s.pop = 400; assert.equal(G.tributeDue(), Math.ceil(400 * 0.75), 'твёрдая подать: рост города её не меняет');
  // Персия: недоимку берут ровно по ценнику, без случайности
  for (const k of Object.keys(s.res)) s.res[k] = 2000;
  s.res.silver = 25;
  const before = Object.fromEntries(Object.entries(s.res));
  r = G.raid(true);
  assert.equal(r.lord, 'persia'); assert.equal(r.paid, 25); assert.equal(r.short, 300 - 25);
  const value = Object.keys(before).filter(k => k !== 'silver').reduce((t, k) => t + (before[k] - s.res[k]) * (W[k] || 1), 0);
  assert.ok(Math.abs(value - r.short * W.silver) < 100, `взяли по ценнику: ${value} ≈ ${r.short * W.silver}`);
});

test('железный век: «через силу» — закупка за рубежом (после «Финикийцев» — серебром); топоры и кирки; врачи; ваза Амафунта; переход', () => {
  const C = fresh(), G = ironAge(C), s = G.state, BAL = C.get('BALANCE'), T = C.get('TECH_BY_ID'), B = C.get('BUILDINGS');
  // путь «через силу» — закупка: ресурсы «с умом» ×3 и за каждый прежний λ — ремёсла (buy), всё ×1.5; ремёсла после «Финикийцев» — серебро
  assert.deepEqual(Object.keys(G.techPrice(T.iron, 'labor').cost).sort(), ['copper', 'goods', 'stone', 'wood'], 'до «Финикийцев» — медь и ремёсла, к месту — лес и камень');
  s.techs.push('phoenicians');
  const lab = G.techPrice(T.doctors, 'labor').cost;
  assert.equal(lab.silver, T.doctors.laborBase.silver * 3 * BAL.laborEpochMult[2] + 280 * T.doctors.buy.goods * BAL.laborEpochMult[2] / 5, '«через силу» — от прежней ресурсной части (laborBase)');
  assert.equal(lab.goods, undefined); assert.equal(lab.wood, undefined); assert.equal(lab.stone, undefined);
  for (const id of ['iron', 'syllabary', 'phoenicians', 'viticulture', 'pharaoh', 'irontools', 'doctors', 'fleet', 'gifts']) assert.ok(typeof T[id].buy === 'object' && T[id].epoch === 2, id);
  // топоры и кирки: пока есть железо, лесорубы и каменоломни дают +30% и тратят железо
  const lj = { id: 950, type: 'lumber', level: 9, x: 1, y: 1 }; s.buildings.push(lj);
  assert.equal(G.tradeOf(lj), null);
  s.techs.push('phoenicians', 'irontools'); G.tick(0.001);
  const t = G.tradeOf(lj), p = G.prodOf(lj);
  assert.ok(Math.abs(t.wood / p.wood - 0.3) < 1e-9 && t.iron < 0);
  s.res.iron = 0; const r0 = G.production(G.effects(), 999).rates.wood;
  s.res.iron = 500; const r1 = G.production(G.effects(), 999).rates;
  assert.ok(r1.wood > r0 && r1.iron < 0, 'с железом дерева больше, железо уходит');
  // врачи: +2 места в жилище
  const h = { id: 951, type: 'house', level: 5, x: 2, y: 1 }; s.buildings.push(h); G.tick(0.001);
  const cap0 = G.houseCapOf(h); s.techs.push('doctors'); G.tick(0.001);
  assert.equal(G.houseCapOf(h), cap0 + 2);
  // ваза Амафунта: после топоров и кирок, склады +25%
  assert.equal(B.sp_amathus.tech, 'irontools'); assert.equal(B.sp_amathus.logos, 0);
  const cap = G.storageCap(); s.buildings.push({ id: 952, type: 'sp_amathus', level: 1, x: 3, y: 1 }); G.tick(0.001);
  assert.ok(G.storageCap() > cap);
  // переход: нужны гробницы Саламина, святилища Афродиты и Аполлона и все знания эпохи
  const reqs = G.epochReqs();
  for (const w of ['sp_salamis', 'sp_aphrodite', 'sp_apollo']) assert.ok(reqs.some(q => q.kind === 'special' && q.type === w && !q.ok), w);
  assert.ok(reqs.some(q => q.kind === 'techs' && q.need === C.get('TECHS').filter(x => x.epoch === 2).length));
  assert.ok(reqs.some(q => q.kind === 'res' && q.res === 'silver') && reqs.some(q => q.kind === 'res' && q.res === 'iron'));
});

test('«Флот царей» требует Царские гробницы Саламина (reqWonder)', () => {
  const C = fresh(), G = ironAge(C), s = G.state, T = C.get('TECH_BY_ID').fleet;
  s.techs.push('iron', 'phoenicians', 'viticulture', 'pharaoh');
  s.buildings.push({ id: 872, type: 'storehouse', level: 9, x: 7, y: 7 }, { id: 873, type: 'storehouse', level: 9, x: 8, y: 7 });   // флоту нужно 6000 дерева
  G.tick(0.001); for (const k of Object.keys(s.res)) s.res[k] = 30000; s.logos = 5000;   // после такта — склад не обрезает
  let st = G.techStatus(T);
  assert.ok(st.locked && st.reason.code === 'needBuilding' && st.reason.type === 'sp_salamis');
  assert.equal(G.research('fleet'), false);
  const t = G.map.find(t => !G.buildingAt(t.x, t.y) && G.canPlaceOn('sp_salamis', t));
  s.buildings.push({ id: 991, type: 'sp_salamis', level: 1, x: t.x, y: t.y });
  st = G.techStatus(T);
  assert.ok(st.ok, 'с гробницами — можно');
  assert.ok(G.research('fleet'));
  assert.equal(G.techLinks('fleet').wonder, 'sp_salamis');
  assert.deepEqual([...G.wonderFor('sp_salamis')], ['fleet']);
});

test('справочные расчёты (facts): где добыть, на что идёт, таблица уровней, что устаревает', () => {
  const C = fresh(), G = ironAge(C), s = G.state;
  // до «Финикийцев» товары делают мастерские; после — серебро, а товары уходят
  let U = G.resourceUses('goods');
  assert.ok(U.from.some(x => x.type === 'workshop') && U.goats && U.gone && !U.gone.done);
  s.techs.push('phoenicians', 'viticulture');
  U = G.resourceUses('goods');
  assert.deepEqual([U.from.length, U.goats, U.gone.done, U.gone.into], [0, false, true, 'silver']);
  const S = G.resourceUses('silver');
  assert.ok(['workshop', 'port'].every(t => S.from.some(x => x.type === t && x.via === 'prod')));
  assert.ok(S.from.some(x => x.type === 'port' && x.via === 'trade' && x.tech === 'viticulture'), 'гавань продаёт амфоры за серебро');
  assert.ok(!['sp_aphrodite', 'sp_salamis', 'sp_troodos2'].some(t => S.to.some(x => x.kind === 'building' && x.type === t)), 'серебра в чудесах царств нет: его забирает дань');
  assert.ok(S.to.some(x => x.kind === 'tech' && x.id === 'pharaoh'), 'знания — с серебром');
  assert.ok(!S.to.some(x => x.kind === 'building' && x.type === 'sp_palace'), 'чудо прошлой эпохи уже не строят');
  assert.ok(S.to.some(x => x.kind === 'epoch' && x.epoch === 2));
  assert.equal(G.refProd('workshop').silver, 0.02);
  // таблица уровней: поле, склад, писцы
  const F = G.levelTable('field');
  assert.equal(F.kind, 'prod'); assert.equal(F.res, 'food'); assert.equal(F.rows.length, G.topLevel());
  assert.ok(Math.abs(F.rows[4].value - 0.5 * G.levelMult(5)) < 1e-9 && F.rows[4].step === G.levelStep(5) && F.rows[2].logos > 0);
  assert.equal(G.levelTable('storehouse').rows[9].value, G.storageOf({ type: 'storehouse', level: 10 }));
  assert.equal(G.levelTable('scribe').kind, 'logos');
  // устаревание
  assert.deepEqual([...G.obsoleteAfter('goatpen').into].sort(), ['olivegrove', 'vineyard']);
  assert.equal(G.obsoleteAfter('field'), null);
  assert.equal(JSON.stringify(G.obsoleteAfter('house')), JSON.stringify({ tech: 'romanarch', into: [], sunset: true }), 'жилища доживают после «Римской архитектуры»');
  assert.deepEqual([...G.techLinks('iron').opens].sort(), ['forge', 'sp_salamis']);
  assert.ok(G.logosPrices('techs').includes(165) && ['sp_salamis', 'sp_aphrodite', 'sp_apollo'].every(w => G.advanceWonders().includes(w)));
});

test('с 4-го уровня улучшения просят товары (как медь с 6-го); после «Финикийцев» — серебром', () => {
  const C = fresh(), G = C.get('Game'), BAL = C.get('BALANCE');
  assert.equal(BAL.goodsFromLevel, 4);
  assert.ok(!G.upgradeCost('house', 2).cost.goods, 'на 2-м ещё нет');
  for (const t of ['house', 'field', 'workshop']) assert.equal(G.upgradeCost(t, 4).cost.goods, 15, t);
  assert.equal(G.upgradeCost('house', 6).cost.goods, Math.ceil(15 * BAL.upCostGrowth ** 2));
  assert.equal(G.upgradeCost('house', 5).cost.goods, undefined, 'уровень за Логос — только λ');
  G.state.techs.push('phoenicians');
  const c = G.upgradeCost('house', 4).cost;
  assert.ok(!c.goods && c.silver === 3, 'после «Финикийцев» товары — серебром 5 : 1');
});

/** Эллинский Кипр: все знания прошлых эпох, большие запасы, гавань у моря. */
function hellenic(C) {
  const G = C.get('Game'), s = G.state;
  s.epoch = 3;
  s.techs = C.get('TECHS').filter(t => t.epoch < 3).map(t => t.id);
  s.pop = 150; s.logos = 5000;
  for (const k of Object.keys(s.res)) s.res[k] = 3000;
  s.res.brick = 0;   // кирпич — только после «Обожжённого кирпича» (Римский Кипр)
  s.buildings.push({ id: 880, type: 'storehouse', level: 12, x: 5, y: 7 }, { id: 881, type: 'storehouse', level: 12, x: 6, y: 7 });
  G.tick(0.001);
  return G;
}
const addPort = G => {
  const t = G.map.find(t => !G.buildingAt(t.x, t.y) && G.canPlaceOn('port', t));
  const b = { id: 882, type: 'port', level: 9, x: t.x, y: t.y }; G.state.buildings.push(b); return b;
};

test('переход из железного века ведёт в эллинский Кипр — он открыт, игра не кончается; старое «конец прототипа» снимается', () => {
  const C = fresh(), G = ironAge(C), s = G.state, E = C.get('EPOCHS');
  assert.equal(E[3].maxLevel, 15); assert.ok(!E[3].locked && E[3].advance && !E[4].locked && !E[4].advance && E[4].maxLevel === 15);
  s.techs.push(...C.get('TECHS').filter(t => t.epoch === 2).map(t => t.id));
  for (const [i, w] of ['sp_salamis', 'sp_aphrodite', 'sp_apollo'].entries()) {   // обязательные чудеса царств
    const t = G.map.find(t => !G.buildingAt(t.x, t.y) && G.canPlaceOn(w, t));
    s.buildings.push({ id: 990 + i, type: w, level: 1, x: t.x, y: t.y });
  }
  s.pop = 200; s.res.silver = 2600; s.res.iron = 1600; s.res.stone = 10000;
  s.buildings.push({ id: 873, type: 'storehouse', level: 12, x: 4, y: 7 }); G.tick(0.001); s.pop = 200;
  assert.ok(G.advanceEpoch());
  assert.equal(s.epoch, 3); assert.equal(s.finished, false); assert.equal(G.maxLevel(), 15);
  const req = G.epochReqs(); assert.ok(req && req.some(r => r.kind === 'pop' && r.need === 200), 'переход в Римский Кипр — по своим условиям');
  // старое сохранение, где переход в эпоху 3 был концом прототипа
  const io = memoryIO({ [G.KEY]: JSON.stringify(Object.assign({}, s, { finished: true })) });
  G.io = io; assert.equal(G.load().finished, false);
});

test('эллинский Кипр: 13-й и 14-й — после «Своей монеты», за ресурсы и монеты; 15-й — только λ, 5 «баз»', () => {
  const C = fresh(), G = hellenic(C), s = G.state, BAL = C.get('BALANCE'), B = C.get('BUILDINGS');
  const up13 = G.upgradeCost('house', 13), up14 = G.upgradeCost('house', 14);
  assert.ok(up13.cost.silver >= 60 && up13.cost.iron > 0 && !up13.logos, '13-й — ресурсы, железо и монеты');
  assert.ok(up14.cost.silver > up13.cost.silver && up14.cost.iron > up13.cost.iron && !up14.logos, '14-й — тоже ресурсы, дороже');
  assert.equal(G.upgradeCost('house', 15).logos, 5 * B.house.lp);
  assert.ok(!Object.keys(G.upgradeCost('house', 15).cost).length, '15-й — только λ');
  assert.equal(BAL.coinFromLevel, 13);
  const f11 = { id: 885, type: 'field', level: 11, x: 9, y: 7 };
  assert.ok(!(G.upgradeInfo(f11).reason || {}).tech, '12-й (железный век) «Своей монеты» не ждёт');
  const b = { id: 883, type: 'field', level: 12, x: 7, y: 7 }; s.buildings.push(b);
  let u = G.upgradeInfo(b);
  assert.ok(!u.ok && u.reason.code === 'needTech' && u.reason.tech === BAL.coinTech, 'без «Своей монеты» 13-го нет');
  s.techs.push('coinage'); u = G.upgradeInfo(b);
  for (const [k, v] of Object.entries(u.cost)) s.res[k] = v;   // 13-й поля дорогой (рост ×1.65 за уровень) — даём ровно сколько нужно
  u = G.upgradeInfo(b);
  assert.ok(u.ok, '13-й открыт'); assert.ok(G.upgrade(b)); assert.equal(b.level, 13);
  // писцам 13-й — ещё и «Алфавит Эвагора»; бонус писцов — +2 п. п. за каждый уровень
  const sc = { id: 884, type: 'scribe', level: 12, x: 8, y: 7 }; s.buildings.push(sc);
  u = G.upgradeInfo(sc); assert.ok(u.reason && u.reason.code === 'needTech' && u.reason.tech === 'alphabet');
  assert.ok(Math.abs(B.scribe.logosBonus + B.scribe.logosBonusPerLevel * 14 - 0.36) < 1e-9, 'писец 15-го — +36% Логоса');
  // склады: ×1.2 за ресурсный уровень, ×1.5 — за уровень мудрости
  assert.deepEqual([13, 14, 15].map(L => Math.round(G.storeMult(L) / G.storeMult(L - 1) * 100) / 100), [1.2, 1.2, 1.5]);
});

test('продажа: любое обычное здание — весь λ уровней и половина ресурсов постройки и улучшений; чудо не продают', () => {
  const C = fresh(), G = hellenic(C), s = G.state, B = C.get('BUILDINGS');
  assert.equal(typeof G.demolish, 'undefined', 'сноса даром больше нет');
  const wonder = s.buildings.find(b => B[b.type].special);
  if (wonder) assert.equal(G.sellInfo(wonder), null, 'чудо убирают на склад, а не продают');
  const field = { id: 981, type: 'field', level: 6, x: 2, y: 2 }; s.buildings.push(field);
  // ожидание: постройка (без наценки за количество) + улучшения 2..6 по нынешним ценам, пополам; λ — 3-й и 5-й целиком
  const spent = { ...G.liveCost(G.baseCost('field')) };
  let logos = 0;
  for (let L = 2; L <= 6; L++) { const u = G.upgradeCost('field', L); logos += u.logos; for (const [k, v] of Object.entries(u.cost)) spent[k] = (spent[k] || 0) + v; }
  const sl = G.sellInfo(field);
  assert.equal(sl.logos, logos); assert.equal(logos, G.upgradeLogos('field', 3) + G.upgradeLogos('field', 5));
  for (const [k, v] of Object.entries(spent)) assert.equal(sl.res[k], Math.floor(v / 2), k);
  for (const k of Object.keys(s.res)) s.res[k] = 0;
  const logos0 = s.logos;
  assert.ok(G.sell(field)); assert.ok(!s.buildings.includes(field));
  assert.equal(s.logos, logos0 + logos);
  for (const [k, v] of Object.entries(sl.res)) assert.equal(s.res[k], v, 'вернулось ' + k);
  // сверх склада — пропадает (и окно об этом предупреждает)
  const f2 = { id: 982, type: 'field', level: 9, x: 3, y: 2 }; s.buildings.push(f2);
  const cap = G.storageCap(); for (const k of Object.keys(s.res)) s.res[k] = cap;
  const s2 = G.sellInfo(f2);
  assert.deepEqual({ ...s2.over }, { ...s2.res }, 'склад полон — пропадёт всё');
  // доживающее — так же
  const mine = { id: 980, type: 'mine', level: 3, x: 1, y: 1 }; s.buildings.push(mine);
  s.techs.push('coinage', 'coppercoin'); G.tick(0.001);
  assert.ok(G.sellInfo(mine) && G.sell(mine)); assert.ok(!s.buildings.includes(mine));
});

test('эллинский Кипр, первая треть: четыре знания; «через силу» — закупка монетами (медь и железо у монет, амфоры у кораблей, папирус у алфавита)', () => {
  const C = fresh(), G = hellenic(C), T = C.get('TECH_BY_ID');
  assert.deepEqual(['coinage', 'coppercoin', 'piraeus', 'alphabet'].map(id => T[id].epoch), [3, 3, 3, 3]);
  assert.deepEqual(['coinage', 'coppercoin', 'piraeus', 'alphabet'].map(id => T[id].logos), [65, 70, 80, 75], 'λ «с умом» — по курсу обрядов');
  assert.equal(T.alphabet.cost.papyrus, 30, '«с умом» — один корабль папируса');
  assert.deepEqual({ ...G.techPrice(T.coinage).cost }, { silver: 1760, copper: 2800, iron: 400 }, '«с умом» — ресурсов вчетверо больше прежнего');
  // «через силу» — прежний: считается от прежней ресурсной части (laborBase)
  assert.deepEqual({ ...G.techPrice(T.coinage, 'labor').cost }, { silver: 11070, copper: 8780, iron: 680 });
  assert.deepEqual({ ...G.techPrice(T.coppercoin, 'labor').cost }, { silver: 11140, copper: 12830, iron: 1020 });
  assert.deepEqual({ ...G.techPrice(T.piraeus, 'labor').cost }, { food: 20250, wood: 16880, amphora: 6210, silver: 12600 });
  assert.deepEqual({ ...G.techPrice(T.alphabet, 'labor').cost }, { papyrus: 90, silver: 11300 }, '9 сделок папируса');
  assert.ok(G.techStatus(T.coppercoin).locked && G.techStatus(T.piraeus).locked && G.techStatus(T.alphabet).locked);
  assert.ok(G.research('coinage'));
  assert.ok(!G.techStatus(T.piraeus).locked && !G.techStatus(T.coppercoin).locked, 'после Серебряной монеты — и корабли, и медная монета');
});

test('корабли: после «Кораблей в Пирей» и при гавани — через 6 минут; ждут сколько угодно; до 4 сделок грузом или монетами', () => {
  const C = fresh(), G = hellenic(C), s = G.state, BAL = C.get('BALANCE'), S = BAL.ships;
  assert.equal(S.packs.length, 10); assert.equal(new Set(S.packs.map(P => P.id)).size, 10); assert.equal(S.every, 360); assert.equal(S.deals, 4);
  for (const P of S.packs) for (const k of Object.keys(P.want)) assert.ok(['food', 'wood', 'stone', 'iron', 'amphora'].includes(k), 'груз — из ресурсов, которые не уходят: ' + P.id);
  s.timers.ship = 0; G.events(1);
  assert.equal(s.ship, null, 'без знания кораблей нет');
  s.techs.push('coinage', 'piraeus'); G.events(1);
  assert.equal(s.ship, null, 'без гавани кораблей нет');
  addPort(G);
  s.timers.ship = 0.5; G.events(1);
  assert.ok(s.ship && s.ship.deals === 0 && s.ship.give.papyrus === 10 && !s.ship.alts, 'корабль пришёл, груз один');
  assert.equal(G.shipStatus().offers.length, 1);
  assert.ok(G.shipSpot(), 'корабль стоит у гавани');
  assert.ok(G.resVisible('papyrus'));
  G.events(3 * 3600); assert.ok(s.ship, 'ждёт сколько угодно');
  // отгрузить: груз уходит, папирус приходит; корабль остаётся — сделок ещё 3 из 4
  for (const k of Object.keys(s.res)) s.res[k] = 9000;
  const want = Object.assign({}, s.ship.want), before = Object.assign({}, s.res);
  const r = G.shipLoad();
  assert.ok(r && r.how === 'load' && r.left === 3 && !r.sailed); assert.equal(s.res.papyrus, before.papyrus + 10);
  for (const [k, v] of Object.entries(want)) assert.equal(s.res[k], before[k] - v);
  assert.ok(s.ship); assert.equal(G.shipStatus().deals.left, 3);
  // купить за монеты: 750 за 10 листов — 75 за лист, по ценнику на 50% дороже «настоящей» цены (50)
  const W = BAL.worth, worth = c => Object.entries(c).reduce((t, [k, v]) => t + v * W[k], 0);
  assert.equal(W.papyrus, S.price * W.silver); assert.ok(Math.abs(worth(S.buy) / worth(S.give) - 1.5) < 1e-9);
  const silver = s.res.silver;
  assert.ok(G.shipBuy()); assert.equal(s.res.silver, silver - 750);
  const third = G.shipLoad(); assert.ok(third && third.left === 1 && !third.sailed && s.ship);
  // четвёртая сделка — корабль отчаливает сам, следующий — через 6 минут
  const last = G.shipLoad();
  assert.ok(last && last.sailed && last.left === 0); assert.equal(s.ship, null);
  assert.equal(s.res.papyrus, before.papyrus + 40);
  assert.equal(s.timers.ship, 360); assert.equal(G.shipIn(), 360);
  assert.ok(s.log.some(e => e.k === 'shipSailed' && e.p.deals === 4));
  G.events(359); assert.equal(s.ship, null); G.events(1.5); assert.ok(s.ship, 'через 6 минут — следующий');
  // не хватает груза — отгрузить нельзя; «Отправление» без сделок — без штрафа
  for (const k of Object.keys(s.ship.want)) s.res[k] = 0;
  assert.ok(!G.shipStatus().ok); assert.equal(G.shipLoad(), null);
  const res = JSON.stringify(s.res); assert.ok(G.shipDepart()); assert.equal(JSON.stringify(s.res), res); assert.equal(s.ship, null);
  assert.ok(s.log.some(e => e.k === 'shipGone')); assert.equal(s.timers.ship, 360);
  // склады полны папируса — сделка не нужна
  s.timers.ship = 0; G.events(1); for (const k of Object.keys(s.res)) s.res[k] = 9000; s.res.papyrus = G.storageCap();
  const st = G.shipStatus(); assert.ok(!st.ok && !st.buy.ok && st.reason.code === 'shipFull');
});

test('корабли и папирус: время кораблей идёт и офлайн — корабль приходит и ждёт; дань папирус не трогает', () => {
  const C = fresh(), G = hellenic(C), s = G.state, clock = C.clock;
  s.techs.push('coinage', 'piraeus'); addPort(G);
  s.timers.ship = 300; G.events(0.001);
  const papyrus = (s.res.papyrus = 50);   // осталось 300 секунд
  s.lastSave = clock.now; clock.now += 4 * 60 * 1000;
  let a = G.catchUp(); assert.equal(s.ship, null); assert.ok(!a.ship);
  assert.ok(Math.abs(G.shipIn() - 60) < 0.01, 'отсчёт шёл и без игрока');
  s.lastSave = clock.now; clock.now += 20 * 60 * 1000;
  a = G.catchUp();
  assert.ok(s.ship && a.ship, 'пришёл, пока игрока не было'); assert.equal(s.ship.deals, 0);
  s.lastSave = clock.now; clock.now += 60 * 60 * 1000; G.catchUp();
  assert.ok(s.ship, 'и ждёт'); assert.equal(s.res.papyrus, papyrus);
  // Персия: недоимку берут запасами по ценнику — кроме папируса
  s.tributeFixed = 100000; s.res.silver = 0; s.timers.raid = 0; G.events(0.1);
  assert.equal(s.res.papyrus, papyrus, 'папирус не берут');
  assert.ok(s.res.food < 3000, 'остальное берут');
});

test('эллинский Кипр, вторая треть: пять знаний, Дворец Вуни, стены — в склад, праздники ×3, конец дани', () => {
  const C = fresh(), G = hellenic(C), s = G.state, T = C.get('TECH_BY_ID'), B = C.get('BUILDINGS'), R = C.get('RITUAL_BY_ID'), BAL = C.get('BALANCE');
  const ids = ['symposion', 'kitionsword', 'vounibaths', 'choregia', 'alexander'];
  assert.deepEqual(ids.map(id => T[id].epoch), [3, 3, 3, 3, 3]);
  assert.deepEqual(ids.map(id => T[id].logos), [75, 80, 85, 85, 85], 'λ «с умом» — по курсу начала эпохи');
  assert.deepEqual(ids.map(id => T[id].cost.papyrus || 0), [0, 0, 0, 30, 30], '«с умом» папирус — один корабль, в пьесах и письмах');
  // «через силу» — импорт: папирус — около половины цены по ценнику
  const W = BAL.worth, worth = c => Object.entries(c).reduce((t, [k, v]) => t + v * W[k], 0);
  for (const id of ids) { const c = G.techPrice(T[id], 'labor').cost, share = c.papyrus * W.papyrus / worth(c); assert.ok(share > 0.45 && share < 0.55, `${id}: папирус ${share}`); }
  s.techs.push('coinage', 'coppercoin', 'piraeus', 'alphabet'); s.logos = 5000;
  for (const k of Object.keys(s.res)) s.res[k] = 30000;
  s.buildings.push({ id: 990, type: 'storehouse', level: 15, x: 9, y: 9 }, { id: 991, type: 'storehouse', level: 15, x: 10, y: 9 }); G.tick(0.001);
  assert.deepEqual({ ...G.techPrice(T.choregia, 'labor').cost }, { amphora: 4200, silver: 8200, papyrus: 190 });
  assert.deepEqual({ ...G.techPrice(T.alexander, 'labor').cost }, { food: 20000, iron: 1400, silver: 7200, papyrus: 200 });
  // Симпосий и Фалисии: виноградники +30% (рощи — нет), «Обряд урожая» → Фалисии: зерно и виноградники ×3 на 15 минут
  const vb = G.bonusMult('vineyard', 'amphora'), ob = G.bonusMult('olivegrove', 'amphora');
  assert.equal(G.ritualStatus(R.thalysia).hidden, true);
  assert.ok(G.research('symposion'));
  assert.ok(Math.abs(G.bonusMult('vineyard', 'amphora') - vb - 0.3) < 1e-9 && Math.abs(G.bonusMult('olivegrove', 'amphora') - ob) < 1e-9);
  assert.equal(G.ritualStatus(R.harvest).hidden, true); assert.notEqual(G.ritualStatus(R.thalysia).hidden, true);
  assert.equal(R.thalysia.buff.mult.food, 2); assert.equal(R.thalysia.buff.bmult.vineyard, 2); assert.ok(!R.thalysia.buff.bmult.olivegrove);
  // Фалисии не сменяют «Праздник лозы и оливы», а дополняют: виноградники под обоими — ×4
  assert.notEqual(G.ritualStatus(R.vintage).hidden, true, 'праздник лозы и оливы остаётся');
  s.buffs = { thalysia: 600, vintage: 600 }; const fx = G.effects(); s.buffs = {};
  assert.equal(fx.bbuff.vineyard, 3, '+2 и +1 — виноградники ×4'); assert.equal(fx.bbuff.olivegrove, 1);
  assert.ok(!R.thalysia.cost.food, 'зерна в подношениях нет'); assert.equal(G.ritualDur(R.thalysia), 900);
  // Меч царя Китиона: кузницы +30%
  const fb = G.bonusMult('forge', 'iron'); assert.ok(G.research('kitionsword')); assert.ok(Math.abs(G.bonusMult('forge', 'iron') - fb - 0.3) < 1e-9);
  // Дворец Вуни — улучшение Дворца Аласии; без него «Цистерн и бань» не изучить
  assert.equal(B.sp_vouni.upgradeOf, 'sp_palace');
  const walls = { id: 992, type: 'sp_walls', level: 1, x: 11, y: 9 }, pal = { id: 993, type: 'sp_palace', level: 1, x: 12, y: 9 };
  s.buildings.push(walls, pal); G.tick(0.001);
  assert.ok(G.techStatus(T.vounibaths).locked, 'нужен Дворец Вуни');
  const cap0 = G.storageCap();
  assert.ok(G.upgradeWonder('sp_vouni')); assert.equal(pal.type, 'sp_vouni'); G.tick(0.001);
  assert.ok(G.storageCap() > cap0, 'Вуни: склады +40%');
  assert.equal(G.shipRules().buy.silver, 675, 'Вуни: папирус у кормчего — 675 за 10 листов');
  // Цистерны и бани: жители быстрее, стены — склад 9-го уровня, а их +50% — у всего города
  const cap1 = G.storageCap(), gr = G.effects().growth;
  assert.ok(G.research('vounibaths'));
  assert.equal(walls.type, 'storehouse'); assert.equal(walls.level, 9); assert.equal(walls.from, 'sp_walls');
  assert.ok(s.log.some(e => e.k === 'retired' && e.p.from === 'sp_walls'));
  assert.ok(G.storageCap() > cap1, '+50% остались (у всего города), и ещё склад 9-го уровня');
  assert.ok(Math.abs(G.effects().growth - gr - 0.5) < 1e-9);
  assert.equal(G.ritualStatus(R.hearth).hidden, true); assert.notEqual(G.ritualStatus(R.chalkeia).hidden, true);
  assert.deepEqual({ ...R.chalkeia.buff.mult }, { wood: 2, stone: 2 }); assert.equal(G.ritualDur(R.chalkeia), 900);
  // Хорегия: «Праздник плодородия» → Афродисии: всё ×3 на 20 минут
  assert.ok(G.research('choregia'));
  assert.equal(G.ritualStatus(R.festival).hidden, true); assert.notEqual(G.ritualStatus(R.aphrodisia).hidden, true);
  assert.equal(R.aphrodisia.buff.all, 2); assert.equal(G.ritualDur(R.aphrodisia), 1200);
  assert.deepEqual([R.thalysia, R.chalkeia, R.aphrodisia].map(r => G.ritualLogos(r)), [18, 35, 140], 'по курсу обрядов эпохи');
  // Поддержка Александра: дани больше нет
  s.timers.raid = 5; assert.ok(G.raidIn() != null);
  assert.ok(G.research('alexander'));
  assert.equal(G.raidIn(), null); const res = JSON.stringify(s.res); G.events(10); assert.equal(JSON.stringify(s.res), res, 'дань не пришла');
});

test('Гавань Нового Пафоса: на минуту чаще, ещё груз на выбор и +2 сделки; Корабельные сараи Китиона (за λ): ещё на минуту чаще, +1 сделка и ещё груз; вместе — 4 минуты, 7 сделок и 3 груза', () => {
  const C = fresh(), G = hellenic(C), s = G.state, BAL = C.get('BALANCE'), B = C.get('BUILDINGS');
  const rules = () => { const r = G.shipRules(); return [r.every, r.deals, r.choice, r.buy.silver]; };
  s.techs.push('coinage', 'piraeus'); addPort(G); G.tick(0.001);
  assert.deepEqual(rules(), [360, 4, 1, 750]);
  const spot = type => G.map.find(t => !G.buildingAt(t.x, t.y) && G.canPlaceOn(type, t));
  const t = spot('sp_neapaphos');
  assert.ok(t, 'чудо встаёт у моря'); assert.equal(B.sp_neapaphos.logos, 450, 'обязательное для перехода — 450 λ');
  s.buildings.push({ id: 970, type: 'sp_neapaphos', level: 1, x: t.x, y: t.y }); G.tick(0.001);
  assert.deepEqual(rules(), [300, 6, 2, 750]); assert.equal(G.nextShipIn(), 300);
  s.ship = null; s.timers.ship = 0; G.events(1);
  assert.ok(s.ship.alts && s.ship.alts.length === 1 && s.ship.alts[0].pack !== s.ship.pack);
  for (const k of Object.keys(s.res)) s.res[k] = 20000;
  s.res.papyrus = 0;
  const want = Object.assign({}, s.ship.alts[0].want), before = Object.assign({}, s.res);
  const r = G.shipLoad(1); assert.ok(r && r.pack === s.ship.alts[0].pack && r.left === 5);
  for (const [k, v] of Object.entries(want)) assert.equal(s.res[k], before[k] - v, 'ушёл второй груз');
  assert.equal(s.res.papyrus, before.papyrus + 10);
  for (let i = 0; i < 4; i++) assert.ok(G.shipLoad(i % 2) && s.ship);
  assert.ok(G.shipBuy().sailed); assert.equal(s.ship, null);
  assert.equal(s.res.papyrus, before.papyrus + 60);
  // сараи Китиона — за λ, у моря: ещё на минуту чаще, ещё сделка и груз; с Новым Пафосом — вместе
  assert.ok(B.sp_kition.logos > 0 && B.sp_kition.coast);
  const k = spot('sp_kition'); s.buildings.push({ id: 971, type: 'sp_kition', level: 1, x: k.x, y: k.y }); G.tick(0.001);
  assert.deepEqual(rules(), [240, 7, 3, 750]); assert.equal(G.nextShipIn(), 240);
  s.ship = null; s.timers.ship = 0; G.events(1);
  const packs = G.shipStatus().offers.map(o => o.pack);
  assert.equal(packs.length, 3); assert.equal(new Set(packs).size, 3, 'три разных груза');
  assert.ok(G.shipLoad(2) && G.state.ship.deals === 1, 'третий груз тоже грузится');
  // старое сохранение: второй груз — в ship.alt
  s.ship = { pack: 'grain', want: { food: 10 }, alt: { pack: 'wine', want: { amphora: 10 } }, give: { papyrus: 10 }, deals: 0 };
  assert.deepEqual([...G.shipStatus().offers.map(o => o.pack)], ['grain', 'wine']);
  const amph = s.res.amphora; assert.ok(G.shipLoad(1)); assert.equal(s.res.amphora, amph - 10);
});

test('эллинский Кипр, последняя треть: шесть знаний, Стоя Зенона, Театр Нового Пафоса, золотые часы 12 минут, переход в Римский Кипр', () => {
  const C = fresh(), G = hellenic(C), s = G.state, T = C.get('TECH_BY_ID'), B = C.get('BUILDINGS'), R = C.get('RITUAL_BY_ID'), E = C.get('EPOCHS'), Lesson = C.get('Lesson');
  const ids = ['demetrius', 'strategos', 'zeno', 'koinon', 'alexandria', 'pompey'];
  assert.deepEqual(ids.map(id => T[id].logos), [95, 100, 105, 110, 115, 125], 'λ «с умом» — по курсу эпохи');
  assert.deepEqual(ids.map(id => T[id].labor.papyrus), [170, 180, 190, 190, 200, 220], '«через силу» — около половины цены папирусом');
  assert.deepEqual(ids.map(id => T[id].cost.papyrus || 0), [0, 0, 30, 0, 30, 30]);
  // золотые часы — 12 минут во всех эпохах; Стоя Зенона — 15
  for (const id of ['vigil', 'hornedfeast', 'morningstar', 'gnomon']) assert.equal(R[id].dur, 720, id);
  s.techs.push('coinage', 'coppercoin', 'piraeus', 'alphabet', 'symposion', 'kitionsword', 'vounibaths', 'choregia', 'alexander'); s.logos = 9000;
  for (const k of Object.keys(s.res)) s.res[k] = 20000;
  s.buildings.push({ id: 960, type: 'storehouse', level: 15, x: 9, y: 9 }, { id: 961, type: 'storehouse', level: 15, x: 10, y: 9 }); G.tick(0.001);
  assert.equal(G.ritualDur(R.gnomon), 720); assert.equal(G.ritualDur(R.aphrodisia), 1200);
  // Учение Зенона: за задание с ошибкой — 1 λ (без бонусов), «вспомнить самому» — без утешения
  assert.equal(G.mistakeLogos(), 0);
  const fx = () => { for (const k of Object.keys(s.res)) s.res[k] = 20000; };
  const bb = () => Object.assign({ forge: 0, lumber: 0, workshop: 0 }, G.effects().bbonus), bb0 = bb();
  assert.ok(G.research('demetrius')); assert.ok(G.research('strategos')); assert.ok(G.research('zeno'));
  assert.equal(G.mistakeLogos(), 1);
  const L = C.get('Learn'), card = L.state.decks.find(d => d.active).cards[0], p = { card, kind: 'review', lvl: 1 };
  assert.equal(Lesson.answer(L.state, p, false, 'gr2ru', 2, G.mistakeLogos()).gain, 1);
  assert.equal(Lesson.answer(L.state, p, false, 'flip', 2, G.mistakeLogos()).gain, 0);
  assert.ok(Lesson.answer(L.state, p, true, 'gr2ru', 2, G.mistakeLogos()).gain > 1);
  // бонусы зданий
  assert.ok(Math.abs(bb().forge - bb0.forge - 0.15) < 1e-9 && Math.abs(bb().lumber - bb0.lumber - 0.15) < 1e-9, 'кузницы и лесорубы +15%');
  fx(); assert.ok(G.research('koinon')); assert.ok(Math.abs(bb().workshop - bb0.workshop - 0.15) < 1e-9, 'мастерские +15%');
  // корабли: раз в 6 минут, 750 монет; Папирус Александрии — 600; Помпей и пираты — на минуту чаще
  assert.equal(G.shipRules().every, 360); assert.equal(G.shipRules().buy.silver, 750);
  fx(); assert.ok(G.research('alexandria')); assert.equal(G.shipRules().buy.silver, 600);
  fx(); assert.ok(G.research('pompey')); assert.equal(G.shipRules().every, 300);
  // чудеса: Стоя Зенона продлевает золотые часы, театр — праздники эпохи
  assert.ok(B.sp_stoa.logos === 900 && B.sp_neapaphos.logos === 450 && B.sp_vouni.logos === 450 && B.sp_theatre.logos === 120);
  const free = type => G.map.find(t => !G.buildingAt(t.x, t.y) && G.canPlaceOn(type, t));
  for (const [i, type] of ['sp_stoa', 'sp_theatre', 'sp_neapaphos'].entries()) { const t = free(type); s.buildings.push({ id: 950 + i, type, level: 1, x: t.x, y: t.y }); }
  const pal = { id: 949, type: 'sp_vouni', level: 1, x: 11, y: 11 }; s.buildings.push(pal); G.tick(0.001);
  assert.equal(G.ritualDur(R.gnomon), 900, 'Стоя: золотые часы — 15 минут');
  assert.equal(G.ritualDur(R.aphrodisia), 1500, 'театр: Афродисии на 5 минут дольше'); assert.equal(G.ritualDur(R.thalysia), 1200);
  assert.equal(G.shipRules().buy.silver, 600, 'с Вуни и Александрией — меньшая цена');
  assert.equal(G.shipRules().every, 240, 'Помпей и Новый Пафос — на две минуты чаще');
  // переход: 200 жителей, три обязательных чуда, все знания эпохи, 700 λ и ресурсы → Римский Кипр (открыт, игра идёт дальше)
  const a = E[3].advance;
  assert.deepEqual([a.pop, a.logos, [...a.specials]], [200, 700, ['sp_stoa', 'sp_neapaphos', 'sp_vouni']]);
  s.pop = 250; s.logos = 5000; for (const k of Object.keys(s.res)) s.res[k] = 20000;
  const reqs = G.epochReqs(); assert.ok(reqs.every(r => r.ok), JSON.stringify(reqs.filter(r => !r.ok)));
  s.timers.raid = 77;
  assert.ok(G.advanceEpoch()); assert.equal(s.epoch, 4); assert.equal(s.finished, false);
  assert.equal(s.timers.raid, null, 'дань сменили откупщики: срок — заново');
  assert.equal(G.raidKind(), 'publicani'); assert.ok(G.raidsOn(), 'откупщикам «Поддержка Александра» не помеха');
});

test('Римский Кипр: откупщики раз в 20 минут — сумма заранее, 2000–10 000; недоимка — всеми запасами по полцены; Эдикт Цицерона — твёрдые 2500', () => {
  const C = fresh(), G = hellenic(C), s = G.state, BAL = C.get('BALANCE'), W = BAL.worth, T = C.get('TECH_BY_ID');
  s.techs = C.get('TECHS').filter(t => t.epoch < 4).map(t => t.id); s.epoch = 4; G.tick(0.001);
  assert.equal(G.overlord(), 'rome'); assert.equal(G.nextRaidIn(), 1200);
  assert.deepEqual([...BAL.riteRate].slice(4), [1.4]); assert.deepEqual([...BAL.logosInflation].slice(4), [2.3]); assert.equal(G.suppliesSec(), 7 * 60);
  const due = G.tributeDue();
  assert.ok(due >= 2000 && due <= 10000 && due % 10 === 0, 'сумма ' + due);
  assert.equal(G.tributeDue(), due, 'сумма выпала заранее и не меняется');
  // монет хватает — берут только монеты
  for (const k of Object.keys(s.res)) s.res[k] = 1000; s.res.silver = due + 5;
  let r = G.raid(true);
  assert.equal(r.paid, due); assert.equal(r.short, 0); assert.equal(Math.floor(s.res.silver), 5); assert.equal(s.res.stone, 1000);
  assert.equal(s.publicaniDue, null, 'следующая сумма — новая');
  // монет нет: недоимку — остальными запасами (кроме привозного папируса) по ценнику вдвое дешевле, одной долей
  s.publicaniDue = 5000; s.res.silver = 1000;
  for (const k of Object.keys(s.res)) if (k !== 'silver') s.res[k] = G.resVisible(k) ? 10000 : 0;
  s.res.papyrus = 100;
  const keys = Object.keys(s.res).filter(k => G.resVisible(k) && k !== 'silver' && k !== 'papyrus');
  const half = keys.reduce((t, k) => t + s.res[k] * W[k] * 0.5, 0) / W.silver;   // всё хозяйство по полцены, в монетах
  const before = { ...s.res };
  r = G.raid(true);
  assert.equal(r.paid, 1000); assert.equal(r.short, 4000);
  assert.ok(Math.abs(r.pct - 4000 / half) < 1e-9, 'доля = недоимка / всё по полцены');
  for (const k of keys) assert.equal(s.res[k], before[k] - Math.floor(before[k] * r.pct), k);
  assert.equal(s.res.papyrus, 100, 'папирус не трогают');
  // Эдикт Цицерона: всегда 2500
  s.techs.push('cicero'); G.tick(0.001); s.publicaniDue = 9990;
  assert.equal(G.tributeDue(), 2500); assert.equal(T.cicero.effect.publicani, 2500);
  // «через силу» у Эдикта — 80% папируса по ценнику и без монет; у остальных — 30% папирус, 45% монеты, 25% остальное
  const val = c => Object.entries(c).reduce((t, [k, n]) => t + n * W[k], 0), share = (c, k) => (c[k] || 0) * W[k] / val(c);
  assert.ok(!T.cicero.labor.silver && Math.abs(share(T.cicero.labor, 'papyrus') - 0.8) < 0.03, 'папирус ' + share(T.cicero.labor, 'papyrus'));
  for (const id of ['apollonius', 'pax', 'genetrix', 'firedbrick', 'christians']) {
    const c = T[id].labor;
    assert.ok(Math.abs(share(c, 'papyrus') - 0.3) < 0.01 && Math.abs(share(c, 'silver') - 0.45) < 0.01, id + ' ' + share(c, 'papyrus') + ' ' + share(c, 'silver'));
  }
  // офлайн: срок вышел — побор один раз, в конце
  s.timers.raid = 10; s.lastSave = C.clock.now - 600e3; s.res.silver = 3000;
  const away = G.catchUp();
  assert.ok(away.raid && away.raid.lord === 'rome' && away.raid.paid === 2500); assert.equal(s.timers.raid, 1200);
});

test('Римский Кипр: первые знания, Меркуралии вместо «Обряда торговли» (×3, сразу корабль), Римский храм Афродиты', () => {
  const C = fresh(), G = hellenic(C), s = G.state, T = C.get('TECH_BY_ID'), R = C.get('RITUAL_BY_ID'), B = C.get('BUILDINGS');
  s.techs = C.get('TECHS').filter(t => t.epoch < 4).map(t => t.id); s.epoch = 4; s.logos = 9000; G.tick(0.001);
  const ids = ['cicero', 'apollonius', 'pax', 'genetrix', 'firedbrick', 'christians'];
  assert.deepEqual([...C.get('TECHS').filter(t => t.epoch === 4).map(t => t.id)].slice(0, 6), ids);
  assert.deepEqual(ids.map(id => T[id].logos), [110, 120, 130, 140, 150, 160]);
  assert.ok(!G.techStatus(T.cicero).locked, 'Эдикт Цицерона открыт сразу');
  for (const id of ids.slice(1)) assert.ok(G.techStatus(T[id]).locked, id);
  // цены — в складе
  for (const id of ids) for (const mode of ['logos', 'labor']) for (const v of Object.values(G.techPrice(T[id], mode).cost)) assert.ok(v <= 20000, id + ' ' + mode + ' ' + v);
  // обряды эпохи — по курсу (на десятую дешевле эллинских), «Сбор припасов» — 7 минут по 3.22 λ
  assert.deepEqual(['ingot', 'bullmask', 'vintage', 'thalysia', 'chalkeia', 'aphrodisia'].map(id => G.ritualLogos(R[id])), [25, 14, 11, 16, 32, 125]);
  assert.equal(G.ritualLogos(R.elders), Math.round(1.4 * 2.3 * 7));
  // гавань и корабли
  const t = G.map.find(t => !G.buildingAt(t.x, t.y) && G.canPlaceOn('port', t));
  s.buildings.push({ id: 960, type: 'port', level: 9, x: t.x, y: t.y }, { id: 962, type: 'storehouse', level: 15, x: 7, y: 7 }); G.tick(0.001);
  assert.ok(G.storageCap() >= 20000);
  for (const k of Object.keys(s.res)) s.res[k] = 20000;
  assert.ok(!G.ritualStatus(R.ingot).hidden); assert.ok(G.ritualStatus(R.mercuralia).hidden);
  assert.ok(G.research('cicero')); assert.ok(G.research('pax'));
  assert.ok(G.ritualStatus(R.ingot).hidden, '«Обряд торговли» ушёл');
  const st = G.ritualStatus(R.mercuralia); assert.ok(st.ok && st.logos === 40);
  s.ship = { pack: 'grain', want: { food: 1 }, give: { papyrus: 10 }, deals: 3 };
  const res = G.perform('mercuralia');
  assert.equal(res.minutes, 15); assert.ok(res.ship); assert.equal(s.ship.deals, 0, 'пришёл новый корабль — со всеми сделками');
  assert.deepEqual({ ...R.mercuralia.buff.bmult }, { port: 2, workshop: 2 });
  assert.equal(G.ritualStatus(R.mercuralia).reason.code, 'cooldown');
  // «Скамья Гиппократа» — как врачи Идалиона
  assert.deepEqual({ ...T.apollonius.effect }, { houseCap: 2, growth: 0.5 });
  // римский храм — улучшение Святилища Афродиты, после «Милости Августа»; прежнее Афродиты + монеты
  const aph = G.map.find(t => !G.buildingAt(t.x, t.y) && G.canPlaceOn('sp_aphrodite', t));
  s.buildings.push({ id: 961, type: 'sp_aphrodite', level: 1, x: aph.x, y: aph.y });
  assert.ok(G.buildStatus('sp_paphia').locked);
  assert.ok(G.research('genetrix'));
  for (const k of Object.keys(s.res)) s.res[k] = 20000;
  assert.ok(G.buildStatus('sp_paphia').ok, JSON.stringify(G.buildStatus('sp_paphia')));
  const before = G.effects();
  assert.ok(G.upgradeWonder('sp_paphia'));
  assert.ok(s.buildings.some(b => b.type === 'sp_paphia') && !s.buildings.some(b => b.type === 'sp_aphrodite'));
  const after = G.effects();
  assert.ok(Math.abs(after.bonus.silver - before.bonus.silver - 0.2) < 1e-9 && after.bonus.food === before.bonus.food && after.logos === before.logos);
  assert.ok(G.hasWonder('sp_aphrodite'), 'Утренняя звезда остаётся'); assert.ok(!G.ritualStatus(R.morningstar).hidden);
  assert.equal(B.sp_paphia.logos, 600);
});

test('Римский Кипр: «Обожжённый кирпич» — камень уходит в кирпич 2 : 1, склады — из кирпича и до 18-го уровня', () => {
  const C = fresh(), G = hellenic(C), s = G.state, T = C.get('TECH_BY_ID'), B = C.get('BUILDINGS'), BAL = C.get('BALANCE');
  s.techs = C.get('TECHS').filter(t => t.epoch < 4).map(t => t.id).concat('cicero', 'apollonius', 'pax', 'genetrix'); s.epoch = 4; s.logos = 9000;
  const st = { id: 970, type: 'storehouse', level: 15, x: 7, y: 7 };
  const q = G.map.find(t => !G.buildingAt(t.x, t.y) && G.canPlaceOn('quarry', t));
  const quarry = { id: 971, type: 'quarry', level: 9, x: q.x, y: q.y };
  s.buildings.push(st, quarry); G.tick(0.001);
  // до знания: склад упёрся в 15-й — выше его поднимет «Обожжённый кирпич»
  assert.equal(G.maxLevel('storehouse'), 15);
  let up = G.upgradeInfo(st);
  assert.ok(up.capped && up.reason.code === 'needTech' && up.reason.tech === 'firedbrick', JSON.stringify(up));
  assert.ok(!G.resVisible('brick'));
  const stoneProd = G.prodOf(quarry).stone, stoneTrade = G.tradeOf(quarry).stone;
  assert.ok(stoneProd > 0 && stoneTrade > 0);
  for (const k of Object.keys(s.res)) s.res[k] = 20000;
  s.res.brick = 0;
  assert.ok(G.research('firedbrick'), JSON.stringify(G.techStatus(T.firedbrick)));
  // запасы: (20000 − 12000) камня → 4000 кирпичей; камня больше нет
  assert.equal(s.res.stone, 0); assert.equal(s.res.brick, 4000);
  assert.ok(!G.resVisible('stone') && G.resVisible('brick'));
  // выпуск каменоломни и её торговая линия (железные орудия) — кирпичом, вдвое меньше
  assert.ok(Math.abs(G.prodOf(quarry).brick - stoneProd / 2) < 1e-9 && !G.prodOf(quarry).stone);
  assert.ok(Math.abs(G.tradeOf(quarry).brick - stoneTrade / 2) < 1e-9 && !G.tradeOf(quarry).stone);
  // цены с камнем — кирпичом
  assert.deepEqual({ ...G.techPrice(T.christians, 'labor').cost }, { papyrus: 260, silver: 19400, iron: 6300, amphora: 18000, brick: 10000, food: 20000 });
  // склад: цена — вся кирпичом (дерево по ценнику: 80 дерева = 56 камня, + 60 = 116 камня = 58 кирпичей)
  const n = s.buildings.filter(b => b.type === 'storehouse' && !b.from).length;
  assert.deepEqual({ ...G.buildCost('storehouse') }, { brick: Math.ceil(Math.ceil(116 * 1.25 ** n) / 2) });
  const c16 = G.upgradeCost('storehouse', 16);
  assert.deepEqual(Object.keys(c16.cost).sort(), ['brick', 'iron', 'silver']); assert.equal(c16.logos, 0);
  assert.equal(c16.cost.brick, Math.ceil(Math.ceil(116 * BAL.upCostBase * BAL.upCostGrowth ** 14) / 2));
  assert.deepEqual(JSON.parse(JSON.stringify(G.upgradeCost('storehouse', 18))), { cost: {}, logos: 72 });
  // уровни 16–18: предел склада — 18, остальных — прежние 15
  assert.equal(G.maxLevel('storehouse'), 18); assert.equal(G.maxLevel('quarry'), 15); assert.equal(G.maxLevel(), 15);
  up = G.upgradeInfo(st); assert.ok(!up.capped && up.target === 16, JSON.stringify(up));
  st.level = 17; s.logos = 100; G.tick(0.001);
  assert.ok(G.upgrade(st)); assert.equal(st.level, 18); assert.equal(s.logos, 28);
  up = G.upgradeInfo(st); assert.ok(up.capped && up.reason.code === 'levelCap' && up.reason.max === 18, JSON.stringify(up));
  assert.ok(Math.abs(G.storeMult(18) / G.storeMult(17) - 1.5) < 1e-9 && Math.abs(G.storeMult(17) / G.storeMult(16) - 1.2) < 1e-9);
  assert.equal(G.workersOf(st), B.storehouse.workers + 7, '18-й — седьмой уровень мудрости');
  // таблица уровней в справке — до 18-го у складов, до 15-го у остальных; работники — как в ядре
  assert.equal(G.levelTable('storehouse').rows.length, 18); assert.equal(G.levelTable('quarry').rows.length, 15);
  assert.equal(G.levelTable('storehouse').rows[17].workers, G.workersOf(st));
  // руками, козы и «Сбор припасов» — кирпич вместо камня
  const hill = G.map.find(t => t.t === 'hill' && !G.buildingAt(t.x, t.y));
  const b0 = s.res.brick; assert.equal(G.gather(hill).res, 'brick'); assert.equal(s.res.brick, b0 + 5);
  assert.ok(G.basicRes().includes('brick') && !G.basicRes().includes('stone'));
  assert.ok(G.suppliesNow().brick >= 150 && !G.suppliesNow().stone);
  // корабль, пришедший за камнем до знания, просит кирпич
  s.ship = { pack: 'stone', want: { stone: 2000, wood: 1800 }, give: { papyrus: 10 }, deals: 0 };
  assert.deepEqual({ ...G.shipOffers()[0].want }, { brick: 1000, wood: 1800 });
});

test('Римский Кипр: «Первые христиане» — Гробница Лазаря (обязательное чудо) и два золотых часа: Литургия и Лазарева суббота', () => {
  const C = fresh(), G = hellenic(C), s = G.state, T = C.get('TECH_BY_ID'), R = C.get('RITUAL_BY_ID'), B = C.get('BUILDINGS'), E = C.get('EPOCHS');
  s.techs = C.get('TECHS').filter(t => t.epoch < 4).map(t => t.id).concat('cicero', 'pax', 'genetrix'); s.epoch = 4; s.logos = 9000;
  s.buildings.push({ id: 972, type: 'storehouse', level: 15, x: 7, y: 7 }); G.tick(0.001);
  assert.deepEqual([...E[4].must], ['sp_paphia', 'sp_lazarus']); assert.ok(G.advanceWonders().includes('sp_lazarus'));
  assert.equal(B.sp_lazarus.logos, 750); assert.ok(!B.sp_lazarus.effect, 'бонуса нет — только золотые часы');
  assert.ok(G.techStatus(T.firedbrick).locked, '«Обожжённому кирпичу» нужна ещё «Скамья Гиппократа»');
  assert.ok(!G.techStatus(T.christians).locked);
  assert.ok(G.buildStatus('sp_lazarus').locked);
  for (const id of ['liturgy', 'lazarus']) assert.equal(G.ritualStatus(R[id]).reason.code, 'needBuilding');
  for (const k of Object.keys(s.res)) s.res[k] = 20000;
  assert.ok(G.research('christians'));
  for (const k of Object.keys(s.res)) s.res[k] = 20000;
  const t = G.map.find(t => !G.buildingAt(t.x, t.y) && G.canPlaceOn('sp_lazarus', t));
  assert.ok(G.build('sp_lazarus', t.x, t.y), JSON.stringify(G.buildStatus('sp_lazarus')));
  assert.equal(s.logos, 9000 - 160 - 750);
  // золотые часы: подношения, без λ; +50% на 12 минут раз в 8 часов и +100% раз в 160 часов (по настоящим часам)
  const L0 = G.effects().logos;
  assert.equal(G.ritualStatus(R.liturgy).logos, 0);
  let r = G.perform('liturgy'); assert.equal(r.minutes, 12);
  assert.ok(Math.abs(G.effects().logos - L0 - 0.5) < 1e-9);
  r = G.perform('lazarus'); assert.equal(r.minutes, 12);
  assert.ok(Math.abs(G.effects().logos - L0 - 1.5) < 1e-9);
  assert.equal(s.readyAt.liturgy, C.clock.now + 8 * 3600e3); assert.equal(s.readyAt.lazarus, C.clock.now + 160 * 3600e3);
  assert.equal(G.ritualStatus(R.lazarus).reason.code, 'cooldown');
  assert.ok(G.goldenRites().some(x => x.id === 'liturgy') && G.goldenRites().some(x => x.id === 'lazarus'));
  // со Стоей Зенона — 15 минут, как и остальные золотые часы
  assert.equal(B.sp_stoa.effect.riteDur.liturgy, 180); assert.equal(B.sp_stoa.effect.riteDur.lazarus, 180);
});

/** Римский Кипр с первыми шестью знаниями (после «Обожжённого кирпича»: камень уже кирпич), большой склад, много ресурсов. */
function romanCity(C) {
  const G = hellenic(C), s = G.state;
  s.techs = C.get('TECHS').filter(t => t.epoch < 4).map(t => t.id).concat('cicero', 'apollonius', 'pax', 'genetrix', 'firedbrick', 'christians');
  s.epoch = 4; s.logos = 9000; s.pop = 400;
  s.buildings.push({ id: 973, type: 'storehouse', level: 18, x: 8, y: 7 }, { id: 974, type: 'storehouse', level: 18, x: 9, y: 7 });
  G.tick(0.001);
  for (const k of Object.keys(s.res)) s.res[k] = 30000;
  s.res.stone = 0;
  return G;
}

test('Римский Кипр, третья тройка: Mare Nostrum (корабли чаще за каждую гавань), Римская Стоя (2 λ за ошибку) и Статуя Зенона (16 минут)', () => {
  const C = fresh(), G = romanCity(C), s = G.state, T = C.get('TECH_BY_ID'), B = C.get('BUILDINGS');
  assert.deepEqual(['marenostrum', 'romanstoa', 'romanarch'].map(id => T[id].logos), [170, 180, 190]);
  assert.deepEqual(['marenostrum', 'romanstoa', 'romanarch'].map(id => T[id].epoch), [4, 4, 4]);
  // Mare Nostrum: −10 с за каждую гавань, всего не больше минуты
  const every0 = G.shipRules().every;
  for (let i = 0; i < 8; i++) s.buildings.push({ id: 990 + i, type: 'port', level: 5, x: 20 + i, y: 0 });
  G.fx = G.effects(); assert.equal(G.shipRules().every, every0, 'без знания гавани не ускоряют');
  assert.ok(G.research('marenostrum')); G.fx = G.effects();
  assert.equal(G.shipRules().every, Math.max(60, every0 - 60), '8 гаваней — но не больше минуты');
  s.buildings = s.buildings.filter(b => b.type !== 'port' || b.id < 993); G.fx = G.effects();
  assert.equal(G.shipRules().every, Math.max(60, every0 - 30), '3 гавани — на 30 секунд чаще');
  // Римская Стоя: 2 λ за задание с ошибкой; Статуя Зенона — улучшение Стои на месте, золотые часы 18 минут
  assert.equal(G.mistakeLogos(), 1);
  assert.ok(G.buildStatus('sp_zenostatue').locked);
  assert.ok(G.research('romanstoa')); G.fx = G.effects();
  assert.equal(G.mistakeLogos(), 2);
  assert.ok(G.buildStatus('sp_zenostatue').locked, 'без Стои Зенона улучшать нечего');
  const stoa = { id: 975, type: 'sp_stoa', level: 1, x: 10, y: 4 }; s.buildings.push(stoa); G.fx = G.effects();
  assert.equal(G.fx.riteDur.liturgy, 180);
  for (const k of Object.keys(s.res)) s.res[k] = 30000;
  assert.ok(G.upgradeWonder('sp_zenostatue')); assert.equal(stoa.type, 'sp_zenostatue');
  assert.equal(G.fx.riteDur.liturgy, 240, 'золотые часы — 12 + 4 = 16 минут (со Стоей — 15)');
  assert.ok(Object.keys(B.sp_stoa.effect.riteDur).every(id => B.sp_zenostatue.effect.riteDur[id] === 240));
  assert.ok(G.hasWonder('sp_stoa'), 'Стоя — в улучшенном виде');
});

test('Римский Кипр, четвёртая пара: Домашняя церковь — «Всей семьёй» становится Агапой; Эдикт Каракаллы — офлайн 15 минут и 60%', () => {
  const C = fresh(), G = romanCity(C), s = G.state, T = C.get('TECH_BY_ID'), R = C.get('RITUAL_BY_ID');
  assert.deepEqual(['housechurch', 'caracalla'].map(id => T[id].logos), [200, 210]);
  // Домашняя церковь: «Всей семьёй» уходит, Агапа — руки ×2 и всё +10% на 50 минут, 30 λ
  assert.ok(!G.ritualStatus(R.settlers).hidden && G.ritualStatus(R.agape).hidden);
  assert.ok(!G.research('housechurch'), 'нужна Римская архитектура');
  s.techs.push('romanarch'); s.logos = 9000;
  assert.ok(G.research('housechurch')); G.fx = G.effects();
  assert.ok(G.ritualStatus(R.settlers).hidden, '«Всей семьёй» уступила место');
  const st = G.ritualStatus(R.agape);
  assert.ok(st.ok && st.logos === 30 && G.ritualDur(R.agape) === 50 * 60);
  const food0 = G.effects().buff.food;
  assert.equal(G.perform('agape').minutes, 50);
  const fx = G.effects();
  assert.equal(fx.workers, 1, 'руки вдвое');
  assert.ok(Math.abs(fx.buff.food - food0 - 0.1) < 1e-9 && Math.abs(fx.buff.iron - 0.1) < 1e-9, 'всё производство +10%');
  // Эдикт Каракаллы: в полную силу 15 минут, дальше — 60%
  assert.deepEqual({ ...G.offlineRules() }, { full: 300, rate: 0.5 });
  s.techs.push('marenostrum', 'romanstoa');
  assert.ok(G.research('caracalla')); G.fx = G.effects();
  assert.deepEqual({ ...G.offlineRules() }, { full: 900, rate: 0.6 });
  s.buffs = {}; s.lastSave = C.clock.now - 1000e3;   // 1000 с: 900 в полную силу + 100 на 60%
  const r = G.catchUp();
  assert.ok(r.halved && r.fullMin === 15 && r.rate === 0.6);
});

test('Игры в Курионе: Римский храм Аполлона Гилата — улучшение святилища на месте; его прежнее и праздники на 5 минут дольше', () => {
  const C = fresh(), G = romanCity(C), s = G.state, T = C.get('TECH_BY_ID'), B = C.get('BUILDINGS'), R = C.get('RITUAL_BY_ID');
  assert.equal(T.kourion.logos, 220);
  s.techs.push('romanarch');
  const apollo = s.buildings.find(b => b.type === 'sp_apollo') || (s.buildings.push({ id: 978, type: 'sp_apollo', level: 1, x: 11, y: 4 }), s.buildings[s.buildings.length - 1]);
  G.fx = G.effects();
  const dur0 = G.ritualDur(R.aphrodisia), logos0 = G.fx.logos;
  assert.ok(G.buildStatus('sp_hylates').locked);
  s.logos = 9000; for (const k of Object.keys(s.res)) s.res[k] = 30000;
  assert.ok(G.research('kourion'));
  for (const k of Object.keys(s.res)) s.res[k] = 30000;
  assert.ok(G.upgradeWonder('sp_hylates')); G.fx = G.effects();
  assert.equal(apollo.type, 'sp_hylates');
  assert.equal(G.ritualDur(R.aphrodisia), dur0 + 300, 'праздники на 5 минут дольше');
  assert.equal(G.ritualDur(R.mercuralia), 900 + 300);
  assert.ok(Math.abs(G.fx.logos - logos0) < 1e-9, 'прежние +20% Логоса остались');
  assert.ok(G.hasWonder('sp_apollo'), 'святилище — в улучшенном виде: «Гномон» остаётся');
  assert.deepEqual({ ...B.sp_hylates.effect, riteDur: undefined }, { ...B.sp_apollo.effect, riteDur: undefined });
});

test('Римская архитектура: жилища доживают; термы жгут дерево; римский дом — только стороной к термам, места и налоги, 1–5 уровни', () => {
  const C = fresh(), G = romanCity(C), s = G.state, B = C.get('BUILDINGS');
  const house = { id: 976, type: 'house', level: 15, x: 2, y: 4 }; s.buildings.push(house); G.tick(0.001);
  const cap0 = G.houseCapOf(house);
  assert.ok(G.buildStatus('thermae').locked && G.buildStatus('domus').locked);
  assert.ok(G.research('romanarch'));
  for (const k of Object.keys(s.res)) s.res[k] = 30000; s.res.stone = 0;
  // жилища доживают: работают, но не строятся и не улучшаются; продаются
  assert.ok(G.buildStatus('house').hidden); assert.equal(G.upgradeInfo(house), null);
  assert.equal(G.houseCapOf(house), cap0, 'места те же');
  assert.ok(G.sellInfo(house).logos > 0);
  // римский дом — сначала термы
  assert.equal(G.buildStatus('domus').reason.code, 'needBuilding');
  const plain = G.map.filter(t => t.t === 'plain' && !G.buildingAt(t.x, t.y));
  const spot = plain.find(t => [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1]].every(([dx, dy]) => { const n = G.tile(t.x + dx, t.y + dy); return n && n.t === 'plain' && !G.buildingAt(n.x, n.y); }));
  assert.ok(spot, 'есть место под термы с соседями');
  const side = G.tile(spot.x + 1, spot.y), corner = G.tile(spot.x + 1, spot.y + 1);
  assert.ok(!G.canPlaceOn('domus', side), 'без терм рядом — нельзя');
  assert.ok(G.build('thermae', spot.x, spot.y));
  const th = G.buildingAt(spot.x, spot.y);
  assert.ok(G.canPlaceOn('domus', side), 'стороной к термам — можно'); assert.ok(!G.canPlaceOn('domus', corner), 'углом — нельзя');
  assert.ok(G.build('domus', side.x, side.y));
  const d = G.buildingAt(side.x, side.y);
  G.tick(0.1);
  const fx = G.effects();
  assert.equal(G.houseCapOf(d), Math.round(B.domus.cap) + fx.houseCap, 'места — как у жилища, со знаниями');
  // 5-й уровень по местам — как 1.25 жилища 15-го (клетка терм — на четыре дома)
  const h15 = G.houseCapOf({ type: 'house', level: 15 }), d5 = G.houseCapOf({ type: 'domus', level: 5 });
  assert.ok(Math.abs(d5 / (h15 * 1.25) - 1) < .02, `дом 5-го ${d5}, жилище 15-го ${h15}`);
  assert.ok(G.prodOf(d).silver > 0 && G.workersOf(d) === 0, 'налоги — без работников');
  assert.equal(G.workersOf(th), 2);
  // в такте: термы едят дерево, дом платит налоги
  const P = G.production(fx, 9999, 1);
  assert.ok(Math.abs(P.rates.silver - G.production(fx, 9999, 1).rates.silver) < 1e-9);
  let log = []; G.production(fx, 9999, 1, false, log);
  assert.ok(log.some(x => x.b === th && x.fuel && x.k === 'wood' && Math.abs(x.v + 2) < 1e-9), 'топка: −2 дерева в секунду');
  assert.ok(log.some(x => x.b === d && x.k === 'silver' && x.v > 0), 'налоги идут');
  // нет дерева — термы холодные: налогов нет, места остаются
  s.res.wood = 0; log = []; G.production(fx, 9999, 1, true, log);
  assert.ok(th.cold && d.cold); assert.ok(!log.some(x => x.b === d && x.k === 'silver'));
  assert.ok(G.houseCapOf(d) > 0);
  s.res.wood = 30000; G.tick(0.1); assert.ok(!th.cold && !d.cold);
  // уровни: 2-й и 4-й — свои цены (без дерева), 3-й и 5-й — λ вдвое (6 и 24), выше 5-го — нет
  assert.equal(G.upgradeLogos('domus', 3), 6); assert.equal(G.upgradeLogos('domus', 5), 24);
  assert.deepEqual({ ...G.upgradeCost('domus', 2).cost }, { ...B.domus.levelCost[2] });
  assert.ok(!('wood' in G.upgradeCost('domus', 4).cost) && !('wood' in G.buildCost('domus')));
  for (let L = 2; L <= 5; L++) { for (const k of Object.keys(s.res)) s.res[k] = 30000; assert.ok(G.upgrade(d), 'до ' + L); }
  assert.equal(d.level, 5); assert.equal(G.upgradeInfo(d).reason.code, 'buildingMax');
  assert.equal(G.upgradeInfo(th).reason.code, 'buildingMax', 'термы не улучшаются');
  // наценка за количество — своя: 1.05
  assert.equal(G.buildCost('domus').brick, Math.ceil(B.domus.cost.brick * 1.05));
  // продать термы — дом без них не работает
  assert.equal(G.sellInfo(th).orphans, 1);
  assert.ok(G.sell(th)); G.tick(0.1);
  assert.ok(!G.served(d)); assert.equal(G.houseCapOf(d), 0); assert.equal(JSON.stringify(G.prodOf(d)), '{}');
  // продажа дома: λ 3-го и 5-го уровней целиком
  assert.equal(G.sellInfo(d).logos, 30);
});

test('обряды: «Всей семьёй» не дорожает с эпохами и длится 30/35/40/45 минут; «Сбор припасов» — 3/4/5/6 минут выпуска', () => {
  const C = fresh(), G = C.get('Game'), s = G.state, R = C.get('RITUAL_BY_ID');
  for (const [e, min, sup] of [[0, 30, 3], [1, 35, 4], [2, 40, 5], [3, 45, 6]]) {
    s.epoch = e;
    assert.equal(G.ritualLogos(R.settlers), 15, 'цена всегда 15 λ');
    assert.equal(G.ritualDur(R.settlers), min * 60);
    assert.equal(G.suppliesSec(), sup * 60);
  }
  // эллинский Кипр — пока цены царств; без logosAt — ×1.5 за эпоху
  assert.deepEqual(['harvest', 'hearth', 'festival', 'bullmask', 'ingot', 'vintage'].map(id => G.ritualLogos(R[id])), [12, 18, 50, 15, 28, 12], 'эллинский Кипр — цены царств');
  assert.equal(G.ritualLogos({ id: 'x', epoch: 0, logos: 12 }), Math.ceil(12 * 1.5 ** 3), 'без logosAt — ×1.5 за эпоху');
  // «Сбор припасов» — по курсу обрядов: 3 медных λ за минуту × инфляция λ (бронза — 4/3); дальше — пока ×1.5
  s.epoch = 0; assert.equal(G.ritualLogos(R.elders), 9);
  s.epoch = 1; assert.equal(G.ritualLogos(R.elders), 16);
  s.epoch = 2; assert.equal(G.ritualLogos(R.elders), Math.round(3 / 1.3 * 1.7 * 5), 'царства: 3/1.3 медных λ × 1.7 за минуту, 5 минут');
  // в бронзе у медных обрядов свои цены (logosAt), в железе — снова ×1.5 от медной
  s.epoch = 1; assert.deepEqual(['hearth', 'herds', 'festival', 'bullmask', 'ingot'].map(id => G.ritualLogos(R[id])), [18, 10, 50, 15, 16]);
  assert.equal(G.ritualDur(R.bullmask), 900); assert.deepEqual({ ...R.ingot.buff.bmult }, { port: 1, workshop: 1 });
  s.epoch = 2; assert.deepEqual(['hearth', 'herds', 'harvest', 'festival', 'bullmask', 'vintage'].map(id => G.ritualLogos(R[id])), [18, 10, 12, 50, 15, 12], 'царства — прежние цены');
  // «Обряд торговли»: в бронзе — только со Святилищем Слиткового бога, в царствах (святилище стало литейней) — у всех, 28 λ (по курсу)
  assert.equal(G.ritualLogos(R.ingot), 28);
  s.epoch = 1; s.buildings = s.buildings.filter(b => b.type !== 'sp_ingot');
  assert.equal(G.ritualStatus(R.ingot).reason.code, 'needBuilding');
  s.epoch = 2; s.buildings.push({ id: 977, type: 'foundry', level: 9, x: 1, y: 1, from: 'sp_ingot' });
  const st = G.ritualStatus(R.ingot);
  assert.ok(!st.hidden && !st.locked && st.logos === 28, 'в царствах обряд торговли есть и без святилища');
  s.epoch = 3;
  s.logos = 1000; G.tick(0.001); const r = G.perform('settlers');
  assert.equal(r.minutes, 45); assert.equal(s.buffs.settlers, 45 * 60, 'продление — до своей длины, не до 30 минут');
});

test('монеты: Серебряная — монет +25%, амфоры на 25% дороже; Медная — медь в монеты 3 : 1, рудники доживают (6 : 1), гавань только продаёт амфоры', () => {
  const C = fresh(), G = hellenic(C), s = G.state, T = C.get('TECH_BY_ID');
  const port = addPort(G), mine = { id: 990, type: 'mine', level: 11, x: 1, y: 1 }; s.buildings.push(mine); G.tick(0.001);
  const t0 = G.tradeOf(port, G.effects()), m0 = G.prodOf(mine, G.effects()), p0 = G.prodOf(port, G.effects());
  assert.ok(Math.abs(t0.silver / -t0.amphora - 0.35) < 1e-9, 'твёрдая цена — 0.07 серебра за 0.2 амфоры: бонусы её не поднимают');
  assert.ok(Math.abs(-t0.amphora - 0.2 * G.levelMult(port.level) * G.bonusMult('port', 'silver')) < 1e-9, 'бонусы гавани — объём продажи');
  // «Обряд торговли» удваивает продажу вместе с амфорами — цена та же
  s.buffs.ingot = 600; G.tick(0.001);
  const tb = G.tradeOf(port, G.effects());
  assert.ok(tb.amphora < t0.amphora * 1.2 && Math.abs(tb.silver / -tb.amphora - 0.35) < 1e-9, 'под благословением — больше амфор, цена та же');
  delete s.buffs.ingot; G.tick(0.001);
  // Серебряная монета: амфоры на 25% дороже, монет +25% (бонусы складываются), рудники как были
  const sv0 = G.bonusMult('workshop', 'silver');
  s.techs.push('coinage'); G.tick(0.001);
  const t1 = G.tradeOf(port, G.effects()), m1 = G.prodOf(mine, G.effects());
  assert.ok(Math.abs(t1.silver / -t1.amphora / 0.35 - 1.25) < 1e-9, 'амфоры — на 25% дороже');
  assert.ok(Math.abs(G.bonusMult('workshop', 'silver') - sv0 - 0.25) < 1e-9, 'монет +25%');
  assert.deepEqual(JSON.stringify(m1), JSON.stringify(m0), 'рудник — как был');
  assert.ok(p0.food > 0 && p0.copper < 0, 'гавань меняет медь на зерно и товары');
  // Медная монета: медь уходит в монеты 3 : 1 (запас), рудник даёт монеты по 6 : 1, гавань больше не меняет медь на зерно
  s.logos = 5000;
  for (const [k, v] of Object.entries(G.techPrice(T.coppercoin).cost)) s.res[k] = v;
  s.res.copper = 9000;
  assert.ok(G.research('coppercoin'));
  assert.equal(s.res.silver, 1000, 'медь 9000 − 6000 (цена знания) = 3000 → 1000 монет');
  assert.equal(G.resVisible('copper'), false, 'меди больше нет');
  const fx = G.effects(), m2 = G.prodOf(mine, fx), p2 = G.prodOf(port, fx), t2 = G.tradeOf(port, fx);
  assert.ok(!m2.copper && Math.abs(m2.silver - 0.15 / 6 * G.levelMult(11) * G.bonusMult('mine', 'silver', fx)) < 1e-9, 'рудник чеканит монеты — 6 меди за монету');
  assert.equal(JSON.stringify(p2), '{}', 'гавань больше не меняет медь на зерно и товары');
  assert.ok(Math.abs(t2.silver / -t2.amphora / 0.35 - 1.5) < 1e-9, 'амфоры — уже на 50% дороже');
  // рудник доживает: работает, не строится, не улучшается, продаётся
  assert.ok(G.workersOf(mine) > 0, 'рудник работает');
  assert.equal(G.buildStatus('mine').hidden, true); assert.equal(G.upgradeInfo(mine), null);
  assert.ok(G.sellInfo(mine) && G.sellInfo(mine).logos > 0);
  // «Хозяйство в цифрах»: «вполсилы» — отдельным множителем
  const I = G.incomeBreakdown(), row = I.res.silver.rows.find(r => r.type === 'mine');
  assert.ok(row && Math.abs(row.extra - 0.5) < 1e-9);
  // обряд рудокопов — по зданиям: монеты мастерских не удваивает, рудников — удваивает
  s.buffs.bullmask = 600; G.tick(0.001);
  assert.equal(G.bonusMult('workshop', 'silver'), G.bonusMult('workshop', 'silver', G.effects(false)));
  assert.ok(Math.abs(G.bonusMult('mine', 'silver') / G.bonusMult('mine', 'silver', G.effects(false)) - 2) < 1e-9);
});

test('медно-каменный век: λ знаний «с умом» по курсу обрядов, путь «через силу» прежний; благословение полей и стад', () => {
  const C = fresh(), G = C.get('Game'), s = G.state, T = C.get('TECH_BY_ID'), R = C.get('RITUAL_BY_ID');
  assert.deepEqual(['cheesemaking', 'carving', 'granary', 'foundations', 'redwhite', 'nativecopper'].map(id => G.techPrice(T[id]).logos), [7, 12, 18, 28, 30, 60]);
  assert.deepEqual({ ...G.techPrice(T.cheesemaking, 'labor').cost }, { food: 450, wood: 120, stone: 120 }, 'через силу — от прежних 30 λ');
  assert.deepEqual({ ...G.techPrice(T.nativecopper, 'labor').cost }, { stone: 2400, goods: 450, wood: 600 });
  assert.equal(G.techPrice(T.smelting, 'labor').cost.wood, 5140, 'бронзовый век: прежний путь ×1.7');
  assert.equal(G.techPrice(T.smelting).logos, 35);
  assert.equal(G.techPrice(T.seafaring).cost.cheese, 200, 'сыр — в припасы мореходов');
  // благословение полей и стад: поля и загоны ×2, коза сразу
  const t = G.map.find(t => t.t === 'plain' && !G.buildingAt(t.x, t.y)), field = { id: 950, type: 'field', level: 1, x: t.x, y: t.y };
  s.buildings.push(field);
  const pen = s.buildings.find(b => b.type === 'goatpen');
  const f0 = G.prodOf(field).food, p0 = G.prodOf(pen).food;
  assert.equal(G.ritualStatus(R.harvest).hidden, true);
  s.logos = 10; s.pop = 10; G.tick(0.001);
  assert.ok(G.perform('herds'));
  assert.equal(s.logos, 0, 'ровно 10 λ, без ресурсов');
  G.fx = G.effects();
  assert.ok(Math.abs(G.prodOf(field).food - 2 * f0) < 1e-9 && Math.abs(G.prodOf(pen).food - 2 * p0) < 1e-9, 'поля и загоны ×2');
  assert.equal(s.timers.goat, 0, 'коза — сразу');
});

test('дома писцов: один, после «Кипрского слогового письма» (железный век) — два', () => {
  const C = fresh(), G = C.get('Game'), s = G.state;
  s.epoch = 1; s.techs.push('writing');
  assert.equal(G.maxCount('scribe'), 1); assert.equal(G.maxCount('house'), null);
  const t = G.map.find(t => t.t === 'plain' && !G.buildingAt(t.x, t.y));
  s.buildings.push({ id: 960, type: 'scribe', level: 1, x: t.x, y: t.y });
  assert.equal(G.buildStatus('scribe').reason.code, 'maxCount');
  s.epoch = 2; assert.equal(G.maxCount('scribe'), 1, 'в железном веке — ещё один, пока нет знания');
  s.techs.push('syllabary'); assert.equal(G.maxCount('scribe'), 2);
  s.techs.push('alphabet'); assert.equal(G.maxCount('scribe'), 3, 'после «Алфавита Эвагора» — третий');
  assert.notEqual((G.buildStatus('scribe').reason || {}).code, 'maxCount');
});

test('улучшения — от цены постройки (рудник, гавань и литейня построены так, чтобы улучшения окупались разумно)', () => {
  const G = fresh().get('Game');
  assert.deepEqual({ ...G.upgradeCost('mine', 2).cost }, { wood: 165, stone: 120 });
  assert.deepEqual({ ...G.upgradeCost('foundry', 2).cost }, { stone: 150, copper: 60 });
  assert.deepEqual({ ...G.upgradeCost('workshop', 2).cost }, { wood: 90, stone: 60 });
});

test('слова из чтения: колода из карточек читалки; слово из другой колоды — с общим прогрессом; уровень ученика по колодам', () => {
  const C = fresh(); const D = C.get('Decks'), L = C.get('Learn'), s = L.state;
  assert.equal(D.planLevel(s), 'A1');
  for (const d of s.decks) d.active = D.levelOf(d) === 'A2';
  assert.equal(D.planLevel(s), 'A2', 'включены колоды A2 — уровень A2');
  assert.equal(D.wordKey('ο Αγώνας'), 'αγώνας'); assert.equal(D.wordKey('ξυπνάω'), D.wordKey('ξυπνώ'));
  assert.notEqual(D.wordKey('πότε'), D.wordKey('ποτέ'), 'ударение различает слова');
  const a1 = s.decks.find(d => D.levelOf(d) === 'A1'), inDeck = a1.cards[0];
  const changed = D.setReadingDeck(s, [
    { key: 'πολυθρόνα', front: 'πολυθρόνα', back: 'кресло', hint: 'η πολυθρόνα' },
    { key: 'x', front: inDeck.front, back: 'и в колоде A1' },
    { key: 'phrase:ρίχνω μια ματιά', front: 'ρίχνω μια ματιά', back: 'взглянуть', hint: 'оборот' },
    { key: 'dup', front: 'Πολυθρόνα', back: 'дубль' },
    { key: 'empty', front: 'κάτι', back: '' },
  ], 'Из чтения');
  const deck = s.decks.find(d => d.id === 'reading');
  assert.ok(changed && deck.reading && deck.active && D.groupOf(deck) === 'reading');
  assert.deepEqual([...deck.cards.map(c => c.front)], ['πολυθρόνα', inDeck.front, 'ρίχνω μια ματιά']);
  // слово из A1 (колода выключена): учится в «Словах из чтения», прогресс общий
  const twin = deck.cards[1];
  assert.ok(!a1.active && D.activeCards(s).includes(twin));
  for (let i = 0; i < 6 && D.status(s, twin).st !== 'learned'; i++) D.grade(s, twin, true, 'due', D.needsBuild(s, twin) ? 'build' : 'gr2ru');
  assert.equal(D.status(s, inDeck).st, 'learned', 'выучили в «Словах из чтения» — выучено и в A1');
  assert.equal(D.stats(s, a1).learned, 1);
  // обе колоды включены — слово в раунде одно, карточка — из обычной колоды
  a1.active = true;
  assert.equal(D.activeCards(s).filter(c => D.pkey(c) === D.pkey(inDeck)).length, 1);
  assert.ok(D.activeCards(s).includes(inDeck) && !D.activeCards(s).includes(twin));
  assert.equal(D.wordStats(s, [a1, deck]).words, a1.cards.length + 2, 'слово из двух колод считается один раз');
  assert.equal(D.setReadingDeck(s, [{ key: 'πολυθρόνα', front: 'πολυθρόνα', back: 'кресло', hint: 'η πολυθρόνα' },
    { key: 'x', front: inDeck.front, back: 'и в колоде A1' },
    { key: 'phrase:ρίχνω μια ματιά', front: 'ρίχνω μια ματιά', back: 'взглянуть', hint: 'оборот' }], 'Из чтения'), false, 'то же — без изменений');
  // перевод уточнили, карточку убрали из чтения — прогресс у слова остаётся
  const id = deck.cards[0].id;
  D.setReadingDeck(s, [{ key: 'πολυθρόνα', front: 'πολυθρόνα', back: 'кресло; сиденье' }], 'Из чтения');
  assert.equal(deck.cards[0].id, id);
  assert.equal(D.status(s, inDeck).st, 'learned');
  // подборки колод «слова из чтения» не трогают
  deck.active = true; D.applyPlan(s, 'a1'); assert.ok(deck.active); assert.equal(D.planOf(s), 'a1');
  // пустая — колоды не было и нет
  const s2 = L.newState(); assert.equal(D.setReadingDeck(s2, [], 'Из чтения'), false); assert.ok(!s2.decks.some(d => d.id === 'reading'));
});

test('прогресс по слову: сохранение v1 (по карточкам) переводится один раз; дубли сливаются, сироты уходят; удаление колоды', () => {
  const C = fresh(); const D = C.get('Decks'), L = C.get('Learn');
  const s = JSON.parse(JSON.stringify(L.newState())); s.v = 1;
  const starter = s.decks.find(d => d.id === 'cyprus-starter'), masc = s.decks.find(d => d.id === 'a1-nature');
  const a = starter.cards.find(c => c.front === 'ήλιος'), b = masc.cards.find(c => c.front === 'ήλιος');
  s.progress = {
    [a.id]: { step: 1, rev: -1, due: 5, right: 1, wrong: 2, last: 1 },
    [b.id]: { step: 3, rev: 1, due: 9, right: 4, wrong: 0, last: 2, built: true },
    'nowhere:123': { step: 3, rev: 0, due: 0, right: 3, wrong: 0 },
    [masc.cards[0].id]: { box: 5 },   // ещё «коробки Лейтнера»
  };
  L.migrate(s);
  assert.equal(s.v, 2);
  assert.deepEqual(Object.keys(s.progress).sort(), [D.wordKey(masc.cards[0].front), 'ήλιος'].sort());
  const p = s.progress['ήλιος'];
  assert.ok(p.rev === 1 && p.right === 5 && p.wrong === 2 && p.built, 'дубль: самый продвинутый, ответы сложены');
  assert.ok(D.prog(s, a) === D.prog(s, b) && D.isLearned(D.prog(s, masc.cards[0])));
  const again = JSON.stringify(s.progress); L.migrate(s);
  assert.equal(JSON.stringify(s.progress), again, 'второй раз ничего не меняет');
  // копия обучения до v2 при восстановлении тоже переводится
  const old = JSON.parse(JSON.stringify(D.backup(s))); old.v = 1;
  old.progress = { [b.id]: { step: 3, rev: 1, due: 9, right: 4, wrong: 0, last: 2 } };
  D.restore(s, old);
  assert.ok(s.v === 2 && s.progress['ήλιος'] && !s.progress[b.id]);
  // удаление своей колоды: прогресс слов, которые есть в других колодах, остаётся
  const mine = D.makeDeck('Моя', [{ front: 'ήλιος', back: 'солнце' }, { front: 'αλεξίπτωτο', back: 'парашют' }]);
  s.decks.push(mine);
  D.grade(s, mine.cards[1], true, 'new', 'gr2ru');
  D.removeDeck(s, mine);
  assert.ok(!s.decks.includes(mine) && s.progress['ήλιος'] && !s.progress['αλεξίπτωτο']);
});

test('обучение «Первые шаги»: предложение новой игре, шаги по порядку и вне очереди, λ по 3 за шаг, пропуск и возврат', () => {
  const C = fresh();
  const G = C.get('Game'), STEPS = C.get('TUTORIAL_STEPS'), R = C.get('BALANCE').tutorialReward;
  const s = G.state, J = x => JSON.parse(JSON.stringify(x));   // объекты из vm-контекста — сравниваем как JSON
  assert.deepEqual(J(s.tutorial), { offer: true }, 'новой игре обучение предлагают');
  assert.equal(G.tutorialOn(), false);
  assert.deepEqual(J(STEPS.map(S => S.id)), ['gather', 'res', 'field', 'flow', 'lumber', 'quarry', 'house', 'study', 'rite', 'tech', 'pedia', 'wonder', 'epoch', 'newgame', 'school', 'library']);
  const tileOf = t => G.map.find(x => x.t === t && !G.buildingAt(x.x, x.y));
  G.gather(tileOf('forest'));   // собранное до старта не в счёт
  G.tutorialStart(5);
  assert.equal(G.tutorialCurrent().id, 'gather');
  const free = (type) => G.map.find(t => !G.buildingAt(t.x, t.y) && G.canPlaceOn(type, t));
  // сбор руками: по клетке каждого вида — лес, холмы, равнина
  G.gather(tileOf('forest')); G.gather(tileOf('forest')); G.gather(tileOf('hill'));
  assert.deepEqual(J(G.tutorialCheck(5)), [], 'два ресурса из трёх — шаг ещё не пройден');
  assert.deepEqual(J(G.tutorialGathered(STEPS[0])), ['wood', 'stone']);
  assert.deepEqual(J(G.tutorialCount(STEPS[0])), { have: 2, need: 3 });
  G.gather(tileOf('plain'));
  const l0 = s.logos;
  assert.deepEqual(J(G.tutorialCheck(5)), [{ id: 'gather', logos: R }]);
  assert.equal(s.logos, l0 + R);
  // пояснение «Ваши запасы» — без награды, закрывает игрок
  assert.equal(G.tutorialCurrent().id, 'res');
  assert.deepEqual(J(G.tutorialAck('flow')), [], 'пояснение не по очереди закрыть нельзя');
  assert.deepEqual(J(G.tutorialAck('res')), [{ id: 'res', logos: 0 }]);
  // вне очереди: хижина построена раньше поля — засчитана сразу
  s.res.wood = 500; s.res.stone = 500; s.res.food = 500;
  let t = free('house'); G.build('house', t.x, t.y);
  assert.deepEqual(J(G.tutorialCheck(5).map(g => g.id)), ['house']);
  t = free('field'); G.build('field', t.x, t.y);
  assert.deepEqual(J(G.tutorialCheck(5).map(g => g.id)), ['field']);
  assert.equal(G.tutorialCurrent().id, 'flow', 'после поля — смотрим, как прибывает зерно');
  assert.deepEqual(J(G.tutorialAck('flow')), [{ id: 'flow', logos: 0 }]);
  assert.equal(G.tutorialCurrent().id, 'lumber');
  // раунд карточек: короткий, считаются раунды после старта обучения
  assert.equal(G.tutorialStep('study').round, 4);
  assert.equal(G.tutorialMet(G.tutorialStep('study'), 5), false);
  assert.equal(G.tutorialMet(G.tutorialStep('study'), 6), true);
  // пропуск: награды больше нет; возврат — пройденное не награждается второй раз
  G.tutorialSkip();
  assert.equal(G.tutorialOn(), false);
  assert.ok(s.tutorial.skipped);
  assert.deepEqual(J(G.tutorialCheck(6)), []);
  G.tutorialStart(6);
  assert.deepEqual(J(s.tutorial.done), ['gather', 'res', 'house', 'field', 'flow']);
  t = free('lumber'); G.build('lumber', t.x, t.y);
  t = free('quarry'); G.build('quarry', t.x, t.y);
  s.logos = 100;
  G.perform('elders');
  assert.ok(G.research('cheesemaking'));
  const l1 = s.logos;
  const got = G.tutorialCheck(7);
  assert.deepEqual(J(got.map(g => g.id)), ['lumber', 'quarry', 'study', 'rite', 'tech']);
  assert.equal(s.logos, l1 + 5 * R);
  // Кипропедию отмечает интерфейс (открыли — шаг пройден, с наградой); дальше — пояснения без награды:
  // чудо эпохи, цель эпохи, «Новая игра», настройки учёбы и библиотека «на потом»
  assert.equal(G.tutorialCurrent().id, 'pedia');
  assert.deepEqual(J(G.tutorialAck('library')), [], 'библиотеку — только в свою очередь');
  assert.deepEqual(J(G.tutorialAck('pedia')), [{ id: 'pedia', logos: R }]);
  assert.deepEqual(J(G.tutorialAck('epoch')), [], 'цель эпохи — после чуда, не раньше');
  for (const id of ['wonder', 'epoch', 'newgame', 'school']) {
    assert.equal(G.tutorialCurrent().id, id);
    assert.deepEqual(J(G.tutorialAck(id)), [{ id, logos: 0 }]);
  }
  assert.ok(s.tutorial.on, 'до библиотеки обучение ещё идёт');
  assert.deepEqual(J(G.tutorialAck('library')), [{ id: 'library', logos: 0 }]);
  assert.ok(s.tutorial.finished && !s.tutorial.on, 'все шаги — обучение закончено');
  assert.equal(s.log[0].k, 'tutorialDone');
  const paid = STEPS.filter(S => !S.info).length;
  assert.equal(paid, 9);
  assert.equal(s.log[0].p.logos, paid * R, 'всего за обучение — по 3 λ за каждый шаг, кроме пояснений: 27 λ');
  // старое сохранение (без поля tutorial) обучение не предлагает
  const C2 = fresh(); const G2 = C2.get('Game');
  delete G2.state.tutorial;
  assert.equal(G2.tutorialCurrent(), null);
  assert.deepEqual(J(G2.tutorialCheck(3)), []);
});

test('вид «Только учёба»: путь с первого экрана, тур по учёбе, обучение игре — потом; город тот же, «Новая игра» вид не трогает', () => {
  const C = fresh();
  const G = C.get('Game'), TOUR = C.get('STUDY_TOUR_STEPS');
  const s = G.state, J = x => JSON.parse(JSON.stringify(x));
  assert.equal(G.studyView(), false, 'новая игра — вид «Игра»');
  assert.ok(G.tourPending(), 'тур по учёбе ещё не показывали');
  assert.deepEqual(J(TOUR.map(S => S.id)), ['dash', 'round', 'progress', 'pace', 'library', 'export', 'game']);
  assert.ok(G.tourStep('library').mark, 'библиотеку показывает тур по читалке — о нём сообщает интерфейс');
  const lex = require('fs').readFileSync(require('path').join(__dirname, '..', 'content/ru/lexicon.js'), 'utf8');
  for (const S of TOUR) assert.ok(new RegExp(`\\n      ${S.id}: \\{ icon:`).test(lex.slice(lex.indexOf('studyTour: {'))), `текст шага тура «${S.id}» — в lexicon.js`);
  // путь «Только учёба»: вид — учёба, тур идёт, обучение игре отложено
  assert.deepEqual(J(G.studyPath(2)), { tour: true, tutorial: false });
  assert.ok(G.studyView() && G.tourOn());
  assert.deepEqual(J(s.tutorial), { offer: true, deferred: true });
  assert.equal(G.tutorialOn(), false);
  assert.equal(G.tourCurrent().id, 'dash');
  assert.deepEqual(J(G.tourAck('progress', 2)), [], 'пояснение — только в свою очередь');
  assert.deepEqual(J(G.tourAck('dash', 2)), ['dash']);
  // раунд: считаются раунды после старта тура (r0 = 2); короткий — 4 задания
  assert.equal(G.tourStep('round').round, 4);
  assert.deepEqual(J(G.tourCheck(2)), []);
  assert.deepEqual(J(G.tourCheck(3)), ['round']);
  for (const S of TOUR.slice(2, -1)) assert.deepEqual(J(G.tourAck(S.id, 3)), [S.id]);
  assert.ok(G.tourOn(), 'до последнего шага тур идёт');
  assert.deepEqual(J(G.tourAck('game', 3)), ['game']);
  assert.ok(s.tour.finished && !G.tourOn() && !G.tourPending());
  // город всё это время — тот же: λ копятся, здания на месте
  const l0 = s.logos; G.addLogos(10);
  assert.equal(s.logos, l0 + 10);
  // впервые в игру — положено обучение игре (интерфейс предложит); тур второй раз не начинается
  assert.deepEqual(J(G.setView('game', 3)), { tour: false, tutorial: true });
  assert.equal(G.studyView(), false);
  assert.ok(!('view' in s), 'вид «Игра» — без поля');
  G.tutorialStart(3);
  assert.ok(G.tutorialOn() && !s.tutorial.deferred);
  assert.deepEqual(J(G.setView('study', 3)), { tour: false, tutorial: false }, 'тур уже пройден');
  assert.deepEqual(J(G.setView('game', 3)), { tour: false, tutorial: false }, 'обучение игре уже идёт');
  // путь «Игра»: тур по учёбе — при первом входе в «Только учёбу»; пропустить — больше не начинается
  const G2 = fresh().get('Game');
  G2.tutorialStart(0);
  assert.deepEqual(J(G2.setView('study', 5)), { tour: true, tutorial: false });
  assert.equal(G2.state.tour.r0, 5);
  G2.tourSkip();
  assert.ok(G2.state.tour.skipped && !G2.tourOn());
  G2.setView('game'); assert.deepEqual(J(G2.setView('study')), { tour: false, tutorial: false });
  // «Новая игра» начинает город заново, а вид и тур остаются (сохранение — в память, без перезагрузки)
  G2.io = { save() {}, load() { return null; }, remove() {}, restart() {} };
  G2.newGame();
  assert.ok(G2.studyView() && G2.state.tour.skipped && G2.state.tutorial.veteran);
  G2.resetting = false;
});

test('сводки дэшборда учёбы: группа колод, память по ступеням, дни, серия, трудные слова', () => {
  const C = fresh();
  const D = C.get('Decks'), s = C.get('Learn').state, DAY = C.get('DAY'), J = x => JSON.parse(JSON.stringify(x));
  const deck = s.decks.find(d => d.active), [a, b, c] = deck.cards, now = C.run('Date.now()');   // часы ядра — свои
  // a — выучено (первая ступень), b — учится с ошибкой, c — выучено и ушло на вторую ступень
  s.progress[D.pkey(a)] = { step: 3, rev: 0, due: now + DAY, right: 3, wrong: 0 };
  s.progress[D.pkey(b)] = { step: 1, rev: -1, due: now - 1, right: 1, wrong: 2 };
  s.progress[D.pkey(c)] = { step: 3, rev: 1, due: now + 5 * DAY, right: 5, wrong: 1 };
  const g = D.groupStats(s, [deck, deck]);   // слово из двух колод — одно
  assert.deepEqual(J(g), { words: deck.cards.length, fresh: deck.cards.length - 3, learning: 1, learned: 2, due: 1 });
  const m = D.memory(s);
  assert.equal(m.learning, 1);
  assert.deepEqual(J(m.levels), [1, 1, 0, 0]);
  assert.equal(m.intervals.length, 4);
  // журнал: позавчера и вчера занимались, сегодня ещё нет — серия 2 дня, жива; сегодня ответили — 3
  const key = t => C.run(`dayKey(${t})`);
  s.learnLog = { [key(now - 2 * DAY)]: { a: 5, r: 4 }, [key(now - DAY)]: { a: 8, r: 8, l: 1 } };
  assert.deepEqual(J(D.streak(s)), { days: 2, today: false });
  s.learnLog[key(now)] = { a: 1, r: 1 };
  assert.deepEqual(J(D.streak(s)), { days: 3, today: true });
  delete s.learnLog[key(now - DAY)];
  assert.deepEqual(J(D.streak(s)), { days: 1, today: true }, 'пропущенный день рвёт серию');
  const days = D.days(s, 3);
  assert.deepEqual(J(days.map(d => d.a)), [5, 0, 1], 'от старых к сегодняшнему, пустые дни — нулями');
  // трудные: только с ошибками, сначала — где ошибок больше
  assert.deepEqual(J(D.hardest(s).map(h => h.card.front)), [b.front, c.front]);
});

test('раунд карточек своей длины (короткий первый раунд обучения): 4 задания — два новых слова, знакомство и проверка', () => {
  const C = fresh();
  const L = C.get('Lesson'), LS = C.get('Learn').state;
  const r = L.plan(LS, 4);
  assert.equal(r.tasks.length, 4);
  assert.deepEqual(JSON.parse(JSON.stringify(r.tasks.map(x => x.type).sort())), ['gr2ru', 'gr2ru', 'intro', 'intro'].sort());
  assert.ok(L.plan(LS).tasks.length > 4, 'без длины — обычный раунд из настроек');
});
