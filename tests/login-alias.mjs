// node --experimental-strip-types tests/login-alias.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire, registerHooks } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const origin = 'https://valentin812.github.io', site = origin + '/fintech-kanban/';
const api = 'https://vdlfdnhfiiltdyrucdtn.supabase.co';
const user = { id: '00000000-0000-4000-8000-000000000001', email: 'owner@example.test', user_metadata: {} };
const password = ` ${crypto.randomUUID()} `;
const session = { user, access_token: crypto.randomUUID(), refresh_token: crypto.randomUUID(), expires_in: 3600, token_type: 'bearer' };
const env = { SUPABASE_URL: api, SUPABASE_ANON_KEY: 'public', SUPABASE_SERVICE_ROLE_KEY: 'server' };
let handler, failure, signIns = 0;
const errors = [], resets = [], logins = [], checks = [], changes = [];

// Настоящий обработчик Edge Function с подменой только Supabase и Deno.
globalThis.Deno = { env: { get: key => env[key] }, serve: fn => { handler = fn; } };
globalThis.mockClient = (url, key, options) => {
  if (url !== api || options.auth.persistSession !== false || options.auth.autoRefreshToken !== false) errors.push('Unsafe client');
  if (key === 'server') return {
    from: table => ({ select: column => ({ eq: (field, value) => ({ single: async () => {
      if (table !== 'kanban_admins' || column !== 'user_id' || field !== 'is_owner' || value !== true) errors.push('Invalid owner lookup');
      return failure === 'ambiguous' ? { error: { message: user.email } } : { data: { user_id: user.id } };
    } }) }) }),
    auth: { admin: { getUserById: async id => ({ data: { user: { ...user, id } } }) } },
  };
  if (key !== 'public') errors.push('Unexpected authentication client');
  return { auth: { signInWithPassword: async credentials => {
    signIns++;
    if (credentials.email !== user.email) errors.push('Incorrect account');
    if (failure === 'unavailable') throw new Error(user.email);
    if (failure === 'mismatch') return { data: { session: { ...session, user: { ...user, id: 'other' } } } };
    if (failure === 'limit' || credentials.password !== password) return { error: { status: failure === 'limit' ? 429 : 400, message: user.email } };
    return { data: { session } };
  } } };
};
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'https://esm.sh/@supabase/supabase-js@2') {
      return { shortCircuit: true, url: 'data:text/javascript,export const createClient=globalThis.mockClient' };
    }
    return next(specifier, context);
  },
});
await import('../supabase/functions/login-alias/index.ts');
hooks.deregister();
const invoke = (body, method = 'POST', from = origin) => handler(new Request(api + '/functions/v1/login-alias', {
  method, headers: { origin: from, 'content-type': 'application/json' }, body: body && JSON.stringify(body),
}));
const login = 'valentin';
const options = await invoke(null, 'OPTIONS');
assert.equal(options.status, 204);
assert.equal(options.headers.get('access-control-allow-origin'), origin);
assert.equal((await invoke({ login, password }, 'POST', 'https://other.example.test')).status, 403);
assert.equal((await invoke({ login: 'other', password })).status, 401);
assert.equal(signIns, 0);
for (const [mode, status] of [['ambiguous',503], ['mismatch',401], ['unavailable',503], ['limit',429]]) {
  failure = mode;
  const response = await invoke({ login, password });
  assert.equal(response.status, status);
  const text = await response.text();
  assert.ok(![user.email, user.id, session.access_token, session.refresh_token, password].some(s => text.includes(s)));
}
failure = null;
const ok = await invoke({ login, password, email: 'other@example.test', user_id: 'other' });
assert.equal(ok.status, 200);
assert.equal(ok.headers.get('cache-control'), 'no-store');
assert.equal((await ok.json()).user.id, user.id);

