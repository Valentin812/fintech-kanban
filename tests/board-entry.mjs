import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const html = await readFile('index.html');
const site = 'https://kanban.test/';
const api = 'https://vdlfdnhfiiltdyrucdtn.supabase.co';
const session = { access_token: crypto.randomUUID(), refresh_token: crypto.randomUUID(),
  user: { id: crypto.randomUUID(), email: 'owner@example.test', user_metadata: {} } };
const task = (id, owner) => ({ id, title: 'Задача ' + id, owner, status: 'Очередь', end: '' });
const initial = {
  data: [{ name: 'Проект', tasks: [task(1, 'Тестов Т.')] }, { name: 'Второй', tasks: [] }, { name: 'Третий', tasks: [] }],
  standaloneTasks: Array.from({ length: 37 }, (_, i) => task(100 + i, session.user.email)),
  projectMeta: { Проект: { milestones: [], docs: [], links: [], mapId: 'local:id' } },
  pins: ['\u0001100'], projectOrder: ['Второй', 'Проект'], members: [{ name: 'Участник' }],
  quickNotes: [{ id: 'n', text: 'Заметка' }],
  backups: Array.from({ length: 3 }, (_, i) => ({ name: 'Копия ' + i, tasks: [task(500 + i, '')], meta: { description: 'я'.repeat(1200) } })),
  archived: [{ name: 'Архив', tasks: [task(600, '')] }],
};
for (const item of initial.standaloneTasks) item.description = 'тест '.repeat(60);
initial.standaloneTasks[1].description = 'Сверить <b>план</b> с коллегами';
Object.assign(initial.standaloneTasks[6], { status: 'Готово', archived: true, completedAt: '2026-12-15T12:00:00Z' });
initial.standaloneTasks[7].crm = { id: '90', productId: '3', personal: false };
initial.standaloneTasks[17].crm = { id: '92', productId: '3', personal: true, drafts: { title: 'Черновик' } };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });
try {
  const page = await browser.newPage({ offline: true });
  page.setDefaultTimeout(7500);
  const errors = [], writes = [];
  page.on('pageerror', e => errors.push(e.name));
  let releaseProfiles, releaseVersion, releaseAccount, releaseRest, releaseFull;
  const profiles = new Promise(resolve => { releaseProfiles = resolve; });
  const version = new Promise(resolve => { releaseVersion = resolve; });
  const account = new Promise(resolve => { releaseAccount = resolve; });
  const rest = new Promise(resolve => { releaseRest = resolve; });
  const delayedFull = new Promise(resolve => { releaseFull = resolve; });
  let slowAuthReads = 0;
  let mode = 'partial', fullReads = 0, versionReads = 0, pages = 0, telegramReads = 0, largePackets = 0, packetReads = 0;
  let stamp = '2026-12-16T08:13:00.123456+00:00', board = structuredClone(initial);
  await page.addInitScript(s => {
    if (!localStorage.getItem('fintech-kanban-session')) localStorage.setItem('fintech-kanban-session', JSON.stringify(s));
    localStorage.setItem('fintech-kanban-jarvis-popup-snooze', String(Date.now() + 600000));
  }, session);
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), q = url.searchParams;
    if (url.href === site) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    if (url.origin !== api) return route.abort();
    const ok = json => route.fulfill({ json });
    if (url.pathname === '/auth/v1/user') {
      if (mode === 'slow-auth') {
        if (++slowAuthReads === 1) return route.fulfill({ status: 503, json: {} });
        await new Promise(resolve => setTimeout(resolve, 11000));
      }
      if (mode === 'hold') await account;
      if (mode === 'wrong-account') return ok({ ...session.user, id: crypto.randomUUID() });
      return ok(session.user);
    }
    if (url.pathname === '/functions/v1/board-read') { packetReads++; return route.fulfill({ status: 404 }); }
    if (url.pathname === '/rest/v1/telegram_inbox') { telegramReads++; return ok([]); }
    if (url.pathname === '/rest/v1/kanban_profiles') {
      await profiles;
      return ok([{ user_id: session.user.id, email: session.user.email, display_name: 'Тестов Т.' }]);
    }
    if (url.pathname !== '/rest/v1/kanban_state') return ok([]);
    if (req.method() !== 'GET') { writes.push(req.method()); return ok([]); }
    if (q.get('user_id') !== 'eq.' + session.user.id) errors.push('Wrong user filter');
    const fields = q.get('select').split(','), row = { user_id: session.user.id, updated_at: stamp };
    if (fields.includes('state')) {
      fullReads++;
      if (mode === 'slow-first') {
        await delayedFull;
        return ok([{ ...row, state: board }]);
      }
      if (mode === 'broken') return route.fulfill({ contentType: 'application/json', body: '[{"state":' });
      if (mode !== 'online' && mode !== 'no-version') return route.abort('connectionreset');
      return ok([{ ...row, state: board }]);
    }
    // Поддерживаем выборку JSON-полей PostgREST, включая проверку конца массивов на сервере.
    const value = path => path.split('->').slice(1).reduce((obj, key) => obj?.[key], board);
    for (const [path, filter] of q) {
      if (!path.startsWith('state->')) continue;
      if (filter === 'is.null' ? value(path) !== undefined : filter !== 'eq.' + JSON.stringify(value(path))) return ok([]);
    }
    const selections = fields.filter(f => f.includes(':state->'));
    if (selections.length) {
      pages++;
      if (mode === 'slow-first') row.updated_at = '2026-12-16T08:12:00Z';
      for (const f of selections) {
        const [alias, path] = f.split(':');
        if (mode === 'meta-block' && path === 'state->projectMeta') return route.abort('connectionreset');
        if (mode === 'partial' && path === 'state->standaloneTasks->16') await rest;
        row[alias] = value(path) ?? null;
        if (mode === 'mixed' && path === 'state->standaloneTasks->16') row.updated_at = '2026-12-16T09:00:00Z';
        if (mode === 'short' && path === 'state->standaloneTasks->16') row[alias] = null;
        if (mode === 'short-backup' && path === 'state->backups->1') row[alias] = null;
        if (mode === 'short-archive' && path === 'state->archived->0') row[alias] = null;
      }
      if (mode === 'partial' && Buffer.byteLength(JSON.stringify([row])) > 4096) {
        largePackets++;
        return route.abort('connectionreset');
      }
    } else if (![...q.keys()].some(k => k.startsWith('state->'))) {
      versionReads++;
      if (mode === 'hold') await version;
      if (mode === 'no-version') return ok([]);
    }
    return ok([row]);
  });
  const app = page.locator('.app'), retry = page.locator('#authRetry');
  const preview = page.locator('#entryTasks');
  const state = () => page.evaluate(() => currentCloudState());
  const cache = () => page.evaluate(() => localStorage.getItem('fintech-kanban-v6'));
  await page.goto(site);
  let inbox;
  try {
    try {
      await preview.locator('summary', { hasText: 'Задача 101' }).click();
      assert.equal(await preview.locator('details[open] p').innerText(), initial.standaloneTasks[1].description);
      assert.doesNotMatch(await preview.textContent(), /Задача 106|Задача 107/);
      assert.ok(await app.isHidden() && !await page.evaluate(() => cloudStateReady));
      assert.equal(await cache(), null, 'A partial list is not a board snapshot');
      assert.deepEqual(writes, []);
    } finally { releaseRest(); }
    await app.waitFor();
    await page.locator('#myDayReminders').waitFor();
    await page.locator('#myTasksNav').click();
    assert.ok(fullReads === 2 && pages > 3, 'A broken full response falls back to multiple small reads');
    assert.ok(largePackets > 0, 'An oversized batch is retried in smaller pieces');
    const loaded = await state();
    const expected = { ...initial, data: [initial.data[1], initial.data[0], initial.data[2]] };
    for (const key of Object.keys(expected).filter(k => k !== 'projectMeta')) assert.deepEqual(loaded[key], expected[key], key);
    assert.equal(loaded.projectMeta.Проект.mapId, 'local:id');
    assert.equal(await page.locator('#taskStream [data-my-open="1"]').count(), 0, 'Directory is still loading');
    await page.evaluate(() => importTelegramInbox());
    assert.equal(telegramReads, 0, 'Do not claim incoming tasks before the owner can be resolved');
    inbox = page.waitForRequest(r => new URL(r.url()).pathname === '/rest/v1/telegram_inbox');
  } finally { releaseProfiles(); }
  await page.locator('#taskStream [data-my-open="1"]').waitFor();
  await inbox;
  const saved = await cache();
  assert.ok(saved && !saved.includes(session.access_token));
  assert.equal(await preview.textContent(), '');
  await page.evaluate(id => localStorage.setItem('fintech-kanban-hidden-tasks:' + id, JSON.stringify(['\u0001105'])), session.user.id);
  mode = 'hold';
  const check = page.waitForRequest(r => new URL(r.url()).searchParams.get('select') === 'user_id,updated_at');
  await page.reload();
  try {
    try {
      await check; // the version request must start before /auth/v1/user completes
      assert.equal(await preview.textContent(), '', 'Do not expose a snapshot before account verification');
      assert.ok(await app.isHidden());
    } finally { releaseAccount(); }
    await preview.locator('.entry-list').waitFor();
    assert.match(await preview.textContent(), /Только чтение/);
    assert.match(await preview.textContent(), /Задача 117/);
    assert.doesNotMatch(await preview.textContent(), /Задача 105|Задача 106|Задача 107/);
    assert.equal(await preview.locator('button,input,textarea,[contenteditable]').count(), 0);
    await page.evaluate(() => { save(); return cloudWriteNow(); });
    assert.deepEqual(writes, []);
    assert.equal(await cache(), saved);
    assert.ok(await app.isHidden(), 'Keep cached tasks locked until the version is verified');
  } finally { releaseVersion(); }
  await app.waitFor();
  assert.equal(versionReads, 1);
  assert.equal(fullReads, 2, 'An unchanged board needs no second full transfer');
  assert.deepEqual((await state()).standaloneTasks, initial.standaloneTasks);
  mode = 'slow-auth';
  await page.reload();
  await page.locator('#authStatus', { hasText: 'Повторяем проверку входа' }).waitFor();
  assert.ok(await app.isHidden());
  await app.waitFor({ timeout: 18000 });
  assert.equal(slowAuthReads, 2);

  stamp = '2026-12-16T08:13:00.123457+00:00';
  board.standaloneTasks[0].title = 'Изменено в облаке';
  for (const failure of ['mixed','short','short-backup','short-archive','broken']) {
    mode = failure;
    await page.reload();
    await retry.waitFor();
    assert.ok(await app.isHidden(), failure + ': never unlock a stale or partial board');
    assert.equal(await preview.textContent(), '', 'Discard preview on rejected data');
    assert.match(await page.locator('#authStatus').textContent(), /неполные данные доски/i);
    assert.equal(await cache(), saved);
    assert.deepEqual(writes, []);
  }
  // Полный ответ по-прежнему обрывается на HTTP 200: при ручном повторе читаем по частям.
  const beforeRetry = pages, checksBeforeRetry = versionReads;
  await retry.click();
  await page.locator('#myTasksNav').click();
  await page.locator('#taskStream .mytask-title', { hasText: 'Изменено в облаке' }).waitFor();
  assert.ok(pages > beforeRetry);
  assert.equal(versionReads, checksBeforeRetry, 'Retry bypasses the rejected cached version');
  // После отказа на данных проектов повтор не должен снова скачивать всю доску.
  stamp = '2026-12-16T08:18:00Z';
  mode = 'meta-block';
  await page.reload();
  await retry.waitFor();
  assert.match(await page.locator('#authStatus').textContent(), /Раздел: данные проектов/);
  const blockedReads = fullReads, blockedPackets = packetReads;
  mode = 'online';
  await retry.click();
  await app.waitFor();
  assert.equal(fullReads, blockedReads, 'Do not repeat the large request after a failed section');
  assert.equal(packetReads, blockedPackets + 1, 'Try the compressed transfer first');
  assert.equal((await state()).projectMeta.Проект.mapId, 'local:id');
  assert.deepEqual(writes, []);
  const reads = fullReads;
  mode = 'no-version';
  await page.reload();
  await app.waitFor();
  assert.equal(fullReads, reads + 1, 'An empty version response requires a full read');
  mode = 'slow-first';
  session.user.id = crypto.randomUUID();
  board = { ...initial, data: [{ name: 'Другой аккаунт', tasks: [task(800, session.user.email)] }], standaloneTasks: [] };
  await page.evaluate(s => localStorage.setItem('fintech-kanban-session', JSON.stringify(s)), session);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.reload();
  try {
    await preview.locator('.entry-list', { hasText: 'Задача 800' }).waitFor();
    assert.doesNotMatch(await preview.textContent(), /Изменено в облаке|Задача 117/);
    assert.ok(await preview.evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.ok(await app.isHidden() && !await page.evaluate(() => cloudStateReady));
    assert.deepEqual(writes, []);
    board.data[0].tasks[0].title = 'Новая версия из облака';
  } finally { releaseFull(); }
  await page.locator('#taskStream .mytask-title', { hasText: 'Новая версия из облака' }).waitFor();
  assert.equal(await preview.textContent(), '', 'The first-page preview must be replaced, not merged');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator('#projects [data-project="Другой аккаунт"]').waitFor();
  assert.deepEqual((await state()).standaloneTasks, []);
  assert.equal(fullReads, reads + 2, 'Identical timestamps in two accounts cannot share a board');
  mode = 'online';

  // Заголовки уже получены, а тело ответа зависло. Chrome возвращает TypeError при чтении потока.
  await page.addInitScript(() => {
    const fetch = window.fetch;
    window.stalledReads = 0;
    window.fetch = (input, options) => {
      const url = new URL(input, location.href);
      if (url.pathname !== '/rest/v1/kanban_state' || !url.searchParams.get('select')?.split(',').includes('state')) {
        return fetch(input, options);
      }
      window.stalledReads++;
      return Promise.resolve(new Response(new ReadableStream({ start(stream) {
        const slow = sessionStorage.getItem('slow-test');
        if (slow) {
          const bytes = new TextEncoder().encode(slow);
          const cut = bytes.findIndex(b => b > 127) + 1; // граница внутри кириллического символа
          stream.enqueue(bytes.slice(0, cut));
          setTimeout(() => stream.enqueue(bytes.slice(cut, cut + 10)), 5200);
          setTimeout(() => { stream.enqueue(bytes.slice(cut + 10)); stream.close(); }, 11000);
          options.signal.addEventListener('abort', () => stream.error(options.signal.reason), { once: true });
          return;
        }
        stream.enqueue(new TextEncoder().encode('[{"state":'));
        options.signal.addEventListener('abort', () => stream.error(options.signal.reason), { once: true });
      } })));
    };
  });
  stamp = '2026-12-16T08:30:00Z';
  board.standaloneTasks = [task(888, session.user.email)];
  await page.reload();
  await page.locator('.myday-inbox [data-my-open="888"]').waitFor({ timeout: 18000 });
  assert.equal(await page.evaluate(() => window.stalledReads), 1, 'On timeout go directly to smaller requests');

  // Полный ответ идёт дольше 10 с, но данные продолжают поступать.
  stamp = '2026-12-16T08:40:00Z';
  board.standaloneTasks = [task(889, session.user.email)];
  const beforeSlow = pages;
  await page.evaluate(row => sessionStorage.setItem('slow-test', JSON.stringify([row])),
    { state: board, updated_at: stamp, user_id: session.user.id });
  await page.reload();
  await page.locator('#authStatus').filter({ hasText: /Получено \d+ КБ/ }).waitFor({ timeout: 9500 });
  assert.match(await preview.textContent(), /Задача 888/, 'Keep a labelled read-only copy while the new version is incomplete');
  assert.ok(await app.isHidden(), 'Keep the board locked while the stream is incomplete');
  await page.locator('.myday-inbox [data-my-open="889"]').waitFor({ timeout: 12000 });
  assert.equal(await preview.textContent(), '');
  assert.deepEqual((await state()).data, board.data);
  assert.equal(pages, beforeSlow, 'A slow but progressing response must not be discarded');
  assert.equal(await page.evaluate(() => window.stalledReads), 1);
  mode = 'wrong-account';
  await page.reload();
  await page.locator('#authPassword').waitFor();
  assert.ok(await app.isHidden());
  assert.equal(await preview.textContent(), '', 'Even an exact board version must not bypass account verification');
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
  console.log('Board entry OK: partial reads, version check, account isolation, background directory');
} finally {
  await browser.close();
}
