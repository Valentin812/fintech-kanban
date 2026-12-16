// Настоящие обработчик и браузер; вместо Supabase — синтетическая доска и проверка прав чтения.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire, registerHooks } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const origin = 'https://valentin812.github.io', site = origin + '/fintech-kanban/';
const api = 'https://vdlfdnhfiiltdyrucdtn.supabase.co', path = '/functions/v1/board-read';
const user = { id: crypto.randomUUID(), email: 'owner@example.test', user_metadata: {} };
const session = { user, access_token: crypto.randomUUID(), refresh_token: crypto.randomUUID() };
const stamp = '2026-12-16T08:13:00.123456+00:00';
const noise = () => randomBytes(24000).toString('base64');
const board = {
  data: [{ name: 'Проект', tasks: Array.from({ length: 600 }, (_, i) => ({
    id: i + 1, title: 'Задача ' + i, status: 'Очередь', owner: user.email,
    description: i ? 'Проверяем передачу описаний. '.repeat(11) : noise(),
  })) }],
  projectMeta: { __meetings__: { list: [{ id: 'm', title: 'Встреча', transcript: noise() }] } },
  standaloneTasks: [{ id: 700, title: 'Карточка', owner: user.email, status: 'Очередь',
    crm: { id: '77', productId: '4', drafts: { title: 'Моя правка' } } }],
  backups: [{ name: 'Копия', tasks: [] }], archived: [{ name: 'Архив', tasks: [] }],
  quickNotes: [{ id: 'n', text: 'Заметка' }], members: [], pins: [], projectOrder: [],
};
const row = { user_id: user.id, updated_at: stamp, state: board };
const errors = [], writes = [];
let handler, mode, dbReads = 0;
const env = { SUPABASE_URL: api, SUPABASE_ANON_KEY: 'public' };
globalThis.Deno = { env: { get: key => env[key] }, serve: fn => { handler = fn; } };
globalThis.readClient = (url, key, options) => {
  if (url !== api || key !== env.SUPABASE_ANON_KEY || options.auth.persistSession !== false) errors.push('Unsafe client');
  const signed = options.global.headers.Authorization === 'Bearer ' + session.access_token;
  return {
    auth: { getUser: () => signed ? { data: { user: mode === 'banned' ? { ...user, banned_until: '2099-01-01' } : user } }
      : { error: { status: 401 } } },
    from: table => ({ select: fields => ({ eq: (field, value) => ({ maybeSingle: () => {
      if (!signed || table !== 'kanban_state' || fields !== 'user_id,updated_at,state' ||
          field !== 'user_id' || value !== user.id) errors.push('Wrong access scope');
      dbReads++;
      if (mode === 'mismatch') return { data: { ...row, user_id: 'other' } };
      if (mode === 'missing') return { data: null };
      if (mode === 'error') return { error: { message: user.email } };
      return { data: row };
    } }) }) }),
  };
};
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'npm:@supabase/supabase-js@2.120.0') {
      return { shortCircuit: true, url: 'data:text/javascript,export const createClient=globalThis.readClient' };
    }
    return next(specifier, context);
  },
});
await import('../supabase/functions/board-read/index.ts');
hooks.deregister();
const invoke = (query, method = 'GET', authorization = 'Bearer ' + session.access_token, from = origin) =>
  handler(new Request(api + path + query, { method, headers: { origin: from, authorization } }));
assert.equal((await invoke('', 'OPTIONS', '')).status, 204);
assert.equal((await invoke('?part=0', 'POST')).status, 405);
assert.equal((await invoke('?part=0', 'GET', '')).status, 401);
assert.equal((await invoke('?part=0', 'GET', 'Bearer invalid')).status, 401);
assert.equal((await invoke('?part=0', 'GET', undefined, 'https://other.example.test')).status, 403);
for (const query of ['', '?part=-1', '?part=1.5', '?part=1024', '?part=0&part=1', '?part=0&user_id=other']) {
  assert.equal((await invoke(query)).status, 400);
}
mode = 'banned';
assert.equal((await invoke('?part=0')).status, 403);
assert.equal(dbReads, 0, 'Unauthorized or invalid requests must never read a board');
for (const [failure, status] of [['missing',409], ['mismatch',409], ['error',502], ['range',416]]) {
  mode = failure;
  const response = await invoke(failure === 'range' ? '?part=999' : '?part=0');
  assert.equal(response.status, status);
  assert.equal(await response.text(), '', 'Do not expose data or upstream error details');
}

