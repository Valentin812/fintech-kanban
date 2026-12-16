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
const user = { id: ME, email: 'owner@example.test', user_metadata: {} };
const session = { access_token: 'old-token', refresh_token: 'refresh-1', user };
let refreshCalls = 0;
const staleCalls = [];
let mode = 'start', unavailable = 0, release;
const delayedRefresh = new Promise(resolve => { release = resolve; });
const logoutScopes = [];

try {
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  context.on('weberror', e => errors.push(e.error().name));
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.origin !== 'https://vdlfdnhfiiltdyrucdtn.supabase.co') return route.abort();
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
      refreshCalls++;
      if (mode === 'revoked') return json({ error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }, 400);
      if (mode === 'temporary') return json({ message: 'Unavailable' }, 503);
      if (mode === 'late') await delayedRefresh;
      if (mode === 'tabs') {
        if (request.postDataJSON().refresh_token !== 'refresh-2') errors.push('Unexpected refresh');
        return json({ access_token: 'third-token', refresh_token: 'refresh-3', expires_in: 3600, user });
      }
      return json({ access_token: 'fresh-token', refresh_token: 'refresh-2', token_type: 'bearer', expires_in: 3600, user });
    }
    const auth = request.headers()['authorization'] || '';
    if (auth === 'Bearer old-token') { staleCalls.push(url.pathname); return json({ message: 'JWT expired', code: 'PGRST303' }, 401); }
    if (mode === 'temporary' && url.pathname === '/auth/v1/user') return json({ message: 'JWT expired' }, 401);
    if (mode === 'tabs' && auth === 'Bearer fresh-token') return json({ error_code: 'bad_jwt', msg: 'Token is expired' }, 403);
    if (url.pathname === '/auth/v1/logout') { logoutScopes.push(url.searchParams.get('scope')); return json({}); }
    if (mode === 'late' && url.pathname === '/auth/v1/user') return json({ message: 'JWT expired' }, 401);
    if (url.pathname === '/auth/v1/user' && mode === 'unavailable') {
      unavailable++;
      return json({ message: 'Temporary outage' }, 503);
    }
    if (url.pathname === '/auth/v1/user') return json(user);
    if (url.pathname === '/rest/v1/kanban_state' && request.method() === 'GET') return json([{ user_id: ME, state: { data: [{ name: 'Облачный', tasks: [] }], projectMeta: {}, standaloneTasks: [] } }]);
    if (url.pathname === '/rest/v1/meetings' && request.method() === 'GET') return json([{ id: '11111111-1111-4111-8111-111111111111', title: 'Созвон после обновления токена', held_at: '2026-10-27T09:30:00Z', summary: [], decisions: [], tasks: [], open_questions: [] }]);
    if (url.pathname.startsWith('/rest/v1/')) return route.fulfill({ status: request.method() === 'POST' ? 201 : 200, contentType: 'application/json', body: request.method() === 'POST' ? '' : '[]' });
    return json({});
  });
  await page.addInitScript((s) => {
    if (!sessionStorage.seeded) {
      localStorage.setItem('fintech-kanban-session', JSON.stringify(s));
      sessionStorage.seeded = '1';
    }
  }, session);
  await page.goto(`${origin}/`);
  await page.locator('.app').waitFor({ state: 'visible' });
  await page.waitForFunction(() => data.some((p) => p.name === 'Облачный'), null, { timeout: 8000 });
  assert(staleCalls.length >= 1, 'The expired token must have been tried first');
  assert(refreshCalls === 1, 'Session must be refreshed exactly once, got ' + refreshCalls);
  assert(await page.evaluate(() => JSON.parse(localStorage.getItem('fintech-kanban-session')).access_token) === 'fresh-token', 'Fresh token must be stored');
  // Later calls use the fresh token: meetings from the Hub load without errors.
  await page.locator('#meetingsNav').click();
  const meeting = page.locator('#meetingsView .mt-card.hub', { hasText: 'Созвон после обновления токена' });
  await meeting.waitFor({ timeout: 5000 });
  mode = 'temporary';
  const status = await page.evaluate(() => cloudRequest('/auth/v1/user').catch(err => err.status));
  assert(status === 503 && refreshCalls === 2, 'Temporary refresh outage must not replay a failed request');
  assert(await meeting.isVisible() && await page.locator('#authScreen').isHidden(), 'Keep the active view while the service is down');
  assert(await page.evaluate(() => !!localStorage.getItem('fintech-kanban-session')), 'Do not erase credentials mid-session');
  mode = 'online';
  // Две уже открытые вкладки одновременно получают отказ для одного старого сеанса.
  const peer = await context.newPage();
  await peer.goto(origin);
  await peer.locator('.app').waitFor();
  mode = 'tabs';
  const resume = p => p.evaluate(async () => {
    await Promise.all([cloudRequest('/auth/v1/user'), adminCall({ action: 'list' })]);
    return cloudSession.access_token === 'third-token' && !document.querySelector('.app').hidden;
  });
  assert((await Promise.all([resume(page),resume(peer)])).every(Boolean), 'Both workspaces stay open after refresh');
  assert(refreshCalls === 3 && await meeting.isVisible(), 'Concurrent requests across tabs must share one rotation and keep the active view');
  await peer.close();

  mode = 'unavailable';
  await page.reload();
  await page.locator('#authRetry').waitFor({ timeout: 7000 });
  assert(unavailable === 2 && await page.locator('.app').isHidden(), 'Transient service error: retry once and stay locked');
  assert(await page.evaluate(() => JSON.parse(localStorage.getItem('fintech-kanban-session'))?.access_token === 'third-token'), 'Keep session during outage');
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === 'fintech-kanban-v6') throw new DOMException('Full', 'QuotaExceededError');
      return set.call(this, key, value);
    };
  });
  mode = 'online';
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.locator('#projects [data-project="Облачный"]').waitFor({ timeout: 6000 });
  assert(await page.locator('.app').isVisible(), 'A full local board cache must not invalidate a verified session');
  const second = await context.newPage();
  await second.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (this === localStorage) throw new DOMException('Full', 'QuotaExceededError');
      return set.call(this, key, value);
    };
  });
  await second.goto(origin);
  await second.locator('.app').waitFor({ timeout: 8000 });
  mode = 'late';
  const rotation = second.waitForRequest(r => new URL(r.url()).searchParams.get('grant_type') === 'refresh_token');
  const inFlight = second.evaluate(() => cloudRequest('/auth/v1/user').then(()=>true,()=>false));
  await rotation;
  try {
    await page.evaluate(() => cloudLogout());
    await second.locator('#authPassword').waitFor({ timeout: 5000 });
  } finally { release(); }
  assert(!await inFlight && await second.evaluate(() => !cloudSession && !cloudStateReady), 'A late refresh must not restore a signed-out tab');
  await second.close();
  assert(logoutScopes.join() === 'local' && !await page.evaluate(() => localStorage.getItem('fintech-kanban-session')), 'Sign out only on this device');
  mode = 'revoked';
  await page.evaluate(s => localStorage.setItem('fintech-kanban-session', JSON.stringify(s)), session);
  await page.reload();
  await page.locator('#authStatus').filter({ hasText: 'Сеанс завершён' }).waitFor({ timeout: 6000 });
  assert(await page.locator('#authPassword').isVisible() && await page.locator('.app').isHidden(), 'Confirmed revocation requires a new sign-in');
  assert(!await page.evaluate(() => localStorage.getItem('fintech-kanban-session')), 'Invalid session must be removed');
  assert(!errors.length, 'Page errors: ' + errors.join('; '));
  console.log('JWT refresh OK: two tabs, recovery after outage, storage quota, local logout and revocation');
} finally {
  await browser.close();
  await new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
}
