'use strict';
// ============================================================
//  «Золотой эталон» читалки (library/): полка, книга, карточка слова / формы / оборота, поля, панель «Мои карточки»,
//  экспорт (содержимое файлов), резервная копия, свой текст, пределы «Моих текстов», узкий экран.
//  Зовётся из tests/golden.js; страницы открываются по http (не с диска), чтобы личная полка library/local/
//  (её нет в git) не попадала в снимки.
// ============================================================
const path = require('path');
const fs = require('fs');
const http = require('http');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

/** Простой сервер файлов из root на случайном порту. */
function serve(root) {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const file = path.join(root, rel.endsWith('/') ? rel + 'index.html' : rel);
      if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

const OWN_TEXT = 'Αυτή τη φορά η Μαρία πίνει καφέ στο μπαλκόνι. Για πρώτη φορά έριξε μια ματιά στη θάλασσα.\n\n'
  + 'Αργά ή γρήγορα θα πάει στην αγορά με τον Ξυλοπαπουτσά.';

async function runLibrary({ browser, newPage: openPage, shot, texts, errors, root }) {
  // «летящая карточка» и подпрыгивающий счётчик идут по настоящему времени — без анимаций снимки повторяются
  const newPage = async (b, viewport) => { const r = await openPage(b, viewport); await r.page.emulateMedia({ reducedMotion: 'reduce' }); return r; };
  const srv = await serve(root);
  const base = `http://127.0.0.1:${srv.address().port}/library/`;
  const tick = page => page.clock.runFor(1000);   // поля, подсветка и всплывающие окна ждут таймеров
  const txt = async (page, name, sel) => { texts[name] = await page.$eval(sel, e => e.innerText).catch(() => '(нет элемента ' + sel + ')'); };
  const wordEl = (page, form, nth = 0) => page.evaluateHandle(([f, n]) => [...document.querySelectorAll('#book .word')].filter(e => e.textContent === f)[n], [form, nth]);
  const clickWord = async (page, form, nth = 0) => {
    if (await page.$('.popover:not([hidden])')) { await page.keyboard.press('Escape'); await tick(page); }   // открытая карточка: повторный щелчок её закрыл бы
    await (await wordEl(page, form, nth)).click(); await tick(page);
  };
  const download = async (page, sel) => {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click(sel)]);
    return fs.readFileSync(await dl.path(), 'utf8');
  };
  try {
    // ---------- полка ----------
    {
      const { ctx, page } = await newPage(browser);
      await page.goto(base + 'index.html');
      await tick(page);
      await shot(page, '80_lib_shelf'); await txt(page, 'lib_shelf', 'main');
      await ctx.close();
    }
    // ---------- демо-книга: карточки слова и формы, колода, поля, экспорт, резервная копия ----------
    let deck = null;
    {
      const { ctx, page } = await newPage(browser);
      await page.goto(base + 'read.html?book=isycho-proi');
      await page.waitForSelector('#book .word');
      await tick(page);
      await shot(page, '81_lib_book');
      await txt(page, 'lib_book', '#book'); await txt(page, 'lib_book_head', '.topbar');
      if (await page.$('.level-card__more')) {   // уровень текста: лесенка, критерии, источники
        await page.click('.level-card__more');
        await tick(page);
        await shot(page, '81_lib_level'); await txt(page, 'lib_level', '#level-card');
        await page.click('.level-card__more');
        await tick(page);
      }
      await clickWord(page, 'θάλασσα');
      await shot(page, '82_lib_word'); await txt(page, 'lib_word', '.popover');
      await page.click('.popover__actions .button');   // «Запомнить»
      await tick(page);
      await clickWord(page, 'πίνει');
      await shot(page, '83_lib_form'); await txt(page, 'lib_form', '.popover');
      await page.click('.popover__actions .button');   // «Запомнить слово»
      await tick(page);
      await clickWord(page, 'πίνει');
      await page.click('.popover__word-action .link-button');   // «или эту форму …»
      await tick(page);
      await clickWord(page, 'ζει');
      await page.click('.popover__actions .button');
      await tick(page);
      await clickWord(page, 'ζει');
      await page.click('.popover__actions .button--quiet');   // «Выучил»
      await tick(page);
      await txt(page, 'lib_toast', '#toast');
      await page.keyboard.press('Escape');
      await tick(page);
      await shot(page, '84_lib_marked'); await txt(page, 'lib_margin', '#margin');
      await page.click('#deck-button'); await tick(page);
      await shot(page, '85_lib_deck'); await txt(page, 'lib_deck', '#deck');
      await page.click('.tab[data-tab=learned]'); await tick(page);
      await txt(page, 'lib_deck_learned', '#deck-list');
      await page.click('.tab[data-tab=learning]'); await page.click('[data-lf=all]'); await tick(page);
      await txt(page, 'lib_deck_all', '#deck-list');
      for (const [kind, name] of [['anki', 'Anki'], ['quizlet', 'Quizlet'], ['brainscape', 'Brainscape'], ['csv', 'CSV']]) {
        texts['lib_export_' + kind] = await download(page, `[data-export=${kind}]`);
        // подсказка появляется после копирования в буфер (Quizlet) — ждём именно её
        await page.waitForFunction(n => { const h = document.querySelector('#export-hint'); return h && !h.hidden && h.innerText.includes(n); }, name);
        await txt(page, 'lib_export_hint_' + kind, '#export-hint');
      }
      await page.check('#export-learned');
      texts.lib_export_csv_all = await download(page, '[data-export=csv]');
      texts.lib_backup = await download(page, '#backup-save');
      await txt(page, 'lib_backup_toast', '#toast');
      await shot(page, '86_lib_export');
      deck = await page.evaluate(() => localStorage.getItem('greek-reader:deck:v2'));
      texts.lib_deck_store = deck;
      await ctx.close();
    }
    // ---------- узкий экран: заметки под абзацами, карточка — шторка снизу ----------
    {
      const { ctx, page } = await newPage(browser, { width: 390, height: 844 });
      await ctx.addInitScript(d => { try { if (d && !localStorage.getItem('greek-reader:deck:v2')) localStorage.setItem('greek-reader:deck:v2', d); } catch (e) {} }, deck);
      await page.goto(base + 'read.html?book=isycho-proi');
      await page.waitForSelector('#book .word');
      await tick(page);
      await shot(page, '87_lib_phone'); await txt(page, 'lib_phone_book', '#book');
      await clickWord(page, 'καφέ');
      await shot(page, '88_lib_phone_word');
      await ctx.close();
    }
    // ---------- свой текст: обороты, слово не из словаря, полка «Мои тексты», предел длины ----------
    {
      const { ctx, page } = await newPage(browser);
      await page.goto(base + 'read.html?own');
      await tick(page);
      await shot(page, '89_lib_own_edit'); await txt(page, 'lib_own_edit', '#own');
      await page.fill('#own-name', 'Утро Марии');
      await page.fill('#own-text', OWN_TEXT);
      await page.click('#own-go');
      await page.waitForSelector('#book .word');
      await tick(page);
      await shot(page, '90_lib_own_read'); await txt(page, 'lib_own_notice', '#notice'); await txt(page, 'lib_own_level', '#level-card'); await txt(page, 'lib_own_book', '#book');
      await clickWord(page, 'φορά');
      await shot(page, '91_lib_phrase'); await txt(page, 'lib_phrase', '.popover');
      await page.click('.popover__actions .button');   // «Запомнить оборот»
      await tick(page);
      await clickWord(page, 'Ξυλοπαπουτσά');
      await txt(page, 'lib_unknown', '.popover');
      await page.goto(base + 'index.html');
      await tick(page);
      await shot(page, '92_lib_shelf_own'); await txt(page, 'lib_own_shelf', '#own-shelf');
      await page.goto(base + 'read.html?own');
      await tick(page);
      await page.fill('#own-text', 'α'.repeat(100001));
      await page.click('#own-go');
      await page.waitForSelector('#book .word');
      await tick(page);
      await txt(page, 'lib_own_limit', '#notice');
      await ctx.close();
    }
  } catch (e) {
    errors.push('библиотека: ' + (e && e.stack || e));
  } finally {
    srv.close();
  }
}

module.exports = { runLibrary };
