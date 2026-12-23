import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const html = await readFile('index.html');
const server = createServer((request, response) => {
  if (request.url !== '/') {
    response.writeHead(404).end('Not found');
    return;
  }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const launchOptions = { headless: true };
if (process.env.CHROMIUM_EXECUTABLE) launchOptions.executablePath = process.env.CHROMIUM_EXECUTABLE;
const browser = await chromium.launch(launchOptions);

try {
  const page = await browser.newPage();
  const pageErrors = [];
  const strategy = {id:'topic-1',text:'Стратегия сервиса\nГодовой обзор',important:true,url:'https://example.test/plan',files:[{name:'Исходник.pdf',path:'mock/original.pdf'}],links:[{project:'legacy-project',id:10}]};
  const extra = 'Витрина услуг', evidence = 'Проверили сроки проекта «Витрина услуг».';
  const fixture = {data:[{name:'Платежи',tasks:[]},{name:extra,tasks:[]}],projectMeta:{
    __materials__:{list:[strategy]},__meetings__:{list:[{id:'mprior',title:'Январская сверка',date:'2026-01-15',status:'done',prep:'',summary:evidence,transcript:'',project:'Платежи',tasks:[]}]}
  }};
  let olderThanWindow=false;
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.route('https://vdlfdnhfiiltdyrucdtn.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/token' && request.method() === 'POST') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: 'mock-access-token',
          refresh_token: 'mock-refresh-token',
          token_type: 'bearer',
          expires_in: 3600,
          user: {
            id: '00000000-0000-4000-8000-000000000001',
            aud: 'authenticated',
            role: 'authenticated',
            email: 'smoke@example.test',
            app_metadata: {},
            user_metadata: {},
          },
        }),
      });
      return;
    }
    if(url.pathname==='/auth/v1/user')return route.fulfill({json:{id:'00000000-0000-4000-8000-000000000001'}});
    if (url.pathname === '/rest/v1/kanban_state' && request.method() === 'GET') {
      await route.fulfill({json:[globalThis.__lastState||{state:fixture}]});
      return;
    }
    if ((url.pathname === '/rest/v1/telegram_inbox' || url.pathname === '/rest/v1/kanban_avatars') && request.method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      return;
    }
    if (url.pathname === '/rest/v1/shared_projects' && request.method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      return;
    }
    if (url.pathname === '/rest/v1/notifications' && request.method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      return;
    }
    if (url.pathname === '/rest/v1/kanban_profiles' && request.method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ user_id: '00000000-0000-4000-8000-000000000002', display_name: 'Илья Бекетов', email: 'beketov@example.test', created_at: '2026-01-01T00:00:00Z' }]) });
      return;
    }
    if (url.pathname === '/rest/v1/kanban_state' && request.method() === 'POST') {
      try { globalThis.__lastState = JSON.parse(request.postData()); } catch {}
      await route.fulfill({ status: 201, body: '' });
      return;
    }
    if (url.pathname.startsWith('/storage/v1/object/sign/')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ signedURL: '/object/sign/x?token=t' }) });
      return;
    }
    if (url.pathname.startsWith('/storage/v1/object/project-releases/') && request.method() === 'POST') {
      globalThis.__uploaded = decodeURIComponent(url.pathname);
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{"Key":"ok"}' });
      return;
    }
    if (url.pathname.startsWith('/storage/v1/object/project-releases/') && request.method() === 'DELETE') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      return;
    }
    if (url.pathname === '/rest/v1/meetings' && request.method() === 'GET') {
      globalThis.__meetReqs = (globalThis.__meetReqs || []).concat(url.search);
      if (url.searchParams.get('select') === 'transcript') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ transcript: '[00:00:03] Вы: Привет\n[00:00:11] Собеседники: Здравствуйте' }]) });
        return;
      }
      const all = [
        { id: '11111111-1111-4111-8111-111111111111', title: 'Созвон с банком', held_at: '2026-10-27T09:30:00Z', duration_sec: 2700, meeting_app: 'Zoom', description: 'Тарифы', summary: ['Обсудили тарифы', 'Договорились о запуске'], decisions: [{ text: 'Запуск в декабре', evidence: 'давайте в декабре' }], tasks: [{ task: 'Подготовить договор', owner: 'Иван', deadline: '2026-11-05', evidence: 'я подготовлю', confidence: 'high' }, { task: 'Уточнить лимиты', owner: '', deadline: '', evidence: '', confidence: 'low' }], open_questions: [{ question: 'Кто согласует?', evidence: '' }], project_name: '' },
        { id: '22222222-2222-4222-8222-222222222222', title: 'Планёрка', held_at: '2026-10-20T07:00:00Z', duration_sec: 600, meeting_app: 'Teams', description: '', summary: [], decisions: [], tasks: [], open_questions: [], project_name: 'Автооплата ГП' },
      ];
      const q = url.searchParams.get('search') || '';
      all[0].summary.push(evidence);
      all[0].project_name=globalThis.__patch?.body.project_name||'';
      const byId=url.searchParams.get('id');
      const recent=olderThanWindow?all.slice(1):all;
      const rows=byId?all.filter(r=>byId.includes(r.id)):q.includes('банк')?recent.filter(r=>r.title.includes('банком')):recent;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
      return;
    }
    if (url.pathname === '/rest/v1/meetings' && request.method() === 'PATCH') {
      globalThis.__patch = { q: url.search, body: JSON.parse(request.postData() || '{}') };
      await route.fulfill({ status: 204, body: '' });
      return;
    }
    if (url.pathname === '/rest/v1/meetings' && request.method() === 'DELETE') {
      globalThis.__del = url.search;
      await route.fulfill({ status: 204, body: '' });
      return;
    }
    if (url.pathname === '/rest/v1/meeting_tokens' && request.method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: 'tok-1', label: 'Рабочий ноутбук', created_at: '2026-10-20T10:00:00Z', last_used_at: null }]) });
      return;
    }
    if (url.pathname === '/rest/v1/meeting_tokens' && request.method() === 'DELETE') {
      globalThis.__revoked = url.search;
      await route.fulfill({ status: 204, body: '' });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.route('https://vdlfdnhfiiltdyrucdtn.supabase.co/storage/v1/object/sign/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ signedURL: '/object/sign/x?token=t' }) });
  });

  await page.goto(`http://127.0.0.1:${port}/`);
  await page.locator('#authEmail').fill('smoke@example.test');
  await page.locator('#authPassword').fill('mock-password');
  await page.locator('#authSubmit').click();
  await page.locator('.app').waitFor({ state: 'visible' });
  const proj = await page.evaluate(() => data[0].name);
  const topics=page.locator('#noteMaterials');
  await page.getByRole('button',{name:'Сквозные темы',exact:true}).click();
  await topics.getByRole('heading',{name:'Сквозные темы'}).waitFor();
  assert.equal(await topics.locator('[data-material-note]').count(),0,'Ordinary materials do not fill the topic directory');
  await topics.getByRole('button',{name:'Из материалов'}).click();
  await topics.getByRole('searchbox',{name:'Найти материал'}).fill('стратег');
  await topics.getByRole('button',{name:'Стратегия сервиса'}).click();
  assert.deepEqual(await page.evaluate(()=>personalMaterials()),[{...strategy,topic:true}],'Promotion reuses the original record and all its links');
  await topics.getByRole('button',{name:'Из материалов'}).click();
  assert.equal(await topics.locator('[data-topic-use]').count(),0,'Cannot add a second copy of this material');
  await topics.getByRole('button',{name:'Закрыть'}).click();
  await page.locator('#meetingsNav').click();
  const view = page.locator('#meetingsView');
  await view.locator('.mt-card.hub').first().waitFor();
  if (await view.locator('.mt-card.hub').count() !== 2) throw new Error('Two Meeting Hub meetings expected');
  const first = view.locator('.mt-card.hub', { hasText: 'Созвон с банком' });
  const headText = await first.locator('.mt-head').textContent();
  if (!headText.includes('45 мин') || !headText.includes('задач: 2') || !headText.includes('Meeting Hub')) throw new Error('List row: date, duration and task count expected: ' + headText);
  // Server-side full text search.
  await view.locator('#mtSearch').fill('банк');
  await page.waitForTimeout(700);
  if (!(globalThis.__meetReqs || []).some((u) => u.includes('search=wfts(russian).') )) throw new Error('Search must use wfts(russian): ' + JSON.stringify(globalThis.__meetReqs));
  if (await view.locator('.mt-card.hub').count() !== 1) throw new Error('Search should narrow the list');
  await view.locator('#mtSearch').fill('');
  await page.waitForTimeout(700);
  await view.locator('.mt-card.hub', { hasText: 'Планёрка' }).waitFor();
  // Open the card: sections, lazy transcript.
  await view.locator('.mt-card.hub', { hasText: 'Созвон с банком' }).locator('.mt-head').click();
  const card = view.locator('.mt-card.hub.open');
  for (const t of ['Обсудили тарифы', 'Запуск в декабре', 'Подготовить договор', 'Кто согласует?']) if (!(await card.textContent()).includes(t)) throw new Error('Card must show: ' + t);
  if (await card.locator('.mt-panel[open]').count() || !(await card.locator('.mt-overview').isVisible())) throw new Error('Hub card must open with just an overview');
  await card.locator('[data-mt-panel="notes"] > summary').click();
  await card.locator('[data-mt-tr] > summary').click();
  await card.locator('.mt-tr', { hasText: 'Здравствуйте' }).waitFor();
  // «Разобрать с ИИ»: the assistant gets the Hub meeting content (summary, decisions, tasks).
  await page.evaluate(() => { window.__ai = { ask: (txt) => { window.__askedText = txt; } }; });
  await card.locator('[data-mt-panel="actions"] > summary').click();
  await card.locator('[data-mt-hai]').click();
  const asked = await page.evaluate(() => window.__askedText || '');
  if (!asked.includes('Подготовить договор') || !asked.includes('Запуск в декабре') || !asked.includes('Обсудили тарифы')) throw new Error('AI text must carry the Hub meeting: ' + asked.slice(0, 300));
  // «На доску»: project, owner, deadline, evidence and a link to the meeting.
  await card.locator('[data-mt-panel="tasks"] > summary').click();
  await card.locator('li', { hasText: 'Подготовить договор' }).locator('select').selectOption(proj);
  await card.locator('li', { hasText: 'Подготовить договор' }).locator('[data-mt-hadd]').click();
  const task = await page.evaluate((name) => data.find((p) => p.name === name).tasks.find((t) => t.title === 'Подготовить договор'), proj);
  if (!task || task.owner !== 'Иван' || task.end !== '05.11.2026' || !task.description.includes('я подготовлю') || !task.description.includes('Созвон с банком') || !task.link.includes('#meeting=11111111-1111-4111-8111-111111111111')) throw new Error('Task fields wrong: ' + JSON.stringify(task));
  if (!(await card.locator('.mt-added').count())) throw new Error('Added mark expected');
  // Not added twice.
  await card.locator('[data-mt-hall]').click();
  const cnt = await page.evaluate((name) => data.find((p) => p.name === name).tasks.filter((t) => t.title === 'Подготовить договор').length, proj);
  if (cnt !== 1) throw new Error('Task must not be duplicated: ' + cnt);
  // Both links are set in Kanban without changing the source record.
  await card.locator('[data-mt-panel="links"] > summary').click();
  await card.getByLabel('Добавить проект',{exact:true}).selectOption(proj);
  const hint=card.locator('[data-mt-suggest]',{hasText:extra});
  assert((await hint.locator('..').textContent()).includes(evidence),'Hub hint must quote this meeting');
  assert(!(await card.locator('.mt-head').textContent()).includes(extra),'Suggestion is separate from project links');
  await hint.click();
  await card.locator('[data-mt-topic-add]').selectOption(strategy.id);
  assert.equal(globalThis.__patch,undefined,'Kanban project links do not write to Hub');
  await view.locator('#mtProj').selectOption(extra);
  assert.equal(await view.locator('.mt-card').count(),1,'Filter includes a Hub meeting via its second project');
  await view.locator('#mtProj').selectOption('');
  await page.evaluate((name) => { activeProject = name; switchView('tasks'); }, proj);
  await page.locator('#keyNotes .kn-head').click();
  await page.locator('#keyNotes [data-kn-meeting]', { hasText: 'Созвон с банком' }).waitFor();
  // Saved to the cloud state: which tasks were already put on the board.
  await page.evaluate(() => cloudWriteNow());
  await page.waitForTimeout(300);
  const st = globalThis.__lastState;
  const meta = (Array.isArray(st) ? st[0] : st)?.state?.projectMeta;
  if (!meta?.__meetings__?.hubAdded?.['11111111-1111-4111-8111-111111111111']?.includes('Подготовить договор')) throw new Error('hubAdded must be saved');
  await page.evaluate(()=>window.__meetings.open('mprior'));
  const local=view.locator('[data-mt="mprior"]');
  assert.equal(await local.locator('.mt-panel[open]').count(),0,'Existing local meeting starts compact');
  await local.locator('[data-mt-panel="links"] > summary').click();
  await local.locator('[data-mt-suggest]',{hasText:extra}).click();
  await local.locator('[data-mt-topic-add]').selectOption(strategy.id);
  await local.locator('[data-mt-topic-new]').click();
  await page.locator('.friendly-dialog input').fill('Работа с регионами');
  await page.locator('.friendly-dialog button[type="submit"]').click();
  const ids=await page.evaluate(()=>window.__meetings.get('mprior').topicIds);
  assert.equal(ids.length,2);
  await local.locator(`[data-mt-untopic="${ids[1]}"]`).click();
  await local.locator('[data-mt-panel="tasks"] > summary').click();
  await local.locator('#mtNewTask').fill('Неоконченная задача');
  await page.evaluate(()=>renderMeetings());
  assert.equal(await local.locator('#mtNewTask').inputValue(),'Неоконченная задача','Hub refresh must preserve a draft on the open card');
  await page.evaluate(()=>cloudWriteNow());
  olderThanWindow=true;
  await page.reload();
  await page.locator('.app').waitFor({state:'visible'});
  await page.getByRole('button',{name:'Сквозные темы',exact:true}).click();
  assert.equal(await page.locator('#noteMaterials [data-material-note]').count(),2,'A named topic also remains available without meetings');
  await topics.getByRole('searchbox',{name:'Найти тему'}).fill('СТРАТЕГ');
  assert.equal(await topics.locator('[data-material-note]').count(),1);
  await page.locator(`[data-material-meetings="${strategy.id}"]`).click();
  await view.locator('.mt-card.hub',{hasText:'Созвон с банком'}).waitFor();
  assert.equal(await view.locator('#mtTopic').inputValue(),strategy.id);
  assert.equal(await view.locator('.mt-card').count(),2,'One local and one older Hub meeting belong to the same material');
  const persisted=await page.evaluate(name=>({
    material:personalMaterials().find(m=>m.id==='topic-1'),
    hub:window.__meetings.get('11111111-1111-4111-8111-111111111111').projects,
    local:window.__meetings.get('mprior').projects,
    forProject:window.__meetings.forProject(name).map(m=>m.id),
  }),extra);
  assert.deepEqual(persisted.material,{...strategy,topic:true},'Original material, file, URL and old bindings unchanged');
  assert.deepEqual(persisted.hub,[proj,extra]);
  assert.deepEqual(persisted.local,[proj,extra],'Old singular project survived linking a second one');
  assert.deepEqual(persisted.forProject.sort(),['11111111-1111-4111-8111-111111111111','mprior']);
  // The separate, explicit Hub primary-project control still works.
  await view.locator('.mt-card.hub .mt-head').click();
  await card.locator('[data-mt-panel="links"] > summary').click();
  const patchResponse=page.waitForResponse(r=>r.request().method()==='PATCH'&&r.url().includes('/rest/v1/meetings'));
  await card.locator('[data-mt-hproj]').selectOption(proj);
  await patchResponse;
  assert.equal(globalThis.__patch.body.project_name,proj);
  assert(globalThis.__patch.q.includes('id=eq.11111111'));
  await view.locator('#mtTopic').selectOption(ids[1]);
  await view.getByText('По этой теме встреч не найдено.').waitFor();
  await view.locator('[data-mt-new]').click();
  assert.deepEqual(await page.evaluate(()=>window.__meetings.list()[0].projects),[],'A topic-only meeting needs no project');
  assert.deepEqual(await page.evaluate(()=>window.__meetings.list()[0].topicIds),[ids[1]]);
  await view.locator('#mtFilter').selectOption('plan');
  await view.locator('#mtFiles').setInputFiles({name:'Итоги января.txt',mimeType:'text/plain',buffer:Buffer.from('Принято решение по региону.')});
  await view.locator('.mt-card.open .mt-title',{hasText:'Итоги января'}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.__meetings.list()[0].topicIds),[ids[1]],'Imported meeting is filed under the current topic');
  await view.locator('#mtTopic').selectOption('');
  // Tokens: list and revoke.
  await page.evaluate(() => switchView('meetings'));
  await view.locator('.mt-tokens', { hasText: 'Рабочий ноутбук' }).waitFor();
  await view.locator('[data-mt-revoke]').click();
  await page.waitForTimeout(300);
  if (!String(globalThis.__revoked || '').includes('id=eq.tok-1')) throw new Error('DELETE of the token expected: ' + globalThis.__revoked);
  if (await view.locator('[data-mt-revoke]').count()) throw new Error('Revoked token must disappear');
  // Delete a Hub meeting.
  await view.locator('.mt-card.hub', { hasText: 'Планёрка' }).locator('.mt-head').click();
  await card.locator('[data-mt-panel="actions"] > summary').click();
  await view.locator('[data-mt-hdel]').click();
  await page.waitForTimeout(300);
  if (!String(globalThis.__del || '').includes('id=eq.22222222')) throw new Error('DELETE of the meeting expected');
  // «Разобрать с ИИ» знает, какие задачи из этой встречи уже на доске, и просит не создавать их заново.
  await page.evaluate(() => { window.__ai = { ask: (txt) => { window.__askedText2 = txt; } }; switchView('meetings'); });
  if (!(await view.locator('.mt-card.hub.open').count())) await view.locator('.mt-card.hub', { hasText: 'Созвон с банком' }).locator('.mt-head').click();
  await card.locator('[data-mt-panel="actions"] > summary').click();
  await view.locator('.mt-card.hub.open [data-mt-hai]').click();
  const asked2 = await page.evaluate(() => window.__askedText2 || '');
  if (!asked2.includes('Уже созданы на доске') || !asked2.includes('Подготовить договор')) throw new Error('Existing meeting tasks must be listed for the assistant: ' + asked2);
  // Объединение своей встречи (заметки) с записью из Meeting Hub.
  await page.evaluate(() => { const m = projectMeta.__meetings__ = projectMeta.__meetings__ || {}; m.list = m.list || []; m.list.push({ id: 'mloc1', title: 'Моя встреча с банком', date: '2026-10-27', time: '', status: 'planned', prep: 'Вопросы по тарифам', summary: 'Мои заметки', transcript: '', projects: [], tasks: [], created: Date.now() }); window.__meetings?.open?.('mloc1'); switchView('meetings'); });
  await view.locator('.mt-card.open[data-mt="mloc1"]').waitFor();
  await view.locator('[data-mt-panel="actions"] > summary').click();
  await view.locator('[data-mt-merge]').click();
  await page.locator('.friendly-dialog select').selectOption('11111111-1111-4111-8111-111111111111');
  await page.locator('.friendly-dialog button[type="submit"], .friendly-dialog .btn.primary').first().click();
  await page.waitForFunction(() => projectMeta.__meetings__.list.find((x) => x.id === 'mloc1')?.hubId, null, { timeout: 3000 });
  const mm = await page.evaluate(() => projectMeta.__meetings__.list.find((x) => x.id === 'mloc1'));
  if (!mm.summary.includes('Мои заметки') || !mm.summary.includes('Обсудили тарифы') || !mm.transcript.includes('Здравствуйте') || !mm.tasks.some((x) => x.title.startsWith('Подготовить договор')) || mm.status !== 'done') throw new Error('Merge result: ' + JSON.stringify(mm));
  if (await view.locator('.mt-card.hub', { hasText: 'Созвон с банком' }).count()) throw new Error('Merged Hub meeting must be hidden');
  if (mm.title !== 'Созвон с банком') throw new Error('Merged meeting takes the Meeting Hub title: ' + mm.title);
  assert.deepEqual(mm.topicIds,[strategy.id],'A merged Hub meeting remains reachable by topic');
  assert.deepEqual(mm.projects,[proj,extra]);
  // Подготовка сворачивается и остаётся свёрнутой после перерисовки.
  await view.locator('.mt-card[data-mt="mloc1"] .mt-head').click().catch(() => {});
  if (!(await view.locator('.mt-card[data-mt="mloc1"].open').count())) await view.locator('.mt-card[data-mt="mloc1"] .mt-head').click();
  await view.locator('[data-mt-panel="notes"] > summary').click();
  await view.locator('.mt-card.open details[data-mt-prep] > summary').click();
  if (await view.locator('.mt-card.open details[data-mt-prep]').evaluate((d) => d.open)) throw new Error('Prep block must collapse');
  await page.evaluate(() => { switchView('meetings'); });
  if (await view.locator('.mt-card.open details[data-mt-prep]').evaluate((d) => d.open)) throw new Error('Prep block stays collapsed after redraw');
  await view.locator('.mt-card.open details[data-mt-prep] > summary').click();
  if (!(await view.locator('.mt-card.open details[data-mt-prep]').evaluate((d) => d.open))) throw new Error('Prep block must expand');
  // Все задачи встречи — в один проект одним выбором.
  await page.evaluate(() => { projectMeta.__meetings__.list.push({ id: 'mlocal2', title: 'Много задач', date: '2026-10-28', time: '', status: 'done', prep: '', summary: '', transcript: '', projects: [], tasks: [{ id: 'k1', title: 'Первая из встречи', project: '', state: '' }, { id: 'k2', title: 'Вторая из встречи', project: '', state: '' }, { id: 'k3', title: 'Третья из встречи', project: '', state: '' }], created: Date.now() }); window.__meetings.open('mlocal2'); });
  await view.locator('.mt-card.open[data-mt="mlocal2"]').waitFor();
  await view.locator('[data-mt-panel="tasks"] > summary').click();
  await view.locator('select[data-mt-tallproj]').selectOption(proj);
  await page.waitForFunction((p) => projectMeta.__meetings__.list.find((x) => x.id === 'mlocal2').tasks.every((t) => t.project === p), proj, { timeout: 3000 });
  await view.locator('[data-mt-tall]').click();
  const inProj = await page.evaluate((name) => data.find((p) => p.name === name).tasks.filter((t) => /из встречи$/.test(t.title)).length, proj);
  if (inProj !== 3) throw new Error('All three tasks must land in the chosen project: ' + inProj);
  // Задача из встречи: ссылка с названием встречи, открывается в этом же окне.
  await page.evaluate(() => { const t = data.flatMap((p) => p.tasks).find((x) => x.title === 'Первая из встречи'); window.__linkTask = t.id; });
  await page.evaluate((p) => { activeProject = p; switchView('tasks'); renderAll(); openTask(window.__linkTask); }, proj);
  const lnk = page.locator('#dLinks a', { hasText: 'Встреча «Много задач»' });
  await lnk.waitFor({ timeout: 3000 });
  const pagesBefore = page.context().pages().length;
  await lnk.click();
  await view.locator('.mt-card.open[data-mt="mlocal2"]').waitFor({ timeout: 3000 });
  if (page.context().pages().length !== pagesBefore) throw new Error('Meeting link must open in the same window');
  // Phone.
  await page.setViewportSize({ width: 390, height: 800 });
  const fits = await page.evaluate(() => document.getElementById('meetingsView').scrollWidth <= document.getElementById('meetingsView').clientWidth + 1);
  if (!fits) throw new Error('Meetings view overflows on a phone');
  if (pageErrors.length) throw new Error('Page errors: ' + pageErrors.join('; '));
  console.log('Meetings Hub OK');
} finally {
  await browser.close();
  server.close();
}