const html = await readFile('index.html');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });
try {
  for (const width of [1280, 360]) {
    const page = await browser.newPage({ viewport: { width, height: 800 }, offline: true });
    page.setDefaultTimeout(7500);
    page.on('pageerror', e => errors.push(e.name));
    let release, boardReads = 0;
    const firstRead = new Promise(resolve => { release = resolve; });
    await page.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.href === site) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
      if (url.origin !== api) return route.abort();
      if (url.pathname === '/functions/v1/login-alias' && req.method() === 'POST') {
        const body = req.postDataJSON();
        logins.push(body.login);
        if (failure === 'offline') return route.abort('internetdisconnected');
        const response = await invoke(body);
        return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
      }
      if (url.pathname === '/rest/v1/kanban_state' && req.method() === 'GET') {
        if (url.searchParams.get('user_id') !== 'eq.' + user.id || req.headers().authorization !== 'Bearer ' + session.access_token) errors.push('Wrong board');
        if (++boardReads === 1) {
          await firstRead;
          if (width === 1280) return route.abort('connectionreset');
          return route.fulfill({ contentType: 'application/json', body: '[{"state":' });
        }
        return route.fulfill({ json: [{ state: { data: [{ name: 'Existing', tasks: [{ id: 901, title: 'Сохранённая задача', owner: user.email, status: 'Очередь' }] }] } }] });
      }
      if (url.pathname === '/auth/v1/user' && req.method() === 'GET' && req.headers().authorization === 'Bearer ' + session.access_token) return route.fulfill({ json: user });
      if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password' && req.method() === 'POST') {
        const body = req.postDataJSON();
        checks.push(body);
        if (body.password === 'tooManyTries1') return route.fulfill({ status: 429, json: { msg: user.email } });
        return body.email === user.email && body.password === password ? route.fulfill({ json: session }) : route.fulfill({ status: 400, json: { msg: 'Invalid login credentials' } });
      }
      if (url.pathname === '/auth/v1/user' && req.method() === 'PUT') {
        changes.push([req.postDataJSON(), req.headers().authorization]);
        return route.fulfill({ json: user });
      }
      if (url.pathname === '/auth/v1/recover' && req.method() === 'POST') {
        resets.push([req.postDataJSON(), url.searchParams.get('redirect_to')]);
        return route.fulfill({ json: {} });
      }
      if (url.pathname === '/functions/v1/admin-users') return route.fulfill({ json: { users: [], me: { is_owner: true } } });
      if (url.pathname.startsWith('/rest/v1/') && req.method() === 'GET') return route.fulfill({ json: [] });
      errors.push(req.method() + ' ' + url.pathname);
      return route.abort();
    });
    await page.goto(site);
    const id = page.locator('#authEmail'), pass = page.locator('#authPassword');
    assert.equal(await id.getAttribute('type'), 'text');
    await id.fill(' Valentin ');
    if (width === 1280) {
      await page.locator('#authReset').click();
      assert.match(await page.locator('#authStatus').textContent(), /email аккаунта/);
      await page.locator('#authSignupTab').click();
      assert.equal(await id.getAttribute('type'), 'email');
      await pass.fill(password);
      await page.locator('#authSubmit').click();
      assert.match(await page.locator('#authStatus').textContent(), /регистрации укажи email/);
      assert.equal(logins.length + resets.length, 0);
      await page.locator('#authLoginTab').click();
      await id.fill(user.email);
      await page.locator('#authReset').click();
      await page.locator('#authStatus').filter({ hasText: 'Проверь почту' }).waitFor();
      assert.deepEqual(resets, [[{ email: user.email }, site]]);
      resets.length = 0;
      await id.fill(' Valentin ');
      await pass.fill('incorrect');
      await page.locator('#authSubmit').click();
      await page.locator('#authStatus').filter({ hasText: 'Неверный логин или пароль' }).waitFor();
      for (const [mode, text] of [['offline','Проверь подключение'], ['unavailable','временно недоступен']]) {
        failure = mode;
        await pass.fill(password);
        await page.locator('#authSubmit').click();
        await page.locator('#authStatus').filter({ hasText: text }).waitFor();
      }
      failure = null;
      assert.ok(await page.locator('.app').isHidden());
      assert.equal(await page.evaluate(() => localStorage.getItem('fintech-kanban-session')), null);
    }
    await pass.fill(password);
    const loading = page.waitForRequest(r => new URL(r.url()).pathname === '/rest/v1/kanban_state');
    await pass.press('Enter');
    await loading;
    try {
      assert.ok(await page.locator('.app').isHidden(), 'Do not expose a stale board while login is still loading');
      assert.ok(await pass.isHidden(), 'Do not ask for credentials again while loading');
    } finally { release(); }
    if (width === 360) {
      await page.locator('#authRetry').waitFor();
      assert.ok(await page.locator('.app').isHidden() && await pass.isHidden());
      assert.ok(await page.evaluate(() => !!localStorage.getItem('fintech-kanban-session')));
      assert.deepEqual(errors, [], 'An invalid response must not trigger an empty-board write');
      await page.locator('#authRetry').click();
    }
    await page.locator('#taskStream .mytask-title', { hasText: 'Сохранённая задача' }).waitFor();
    assert.equal(boardReads, 2, 'Only the failed read is retried');
    assert.equal(await pass.inputValue(), '');
    assert.ok(await page.evaluate(secret => !JSON.stringify([localStorage, sessionStorage]).includes(secret), password));
    if (width === 1280) {
      await page.locator('#cloudButton').click();
      await page.locator('#cloudChangePassword').click();
      await page.locator('#cpNew').waitFor();
      await page.locator('.friendly-cancel').click();
      assert.equal(resets.length, 0);

      // Смена пароля прямо в Канбане: текущий пароль не спрашивается, правило: 8+ символов, A-Z, a-z, 0-9.
      await page.locator('#cloudButton').click();
      await page.locator('#cloudChangePassword').click();
      const err = page.locator('#cpError');
      assert.equal(await page.locator('#cpCurrent').count(), 0);
      await page.locator('#cpNew').fill('Abcde1');
      await page.locator('#cpRepeat').fill('Abcde1');
      await page.locator('#cpSubmit').click();
      assert.match(await err.textContent(), /не короче 8.*заглавной и строчной латинскими/);
      for (const weak of ['12345678', 'abcdefg1', 'ABCDEFG1', 'Abcdefgh', 'Пароль123']) {
        await page.locator('#cpNew').fill(weak);
        await page.locator('#cpRepeat').fill(weak);
        await page.locator('#cpSubmit').click();
        assert.match(await err.textContent(), /заглавной и строчной латинскими/, weak);
      }
      assert.equal(changes.length, 0, 'Weak passwords never reach the server');
      await page.locator('#cpNew').fill('Abcdefg1');
      await page.locator('#cpRepeat').fill('Abcdefg2');
      await page.locator('#cpSubmit').click();
      assert.match(await err.textContent(), /не совпадают/);
      assert.equal(changes.length, 0);
      await page.locator('#cpRepeat').fill('Abcdefg1');
      await page.locator('#cpSubmit').click();
      await page.locator('#toast').filter({ hasText: 'Пароль изменён' }).waitFor();
      assert.equal(changes.length, 1);
      assert.deepEqual(changes[0], [{ password: 'Abcdefg1' }, 'Bearer ' + session.access_token]);
      assert.equal(checks.length, 0, 'The current password is not requested');
      assert.ok(await page.evaluate(() => !JSON.stringify([localStorage, sessionStorage]).includes('Abcdefg1')), 'The new password is not stored');
      await page.locator('#cpDone').waitFor();
      assert.match(await page.locator('#changePasswordTitle').textContent(), /Пароль изменён/);
      assert.equal(await page.locator('#changePasswordForm').count(), 0);
      await page.locator('#cpOk').click();
      assert.equal(await page.locator('#cpDone').count(), 0);
    }
    await page.close();
  }
  assert.equal(logins.length, 5, 'Only explicit button clicks and Enter submit credentials');
  assert.deepEqual(errors, []);
  console.log('Login alias OK: owner, error handling, two devices, password reset and existing board');
} finally {
  await browser.close();
}
