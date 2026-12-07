'use strict';
// Цели Яндекс Метрики для игры и библиотеки — список из platform/metrika.js (Metrika.GOALS).
//   node tools/metrika/goals.js                      — показать список: идентификатор и название (чтобы завести руками)
//   node tools/metrika/goals.js --create --token=…   — завести в счётчике недостающие цели через API Метрики
//                                                      (токен — OAuth с правом metrika:write; можно и в переменной METRIKA_TOKEN)
// Цель — «JavaScript-событие» с условием «совпадает» = идентификатор. Уже заведённые (с тем же идентификатором) не трогаем.
// Токен никуда не сохраняется и в репозиторий не попадает.
const M = require('../../platform/metrika.js');

const args = process.argv.slice(2);
const token = (args.find(a => a.startsWith('--token=')) || '').slice(8) || process.env.METRIKA_TOKEN || '';
const API = `https://api-metrika.yandex.net/management/v1/counter/${M.ID}/goals`;

async function main() {
  const list = Object.entries(M.GOALS);
  if (!args.includes('--create')) {
    const n = list.length, word = n % 10 === 1 && n % 100 !== 11 ? 'цель' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'цели' : 'целей';
    console.log(`Счётчик ${M.ID}: ${n} ${word} типа «JavaScript-событие» (условие «совпадает»):\n`);
    for (const [id, name] of list) console.log(`  ${id.padEnd(16)} ${name}`);
    console.log('\nЗавести все разом: node tools/metrika/goals.js --create --token=<OAuth-токен с правом metrika:write>');
    return;
  }
  if (!token) throw new Error('Нужен токен: --token=… или переменная METRIKA_TOKEN (OAuth, право metrika:write).');
  const headers = { Authorization: `OAuth ${token}`, 'Content-Type': 'application/json' };
  const got = await fetch(API, { headers });
  if (!got.ok) throw new Error(`Метрика не отдала список целей: ${got.status} ${await got.text()}`);
  const have = new Set();
  for (const g of (await got.json()).goals || []) for (const c of g.conditions || []) if (g.type === 'action') have.add(c.url);
  let made = 0;
  for (const [id, name] of list) {
    if (have.has(id)) { console.log(`  есть      ${id}`); continue; }
    const r = await fetch(API, { method: 'POST', headers, body: JSON.stringify({ goal: { name, type: 'action', conditions: [{ type: 'exact', url: id }] } }) });
    if (!r.ok) throw new Error(`Не завелась цель ${id}: ${r.status} ${await r.text()}`);
    console.log(`  заведена  ${id} — ${name}`);
    made++;
  }
  console.log(`\nГотово: заведено ${made}, уже было ${list.length - made}. Данные по целям появятся в Метрике через несколько минут.`);
}

main().catch(e => { console.error('Ошибка: ' + e.message); process.exit(1); });
