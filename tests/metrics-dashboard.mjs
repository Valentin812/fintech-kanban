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
  let metricRequests = 0;
  const y = new Date().getFullYear();
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    if (url.origin !== 'https://vdlfdnhfiiltdyrucdtn.supabase.co') return route.abort();
    if (url.pathname === '/auth/v1/user' && request.method() === 'GET') return route.fulfill({ json: user });
    if (url.pathname === '/rest/v1/kanban_state' && request.method() === 'GET') return route.fulfill({ json: [{ user_id: user.id, state }] });
    if (url.pathname === '/rest/v1/kanban_state' && request.method() === 'POST') return route.fulfill({ status: 201, body: '' });
    if (url.pathname === '/functions/v1/crm-sync' && request.postDataJSON()?.action === 'metrics') {
      metricRequests++;
      return route.fulfill({ json: { facts: {
        er: { values: { [`${y - 1}-12`]: 8, [`${y}-01`]: 4, [`${y}-02`]: 6, [`${y}-03`]: 0 } },
        akk: { values: { [`${y}-01`]: 3, [`${y}-02`]: null } },
        deposits: { values: { [`${y}-01-01`]: 10, [`${y}-02-11`]: 0, [`${y}-02-12`]: 3 }, stale: true },
      } } });
    }
    if (url.pathname.startsWith('/rest/v1/') && request.method() === 'GET') return route.fulfill({ json: [] });
    return route.abort();
  });
  await page.addInitScript(saved => localStorage.setItem('fintech-kanban-session', JSON.stringify(saved)), session);
  await page.goto(`${origin}/`);
  await page.locator('.app').waitFor({ state: 'visible' });

  const navIndicator = id => page.locator(id).evaluate(button => {
    const marker = getComputedStyle(button, '::after');
    return marker.content !== 'none' && marker.width === '3px';
  });
  await page.locator('#dayNav').click();
  assert.equal(await navIndicator('#dayNav'), true);
  assert.equal(await navIndicator('#metricsNav'), false);
  await page.locator('#metricsNav').click();
  assert.equal(await navIndicator('#metricsNav'), true);
  assert.equal(await navIndicator('#dayNav'), false);
  assert.equal(await page.locator('#metricsView').isVisible(), true);
  assert.equal(await page.locator('#projectHeader').isHidden(), true);
  assert.equal(await page.locator('#metricsView .metrics-card').count(), 3);
  assert.deepEqual(await page.locator('#metricsView .metrics-card h3').allTextContents(), ['ЭР', 'АКК', 'Задатки']);
  assert.equal(await page.locator('#metricsView .metrics-value.is-empty').count(), 3);
  assert.equal(await page.locator('.metrics-months').count(), 0);
  assert.equal(await page.locator('#metricsPeriod').inputValue(), 'year');
  assert.equal(await page.locator('#metricsYear').inputValue(), String(new Date().getFullYear()));

  await page.locator('#metricsPeriod').selectOption('month');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('fintech-kanban-metrics')).period), 'month');
  await page.locator('#myTasksNav').click();
  assert.equal(await navIndicator('#metricsNav'), false);
  assert.equal(await navIndicator('#myTasksNav'), true);
  await page.locator('#metricsNav').click();
  assert.equal(await page.locator('#metricsPeriod').inputValue(), 'month');
  assert.ok(await page.locator('#metricsView').textContent().then(text => text.includes('Плановые ориентиры из Excel не показываются как статистика')));
  await page.evaluate(() => { projectMeta.__crm__ = { enabled: true }; });
  await page.locator('#metricsNav').click();
  await page.waitForFunction(() => !document.querySelector('#metricsRefresh').disabled);
  await page.locator('#metricsDay').fill(`${y}-02-12`);
  const values = () => page.locator('#metricsView .metrics-value').allTextContents();
  assert.deepEqual(await values(), ['6 шт.', 'Нет данных', '3 шт.']);
  const months = page.locator('.metrics-months tbody tr');
  const monthCells = i => months.nth(i).locator('td').allTextContents();
  assert.equal(await months.count(), 12);
  assert.equal(await page.locator('[data-metric="er"] .ux-graph circle').count(), 3);
  assert.equal(await page.locator('[data-metric="deposits"] .ux-graph circle:not([fill="currentColor"])').count(), 2);
  assert.equal(await months.first().locator('th').innerText(), 'январь');
  assert.equal(await months.last().locator('th').innerText(), 'декабрь');
  assert.deepEqual(await monthCells(0), ['4', '3', '10 (1 из 31 дн.)']);
  assert.deepEqual(await monthCells(1), ['6', 'Нет данных', `3 (2 из ${new Date(y, 2, 0).getDate()} дн.)`]);
  assert.deepEqual(await monthCells(2), ['0', 'Нет данных', 'Нет данных']);
  assert.match(await page.locator('[data-metric="er"] .metrics-status').innerText(), /\+2/);
  await page.locator('#metricsPeriod').selectOption('week');
  assert.deepEqual(await values(), ['Только по месяцам', 'Только по месяцам', '3 шт.']);
  assert.equal(await months.count(), 12);
  await page.locator('#metricsPeriod').selectOption('day');
  await page.locator('#metricsDay').fill(`${y}-02-11`);
  assert.deepEqual(await values(), ['Только по месяцам', 'Только по месяцам', '0 шт.']);
  await page.locator('#metricsPeriod').selectOption('year');
  assert.deepEqual(await values(), ['10 шт.', '3 шт.', '13 шт.']);
  assert.match(await page.locator('[data-metric="akk"] .metrics-status').innerText(), /1 из 12/);
  await page.locator('#metricsYear').selectOption(String(y - 1));
  assert.deepEqual(await monthCells(0), ['Нет данных', 'Нет данных', 'Нет данных']);
  assert.deepEqual(await monthCells(11), ['8', 'Нет данных', 'Нет данных']);
  assert.equal(metricRequests, 1);
  await page.locator('#metricsRefresh').click();
  await page.waitForFunction(() => !document.querySelector('#metricsRefresh').disabled);
  assert.equal(metricRequests, 2);
  await page.setViewportSize({ width: 640, height: 800 });
  assert.equal(await page.locator('.metrics-months').evaluate(section => section.scrollWidth <= section.clientWidth), true);
  await page.locator('#mobileBar [data-mb="more"]').click();
  assert.equal(await page.locator('#metricsNav').isVisible(), true);
  assert.equal(errors.length, 0, errors.join('\n'));
  await browser.close();
  console.log('Metrics dashboard OK: CRM load and refresh, calendar periods, missing values and comparisons');
} finally {
  await new Promise(resolve => server.close(resolve));
}
