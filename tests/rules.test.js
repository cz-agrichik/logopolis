'use strict';
// Публикация firestore.rules (tools/rules/deploy.js) — на подделке Google API: токен по ключу, проверка, набор, release.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { deploy, assertion, projectId } = require('../tools/rules/deploy.js');

const pair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const KEY = {
  client_email: 'rules@logos-cyprus.iam.gserviceaccount.com',
  private_key: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }),
  token_uri: 'https://oauth2.googleapis.com/token',
};
const API = 'https://firebaserules.googleapis.com/v1';

/** Подделка fetch: отвечает по «метод адрес», записывает запросы. */
function fakeApi(routes) {
  const calls = [];
  const fetch = async (url, opts) => {
    calls.push({ method: opts.method, url, body: opts.body, auth: opts.headers.Authorization });
    const route = routes[`${opts.method} ${url}`];
    const [status, body] = route ? route(opts) : [404, { error: { message: 'not found' } }];
    return { ok: status < 300, status, json: async () => body };
  };
  return { fetch, calls };
}
const okRoutes = extra => ({
  'POST https://oauth2.googleapis.com/token': () => [200, { access_token: 'tok' }],
  [`POST ${API}/projects/p:test`]: () => [200, {}],
  [`POST ${API}/projects/p/rulesets`]: () => [200, { name: 'projects/p/rulesets/r1' }],
  [`PATCH ${API}/projects/p/releases/cloud.firestore`]: () => [200, {}],
  ...extra,
});

test('правила: проект — из account-config.js', () => {
  assert.equal(projectId(), 'logos-cyprus');
});

test('правила: запрос токена подписан ключом сервисного аккаунта', () => {
  const jwt = assertion(KEY, 1000);
  const [h, c, s] = jwt.split('.');
  assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${h}.${c}`), pair.publicKey, Buffer.from(s, 'base64url')));
  const claims = JSON.parse(Buffer.from(c, 'base64url'));
  assert.deepStrictEqual(claims, { iss: KEY.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform',
    aud: KEY.token_uri, iat: 1000, exp: 1600 });
});

test('правила: проверка → набор → release cloud.firestore', async () => {
  const api = fakeApi(okRoutes());
  const name = await deploy({ key: KEY, source: 'rules_version = \'2\';', project: 'p', fetch: api.fetch, log: () => {} });
  assert.equal(name, 'projects/p/rulesets/r1');
  assert.deepStrictEqual(api.calls.map(c => `${c.method} ${c.url.replace(API, '')}`),
    ['POST https://oauth2.googleapis.com/token', 'POST /projects/p:test', 'POST /projects/p/rulesets', 'PATCH /projects/p/releases/cloud.firestore']);
  const files = [{ name: 'firestore.rules', content: 'rules_version = \'2\';' }];
  assert.deepStrictEqual(JSON.parse(api.calls[1].body), { source: { files } });
  assert.deepStrictEqual(JSON.parse(api.calls[2].body), { source: { files } });
  assert.deepStrictEqual(JSON.parse(api.calls[3].body),
    { release: { name: 'projects/p/releases/cloud.firestore', rulesetName: 'projects/p/rulesets/r1' } });
  assert.ok(api.calls.slice(1).every(c => c.auth === 'Bearer tok'));
});

test('правила: ошибка в правилах — ничего не публикуем', async () => {
  const logs = [];
  const api = fakeApi(okRoutes({
    [`POST ${API}/projects/p:test`]: () => [200, { issues: [{ severity: 'ERROR', description: 'Unexpected }', sourcePosition: { line: 3, column: 5 } }] }],
  }));
  await assert.rejects(deploy({ key: KEY, source: 'x', project: 'p', fetch: api.fetch, log: m => logs.push(m) }), /ошибки/);
  assert.deepStrictEqual(logs, ['ERROR firestore.rules:3:5 Unexpected }']);
  assert.ok(!api.calls.some(c => /rulesets|releases/.test(c.url)));
});

test('правила: release ещё нет — создаём; чужая ошибка и плохой ключ — исключение', async () => {
  const fresh = fakeApi(okRoutes({
    [`PATCH ${API}/projects/p/releases/cloud.firestore`]: () => [404, {}],
    [`POST ${API}/projects/p/releases`]: () => [200, {}],
  }));
  await deploy({ key: KEY, source: 'x', project: 'p', fetch: fresh.fetch, log: () => {} });
  assert.deepStrictEqual(JSON.parse(fresh.calls.at(-1).body), { name: 'projects/p/releases/cloud.firestore', rulesetName: 'projects/p/rulesets/r1' });

  const denied = fakeApi(okRoutes({ [`PATCH ${API}/projects/p/releases/cloud.firestore`]: () => [403, { error: { message: 'denied' } }] }));
  await assert.rejects(deploy({ key: KEY, source: 'x', project: 'p', fetch: denied.fetch, log: () => {} }), /403 denied/);

  const badKey = fakeApi({ 'POST https://oauth2.googleapis.com/token': () => [400, { error: 'invalid_grant' }] });
  await assert.rejects(deploy({ key: KEY, source: 'x', project: 'p', fetch: badKey.fetch, log: () => {} }), /ключ не подошёл: 400 invalid_grant/);
});
