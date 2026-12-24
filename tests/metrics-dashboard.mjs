import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const html = await readFile('index.html');
const server = createServer((request, response) => {
  if (request.url !== '/') return response.writeHead(404).end();
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const origin = `http://127.0.0.1:${port}`;
const user = {
  id: '00000000-0000-4000-8000-000000000001',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'metrics@example.test',
  app_metadata: {},
  user_metadata: {},
};
const session = { access_token: 'mock-access-token', refresh_token: 'mock-refresh-token', token_type: 'bearer', expires_in: 3600, user };
const state = { data: [{ name: 'Метрики', tasks: [] }], projectMeta: {}, standaloneTasks: [], members: [] };

try {
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}) });
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    if (url.origin !== 'https://vdlfdnhfiiltdyrucdtn.supabase.co') return route.abort();
    if (url.pathname === '/auth/v1/user' && request.method() === 'GET') return route.fulfill({ json: user });
    if (url.pathname === '/rest/v1/kanban_state' && request.method() === 'GET') return route.fulfill({ json: [{ user_id: user.id, state }] });
    if (url.pathname === '/rest/v1/kanban_state' && request.method() === 'POST') return route.fulfill({ status: 201, body: '' });
    if (url.pathname.startsWith('/rest/v1/') && request.method() === 'GET') return route.fulfill({ json: [] });
    return route.abort();
  });
  await page.addInitScript(saved => localStorage.setItem('fintech-kanban-session', JSON.stringify(saved)), session);
  await page.goto(`${origin}/`);
  await page.locator('.app').waitFor({ state: 'visible' });

  await page.locator('#metricsNav').click();
  assert.equal(await page.locator('#metricsView').isVisible(), true);
  assert.equal(await page.locator('#projectHeader').isHidden(), true);
  assert.equal(await page.locator('#metricsView .metrics-card').count(), 3);
  assert.deepEqual(await page.locator('#metricsView .metrics-card h3').allTextContents(), ['ЭР', 'АКК', 'Задатки']);
  assert.equal(await page.locator('#metricsView .metrics-value.is-empty').count(), 3);
  assert.equal(await page.locator('#metricsPeriod').inputValue(), 'year');
  assert.equal(await page.locator('#metricsYear').inputValue(), String(new Date().getFullYear()));

  await page.locator('#metricsPeriod').selectOption('month');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('fintech-kanban-metrics')).period), 'month');
  await page.locator('#metricsNav').click();
  assert.equal(await page.locator('#metricsPeriod').inputValue(), 'month');
  assert.ok(await page.locator('#metricsView').textContent().then(text => text.includes('Плановые ориентиры из Excel не показываются как статистика')));
  await page.setViewportSize({ width: 640, height: 800 });
  await page.locator('#mobileBar [data-mb="more"]').click();
  assert.equal(await page.locator('#metricsNav').isVisible(), true);
  assert.equal(errors.length, 0, errors.join('\n'));
  await browser.close();
  console.log('Metrics dashboard OK: navigation, three metric cards, period persistence and no-data honesty');
} finally {
  await new Promise(resolve => server.close(resolve));
}
