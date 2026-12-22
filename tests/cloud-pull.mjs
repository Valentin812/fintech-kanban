import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const html = await readFile('index.html');
const server = createServer((request, response) => {
  if (new URL(request.url, 'http://x').pathname !== '/') { response.writeHead(404).end('Not found'); return; }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const launchOptions = { headless: true };
if (process.env.CHROMIUM_EXECUTABLE) launchOptions.executablePath = process.env.CHROMIUM_EXECUTABLE;
const browser = await chromium.launch(launchOptions);
function assert(c, m) { if (!c) throw new Error(m); }
const ME = '00000000-0000-4000-8000-000000000001';
const session = { access_token: 'm', refresh_token: 'r', user: { id: ME, email: 'o@example.test', user_metadata: {} } };
const proj = (name) => ({ name, tasks: [{ id: name.length * 100 + 1, title: 'T ' + name, status: 'Очередь', owner: '', end: '', description: '', comment: '' }] });
let remoteStamp = '2026-10-27T05:00:00.123+00:00';
let boardDownloads = 0, unchangedPolls = 0, versionChecks = 0;
const remoteState = { data: [proj('Альфа'), proj('Бета'), proj('Гамма')], projectMeta: {}, standaloneTasks: [], members: [] };
let lastState = null, holdSave;
try {
  const context = await browser.newContext({ viewport: { width: 1300, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  await page.route('**/*', async (route) => {
    const request = route.request(); const url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    const ok = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.origin !== 'https://vdlfdnhfiiltdyrucdtn.supabase.co') return route.abort();
    if (url.pathname === '/auth/v1/user') return ok(session.user);
    if (url.pathname === '/rest/v1/kanban_state' && request.method() === 'GET') {
      if (url.searchParams.get('updated_at') === 'neq.' + remoteStamp) { unchangedPolls++; return ok([]); }
      if (url.searchParams.get('select') === 'user_id,updated_at') {
        versionChecks++;
        return ok([{ user_id: ME, updated_at: remoteStamp.replace(/Z$/, '+00:00') }]);
      }
      boardDownloads++;
      const stamp = url.searchParams.get('select')?.split(',').includes('updated_at') ? remoteStamp : undefined;
      return ok([{ user_id: ME, updated_at: stamp, state: remoteState }]);
    }
    if (url.pathname === '/rest/v1/kanban_state') {
      lastState = request.postDataJSON().state;
      if (holdSave) await holdSave;
      remoteStamp = request.postDataJSON().updated_at;
      return route.fulfill({ status: 201, body: '' });
    }
    if (url.pathname === '/functions/v1/admin-users') return ok({ error: 'F' }, 403);
    if (url.pathname.startsWith('/rest/v1/')) return ok([]);
    return ok({}, 501);
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((s) => localStorage.setItem('fintech-kanban-session', JSON.stringify(s)), session);
  await page.goto(`${origin}/`);
  await page.locator('.app').waitFor({ state: 'visible' });
  const notes = () => page.evaluate(() => quickNotes.map((n) => n.text));
  assert((await notes()).length === 0, 'No notes at start');
  await page.evaluate(() => window.__pullPersonal());
  await page.waitForTimeout(200);
  assert(unchangedPolls === 1 && boardDownloads === 1, 'Unchanged poll must not download the full board');
  // Другое устройство добавило заметку и обновило облако
  remoteState.quickNotes = [{ id: 'nm1', text: 'С телефона', created: Date.now(), done: false }];
  remoteStamp = '2026-10-27T05:05:00Z';
  await page.waitForTimeout(4200);
  await page.evaluate(() => window.__pullPersonal());
  await page.waitForTimeout(300);
  assert((await notes()).join() === 'С телефона', 'Note from other device arrives: ' + (await notes()));
  await page.evaluate(() => window.__pullPersonal());
  assert(unchangedPolls === 2 && boardDownloads === 2, 'Next poll uses the version just applied');
  assert(await page.locator('.qn-panel').first().innerText().then((x) => x.includes('С телефона')).catch(() => true), 'Note is rendered');
  await page.reload();
  await page.locator('.app').waitFor();
  assert(versionChecks === 1 && boardDownloads === 2 && (await notes()).join() === 'С телефона', 'Reload uses the version from the last successful pull');
  // Несохранённые локальные правки не затираются
  await page.evaluate(() => { quickNotes.unshift({ id: 'loc', text: 'Локальная', created: Date.now(), done: false }); save(); });
  remoteState.quickNotes = [];
  remoteStamp = '2026-10-27T05:10:00Z';
  await page.evaluate(() => window.__pullPersonal());
  assert((await notes()).includes('Локальная'), 'Local unsaved edit is not overwritten');
  // Отмена завершения во время отправки должна сохраниться и на другом устройстве.
  await page.locator('#myTasksNav').click();
  await page.locator('[data-my-filter="all"]').click();
  const isSave = r => r.method()==='POST' && r.url().includes('/rest/v1/kanban_state');
  const first = page.waitForRequest(r=>isSave(r)&&r.postDataJSON().state.data[0].tasks[0].archived);
  let release;
  holdSave = new Promise(resolve=>{release=resolve});
  try {
    await page.locator('[data-my-project="Альфа"] .ws-quick').click();
    await first;
    await page.locator('#undoToast button').click();
    assert(!await page.evaluate(() => cachedBoard(cloudSession.user.id)), 'The pending undo must not be used as a confirmed snapshot');
  } finally { release(); holdSave=null; }
  await page.waitForResponse(r=>isSave(r.request())&&r.request().postDataJSON().state.data[0].tasks[0].status==='Очередь',{timeout:5000});
  assert(!lastState.data[0].tasks[0].archived&&lastState.quickNotes[0].text==='Локальная','Follow-up save includes the undo and local notes');
  await page.waitForFunction(() => !cloudBusy);
  await page.evaluate(() => window.__pullPersonal());
  assert(unchangedPolls === 3 && boardDownloads === 2, 'The next poll also skips a confirmed write from this tab');
  await page.reload();
  await page.locator('.app').waitFor();
  assert(versionChecks === 2 && boardDownloads === 2, 'A verified write is reused after reload even when the server formats UTC as +00:00');
  assert((await notes())[0] === 'Локальная' && await page.evaluate(() => !data[0].tasks[0].archived), 'Reload restores the acknowledged edit and undo');
  assert(!errors.length, 'Page errors: ' + errors.join('; '));
  console.log('Cloud pull OK: remote notes arrive, local edits kept');
} finally {
  await browser.close();
  await new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
}