const html = await readFile('index.html');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });
try {
  const page = await browser.newPage({ offline: true });
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => errors.push(e.name));
  const saved = JSON.stringify({ data: [{ name: 'Локальная', tasks: [] }], _confirmed: { user: user.id, stamp: '2026-12-15T10:00:00Z' } });
  await page.addInitScript(({ session, saved }) => {
    localStorage.setItem('fintech-kanban-session', JSON.stringify(session));
    if (!localStorage.getItem('fintech-kanban-v6')) localStorage.setItem('fintech-kanban-v6', saved);
    localStorage.setItem('fintech-kanban-jarvis-popup-snooze', String(Date.now() + 300000));
  }, { session, saved });
  const parts = [];
  const direct = site + '?load=parts';
  let maxBytes = 0, hold, release, stateReads = 0;
  const intercept = async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.href === site || url.href === direct) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    if (url.origin !== api) return route.abort();
    const ok = json => route.fulfill({ json });
    if (url.pathname === '/auth/v1/user') return ok(user);
    if (!['/rest/v1/kanban_state',path].includes(url.pathname)) return ok([]);
    if (req.method() !== 'GET') { writes.push(req.method()); return route.abort(); }
    if (url.pathname !== path) {
      stateReads++;
      const fields = url.searchParams.get('select');
      if (fields === 'user_id,updated_at') return ok([{ user_id: user.id, updated_at: stamp }]);
      if (!fields?.split(',').includes('state')) errors.push('Unexpected fallback after a rejected packet');
      return route.abort('connectionreset');
    }
    const i = Number(url.searchParams.get('part'));
    parts.push(i);
    if (mode === 'unavailable') return route.fulfill({ status: 404 });
    if (mode === 'cold' && i === 0) await new Promise(resolve => setTimeout(resolve, 2700));
    if (mode === 'retry' && i === 1) {
      if (parts.filter(n => n === 1).length === 1) return route.abort('connectionreset');
      await hold;
    }
    const response = await invoke(url.search, req.method(), req.headers().authorization, req.headers().origin);
    if (!response.ok) return route.fulfill({ status: response.status });
    if (!response.headers.get('cache-control')?.includes('no-store')) errors.push('Cacheable packet');
    const text = await response.text(), packet = JSON.parse(text);
    maxBytes = Math.max(maxBytes, Buffer.byteLength(text));
    if (i === 1) {
      if (mode === 'owner') packet.user_id = 'someone-else';
      if (mode === 'version') packet.updated_at = '2026-12-16T08:13:00.123457+00:00';
      if (mode === 'number') packet.part = 0;
      if (mode === 'short') packet.chunk = packet.chunk.slice(4);
      if (mode === 'checksum') packet.chunk = (packet.chunk[0] === 'A' ? 'B' : 'A') + packet.chunk.slice(1);
    }
    return ok(packet);
  };
  await page.route('**/*', intercept);
  const app = page.locator('.app'), retry = page.locator('#authRetry');
  const cache = () => page.evaluate(() => localStorage.getItem('fintech-kanban-v6'));
  for (const failure of ['banned', 'owner', 'version', 'number', 'short', 'checksum']) {
    mode = failure;
    await page.goto(site);
    await retry.waitFor();
    assert.ok(await app.isHidden(), 'Rejected packet: ' + mode);
    assert.match(await page.locator('#authStatus').textContent(), mode === 'banned' ? /403/ : /неполные данные доски/i);
    assert.equal(await cache(), saved);
    assert.deepEqual(writes, []);
  }
  mode = 'retry';
  parts.length = 0;
  hold = new Promise(resolve => { release = resolve; });
  try {
    await retry.click();
    await page.locator('#authStatus').filter({ hasText: /Получено частей: [2-9] из/ }).waitFor();
    assert.ok(await app.isHidden(), 'Never unlock without the missing packet');
    assert.equal(await cache(), saved);
  } finally { release(); }
  await app.waitFor();
  const loaded = await page.evaluate(() => currentCloudState());
  for (const key of ['data','standaloneTasks','quickNotes','archived','backups']) assert.deepEqual(loaded[key], board[key], key);
  assert.deepEqual(loaded.projectMeta.__meetings__.list, board.projectMeta.__meetings__.list);
  assert.equal(JSON.parse(await cache())._confirmed.stamp, stamp);
  assert.ok(maxBytes > 0 && maxBytes < 12 * 1024);
  assert.ok(parts.includes(2) && parts.filter(n => n === 1).length === 2);
  assert.equal(parts.length, new Set(parts).size + 1, 'Only the lost part is retried');
  const partCount = new Set(parts).size;
  // Перезагрузка до подтверждения записи: не выдаём черновик за облачную копию и не затираем его.
  const pending = await page.evaluate(() => {
    quickNotes.unshift({ id: 'pending', text: 'Не отправлено' });
    save();
    clearTimeout(cloudSaveTimer);
    return localStorage.getItem('fintech-kanban-v6');
  });
  assert.ok(pending.includes('Не отправлено') && !JSON.parse(pending)._confirmed);
  mode = 'reload';
  await page.reload();
  await app.waitFor();
  assert.ok(await cache() === pending, 'Reading the server snapshot must preserve the unsent draft');
  assert.deepEqual(await page.evaluate(() => quickNotes), board.quickNotes);
  const before = parts.length;
  await page.reload();
  await app.waitFor();
  assert.equal(parts.length, before, 'An existing local draft must not force another large download');
  assert.equal(await cache(), pending);
  assert.deepEqual(await page.evaluate(() => quickNotes), board.quickNotes, 'Reuse only the confirmed snapshot');
  await page.close();
  // Чистый профиль компьютера: первая часть приходит позже двух секунд.
  const desktop = await browser.newPage({ offline: true });
  desktop.on('pageerror', e => errors.push(e.name));
  await desktop.addInitScript(s => localStorage.setItem('fintech-kanban-session', JSON.stringify(s)), session);
  await desktop.route('**/*', intercept);
  const beforeDirect = stateReads;
  mode = 'unavailable';
  await desktop.goto(direct);
  await desktop.locator('#authRetry').waitFor({ timeout: 8000 });
  assert.ok(await desktop.locator('.app').isHidden());
  assert.equal(stateReads, beforeDirect, 'The direct link must not fall back to the blocked project metadata');
  await desktop.evaluate(() => { window.DecompressionStream = undefined; });
  await desktop.locator('#authRetry').click();
  await desktop.locator('#authStatus').filter({ hasText: 'обнови браузер' }).waitFor({ timeout: 5000 });
  assert.equal(stateReads, beforeDirect);
  mode = 'cold';
  parts.length = 0;
  await desktop.reload();
  await desktop.locator('.app').waitFor({ timeout: 15000 });
  assert.equal(stateReads, beforeDirect, 'No full, field or preview request on first direct entry');
  assert.equal(parts[0], 0);
  assert.equal(parts.length, partCount, 'A slow first part must not be discarded');
  const recovered = await desktop.evaluate(() => currentCloudState());
  assert.deepEqual(recovered.data, board.data);
  assert.deepEqual(recovered.projectMeta.__meetings__.list, board.projectMeta.__meetings__.list);
  await desktop.reload();
  await desktop.locator('.app').waitFor({ timeout: 8000 });
  assert.equal(stateReads, beforeDirect + 1, 'An exact version check still works on the direct link');
  assert.equal(parts.length, partCount);
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
  console.log('Board read OK:', Buffer.byteLength(JSON.stringify(row)), 'bytes,', partCount, 'parts, max', maxBytes);
} finally {
  await browser.close();
}
