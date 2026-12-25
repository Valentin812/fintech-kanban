// node --experimental-transform-types tests/crm-reminder.mjs
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Запускаем обработчик crm-sync, подменяя только окружение, Supabase и сеть.
const env = { CRM_BASE_URL: 'https://crm.example.test', CRM_ALLOWED_EMAIL: 'owner@example.test', CRM_LOGIN: 'test', CRM_PASSWORD: 'test' };
let handler;
globalThis.Deno = { env: { get: key => env[key] }, serve: fn => { handler = fn; } };
const supabase = `export function createClient() {
  const user = { id: 'owner', email: 'owner@example.test' };
  return { auth: { getUser: () => ({ data: { user } }) } };
}`;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'https://esm.sh/@supabase/supabase-js@2') {
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(supabase) };
    }
    return next(specifier, context);
  },
});
const sent = [];
let seen = 2;
let metrics;
globalThis.fetch = async (url, init) => {
  const request = new Request(url, init);
  if (request.url === `${env.CRM_BASE_URL}/api/auth/login`) return Response.json({ token: 'test' });
  sent.push(request);
  if (request.url.endsWith('/api/metrics')) return Response.json(metrics);
  // CRM проверяет тип запроса до вызова reminderSeen, даже если у действия нет параметров.
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return Response.json({ error: 'Content-Type must be application/json' }, { status: 415 });
  }
  return Response.json({ seen });
};
await import('../supabase/functions/crm-sync/index.ts');
hooks.deregister();

const acknowledge = () => handler(new Request('https://kanban.example.test/functions/v1/crm-sync', {
  method: 'POST', headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
  body: JSON.stringify({ action: 'reminder-seen', productId: 7, id: '616' }),
}));
const response = await acknowledge();
assert.equal(response.status, 200, 'CRM accepts the reminder acknowledgement');
assert.deepEqual(await response.json(), { seen: 2 });
assert.equal(sent.length, 1);
assert.equal(sent[0].method, 'POST');
assert.equal(sent[0].url, `${env.CRM_BASE_URL}/api/tasks/616/reminder-seen`);
assert.equal(sent[0].headers.get('x-product-id'), '7');
assert.deepEqual(await sent[0].json(), {});

seen = 0;
assert.deepEqual(await (await acknowledge()).json(), { seen: 0 }, 'Already acknowledged in CRM');
seen = -1;
assert.equal((await acknowledge()).status, 502, 'Invalid confirmation must not clear the reminder');

const readMetrics = () => handler(new Request('https://kanban.example.test/functions/v1/crm-sync', {
  method: 'POST', headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
  body: JSON.stringify({ action: 'metrics' }),
}));
metrics = { items: [
  { kind: 'akk_er_adoption', plans: { target: 900 }, analytics: {
    series: [{ name: 'ЭР', values: { '2026-03': 4, '2026-04': null } }],
    accreditives: { values: { '2026-03': 0 } },
  } },
  { kind: 'tbank_daily', lastError: 'internal source message', analytics: {
    totals: { '2026-03-01': 99 }, parts: { deposits: { totals: { '2026-03-01': 3, '2026-02-31': 5 } } },
  } },
] };
assert.deepEqual(await (await readMetrics()).json(), { facts: {
  er: { values: { '2026-03': 4, '2026-04': null }, stale: false },
  akk: { values: { '2026-03': 0 }, stale: false },
  deposits: { values: { '2026-03-01': 3 }, stale: true },
} });
assert.equal(sent.at(-1).method, 'GET');
assert.equal(sent.at(-1).headers.has('x-product-id'), false);
metrics = {};
assert.equal((await readMetrics()).status, 502);
