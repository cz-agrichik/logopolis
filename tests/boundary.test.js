'use strict';
// Границы слоёв: ядро не знает о странице, хранилище браузера, интерфейсах и текстах.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT, CORE_FILES } = require('./load-core');

const stripComments = src => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

// всё ядро: и то, что грузит игра (CORE_FILES), и то, что только у читалки (core/reading/)
const walkJs = d => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walkJs(d + '/' + e.name) : e.name.endsWith('.js') ? [d + '/' + e.name] : []);
for (const f of [...new Set([...CORE_FILES, ...walkJs('core')])]) {
  test('ядро чистое: ' + f, () => {
    const code = stripComments(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    for (const bad of ['document', 'window', 'localStorage', 'sessionStorage', 'location', 'navigator', 'speechSynthesis'])
      assert.ok(!new RegExp('\\b' + bad + '\\b').test(code), `${f}: обращение к «${bad}»`);
    for (const bad of ['UI', 'Study', 'School', 'Pedia', 'PediaBook', 'Lex', 'Msg', 'Cat', 'Looks', 'Art'])
      assert.ok(!new RegExp('\\b' + bad + '\\.').test(code), `${f}: ядро зовёт слой интерфейса/текстов «${bad}»`);
    const cyr = code.match(/[Ѐ-ӿ]+/);
    assert.ok(!cyr, `${f}: русский текст в коде ядра: «${cyr && cyr[0]}» — тексты живут в content/ru`);
  });
}

// скрипты страниц библиотеки (library/index.html, read.html) из слоёв игры: ../content/…, ../platform/…
const libraryScripts = () => [...new Set(['index.html', 'read.html'].flatMap(page =>
  [...fs.readFileSync(path.join(ROOT, 'library', page), 'utf8').matchAll(/<script src="\.\.\/([^"?]+)/g)].map(m => m[1])))];

// index.html: все скрипты из ASSETS существуют, а каждый .js из слоёв подключён (в игре или в библиотеке)
test('index.html: список скриптов полон, версия — одна', () => {
  const { ASSETS } = require('./load-core');
  for (const f of ASSETS) assert.ok(fs.existsSync(path.join(ROOT, f)), `нет файла ${f}`);
  const library = libraryScripts();
  for (const f of library) assert.ok(fs.existsSync(path.join(ROOT, f)), `нет файла ${f} (страницы библиотеки)`);
  const walk = d => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(d + '/' + e.name) : [d + '/' + e.name]);
  for (const d of ['core', 'content', 'ui', 'assets', 'platform']) for (const f of walk(d).filter(f => f.endsWith('.js')))
    assert.ok(ASSETS.includes(f) || library.includes(f), `${f} не подключён ни в index.html (ASSETS), ни в библиотеке`);
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.equal((html.match(/\?v=\d/g) || []).length, 0, 'номера версий — только в ASSET_V');
  assert.match(html, /var ASSET_V = \d+;/);
});
