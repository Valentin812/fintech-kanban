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
function assert(c, m) { if (!c) { console.log('::error::' + String(m).replace(/\n/g, ' ').slice(0, 900)); throw new Error(m); } }
const ME = '00000000-0000-4000-8000-000000000001';
const session = { access_token: 'm', refresh_token: 'r', user: { id: ME, email: 'o@example.test', user_metadata: {} } };
const tk = (id, title) => ({ id, title, status: 'Очередь', owner: 'Яковлев В.', end: '', description: '', comment: '' });
const remoteState = { data: [{ name: 'Альфа', tasks: [tk(1, 'Первая задача с длинным названием'), tk(2, 'Вторая')] }], projectMeta: { 'Альфа': { milestones: [], docs: [], links: [{ title: 'Очень длинное название ссылки для проверки', url: 'https://example.com/very/long/path?x=1' }] } }, standaloneTasks: [], members: [], quickNotes: [{ id: 'n1', text: 'Встреча с ТП Ильёй Мироновым на 28.10', created: Date.now() - 600000, done: false }] };
let lastState = null;
try {
  const context = await browser.newContext({ viewport: { width: 1400, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  await page.route('**/*', async (route) => {
    const request = route.request(); const url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    const ok = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.origin !== 'https://vdlfdnhfiiltdyrucdtn.supabase.co') return route.abort();
    if (url.pathname === '/auth/v1/user') return ok(session.user);
    if (url.pathname === '/rest/v1/kanban_state' && request.method() === 'GET') return ok([{ user_id: ME, state: (Array.isArray(lastState) ? lastState[0] : lastState)?.state ?? remoteState }]);
    if (url.pathname === '/rest/v1/kanban_state') { try { lastState = JSON.parse(request.postData()); } catch (e) {} return route.fulfill({ status: 201, body: '' }); }
    if (url.pathname === '/functions/v1/admin-users') return ok({ error: 'F' }, 403);
    if (url.pathname.startsWith('/rest/v1/')) return ok([]);
    return ok({}, 501);
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((s) => localStorage.setItem('fintech-kanban-session', JSON.stringify(s)), session);
  await page.goto(`${origin}/`);
  await page.locator('.app').waitFor({ state: 'visible' });
  await page.evaluate(() => { activeProject = 'Альфа'; switchView('tasks'); });
  // «+ подзадача»
  assert((await page.locator('.subtask-add').first().textContent()).trim() === '＋ подзадача', 'Short subtask label');
  // Rows: narrower block, stays left of the open drawer
  await page.evaluate(() => { document.documentElement.dataset.layout = 'rows'; });
  const bw = await page.locator('#board .column').first().evaluate((e) => e.getBoundingClientRect().width);
  assert(bw <= 900, 'Rows block is narrow: ' + bw);
  await page.evaluate(() => openTask(1));
  await page.waitForTimeout(300);
  assert(await page.evaluate(() => document.body.classList.contains('drawer-open')), 'drawer-open class is set');
  const right = await page.locator('#board').evaluate((e) => e.getBoundingClientRect().right);
  const dl = await page.locator('#drawer').evaluate((e) => e.getBoundingClientRect().left);
  assert(right <= dl + 1, `Rows stay visible left of the drawer: board ${right} vs drawer ${dl}`);
  await page.evaluate(() => closeDrawer());
  assert(await page.waitForFunction(() => document.body.classList.contains('drawer-anim'), null, { timeout: 1500 }).then(() => true) && await page.locator('#board .column').first().evaluate((e) => getComputedStyle(e).transitionProperty.includes('max-width')), 'Rows block resizes smoothly when the drawer closes');
  // A width chosen by the user is kept as is while the drawer is open.
  await page.evaluate(() => window.__listWidth.set(560));
  await page.waitForTimeout(600);
  const wBefore = await page.locator('#board .column').first().evaluate((e) => e.getBoundingClientRect().width);
  await page.evaluate(() => openTask(1));
  await page.waitForTimeout(500);
  const wOpen = await page.locator('#board .column').first().evaluate((e) => e.getBoundingClientRect().width);
  assert(Math.abs(wOpen - wBefore) < 2, `Chosen width must not change with the drawer: ${wBefore} -> ${wOpen}`);
  await page.evaluate(() => { closeDrawer(); window.__listWidth.set(0); });
  // Notes layout: text is not squeezed
  await page.locator('#qnTopButton').click();
  const tw = await page.locator('#qnPop .qn-text').first().evaluate((e) => e.getBoundingClientRect().width);
  assert(tw > 150, 'Note text is wide enough: ' + tw);
  await page.keyboard.press('Escape');
  // Only a custom background: upload, remembered, removable; no presets
  await page.evaluate(() => cloudOpen());
  assert(await page.locator('#bgSelect').count() === 0, 'No preset backgrounds are offered');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.setInputFiles('#bgFile', { name: 'bg.png', mimeType: 'image/png', buffer: png });
  await page.waitForFunction(() => document.body.getAttribute('data-bg') === 'custom');
  await page.reload(); await page.locator('.app').waitFor({ state: 'visible' });
  assert(await page.evaluate(() => document.body.getAttribute('data-bg')) === 'custom', 'Custom background is remembered');
  await page.evaluate(() => cloudOpen());
  await page.locator('#bgClear').click();
  assert(await page.evaluate(() => document.body.getAttribute('data-bg')) === null, 'Background can be removed');
  const bgGeo = await page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const t = r('.bg-picker .cloud-group-title'), u = r('.bg-upload'), c = r('#bgClear'), n = r('.bg-picker .mini'); return { titleAboveUpload: t.bottom <= u.top + 1, uploadAboveClear: u.bottom <= c.top + 1, clearAboveNote: c.bottom <= n.top + 1 }; });
  assert(bgGeo.titleAboveUpload && bgGeo.uploadAboveClear && bgGeo.clearAboveNote, 'Background buttons do not overlap the text: ' + JSON.stringify(bgGeo));
  await page.evaluate(() => { document.getElementById('cloudModal').classList.remove('show'); });
  // List width grip
  await page.evaluate(() => { document.documentElement.dataset.layout = 'rows'; switchView('tasks'); });
  await page.waitForTimeout(600);
  const gb = await page.locator('#listWidthGrip').boundingBox();
  assert(gb, 'Width grip is visible for the rows block');
  // Полоса прокрутки доски у правого края области, а не у края блока
  const edge = await page.evaluate(() => { const b = document.getElementById('board').getBoundingClientRect(), m = document.querySelector('.main').getBoundingClientRect(), c = document.querySelector('#board .column').getBoundingClientRect(); return { boardRight: b.right, mainRight: m.right, colWidth: c.width }; });
  assert(Math.abs(edge.boardRight - edge.mainRight) < 3, 'Board scrollbar sits at the right edge: ' + JSON.stringify(edge));
  assert(edge.colWidth <= 881, 'Rows block stays narrow: ' + edge.colWidth);
  const colW = () => page.locator('#board .column').first().evaluate((e) => e.getBoundingClientRect().width);
  const w0 = await colW();
  await page.mouse.move(gb.x + 4, gb.y + 100); await page.mouse.down(); await page.mouse.move(gb.x - 150, gb.y + 100, { steps: 5 }); await page.mouse.up();
  const w1 = await colW();
  assert(w1 < w0 - 100, `Block got narrower by dragging: ${w0} -> ${w1}`);
  assert(await page.evaluate(() => localStorage.getItem('fintech-kanban-list-w')) !== null, 'Width is remembered');
  // Ручка ширины не рисуется поверх открытой карточки задачи.
  await page.evaluate(() => openTask(1));
  await page.waitForTimeout(400);
  const covered = await page.evaluate(() => { const d = document.getElementById('drawer').getBoundingClientRect(), g = document.getElementById('listWidthGrip'); g.style.display = 'block'; g.style.left = (d.left + 40) + 'px'; g.style.top = '0px'; g.style.height = '600px'; const el = document.elementFromPoint(d.left + 40, 300); const r = el === g; g.style.display = ''; return r; });
  assert(!covered, 'Width grip must stay under the open task drawer');
  await page.evaluate(() => closeDrawerSafely());
  await page.waitForTimeout(300);
  // Rows look like «Мои задачи»: title above, info line under it, on the left
  const geo = await page.locator('#board article.task').first().evaluate((e) => { const t = e.querySelector('.tasktitle').getBoundingClientRect(), m = e.querySelector('.subtask-add').getBoundingClientRect(), c = e.getBoundingClientRect(); return { below: m.top >= t.bottom - 2, left: m.left - c.left }; });
  assert(geo.below && geo.left < 400, 'Info line is under the title and near the left: ' + JSON.stringify(geo));
  // Subtasks are visible in rows, and the row looks the same with the drawer open
  const subInfo = await page.evaluate(() => { const first = document.querySelector('#board article.task'); const pid = Number(first.dataset.id); active().tasks.push({ id: 987654, parent: pid, title: 'Подзадача для проверки', status: 'Очередь', owner: '', end: '', description: '', comment: '' }); renderAll(); return pid; });
  const subGeo = async () => page.locator('#board article.task').first().evaluate((e) => { const l = e.querySelector('.subtask-link'); if (!l) return null; const t = e.querySelector('.tasktitle').getBoundingClientRect(), m = e.querySelector('.subtask-add').getBoundingClientRect(), s = l.getBoundingClientRect(); return { visible: s.height > 0, belowInfo: s.top >= m.bottom - 2, infoBelowTitle: m.top >= t.bottom - 2 }; });
  const g1 = await subGeo();
  assert(g1 && g1.visible && g1.belowInfo && g1.infoBelowTitle, 'Subtask is shown under the info line: ' + JSON.stringify(g1));
  await page.evaluate((id) => openTask(id), subInfo);
  await page.waitForTimeout(300);
  const g2 = await subGeo();
  assert(g2 && g2.visible && g2.belowInfo && g2.infoBelowTitle, 'Same row layout with the drawer open: ' + JSON.stringify(g2));
  // Left: «＋ подзадача» and comments; right: owner, due date and pin
  await page.evaluate(() => { const t = active().tasks.find((x) => !x.parent); t.end = '30.10.2026'; t.comment = '27.10.2026, 09:52:47 — 123'; renderAll(); });
  const sides = await page.locator('#board article.task').first().evaluate((e) => { const R = (s) => e.querySelector(s)?.getBoundingClientRect(); const c = e.getBoundingClientRect(), add = R('.subtask-add'), com = R('.comment-peek-btn'), pin = R('.pin-btn'), date = R('.date'), owner = [...e.querySelectorAll('.meta span')].find((x) => !x.classList.contains('date') && !x.classList.contains('owner')).getBoundingClientRect(); return { addLeft: add.left - c.left, comLeft: com.left - c.left, ownerRightHalf: owner.left > com.right, dateRightHalf: date.left > com.right, pinRightEdge: c.right - pin.right, sameLine: Math.abs(add.top - pin.top) < 14 && Math.abs(add.top - owner.top) < 14 && Math.abs(add.top - com.top) < 14 }; });
  assert(sides.addLeft < 200 && sides.comLeft < 300 && sides.ownerRightHalf && sides.dateRightHalf && sides.pinRightEdge < 40 && sides.sameLine, 'Subtask and comments on the left, owner/date/pin on the right: ' + JSON.stringify(sides));
  await page.evaluate(() => closeDrawer());
  // Subtask shows its own owner and due date
  await page.evaluate(() => { const c = active().tasks.find((x) => x.id === 987654); c.owner = 'Другой О.'; c.end = '31.10.2026'; renderAll(); });
  const subMeta = await page.locator('#board article.task').first().locator('.subtask-link').first().innerText();
  assert(/Другой О\./.test(subMeta) && /до 31\.10\.26/.test(subMeta), 'Subtask shows owner and due date: ' + subMeta);
  // A second subtask can be added by clicking «＋ подзадача» (the drag handle must not cover it)
  await page.locator('#board article.task').first().locator('.subtask-add').click({ timeout: 5000 });
  await page.keyboard.type('Вторая подзадача');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('#board article.task')[0].querySelectorAll('.subtask-link').length === 2);
  // New column is created with Enter; an empty column has one «Добавить задачу» only
  await page.evaluate(() => { document.documentElement.dataset.layout = 'columns'; switchView('tasks'); });
  await page.locator('#addStatus').click();
  await page.locator('.status-inline-input').fill('Тест-колонка');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.column[data-status="Тест-колонка"]'));
  assert(await page.locator('.column[data-status="Тест-колонка"] .colhead .plus[data-add]').count() === 0, 'No header plus in an empty column');
  assert(await page.locator('.column[data-status="Тест-колонка"] >> text=Добавить задачу').count() === 1, 'One add-task button in an empty column');
  // Pixel theme is dark
  await page.evaluate(() => applyTheme('pixel'));
  const lum = await page.evaluate(() => { const [r, g, b] = getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; });
  assert(lum < 0.3, 'Pixel theme is dark: ' + lum);
  // Lists in «Мои задачи» are dark in Pixel too (no white blocks with pale text)
  await page.evaluate(() => { switchView('inbox'); const v = document.getElementById('myTasksView'); if (!v.querySelector('.mytask-list')) { const d = document.createElement('div'); d.className = 'mytask-list'; d.innerHTML = '<button class="mytask-row"><span class="mytask-title">Проверка</span></button>'; v.appendChild(d); } });
  const lists = await page.evaluate(() => { const L = (c) => { const [r, g, b] = c.match(/\d+/g).map(Number); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 }; const l = document.querySelector('#myTasksView .mytask-list'); return { bg: L(getComputedStyle(l).backgroundColor), text: L(getComputedStyle(l.querySelector('.mytask-title')).color) }; });
  assert(lists.bg < 0.3 && lists.text > 0.6, 'Pixel task list is dark with light text: ' + JSON.stringify(lists));
  // «Лаборатория»: hidden, opens after 5 taps on the version line, hides after expiry
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.evaluate(() => cloudOpen());
  assert(await page.locator('#cloudLabGroup').isHidden(), 'Lab is hidden by default');
  for (let i = 0; i < 4; i++) await page.locator('.app-version').click();
  assert(await page.locator('#cloudLabGroup').isHidden(), 'Four taps are not enough');
  await page.locator('.app-version').click();
  assert(await page.locator('#cloudLabGroup').isVisible(), 'Five taps open the lab entry');
  await page.locator('#labOpen').click();
  assert(await page.locator('#labModal .lab-game').count() === 3, 'Lab lists three games');
  await page.locator('#labClose').click();
  await page.evaluate(() => window.__lab.expire());
  assert(await page.locator('#cloudLabGroup').isHidden(), 'Lab hides when the hour is over');
  await page.evaluate(() => { document.getElementById('cloudModal').classList.remove('show'); });
  // Mobile: link title is not squeezed vertically
  await page.setViewportSize({ width: 390, height: 800 });
  await page.evaluate(() => { switchView('links'); renderResources('links'); });
  const lw = await page.locator('#linksView .resource-main a').first().evaluate((e) => e.getBoundingClientRect().width);
  assert(lw > 200, 'Mobile link title is wide: ' + lw);
  // Светлая тема: слои (сайдбар/шапка/список) визуально разделены — белый фон и тени.
  await page.evaluate(() => { applyTheme('light'); switchView('inbox'); });
  const polished = await page.evaluate(() => { const v = document.getElementById('myTasksView'); if (!v.querySelector('.mytask-list')) { const d = document.createElement('div'); d.className = 'mytask-list'; d.innerHTML = '<button class="mytask-row"><span class="mytask-title">Проверка</span></button>'; v.appendChild(d); } const cs = (s) => getComputedStyle(document.querySelector(s)); return { sidebar: cs('.sidebar').backgroundColor, top: cs('.top').backgroundColor, listShadow: cs('.mytask-list').boxShadow }; });
  assert(polished.sidebar === 'rgb(255, 255, 255)' && polished.top === 'rgb(255, 255, 255)', 'Light theme sidebar/header are white: ' + JSON.stringify(polished));
  assert(polished.listShadow !== 'none', 'Task list has a shadow in light theme');
  await page.evaluate(() => { applyTheme('dark'); switchView('inbox'); });
  const darkPolished = await page.evaluate(() => { const v = document.getElementById('myTasksView'); if (!v.querySelector('.mytask-list')) { const d = document.createElement('div'); d.className = 'mytask-list'; d.innerHTML = '<button class="mytask-row"><span class="mytask-title">Проверка</span></button>'; v.appendChild(d); } const cs = (s) => getComputedStyle(document.querySelector(s)); return { sidebar: cs('.sidebar').backgroundColor, body: getComputedStyle(document.body).backgroundColor, listShadow: cs('.mytask-list').boxShadow }; });
  assert(darkPolished.listShadow !== 'none', 'Task list has a shadow in dark theme');
  assert(darkPolished.sidebar !== darkPolished.body, 'Dark sidebar differs from background: ' + JSON.stringify(darkPolished));
  await page.evaluate(() => applyTheme('latte'));
  const latteSidebar = await page.evaluate(() => getComputedStyle(document.querySelector('.sidebar')).backgroundColor);
  assert(latteSidebar === 'rgb(255, 250, 243)', 'Latte sidebar is warm white: ' + latteSidebar);
  await page.evaluate(() => applyTheme('light'));
  await page.locator('#densityToggle').click();
  assert(await page.evaluate(() => document.body.dataset.density) === 'compact', 'Density toggle sets compact');
  assert(await page.evaluate(() => localStorage.getItem('fintech-kanban-density')) === 'compact', 'Density is persisted');
  const compactPad = await page.evaluate(() => { let r = document.querySelector('.mytask-row'); if (!r) { r = document.createElement('button'); r.className = 'mytask-row'; document.getElementById('myTasksView').appendChild(r); } return getComputedStyle(r).paddingTop; });
  assert(compactPad === '5px', 'Compact density reduces row padding: ' + compactPad);
  await page.locator('#densityToggle').click();
  assert(!errors.length, 'Page errors: ' + errors.join('; '));
  console.log('UI polish OK: rows, notes, backgrounds, pixel dark, mobile links');
} finally {
  await browser.close();
  await new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
}
