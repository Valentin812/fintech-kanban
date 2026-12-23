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

const T = (o) => ({ productId: 7, description: '', priority: 3, due: '', dueTime: '', dueTz: 'Asia/Yekaterinburg', assignee: 'Валентин', requester: 'Сергей Админ', protocolId: '', comments: 0, createdAt: '2026-10-27T08:00:00Z', updatedAt: '', archived: false, start: '', clTotal: 0, clDone: 0, checklist: null, ...o });
const crm = { calls: [], conflictNext: false, created: null, nextItem: 700, comments: [{ id: '800', task_id: '220', body: 'Ждём ответа банка', created_at: '2026-10-27T10:00:00Z', author_name: 'Сергей Админ', created_by: '104' }], sentKeys: new Map(), tasks: [
  T({ id: '220', title: 'Провести встречу', status: 'new', priority: 5, version: 3, protocolId: '35', comments: 1, start: '2026-10-26', due: '2026-10-30', clTotal: 2, clDone: 1, checklist: [{ id: '600', title: 'Позвонить', completed: true }, { id: '601', title: 'Согласовать время', completed: false }] }),
  T({ id: '221', title: 'Организовать встречу', status: 'active', version: 5, due: '2026-10-28', dueTime: '18:00' }),
  T({ id: '222', title: 'Отменённая', status: 'cancelled', version: 2 }),
] };
const listView = (t) => ({ ...t, checklist: null });
const sync = (t) => { t.clTotal = (t.checklist || []).length; t.clDone = (t.checklist || []).filter((i) => i.completed).length; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 8000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await wait(150); } throw new Error('Timeout waiting for condition'); }
try {
  const page = await browser.newPage({ timezoneId:'Asia/Yekaterinburg' });
  const pageErrors = [];
  const account = {
    id: '00000000-0000-4000-8000-000000000001',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'smoke@example.test',
    app_metadata: {},
    user_metadata: {},
  };
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if(url.origin===`http://127.0.0.1:${port}`)return route.continue();
    if(url.origin!=='https://vdlfdnhfiiltdyrucdtn.supabase.co')return route.abort();
    if (url.pathname === '/auth/v1/token' && request.method() === 'POST') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: 'mock-access-token',
          refresh_token: 'mock-refresh-token',
          token_type: 'bearer',
          expires_in: 3600,
          user: account,
        }),
      });
      return;
    }
    if (url.pathname === '/auth/v1/user' && request.method() === 'GET') {
      assert.ok(request.headers().authorization === 'Bearer mock-access-token', 'Restore the signed-in account after reload');
      return route.fulfill({ json: account });
    }
    if (url.pathname === '/rest/v1/kanban_state' && request.method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(crm.restore?[{state:crm.restore}]:[]) });
      return;
    }
    if ((url.pathname === '/rest/v1/telegram_inbox' || url.pathname === '/rest/v1/kanban_avatars') && request.method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      return;
    }
    if (url.pathname === '/rest/v1/shared_projects' && request.method() === 'GET') {
      await route.fulfill({ json: crm.shared?[{id:'team',name:'Общий',meta:{}}]:[] });
      return;
    }
    if(['/rest/v1/shared_tasks','/rest/v1/shared_project_members'].includes(url.pathname)&&request.method()==='GET')return route.fulfill({json:[]});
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
    if (url.pathname === '/functions/v1/crm-sync') {
      const b = JSON.parse(request.postData() || '{}');
      crm.calls.push(b);
      const ok = (o, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(o) });
      if (b.action === 'calendar') {
        await ok({accountId:b.accountId,crm:'ok',google:'off',events:[]});return;
      }
      if (b.action === 'reminder-seen') {
        if (b.productId !== 7 || b.id !== (crm.scenario?'616':'220')) throw new Error('Wrong CRM reminder');
        if (crm.rejectAck==='offline') return route.abort('internetdisconnected');
        if (crm.rejectAck) { await ok({error:'unavailable'},crm.rejectAck); return; }
        if (crm.invalidAck) { await ok({seen:-1}); return; }
        crm.notice = false;
        await ok({seen:crm.seen??2}); return;
      }
      if (b.action === 'pull' && crm.authBroken) { await ok({ error: 'CRM не приняла логин или пароль. Обновите данные для входа.', authFailed: true }, 502); return; }
      if (b.action === 'pull') {
        assert.equal(b.includeDay,true);
        if(crm.holdPull)await crm.holdPull;
        if(crm.scenario){await ok(crm.scenario(),crm.offline?502:200);return}
        const products=[7,8].map(id=>{
          const tasks=crm.tasks.filter(x=>x.productId===id&&!x.hidden).map(t=>crm.embedChecklist?t:listView(t));
          const delegatedIds=tasks.filter(x=>x.assigneeId&&x.assigneeId!=='101').map(x=>x.id);
          return {id,name:id===7?'Ремонты':'Продажи',complete:id===7||!crm.partial,tasks,
            mineIds:tasks.filter(x=>!delegatedIds.includes(x.id)||x.additional?.includes('101')).map(x=>x.id),
            delegatedIds,delegatedComplete:true,remindersComplete:true,
            reminders:id===7&&crm.notice?[{id:'220',sender:'Сергей',count:2,at:'2026-12-14T04:43:00Z'}]:[]};
        });
        await ok({ me: { id: '101', name: 'Валентин' }, crmUrl: 'https://crm.example.test', products }); return;
      }
      if (b.action === 'creds-status') { await ok({ configured: true, source: 'env', login: 'old-login', updatedAt: '', keyReady: true }); return; }
      if (b.action === 'creds-save') { crm.saved = b; if (b.password === 'wrong') { await ok({ error: 'CRM не приняла логин или пароль. Обновите данные для входа.', authFailed: true }, 400); return; } await ok({ ok: true, login: b.login }); return; }
      if (b.action === 'products') { await ok({ products: [{ id: 7, name: 'Ремонты' }, { id: 8, name: 'Продажи' }] }); return; }
      if (b.action === 'task') {
        const task=crm.tasks.find(x=>x.id===b.id&&x.productId===b.productId);
        if(!task)return ok({error:'Нет задачи'},404);
        await ok({task});return;
      }
      if (b.action === 'update') {
        const t = crm.tasks.find((x) => x.id === b.id&&x.productId===b.productId);
        if(crm.rejectUpdate)return ok({error:'Недоступно'},403);
        if(crm.holdUpdate)await crm.holdUpdate;
        if (crm.conflictNext) { crm.conflictNext = false; t.version++; t.title = 'Изменено в CRM'; await ok({ conflict: true, task: listView(t) }, 409); return; }
        if (b.base.version !== t.version) { await ok({ conflict: true, task: listView(t) }, 409); return; }
        const f = b.fields;
        if (f.title !== undefined) t.title = f.title;
        if (f.description !== undefined) t.description = f.description;
        if (f.status !== undefined) t.status = f.status;
        if (f.due !== undefined) t.due = f.due;
        if (f.start !== undefined) t.start = f.start;
        if (f.additionalAssigneeIds !== undefined) { t.additional = f.additionalAssigneeIds; t.additionalNames = f.additionalAssigneeIds.map((i) => ({ '102': 'Лена', '103': 'Андрей' }[i])); }
        t.version++;
        await ok({ task: listView(t) });
        return;
      }
      if (b.action === 'checklist') {
        const t = crm.tasks.find((x) => x.id === b.id);
        if (b.version !== t.version) { await ok({ conflict: true, task: t }, 409); return; }
        t.checklist = t.checklist || [];
        if (b.op === 'add') t.checklist.push({ id: String(crm.nextItem++), title: b.title, completed: false });
        if (b.op === 'set') t.checklist.find((i) => i.id === b.itemId).completed = !!b.completed;
        if (b.op === 'delete') t.checklist = t.checklist.filter((i) => i.id !== b.itemId);
        sync(t); t.version++;
        await ok({ task: t, duplicate: false });
        return;
      }
      if (b.action === 'comment') {
        const task = crm.tasks.find((x) => x.id === b.id);
        if (crm.sentKeys.has(b.requestKey)) { await ok({ comment: { id: crm.sentKeys.get(b.requestKey), body: b.body }, version: task.version, duplicate: true }); return; }
        const id = String(900 + crm.comments.length);
        crm.comments.push({ id, task_id: b.id, body: b.body, created_at: '2026-10-28T15:55:00Z', author_name: 'Валентин', created_by: '101' });
        crm.sentKeys.set(b.requestKey, id);
        task.version++; task.comments = (task.comments || 0) + 1;
        await ok({ comment: { id, body: b.body }, version: task.version, duplicate: false });
        return;
      }
      if (b.action === 'comments') { await ok({ comments: crm.comments.filter((c) => c.task_id === b.id).reverse().map((c) => ({ id: c.id, body: c.body, createdAt: c.created_at, author: c.author_name, by: c.created_by })) }); return; }
      if (b.action === 'operators') { await ok({ operators: [{ id: '102', name: 'Лена' }, { id: '103', name: 'Андрей' }] }); return; }
      if (b.action === 'create') {
        crm.created = b;
        const t = T({ id: '300', productId: b.productId, title: b.title, description: b.description, status: b.status, version: 1 + b.checklist.length, due: b.due, start: b.start, assignee: b.assignedTo === '102' ? 'Лена' : 'Валентин', assigneeId: b.assignedTo || '101', additional: b.additionalAssigneeIds || [], additionalNames: (b.additionalAssigneeIds || []).map((i) => ({ '102': 'Лена', '103': 'Андрей' }[i])), checklist: b.checklist.map((title, i) => ({ id: String(500 + i), title, completed: false })) });
        sync(t); crm.tasks.push(t);
        await ok({ task: t, duplicate: false, checklistFailed: false });
        return;
      }
      await ok({ error: 'unknown' }, 400);
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.locator('#authEmail').fill('smoke@example.test');
  await page.locator('#authPassword').fill('mock-password');
  await page.locator('#authSubmit').click();
  await page.locator('.app').waitFor({ state: 'visible' });
  await page.waitForTimeout(1500);
  if (crm.calls.length) throw new Error('No CRM calls until the integration is turned on');
  const ST = (id) => page.evaluate((i) => { const t = standaloneTasks.find((x) => x.crm && x.crm.id === i); return t ? JSON.parse(JSON.stringify(t)) : null; }, id);
  const syncNow = async () => { await until(() => page.evaluate(() => !window.__crm.state.busy)); await page.evaluate(() => window.__crm.sync(true)); await until(() => page.evaluate(() => !window.__crm.state.busy)); };
  // Подключение: задачи «мои» приходят в «Задачи без проекта», отдельный проект не создаётся.
  await page.evaluate(() => document.getElementById('crmConnectButton').click());
  await until(() => page.evaluate(() => standaloneTasks.length >= 2));
  await until(async () => (await ST('220'))?.checklist?.length === 2);
  if (await page.evaluate(() => data.some((p) => p.name.includes('Этажи') || p.name.includes('Ремонты')))) throw new Error('No CRM project must be created');
  const t220 = await ST('220'), t221 = await ST('221');
  if (await page.evaluate(() => standaloneTasks.length) !== 2 || await ST('222')) throw new Error('Cancelled task must not be imported');
  if (t220.status !== 'Очередь' || t221.status !== 'В работе' || t221.end !== '28.10.2026' || t220.source !== 'crm' || t220.owner !== 'Валентин') throw new Error('Mapping wrong: ' + JSON.stringify([t220, t221]));
  if (t220.start !== '26.10.2026' || t220.end !== '30.10.2026') throw new Error('Start date from CRM: ' + t220.start);
  if (t221.start !== '27.10.2026') throw new Error('Without start in CRM the created date is used: ' + t221.start);
  if (t220.checklist.map((i) => i.text + (i.done ? '+' : '-')).join('|') !== 'Позвонить+|Согласовать время-' || t220.checklist[0].cid !== '600') throw new Error('Checklist from CRM: ' + JSON.stringify(t220.checklist));
  if (t220.crm.pn !== 'Ремонты' || t220.crm.priority !== 5 || t221.crm.priority !== 3) throw new Error('Project name and priority must be stored for My Day');
  if (await page.evaluate(() => !projectMeta.__crm__?.enabled)) throw new Error('Enabled flag must be stored');
  if (crm.calls.some((c) => c.action === 'update' || c.action === 'checklist')) throw new Error('Nothing must be pushed back right after the pull: ' + JSON.stringify(crm.calls.filter((c) => c.action === 'update' || c.action === 'checklist')));
  await until(() => page.evaluate(() => !window.__crm.state.busy));
  const accuracy = await page.evaluate(() => {
    const names = new Set(['alex']);
    const mine = (aid, add, owner) => assignedToCurrentUser({owner, crm:{aid, add}}, names);
    const task = {end:'14.12.2026',crm:{dueTime:'10:00',dueTz:'Asia/Yekaterinburg'}};
    return [mine('101', [], 'A.'), mine('102', ['101'], 'B.'), !mine('102', [], 'Alex'),
      !taskPastDue(task,new Date('2026-12-14T04:59:00Z')),taskPastDue(task,new Date('2026-12-14T05:01:00Z')),
      !taskPastDue({end:task.end},new Date(2026,11,14,23,59))];
  });
  if (!accuracy.every(Boolean)) throw new Error('CRM assignment or deadline mismatch: '+accuracy);
  Object.assign(crm.tasks[1],{assigneeId:'102',assignee:'Лена',additional:['101'],additionalNames:['Яковлев В.'],requesterId:'101'});
  crm.notice = true;
  await syncNow();
  await page.locator('[data-my-delegated]').click();
  if (await page.locator('#myTasksView .mytask-row').count() !== 1 || !(await page.locator('#myTasksView .mytask-row').textContent()).includes(t221.title)) throw new Error('Delegated membership must use CRM selection');
  const crmPriority=page.locator('.mytask-row .priority-button');
  assert.equal(await crmPriority.getAttribute('aria-label'),'Приоритет в CRM: 3 из 5 · Обычный');
  await crmPriority.click();
  assert.equal(await page.locator('#workspaceMenu [data-priority]').count(),6,'Five personal priorities and the CRM default');
  assert.equal(await page.locator('#workspaceMenu a').getAttribute('href'),'https://crm.example.test/?task=221&product=7');
  const beforePriority=crm.calls.length;
  await page.locator('#workspaceMenu [data-priority="4"]').click();
  await syncNow();
  assert.equal(await crmPriority.getAttribute('aria-label'),'Мой приоритет: 4 из 5 · Высокий');
  assert.equal((await ST('221')).crm.priority,3,'CRM value is kept separately after sync');
  assert.ok(!crm.calls.slice(beforePriority).some(c=>c.action==='update'),'Changing my priority does not write to CRM');
  await page.locator('.mytask-row .ws-more').click();
  assert.equal(await page.locator('#workspaceMenu a').getAttribute('href'),'https://crm.example.test/?task=221&product=7');
  await page.keyboard.press('Escape');
  await page.locator('.mytask-row .ws-quick').click();
  assert.deepEqual(await page.evaluate(()=>[currentDrawerTask().crm.id,document.activeElement.id]),['221','newComment']);
  assert.equal(await page.locator('#dPriority').inputValue(),'4','Drawer shows the personal choice');
  await page.locator('#dPriority').selectOption('0');
  assert.equal(await crmPriority.getAttribute('aria-label'),'Приоритет в CRM: 3 из 5 · Обычный','Removing the override restores the CRM priority');
  await page.locator('#closeDrawer').click();
  assert.match(await page.locator('#workspaceFocus p').textContent(),/Сергей.*220/);
  await page.locator('#workspaceFocus button').first().click();
  assert.deepEqual(await page.evaluate(()=>[currentDrawerTask().crm.id,document.activeElement.id]),['220','newComment']);
  await page.locator('#closeDrawer').click();
  await page.setViewportSize({width:1000,height:700});
  assert.ok(await page.locator('#workspaceAside').isVisible() && await page.locator('#workspaceShade').isHidden(),'Inline assistant fits beside tasks on a small laptop');
  for(const width of [990,320]){
    await page.setViewportSize({width,height:720});
    await page.locator('#workspaceAside').waitFor({state:'hidden'});
    await page.locator('#workspaceToggle').click();
    await page.locator('#workspaceFocus').getByRole('button',{name:/Ответить/}).click();
    assert.deepEqual(await page.evaluate(()=>[currentDrawerTask().crm.id,document.activeElement.id]),['220','newComment']);
    assert.ok(await page.locator('#workspaceAside').isHidden()&&await page.locator('#workspaceShade').isHidden());
    await page.locator('#newComment').click({trial:true});
    await page.locator('#closeDrawer').click();
  }
  await page.setViewportSize({width:1280,height:850});
  await page.locator('[data-my-day="yes"]').click();
  const notice = page.locator('#myDayReminders');
  if (!(await notice.textContent()).includes('Сергей') || !(await notice.textContent()).includes('×2')) throw new Error('CRM reminder missing');
  assert.match(await notice.textContent(),/09:43/);
  assert.equal(crm.calls.filter(b=>b.action==='reminder-seen').length,0);
  await notice.locator('[data-day-open] .mini',{hasText:'CRM №220'}).click();
  assert.equal(await page.evaluate(()=>currentDrawerTask().crm.id),'220');
  await page.locator('#closeDrawer').click();
  assert.equal(crm.calls.filter(b=>b.action==='reminder-seen').length,0,'Opening the reminder by its task title does not acknowledge it');
  await notice.locator('[data-crm-reply]').click();
  assert.equal(await page.evaluate(()=>currentDrawerTask().crm.id),'220');
  await page.waitForFunction(()=>document.activeElement?.id==='newComment');
  await page.locator('#closeDrawer').click();
  assert.ok(await notice.locator('[data-crm-ack]').isVisible());
  for(const [status,message] of [[401,/Войдите в Канбан заново/],[415,/не подтвердила/],[429,/Слишком много запросов/],[502,/не подтвердила/],['offline',/не подтвердила/]]){
    crm.rejectAck=status;
    await notice.locator('[data-crm-ack]').click();
    await until(() => page.evaluate(() => !window.__crm.state.busy));
    assert.match(await page.locator('#toast').textContent(),message);
    assert.ok(await notice.locator('[data-crm-ack]:enabled').isVisible(),`Retry available after ${status}`);
  }
  crm.rejectAck = false;
  await notice.locator('[data-crm-ack]').click();
  await notice.locator('[data-crm-ack]').waitFor({state:'detached'});
  await page.locator('[data-my-day="no"]').click();
  crm.partial = true;
  await syncNow();
  if (!await page.locator('#crmLoadWarning').isVisible()) throw new Error('Missing partial sync warning');
  await page.locator('#crmLoadWarning').getByRole('button',{name:'Подробнее'}).click();
  assert.ok(await page.locator('#crmSyncInfo .ws-crm-panel').isVisible());
  assert.match(await page.locator('[data-crm-details]').textContent(),/Продажи/);
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#crmSyncInfo .ws-crm-panel').isHidden());
  crm.partial = false;
  await page.locator('#crmLoadWarning').getByRole('button',{name:'Повторить'}).click();
  await page.locator('#crmLoadWarning').waitFor({state:'hidden'});
  await page.locator('[data-my-filter="all"]').click();
  await page.evaluate(() => { standaloneTasks.push({id:990012,title:'Closed CRM fixture',status:'Готово',crm:{id:'fixture'}}); renderMyTasks(); });
  const crmFilter=page.locator('[data-crm-only]');
  await page.locator('.ws-expand-filters').click();
  await page.locator('#workspaceMenu').getByRole('button',{name:/^CRM · 2/}).click();
  assert.equal(await crmFilter.getAttribute('aria-pressed'),'true');
  assert.ok(await page.locator('#workspaceMenu').isHidden());
  const crmRows=page.locator('#myTasksView .mytask-row:visible');
  if (await crmRows.count() !== 2 || !(await crmFilter.textContent()).includes('CRM · 2') ||
       await page.locator('[data-my-filter="all"] .ws-count').textContent()!=='2') throw new Error('All + CRM counts open CRM tasks without a project and excludes completed tasks');
  await crmFilter.click();
  await page.evaluate(() => { standaloneTasks=standaloneTasks.filter(t=>t.id!==990012); });
  // Метка «внешняя CRM» в списке задач без проекта, фильтр и карточка.
  await page.evaluate(() => { switchView('inbox'); renderMyTasks(); });
  await page.locator('#myTasksView .crm-badge', { hasText: 'CRM №220' }).waitFor();
  if (await page.locator('#myTasksView .crm-badge', { hasText: 'Этажи' }).count()) throw new Error('Old name must not be shown');
  await page.evaluate(() => { standaloneTasks.push({ id: 9001, title: 'Личная', status: 'Очередь' }); renderMyTasks(); });
  if (await page.locator('#myTasksView .mytask-row:visible').count() !== 3) throw new Error('All three rows expected');
  if (!(await page.locator('.mytask-filter-buttons [data-crm-only]').count())) throw new Error('CRM must be in the quick filters row');
  await page.locator('[data-crm-only]').click();
  if (await page.locator('#myTasksView .mytask-row:visible').count() !== 2) throw new Error('Filter must hide non-CRM rows');
  await page.setViewportSize({width:320,height:680});
  await page.evaluate(()=>renderAll());
  const visibleFilters=count=>page.waitForFunction(expected=>{
    const bar=document.querySelector('.mytask-filter-buttons');
    const box=bar.getBoundingClientRect();
    const active=[...bar.querySelectorAll('[aria-pressed=true]')];
    return active.length===expected&&active.every(b=>{
      const r=b.getBoundingClientRect();
      return r.width>30&&r.left>=box.left-1&&r.right<=box.right+1&&r.top>=box.top-1&&r.bottom<=box.bottom+1;
    });
  },count,{timeout:3000});
  await visibleFilters(2);
  await page.setViewportSize({width:1280,height:850});
  await page.locator('[data-crm-only]').click();
  if (await page.locator('#myTasksView .mytask-row:visible').count() !== 3) throw new Error('Filter must show all again');
  await page.evaluate(() => { standaloneTasks = standaloneTasks.filter((t) => t.id !== 9001); });
  await page.evaluate((id) => openStandaloneTask(id), t220.id);
  const info = await page.locator('#crmInfo').textContent();
  if (!info.includes('№220') || !info.includes('протокол №35') || !info.includes('Сергей Админ') || !info.includes('Ремонты') || /важност/i.test(info)) throw new Error('Drawer info: ' + info);
  await page.evaluate(() => closeDrawer());
  // Изменения уходят в CRM: статус, срок, дата начала; у задачи с точным временем передаётся время.
  await page.evaluate(([a, b]) => { const x = standaloneTasks.find((t) => t.id === a), y = standaloneTasks.find((t) => t.id === b); x.status = 'В работе'; x.end = '05.11.2026'; x.start = '28.10.2026'; y.end = '30.10.2026'; save(); }, [t220.id, t221.id]);
  await until(() => crm.calls.filter((c) => c.action === 'update').length >= 2, 10000);
  const u220 = crm.calls.find((c) => c.action === 'update' && c.id === '220'), u221 = crm.calls.find((c) => c.action === 'update' && c.id === '221');
  if (u220.fields.status !== 'active' || u220.fields.due !== '2026-11-05' || u220.fields.start !== '2026-10-28' || u220.base.version !== 3 || u220.productId !== 7) throw new Error('Update 220: ' + JSON.stringify(u220));
  if (u221.fields.due !== '2026-10-30' || u221.base.dueTime !== '18:00' || u221.fields.status || u221.fields.start) throw new Error('Update 221: ' + JSON.stringify(u221));
  await until(async () => (await ST('220')).crm.version === 4);
  // Чек-лист карточки → CRM: отметка, новый пункт, удаление.
  await page.evaluate((id) => { const t = standaloneTasks.find((x) => x.id === id); t.checklist[1].done = true; t.checklist.push({ text: 'Подготовить зал', done: false }); t.checklist.splice(0, 1); save(); }, t220.id);
  await until(() => crm.calls.filter((c) => c.action === 'checklist').length >= 3, 12000);
  const ops = crm.calls.filter((c) => c.action === 'checklist').map((c) => c.op).sort().join(',');
  if (ops !== 'add,delete,set') throw new Error('Checklist ops: ' + ops);
  await until(async () => { const t = await ST('220'); return t.crm.version === crm.tasks[0].version && t.checklist.length === 2 && t.checklist.every((i) => i.cid); });
  const srv = crm.tasks[0].checklist.map((i) => i.title + (i.completed ? '+' : '-')).join('|');
  if (srv !== 'Согласовать время+|Подготовить зал-') throw new Error('Checklist in CRM: ' + srv);
  const addOp = crm.calls.find((c) => c.action === 'checklist' && c.op === 'add');
  if (addOp.title !== 'Подготовить зал' || !/^kanban-cl-/.test(addOp.requestKey)) throw new Error('Add op: ' + JSON.stringify(addOp));
  // Чек-лист CRM → карточка: отмечено и добавлено в CRM.
  crm.tasks[0].checklist[1].completed = true; crm.tasks[0].checklist.push({ id: '777', title: 'Из CRM', completed: false }); sync(crm.tasks[0]); crm.tasks[0].version++;
  await syncNow();
  await until(async () => (await ST('220')).checklist.length === 3);
  const cl = (await ST('220')).checklist;
  if (!cl[1].done || cl[2].text !== 'Из CRM' || cl[2].cid !== '777') throw new Error('Checklist pull: ' + JSON.stringify(cl));
  if (crm.calls.filter((c) => c.action === 'checklist').length !== 3) throw new Error('Pulled checklist must not be echoed back');
  crm.tasks[0].checklist[2].title='Переименовано в CRM';crm.tasks[0].version++;
  await syncNow();
  assert.equal((await ST('220')).checklist[2].text,'Переименовано в CRM','Same checklist size and completion count');
  assert.equal(crm.calls.filter(c=>c.action==='checklist').length,3);
  const beforePreview=crm.calls.length;
  crm.embedChecklist=true;
  crm.tasks[0].checklist[2].title='Пункты из списка';crm.tasks[0].version++;
  await syncNow();
  assert.equal((await ST('220')).checklist[2].text,'Пункты из списка');
  assert.deepEqual(crm.calls.slice(beforePreview).map(b=>b.action),['pull'],'Full preview needs no separate task request or write');
  const mergeItems=await page.evaluate(()=>{
    const t=structuredClone(standaloneTasks.find(t=>t.crm.id==='220'));
    t.checklist[2].done=true;
    t.checklist.push({text:'Локальный пункт',done:false});
    const remote=t.checklist.slice(0,3).map(i=>({id:i.cid,title:i.csnap.text,completed:i.csnap.done}));
    remote[2].title='Согласовать договор';
    window.__crm.mergeCl(t,{checklist:remote,clTotal:3,clDone:2,version:t.crm.version+1});
    return t.checklist.slice(2).map(i=>[i.text,i.done,i.csnap?.done??null]);
  });
  assert.deepEqual(mergeItems,[['Согласовать договор',true,false],['Локальный пункт',false,null]]);
  crm.embedChecklist=false;
  // Задача, связанная до появления комментариев (без sent/cids/cseen), не ломает синхронизацию.
  await page.evaluate((id) => { const x = standaloneTasks.find((q) => q.id === id); delete x.crm.sent; delete x.crm.cids; delete x.crm.cseen; x.comment = ''; }, t221.id);
  await syncNow();
  await wait(500);
  if (await page.evaluate(() => document.body.textContent.includes('Cannot read properties'))) throw new Error('Legacy linked task must not break the sync');
  // Комментарии из CRM подтягиваются в задачу.
  await until(async () => ((await ST('220')).comment || '').includes('Сергей Админ: Ждём ответа банка'));
  // Комментарий из канбана уходит в CRM один раз, версия задачи обновляется.
  await page.evaluate((id) => { const t = standaloneTasks.find((x) => x.id === id); t.comment = (t.comment ? t.comment + '\n\n' : '') + '28.10.2026, 20:50:12 — Договорился на пятницу'; save(); }, t220.id);
  await until(() => crm.comments.some((c) => c.body === 'Договорился на пятницу'), 10000);
  await wait(1500);
  const sent = crm.calls.filter((c) => c.action === 'comment');
  if (sent.length !== 1 || sent[0].id !== '220' || sent[0].productId !== 7 || !/^[A-Za-z0-9_-]{12,128}$/.test(sent[0].requestKey)) throw new Error('Comment push: ' + JSON.stringify(sent));
  if (crm.comments.filter((c) => c.body === 'Ждём ответа банка').length !== 1) throw new Error('Pulled comment must not be echoed back');
  const after = await ST('220');
  if (after.comment.split('\n\n').length !== 2 || after.crm.version !== crm.tasks[0].version) throw new Error('Version/comments after push: ' + JSON.stringify([after.crm.version, crm.tasks[0].version]));
  // Трёхстороннее слияние: в CRM поменяли название, у нас — описание; оба изменения сохраняются.
  const merged = await page.evaluate((id) => { const t = standaloneTasks.find((x) => x.id === id); t.description = 'Локальная заметка'; window.__crm.merge(t, { ...t.crm, id: '220', productId: 7, title: 'Новое из CRM', description: '', status: 'active', due: '2026-11-05', start: '2026-10-28', version: 99 }); return { title: t.title, description: t.description, diff: window.__crm.diff(t) }; }, t220.id);
  if (merged.title !== 'Новое из CRM' || merged.description !== 'Локальная заметка' || merged.diff?.description !== 'Локальная заметка' || merged.diff.title) throw new Error('Merge: ' + JSON.stringify(merged));
  await page.evaluate((id) => { const t = standaloneTasks.find((x) => x.id === id); t.description = ''; t.title = 'Провести встречу'; window.__crm.merge(t, { id: '220', productId: 7, title: 'Провести встречу', description: '', status: 'active', due: '2026-11-05', start: '2026-10-28', version: crm_version() }); function crm_version() { return t.crm.version; } }, t220.id);
  // Конфликт версии: CRM вернула 409 — подтягиваем свежую версию.
  crm.conflictNext = true;
  await page.evaluate((id) => { const t = standaloneTasks.find((x) => x.id === id); t.title = 'Локальное название'; save(); }, t221.id);
  await until(async () => (await ST('221')).title === 'Изменено в CRM', 10000);
  assert.equal((await ST('221')).crm.drafts.title,'Локальное название','Preserve local variant on a simultaneous edit');
  // Личная задача CRM, которой нет в общем списке, остаётся связанной: карточку проверяем напрямую.
  crm.tasks.push(T({ id: '230', title: 'Личная в CRM', status: 'active', version: 2, hidden: true }));
  await page.evaluate(() => { standaloneTasks.push({ id: 9200, title: 'Личная в CRM', status: 'В работе', start: '', end: '', crm: { id: '230', productId: 7, version: 1, sent: [], cids: [], cseen: 0, cl: { ids: [], tot: 0, done: 0 }, cancelled: false, snap: { title: 'Личная в CRM', description: '', status: 'В работе', end: '', start: '' } } }); });
  await syncNow();
  await wait(800);
  const hid = await ST('230');
  if (hid.crm.gone || hid.crm.cancelled || hid.crm.st !== 'active') throw new Error('Hidden personal task must stay linked: ' + JSON.stringify(hid.crm));
  // Отменена в CRM — «Готово», но не в архиве; снята с меня — остаётся, помечена, ничего не удаляется.
  crm.tasks = crm.tasks.filter((t) => t.id !== '220');
  crm.tasks.find((t) => t.id === '221').status = 'cancelled';
  crm.tasks.find((t) => t.id === '221').version++;
  await syncNow();
  await until(async () => (await ST('221')).crm.cancelled && (await ST('220')).crm.gone);
  const c221 = await ST('221'), c220 = await ST('220');
  if (c221.status !== 'Готово' || c221.archived || c220.archived || c221.crm.why !== 'cancelled') throw new Error('Cancelled/gone must not be archived before asking: ' + JSON.stringify([c221.status, c221.archived, c220.archived]));
  await page.evaluate((id) => openStandaloneTask(id), c221.id);
  const cinfo = await page.locator('#crmInfo').textContent();
  if (!cinfo.includes('отменена в CRM') || !cinfo.includes('статус в CRM: отменена')) throw new Error('Drawer must show the CRM state: ' + cinfo);
  await page.evaluate(() => closeDrawer());
  if (await page.evaluate(() => standaloneTasks.filter((t) => t.crm).length) < 3) throw new Error('Tasks must not be deleted');
  // Приложение спрашивает, что делать с закрытой в CRM карточкой.
  const ask = page.locator('.friendly-dialog', { hasText: 'Задача закрыта в CRM' });
  await ask.waitFor();
  // Окно только про отменённую (221); удалённая в CRM (220) не вызывает вопроса.
  const first = (await ask.locator('.mini').textContent());
  if (!first.includes('№221')) throw new Error('Only the cancelled task asks: ' + first);
  await ask.locator('[name=f0]').selectOption('archive');
  await ask.locator('button[type=submit]').click();
  await wait(1200);
  if (await page.locator('.friendly-dialog', { hasText: 'Задача закрыта в CRM' }).count()) throw new Error('Deleted-in-CRM task must not trigger a prompt');
  const arch = await page.evaluate(() => standaloneTasks.filter((t) => t.archived).map((t) => ({ id: t.crm?.id, status: t.status, completed: !!t.completedAt })));
  if (arch.length !== 1 || arch[0].id !== '221' || arch[0].status !== 'Готово' || !arch[0].completed) throw new Error('Exactly the cancelled card archived: ' + JSON.stringify(arch));
  const g220 = await ST('220');
  if (!g220?.crm?.gone || g220.archived) throw new Error('Deleted task stays linked and marked: ' + JSON.stringify(g220));
  // Метка и фильтр «Нет в CRM» в «Мои задачи».
  await page.evaluate(() => switchView('mytasks'));
  await page.locator('[data-crm-gone]').waitFor({ timeout: 5000 });
  if (!(await page.locator('[data-crm-gone]').textContent()).includes('Нет в CRM · 1')) throw new Error('Filter must count deleted tasks');
  // Завершённые задачи не попадают в счётчики «новых» и «Нет в CRM».
  const crmTxt = async () => (await page.locator('[data-crm-only]').textContent()) + '|' + (await page.locator('[data-crm-gone]').textContent());
  const beforeTxt = await crmTxt();
  await page.evaluate(() => { standaloneTasks.push({ id: 9300, title: 'Готово и пропало', status: 'Готово', start: '', end: '', crm: { id: '290', version: 1, gone: true, why: '', seen: false, sent: [], cids: [], cseen: 0, cl: { ids: [], tot: 0, done: 0 }, cancelled: false } }); switchView('inbox'); switchView('mytasks'); });
  await page.locator('[data-crm-gone]').waitFor({ timeout: 5000 });
  const afterTxt = await crmTxt();
  if (afterTxt.replace(/CRM · \d+/, 'CRM · N') !== beforeTxt.replace(/CRM · \d+/, 'CRM · N') || !afterTxt.includes('Нет в CRM · 1')) throw new Error('Done tasks must not change badges: ' + beforeTxt + ' -> ' + afterTxt);
  await page.evaluate(() => { standaloneTasks.splice(standaloneTasks.findIndex((t) => t.id === 9300), 1); switchView('inbox'); switchView('mytasks'); });
  await page.locator('[data-crm-gone]').click();
  const shown = await page.evaluate(() => [...document.querySelectorAll('#myTasksView .mytask-row')].filter((r) => r.style.display !== 'none').length);
  if (shown !== 1) throw new Error('Filter must leave only the deleted task, got ' + shown);
  if (!(await page.locator('#myTasksView .crm-badge.off', { hasText: 'нет в CRM' }).count())) throw new Error('Badge must say «нет в CRM»');
  await page.setViewportSize({width:320,height:680});
  await page.locator('.ws-expand-filters').click();
  await page.locator('#workspaceMenu').getByRole('button',{name:/^CRM ·/}).click();
  await page.locator('.ws-expand-filters').click();
  await page.locator('#workspaceMenu').getByRole('button',{name:/Закреплённые/}).click();
  await visibleFilters(3);
  await page.locator('[data-crm-only]').click();
  await page.locator('[data-crm-gone]').click();
  await page.setViewportSize({width:1280,height:850});
  await page.evaluate(() => switchView('inbox'));
  if (await page.evaluate(() => !standaloneTasks.some((t) => t.title === 'Организовать встречу' || t.title === 'Изменено в CRM') && !standaloneTasks.some((t) => t.title === 'Провести встречу'))) throw new Error('Cards must not be deleted');
  // Завершили сами в канбане, CRM заархивировала — окно вопроса не появляется.
  await page.evaluate(() => { standaloneTasks.push({ id: 9400, title: 'Закрою сам', status: 'В работе', start: '', end: '', crm: { id: '240', productId: 7, version: 1, sent: [], cids: [], cseen: 0, cl: { ids: [], tot: 0, done: 0 }, cancelled: false, snap: { title: 'Закрою сам', description: '', status: 'В работе', end: '', start: '' } } }); });
  crm.tasks.push(T({ id: '240', title: 'Закрою сам', status: 'active', version: 1 }));
  await page.evaluate(() => { standaloneTasks.find((t) => t.id === 9400).status = 'Готово'; save(); });
  await until(() => crm.calls.some((c) => c.action === 'update' && c.id === '240' && c.fields.status === 'done'), 10000);
  crm.tasks.find((x) => x.id === '240').archived = true; crm.tasks = crm.tasks.filter((x) => x.id !== '240');
  crm.tasks.push(T({ id: '240', title: 'Закрою сам', status: 'done', version: 3, archived: true, hidden: true }));
  await syncNow();
  await wait(1500);
  if (await page.locator('.friendly-dialog', { hasText: 'Задача закрыта в CRM' }).count()) throw new Error('No prompt for a closure made in the kanban');
  if (!(await ST('240')).crm.asked) throw new Error('Own closure is marked as handled');
  // Объединение имён: после слияния ответственный из CRM не возвращается к старому имени.
  crm.tasks.push(T({ id: '270', title: 'Имя из CRM', status: 'active', version: 1, assignee: 'Лимарь А.' }));
  await syncNow();
  await until(async () => (await ST('270')).owner === 'Лимарь А.', 10000);
  await page.evaluate(() => { members.push({ name: 'Лимарь Андрей', email: '', linked: true }); mergePeople('Лимарь А.', 'Лимарь Андрей', 'Лимарь Андрей'); save(); });
  crm.tasks.find((x) => x.id === '270').version = 2; crm.tasks.find((x) => x.id === '270').title = 'Имя из CRM 2';
  await syncNow();
  await until(async () => (await ST('270')).title === 'Имя из CRM 2', 10000);
  if ((await ST('270')).owner !== 'Лимарь Андрей') throw new Error('Owner must keep merged name: ' + (await ST('270')).owner);
  // Новая задача без проекта: календарь у срока и галочка «Передать во внешнюю CRM».
  await page.evaluate(() => openStandaloneTaskCreate());
  if (!(await page.locator('#standaloneTaskModal .date-btn').count())) throw new Error('Calendar button missing for due date');
  await page.locator('#standaloneCrm').waitFor({ state: 'visible' });
  await page.fill('#standaloneTitle', 'Из окна создания');
  await page.locator('#standaloneCrm').check();
  assert.equal(await page.locator('#standalonePriority').inputValue(),'0','CRM supplies the initial priority unless I choose my own');
  await page.locator('#standalonePriority').selectOption('4');
  await page.click('#confirmStandaloneTask');
  await until(() => page.locator('.friendly-dialog').count());
  assert.equal(await page.evaluate(()=>currentDrawerTask().priority),4,'A task created for CRM keeps my choice in Kanban');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { document.querySelectorAll('.friendly-dialog').forEach((d) => d.closest('.modal,.friendly-back,body>div')?.remove()); });
  await page.locator('#closeDrawer').click();
  const projectName=await page.evaluate(()=>data.find(p=>!p.shared).name);
  const beforeCreate=crm.calls.length;
  await page.locator('#addInboxTask').click();
  await page.locator('#standaloneProject').selectOption(projectName);
  await page.locator('#standaloneTitle').fill('Передача проектной задачи');
  await page.locator('#standaloneCrm').check();
  await page.locator('#confirmStandaloneTask').click();
  await page.locator('.friendly-dialog').waitFor();
  assert.deepEqual(await page.evaluate(()=>[activeProject,currentDrawerTask().title,selectedStandaloneId]),[projectName,'Передача проектной задачи',null]);
  await page.keyboard.press('Escape');
  await page.locator('#closeDrawer').click();
  assert.ok(!crm.calls.slice(beforeCreate).some(b=>b.action==='create'),'No CRM task until confirmed');
  // Удаление карточки: задача в CRM отменяется, карточка не возвращается.
  crm.tasks.push(T({ id: '260', title: 'Удалить с CRM', status: 'active', version: 1 }));
  await page.evaluate(() => { standaloneTasks.push({ id: 9600, title: 'Удалить с CRM', status: 'В работе', start: '', end: '', crm: { id: '260', productId: 7, version: 1, st: 'active', sent: [], cids: [], cseen: 0, cl: { ids: [], tot: 0, done: 0 }, cancelled: false, snap: { title: 'Удалить с CRM', description: '', status: 'В работе', end: '', start: '' } } }); });
  await page.evaluate(() => openStandaloneTask(9600));
  await page.locator('#deleteTask').click();
  let releaseDelete;
  crm.holdUpdate=new Promise(resolve=>{releaseDelete=resolve});
  try{
    await page.locator('.friendly-dialog .btn.primary').click();
    await until(() => crm.calls.some((c) => c.action === 'update' && c.id === '260' && c.fields.status === 'cancelled'));
    await page.locator('#closeDrawer').click();
    await page.evaluate(name=>{
      const task=data.find(p=>p.name===name).tasks.find(t=>t.title==='Передача проектной задачи');
      openMyDayTask(name,task.id);
    },projectName);
  }finally{releaseDelete();crm.holdUpdate=null}
  await until(() => page.evaluate(() => !standaloneTasks.some((x) => x.id === 9600)));
  assert.equal(await page.evaluate(()=>currentDrawerTask()?.title),'Передача проектной задачи','Delayed deletion must not affect a different card opened in the meantime');
  await page.locator('#closeDrawer').click();
  // Кнопки в карточке: «Выполнено» и «Отмена» закрывают задачу в CRM, карточка остаётся.
  crm.tasks.push(T({ id: '250', title: 'Закрыть кнопкой', status: 'active', version: 1 }), T({ id: '251', title: 'Отменить кнопкой', status: 'active', version: 1 }));
  await page.evaluate(() => { const mk = (id, cid, title) => ({ id, title, status: 'В работе', start: '', end: '', crm: { id: cid, productId: 7, version: 1, st: 'active', sent: [], cids: [], cseen: 0, cl: { ids: [], tot: 0, done: 0 }, cancelled: false, snap: { title, description: '', status: 'В работе', end: '', start: '' } } }); standaloneTasks.push(mk(9500, '250', 'Закрыть кнопкой'), mk(9501, '251', 'Отменить кнопкой')); });
  await page.evaluate(() => openStandaloneTask(9500));
  await page.locator('[data-crm-done]').click();
  await until(() => crm.calls.some((c) => c.action === 'update' && c.id === '250' && c.fields.status === 'done'));
  await until(() => page.evaluate(() => { const t = standaloneTasks.find((x) => x.id === 9500); return t.status === 'Готово' && t.crm.mine === true && !t.archived; }));
  if (await page.locator('[data-crm-done]').count()) throw new Error('Buttons are gone once the task is done in CRM');
  await page.evaluate(() => closeDrawer());
  await page.evaluate(() => openStandaloneTask(9501));
  await page.locator('[data-crm-cancel]').click();
  await page.locator('.friendly-dialog .btn.primary').click();
  await until(() => crm.calls.some((c) => c.action === 'update' && c.id === '251' && c.fields.status === 'cancelled'));
  await until(() => page.evaluate(() => { const t = standaloneTasks.find((x) => x.id === 9501); return t.status === 'Готово' && t.crm.cancelled === true && t.crm.mine === true && !t.archived; }));
  await wait(1200);
  if (await page.locator('.friendly-dialog', { hasText: 'Задача закрыта в CRM' }).count()) throw new Error('No prompt after closing from the kanban');
  await page.evaluate(() => closeDrawer());
  // Новое из CRM: синяя точка и блок сверху; снимается при открытии; «изменена» — оранжевая точка, наши правки не считаются.
  crm.tasks.push(T({ id: '280', title: 'Свежая из CRM', status: 'active', version: 1, createdAt: new Date().toISOString() }));
  await syncNow();
  await until(async () => (await ST('280')).crm.seen === false, 10000);
  await page.evaluate(() => { window.myTasksFilter = 'focus'; switchView('mytasks'); });
  await page.locator('#myTasksView .mytask-group-crmnew .mytask-row', { hasText: 'Свежая из CRM' }).waitFor({ timeout: 5000 });
  if (await page.evaluate(() => document.querySelector('#myTasksView .mytask-group h4').textContent.indexOf('Новое из CRM') < 0)) throw new Error('Fresh block must be first');
  await page.locator('#myTasksView .mytask-row', { hasText: 'Свежая из CRM' }).locator('.crm-fresh:not(.upd)').waitFor();
  await page.locator('#dayNav').click();
  const dayNews=page.locator('.myday-new [data-day-task]');
  const news280=dayNews.filter({hasText:'Свежая из CRM'});
  assert.equal(await news280.count(),1,'Unseen CRM task already in progress, without a deadline');
  assert.ok(await news280.locator('.crm-fresh:not(.upd)').isVisible());
  assert.equal((await ST('280')).crm.seen,false,'Visiting My Day does not mark new tasks as read');
  const dayTotal=await page.locator('#dayUnique').textContent();
  await news280.locator('.mytask-title').click();
  assert.equal(await page.evaluate(()=>currentDrawerTask().crm.id),'280');
  await until(async () => (await ST('280')).crm.seen === true, 5000);
  await page.evaluate(() => closeDrawer());
  assert.equal(await news280.count(),0);
  assert.equal(await page.locator('.myday-inbox [data-day-task]',{hasText:'Свежая из CRM'}).count(),1);
  assert.equal(await page.locator('#dayUnique').textContent(),dayTotal,'An inbox task listed in two sections counts once');
  await page.locator('#myTasksNav').click();
  // Наша правка заголовка, вернувшаяся из CRM, не помечает «изменена».
  await page.evaluate((id) => { const t = standaloneTasks.find((x) => x.id === id); t.title = 'Моя правка 280'; save(); }, (await ST('280')).id);
  await until(() => crm.calls.some((c) => c.action === 'update' && c.id === '280' && c.fields.title === 'Моя правка 280'), 10000);
  await wait(800);
  if ((await ST('280')).crm.upd) throw new Error('Own edit must not mark the task as changed');
  // Изменение в CRM — «изменена».
  const c280 = crm.tasks.find((x) => x.id === '280'); c280.title = 'Правка из CRM'; c280.version += 5;
  await syncNow();
  await until(async () => (await ST('280')).crm.upd === true, 10000);
  await page.evaluate(() => { window.myTasksFilter = 'focus'; switchView('mytasks'); });
  await page.locator('#myTasksView .mytask-row', { hasText: 'Правка из CRM' }).locator('.crm-fresh.upd').waitFor({ timeout: 5000 });
  await page.locator('#dayNav').click();
  assert.ok(await dayNews.filter({hasText:'Правка из CRM'}).locator('.crm-fresh.upd').isVisible());
  await page.locator('#myTasksNav').click();
  await page.locator('[data-crm-seen-all]').click();
  await until(async () => (await ST('280')).crm.upd === false, 5000);
  await page.locator('#dayNav').click();
  assert.equal(await dayNews.filter({hasText:'Правка из CRM'}).count(),0,'Viewing updates in My Tasks clears them in My Day');
  await page.locator('#myTasksNav').click();
  // Метка на своей карточке: проект CRM → исполнитель → задача создаётся в CRM со статусом, сроками и чек-листом.
  await page.evaluate(() => { standaloneTasks.push({ id: 9100, title: 'Сверить смету', start: '20.10.2026', end: '10.11.2026', status: 'В работе', owner: '', description: 'Материалы и работы', comment: '', checklist: [{ text: 'Материалы', done: false }, { text: 'Работы', done: true }] }); openStandaloneTask(9100); });
  await page.locator('[data-crm-attach]').click();
  let dlg = page.locator('.friendly-dialog');
  await dlg.waitFor();
  await dlg.locator('[name=f0]').selectOption('8');
  await dlg.locator('button[type=submit]').click();
  await dlg.locator('[name=f0]').selectOption('102');
  if (!(await dlg.locator('input[name=f1][value="102"]').isDisabled())) throw new Error('The main assignee must not be selectable as additional');
  await dlg.locator('input[name=f1][value="103"]').check();
  // Создание и последующая сверка — одна операция для кнопок в карточке.
  let releaseCreatePull;
  crm.holdPull=new Promise(resolve=>{releaseCreatePull=resolve});
  try{
    await page.locator('.friendly-dialog button[type=submit]').click();
    await until(() => !!crm.created);
    const add=page.locator('#crmInfo [data-crm-add]');
    await add.waitFor();
    assert.ok(await add.isDisabled(),'Assignees must not flash enabled immediately after creation');
    await until(()=>crm.calls.slice(crm.calls.indexOf(crm.created)+1).some(c=>c.action==='pull'));
    assert.ok(await add.isDisabled(),'The card is still synchronizing with CRM');
  }finally{releaseCreatePull();crm.holdPull=null}
  const cr = crm.created;
  if (cr.title !== 'Сверить смету' || cr.productId !== 8 || cr.assignedTo !== '102' || JSON.stringify(cr.additionalAssigneeIds) !== '["103"]' || cr.due !== '2026-11-10' || cr.start !== '2026-10-20' || cr.status !== 'active' || cr.description !== 'Материалы и работы' || cr.checklist.join('|') !== 'Материалы|Работы' || !/^[A-Za-z0-9_-]{12,128}$/.test(cr.requestKey)) throw new Error('Create: ' + JSON.stringify(cr));
  await until(async () => !!(await ST('300')));
  const n300 = await ST('300');
  if (n300.crm.pn !== 'Продажи' || n300.owner !== 'Лена, Андрей' || n300.checklist.map((i) => i.cid).join(',') !== '500,501' || n300.source !== 'crm') throw new Error('Linked after create: ' + JSON.stringify(n300));
  await until(async () => (await page.locator('#crmInfo').textContent()).includes('№300'));
  if (!(await page.locator('#crmInfo').textContent()).includes('доп. ответственные: Андрей')) throw new Error('Additional assignees must be shown in the CRM block');
  // Изменить состав доп. ответственных из карточки: снять Андрея.
  await page.locator('[data-crm-add]').click();
  await page.locator('.friendly-dialog input[name=f0][value="103"]').uncheck();
  // Фоновое обновление между выбором людей и нажатием «Сохранить» не теряет форму.
  await until(()=>page.evaluate(()=>!window.__crm.state.busy));
  let releaseDialogPull;
  crm.holdPull=new Promise(resolve=>{releaseDialogPull=resolve});
  try{
    const request=page.waitForRequest(r=>r.url().endsWith('/crm-sync')&&r.postDataJSON()?.action==='pull');
    await page.evaluate(()=>{window.syncWithDialog=window.__crm.sync(true)});
    await request;
    assert.ok(await dlg.locator('button[type=submit]').isDisabled());
    await dlg.locator('form').evaluate(f=>f.requestSubmit());
    assert.ok(await dlg.isVisible()&&!await dlg.locator('input[value="103"]').isChecked());
  }finally{releaseDialogPull();crm.holdPull=null}
  await page.evaluate(()=>window.syncWithDialog);
  await page.locator('.friendly-dialog button[type=submit]').click();
  await until(() => crm.calls.some((c) => c.action === 'update' && c.id === '300' && JSON.stringify(c.fields.additionalAssigneeIds) === '[]'));
  await until(async () => (await ST('300')).owner === 'Лена');
  // Отметка, поставленная локально до отправки, уходит следующим шагом (в CRM пункты создаются невыполненными).
  await until(() => crm.calls.some((c) => c.action === 'checklist' && c.op === 'set' && c.itemId === '501' && c.completed === true), 12000);
  // Снять метку: выбор «Отмена», задача в CRM закрыта, карточка остаётся без связи.
  await page.locator('[data-crm-detach]').click();
  await page.locator('.friendly-dialog [name=f0]').selectOption('cancelled');
  await page.locator('.friendly-dialog button[type=submit]').click();
  await until(() => crm.calls.some((c) => c.action === 'update' && c.id === '300' && c.fields.status));
  const un = crm.calls.find((c) => c.action === 'update' && c.id === '300' && c.fields.status);
  if (un.fields.status !== 'cancelled' || un.productId !== 8) throw new Error('Detach update: ' + JSON.stringify(un));
  await until(() => page.evaluate(() => { const t = standaloneTasks.find((x) => x.id === 9100); return !!t && !t.crm && !t.source; }));
  if (await page.evaluate(() => standaloneTasks.find((x) => x.id === 9100).checklist.some((i) => i.cid || i.csnap))) throw new Error('Checklist links must be removed');
  if (!(await page.locator('[data-crm-attach]').count())) throw new Error('Label button must be available again after detaching');
  await page.evaluate(() => closeDrawer());
  // Старые проекты «Этажи · …»: задачи переезжают в «Мои задачи», проекты убираются, остальные данные не теряются.
  await page.evaluate(() => { data.push({ name: 'Этажи · Старый', tasks: [{ id: 9300, title: 'Старая из CRM', status: 'Очередь', comment: '28.10.2026, 10:00:00 — привет', checklist: [{ text: 'п1', done: false, cid: '1', csnap: { text: 'п1', done: false } }], crm: { id: '231', productId: 7, version: 1, sent: [], cids: [], cseen: 0, cancelled: false, snap: { title: 'Старая из CRM', description: '', status: 'Очередь', end: '', start: '' } } }, { id: 9301, title: 'Локальная в проекте', status: 'В работе' }] }); projectMeta['Этажи · Старый'] = { crm: { productId: 7 } }; });
  crm.tasks.push(T({ id: '231', title: 'Старая из CRM', status: 'new', version: 1 }));
  await syncNow();
  const mv = page.locator('.friendly-dialog', { hasText: 'Перенести задачи CRM' });
  await mv.waitFor();
  await mv.locator('.btn.primary').click();
  await until(() => page.evaluate(() => !data.some((p) => p.name === 'Этажи · Старый')));
  const moved = await page.evaluate(() => ({ crm: standaloneTasks.find((t) => t.id === 9300), loc: standaloneTasks.find((t) => t.title === 'Локальная в проекте'), meta: 'Этажи · Старый' in projectMeta }));
  if (!moved.crm || moved.crm.crm.id !== '231' || !moved.crm.comment.includes('привет') || moved.crm.checklist[0].cid !== '1' || !moved.loc || moved.meta) throw new Error('Legacy move: ' + JSON.stringify(moved));
  // Отключение: синхронизация останавливается.
  await page.evaluate(() => document.getElementById('crmConnectButton').click());
  await page.locator('.friendly-dialog .btn.primary').click();
  const before = crm.calls.length;
  await page.evaluate(() => { standaloneTasks.find((t) => t.crm).title = 'После отключения'; save(); });
  await page.waitForTimeout(5000);
  if (crm.calls.length !== before) throw new Error('No CRM calls after turning off');
  // Логин и пароль CRM вводятся в приложении.
  await page.evaluate(() => switchView('inbox'));
  await page.evaluate(() => { projectMeta.__crm__ = { enabled: true }; });
  crm.authBroken = true;
  await page.evaluate(() => window.__crm.sync(true));
  await page.waitForFunction(() => document.getElementById('crmCredsButton')?.textContent.includes('нужно обновить'), null, { timeout: 5000 });
  // Окно вопроса про отменённую задачу из предыдущих шагов теста не относится к этой проверке.
  await page.waitForTimeout(900);
  await page.evaluate(() => document.querySelectorAll('.friendly-dialog').forEach((d) => d.remove()));
  await page.evaluate(() => document.getElementById('crmCredsButton').click());
  await page.locator('#crmCredsModal').waitFor();
  await page.waitForFunction(() => document.getElementById('crmCredsLogin').value === 'old-login');
  if ((await page.locator('#crmCredsPass').getAttribute('type')) !== 'password') throw new Error('Password field must be masked');
  await page.locator('#crmCredsLogin').fill('new-login'); await page.locator('#crmCredsPass').fill('wrong');
  await page.locator('#crmCredsSave').click();
  await page.waitForFunction(() => document.getElementById('crmCredsErr').textContent.includes('не приняла'), null, { timeout: 5000 });
  if (!(await page.locator('#crmCredsModal').count())) throw new Error('Dialog stays open on wrong credentials');
  crm.authBroken = false;
  await page.locator('#crmCredsPass').fill('good-pass-1');
  await page.locator('#crmCredsSave').click();
  await page.locator('#crmCredsModal').waitFor({ state: 'detached', timeout: 5000 });
  if (crm.saved?.login !== 'new-login' || crm.saved?.password !== 'good-pass-1') throw new Error('Credentials are sent to the function: ' + JSON.stringify({ l: crm.saved?.login }));
  const credsAfter = await page.evaluate(() => JSON.stringify({ btn: document.getElementById('crmCredsButton').textContent, state: localStorage.length + '|' + document.documentElement.innerHTML.includes('good-pass-1') }));
  if (credsAfter.includes('нужно обновить') || credsAfter.includes('|true')) throw new Error('Password must not stay in the page: ' + credsAfter);
  const leaked = await page.evaluate(() => Object.keys(localStorage).some((k) => (localStorage.getItem(k) || '').includes('good-pass-1')) || JSON.stringify(projectMeta).includes('good-pass-1'));
  if (leaked) throw new Error('Password leaked into local state');
  // Backdrop click does not submit.
  await page.evaluate(() => document.getElementById('crmCredsButton').click());
  await page.locator('#crmCredsModal').waitFor();
  const savesBefore = crm.calls.filter((x) => x.action === 'creds-save').length;
  await page.locator('#crmCredsPass').fill('typed-but-not-sent');
  await page.mouse.click(5, 5);
  await page.locator('#crmCredsModal').waitFor({ state: 'detached', timeout: 3000 });
  if (crm.calls.filter((x) => x.action === 'creds-save').length !== savesBefore) throw new Error('Closing by backdrop must not submit the password');
  // Ссылки на задачи CRM обновляются при смене адреса и ведут на конкретную задачу.
  await page.evaluate(() => switchView('inbox'));
  const linkInfo = await page.evaluate(() => { const ts = standaloneTasks.filter((t) => t.crm && !t.crm.gone && !t.crm.cancelled); const a = ts[0], c = ts[1]; a.linkTitle = 'Открыть CRM'; a.link = 'https://old.example.test/'; if (c) { c.linkTitle = 'Моя ссылка'; c.link = 'https://mine.example.test/x'; } return { a: { id: a.crm.id, pid: a.crm.productId, key: a.id }, c: c ? c.id : null }; });
  await page.evaluate(() => { window.__crm.state.last = 0; return window.__crm.sync(true); });
  await page.waitForFunction((k) => standaloneTasks.find((t) => t.id === k)?.link?.startsWith('https://crm.example.test/'), linkInfo.a.key, { timeout: 5000 });
  const fixed = await page.evaluate((k) => standaloneTasks.find((t) => t.id === k).link, linkInfo.a.key);
  if (fixed !== `https://crm.example.test/?task=${linkInfo.a.id}&product=${linkInfo.a.pid}`) throw new Error('Link points to the task on the new address: ' + fixed);
  if (linkInfo.c !== null) { const mine = await page.evaluate((k) => standaloneTasks.find((t) => t.id === k).link, linkInfo.c); if (mine !== 'https://mine.example.test/x') throw new Error('Own link must stay: ' + mine); }
  // Отдельная доска: два направления, пересечение выборок и четыре уникальных просроченных.
  await until(()=>page.evaluate(()=>!window.__crm.state.busy));
  const task=(id,fields={})=>T({id:String(id),title:`Карточка ${id}`,version:1,status:'new',assigneeId:'101',due:'2026-12-11',...fields});
  const external=(id,fields={})=>task(id,{assigneeId:'102',assignee:'Валентин',requesterId:'101',requester:'Валентин',...fields});
  crm.tasks=[
    task(379,{assignee:'Яковлев В.',due:'2026-11-30'}),
    external(216,{assignee:'Сотрудник',additional:['101'],additionalNames:['Яковлев Валентин'],additionalPeople:[{id:'101',name:'Яковлев Валентин'}],dueTime:'10:00',dueAt:'2026-12-11T05:00:00Z'}),
    task(575,{assignee:'Валентин Яковлев'}),task(611,{assignee:'Яковлев Валентин'}),
    task(616,{due:'',comments:1}),external(617,{assigneeId:'103',priority:5}),external(618,{status:'done'}),
    task(619,{status:'cancelled'}),task(620,{archived:true}),task(621,{status:'done'}),
    task(622,{due:'2026-12-14'}),task(623,{due:'2026-12-15'}),task(624,{due:'2026-12-24',priority:5}),
    task(625),external(379,{productId:8,title:'Второе направление',assigneeId:'104',assignee:'Андрей'})
  ];
  crm.comments=[{id:'501',task_id:'616',body:'Отчёт\n\nВторой абзац',created_at:'2026-12-14T04:30:00Z',author_name:'Коллега'}];
  crm.notice=true;
  const notice616={id:'616',sender:'Сергей',at:'2026-12-14T04:43:00Z',count:3};
  crm.scenario=()=>{
    const records=crm.tasks.filter(t=>t.productId===7).map(listView);
    const first={id:7,name:'Ремонты',complete:!crm.damaged,mineComplete:!crm.damaged,delegatedComplete:!crm.damaged,remindersComplete:!crm.damaged,
      mineIds:records.filter(t=>t.assigneeId==='101'||t.additional?.includes('101')).map(t=>t.id),
      delegatedIds:crm.damaged?[]:['216','617','618'],reminders:crm.notice&&!crm.damaged?[notice616,notice616]:[],
      tasks:crm.damaged?[null,{id:'379'},records.find(t=>t.id==='575')]:[...records,records[0]]};
    const second={id:8,name:'Продажи',complete:true,reminders:[],remindersComplete:true,mineIds:[],delegatedIds:['379'],delegatedComplete:true,tasks:crm.tasks.filter(t=>t.productId===8).map(listView)};
    if(crm.legacy)return {me:{id:'101',name:'Валентин'},products:[{id:7,name:first.name,complete:true,tasks:records.filter(t=>first.mineIds.includes(t.id))}]};
    return {me:{id:'101',name:'Валентин'},products:crm.damaged?[first]:[first,second],truncated:!!crm.damaged};
  };
  crm.restore={data:[{name:'Личный',tasks:[]}],standaloneTasks:[],projectMeta:{__crm__:{enabled:true}},archived:[{name:'Архив',tasks:[{id:62,crm:{id:'625',productId:7}}]}]};
  const start=crm.calls.length;
  await page.clock.setFixedTime(new Date('2026-12-14T05:30:00Z'));
  await page.reload();
  await page.waitForFunction(()=>window.__crm?.state.ready&&!window.__crm.state.busy);
  await syncNow();
  const imported=await page.evaluate(()=>standaloneTasks.map(t=>`${t.crm.productId}:${t.crm.id}`));
  assert.equal(imported.length,new Set(imported).size);
  assert.ok(imported.includes('7:379')&&imported.includes('8:379'));
  await page.locator('#globalSearch').fill('CRM №379');
  const globalMatches=page.locator('#globalSearchResults [data-global-task]');
  assert.equal(await globalMatches.count(),2);
  assert.equal(await globalMatches.filter({hasText:'Продажи'}).count(),1,'Identical CRM numbers show their directions');
  await globalMatches.filter({hasText:'Второе направление'}).click();
  assert.equal(await page.evaluate(()=>currentDrawerTask().crm.productId),8);
  await page.locator('#closeDrawer').click();
  for(const id of ['618','619','620','625'])assert.ok(!imported.includes('7:'+id),'No archived/cancelled or new closed delegation '+id);
  assert.deepEqual(crm.calls.slice(start).filter(b=>!['pull','task','comments','calendar'].includes(b.action)).map(b=>b.action),[],'No reverse writes, even for multiline comments');
  const reads=crm.calls.slice(start).filter(b=>b.action==='calendar');
  assert.equal(reads.length,1,'One calendar read for the newly loaded account');
  assert.deepEqual(Object.keys(reads[0]).sort(),['accountId','action','from','to']);
  assert.equal(reads[0].accountId,'101');
  const precision=await page.evaluate(()=>{
    const names=new Set(['валентин яковлев']);
    const who=(owner,c={})=>assignedToCurrentUser({owner,crm:c},names);
    const day={end:'14.12.2026',crm:{dueTz:'Asia/Tokyo'}};
    const timed={end:day.end,crm:{dueTz:'America/New_York',dueAt:'2026-12-14T15:00:15Z',dueTime:'10:00',snap:{end:day.end}}};
    const at=(t,s)=>taskDueDays(t,new Date(s));
    return [
      ...['Валентин','Яковлев В.','Валентин Яковлев','Яковлев Валентин'].map(n=>who(n)),
      !who('Яковлев И.'),!who('Яковлев'),!who('Валентин Яковлев',{aid:'202'}),!who('Яковлев В.',{add:['202']}),
      who('Тёзка',{add:['101']}),!who('Валентин',{aid:cloudSession.user.id}),!who('Валентин',{aid:'102',add:['105'],addNames:['Яковлев В.']}),
      at(day,'2026-12-14T14:59:59Z')===0,at(day,'2026-12-14T15:00:00Z')<0,
      at(timed,'2026-12-14T15:00:15Z')===0,at(timed,'2026-12-14T15:00:16Z')<0,
      at(timed,'2026-12-14T02:00:00Z')===1,
      !isDayTaskOpen({parent:1}),!isDayTaskOpen({completedAt:'2026-12-14'}),!isDayTaskOpen({crm:{cancelled:true}})];
  });
  assert.ok(precision.every(Boolean),'Assignment and zone assertions: '+precision);
  await page.locator('#myTasksNav').click();
  const titles=()=>page.locator('#myTasksView .mytask-row:visible .mytask-title').allTextContents();
  for(const f of ['focus','all','noproject','active','hot','overdue']){
    await page.locator(`[data-my-filter="${f}"]`).click();
    const list=await titles();
    assert.ok(!list.some(t=>t.includes('617')||t.includes('Второе направление')),`Outgoing-only task leaked to ${f}`);
    assert.equal(list.filter(t=>t.includes('Карточка 216')).length,1);
    if(f==='hot')assert.ok(list.some(t=>t.includes('623'))&&list.some(t=>t.includes('624')));
  }
  assert.equal((await titles()).length,4);
  assert.deepEqual(await page.evaluate(()=>deadlineItems().filter(d=>d.kind==='overdue').map(d=>d.task.crm.id).sort()),['216','379','575','611']);
  const together=await page.locator('.mytask-row',{hasText:'Карточка 216'}).textContent();
  assert.ok(together.includes('вместе с: Сотрудник')&&!together.includes('Яковлев Валентин'));
  await page.clock.setFixedTime(new Date('2026-12-14T19:00:00Z'));
  await page.evaluate(()=>refreshDeadlineView());
  assert.equal((await titles()).length,5,'Midnight updates overdue filter on an open page');
  await page.clock.setFixedTime(new Date('2026-12-14T05:30:00Z'));
  await page.evaluate(()=>refreshDeadlineView());
  assert.equal((await titles()).length,4);
  const views=await page.evaluate(()=>{
    const t=standaloneTasks.find(t=>t.crm.id==='622');
    const index=standaloneTasks.indexOf(t);
    standaloneTasks.splice(index,1);
    activeProject=data[0].name;data[0].tasks.push(t);
    Object.assign(t.crm,{dueTime:'10:00',dueAt:'2026-12-14T05:00:00Z'});
    renderBoard();renderRoadmap();renderHomeDashboard();
    const result=[
      document.querySelector('#board .date.late')?.textContent,
      document.querySelector('.roadmap-stat:last-child strong')?.textContent,
      document.querySelector('.timeline-bar.overdue')?.textContent,
      document.querySelector('[data-home-overdue] .home-stat-value')?.textContent,
      document.querySelector(`[data-home-task="${t.id}"] .home-task-date`)?.textContent,
      personalInbox().some(t=>t.crm.id==='617'||t.crm.productId===8),
      deadlineItems().find(d=>d.task.id===t.id)?.kind
    ];
    Object.assign(t.crm,{dueTime:'',dueAt:''});
    data[0].tasks.pop();standaloneTasks.splice(index,0,t);
    renderAll();return result;
  });
  assert.deepEqual(views,['до 14.12.26 10:00','1','Просрочено','5','Просрочено · 10:00',false,'overdue']);
  await page.locator('[data-my-delegated]').click();
  assert.equal((await titles()).length,3);
  assert.match(await page.locator('[data-delegated-owner="валентин"]').textContent(),/Открыто 1.*просрочено 1.*критичных 1/);
  await page.locator('[data-delegated-owner="сотрудник"]').click();
  assert.equal((await titles()).length,1,'Exclude the current additional assignee from employee counts');
  const secondOwner=crm.tasks.find(t=>t.productId===8);
  secondOwner.assignee='Валентин';
  await syncNow();
  const twins=page.locator('[data-delegated-owner]',{hasText:'Валентин · CRM №'});
  assert.equal(await twins.count(),2,'People with the same name but different CRM IDs');
  await twins.filter({hasText:'№104'}).click();
  assert.equal((await titles()).length,1);
  assert.match((await titles())[0],/Второе направление/);
  secondOwner.assignee='Андрей';
  await syncNow();
  await page.locator('[data-my-day="yes"]').click();
  assert.equal(await page.locator('.myday-urgent [data-day-task]').count(),4,'Only overdue tasks');
  assert.equal(await page.locator('.myday-today [data-day-task]').count(),1,'One task due today, excludes tomorrow');
  assert.match(await page.locator('.myday-today [data-day-task]').textContent(),/622/);
  assert.equal(await page.locator('.myday-control [data-day-task]').count(),3);
  assert.equal(await notice.locator('[data-crm-ack]').count(),1);
  await page.evaluate(()=>{
    inAppNotifications=[1,2].map(id=>({id,kind:'status_request',project_id:'7',task_id:616,title:'Внутренний запрос',read_at:null}));
    refreshDayReminders();renderNotifBadge();
  });
  assert.equal(await notice.locator('h4 span').textContent(),'2');
  const dayBadge=page.locator('[data-my-day="yes"] #dayCount');
  assert.equal(await dayBadge.textContent(),'2');
  assert.ok(await dayBadge.isVisible() && !(await dayBadge.locator('svg').count()),'The reminder badge contains only the count');
  assert.equal(await dayBadge.getAttribute('aria-label'),'Напоминания: 2');
  await notice.locator('[data-ws-group]').click();
  assert.ok(await notice.locator('[data-crm-ack]').isHidden());
  await page.locator('#notifButton').click();
  await page.locator('[data-crm-report]').click();
  assert.ok(await notice.locator('[data-crm-ack]').isVisible(),'Notification reveals a collapsed group');
  assert.equal(crm.calls.slice(start).filter(x=>x.action==='reminder-seen').length,0);
  crm.invalidAck=true;
  await notice.locator('[data-crm-ack]').click();
  await until(()=>page.evaluate(()=>!window.__crm.state.busy));
  assert.ok(await notice.locator('[data-crm-ack]').isEnabled());
  crm.invalidAck=false;crm.seen=0;
  const ackCalls=()=>crm.calls.filter(b=>b.action==='reminder-seen').length;
  const ackDuringPull=async change=>{
    const before=ackCalls();
    let resume;
    crm.holdPull=new Promise(resolve=>{resume=resolve});
    const started=page.waitForRequest(r=>r.url().endsWith('/crm-sync')&&r.postDataJSON()?.action==='pull');
    await page.evaluate(()=>{window.delayedSync=window.__crm.sync(false)});
    await started;
    const button=notice.locator('[data-crm-ack]');
    await button.click();
    await page.evaluate(()=>refreshDayReminders());
    assert.ok(await button.isDisabled(),'Acknowledgement survives a refresh of the reminder section');
    assert.match(await button.innerText(),/Ждём CRM/);
    assert.equal(ackCalls(),before,'Do not acknowledge before the active pull finishes');
    change();
    resume();crm.holdPull=null;
    await page.evaluate(()=>window.delayedSync);
    await page.waitForFunction(()=>!window.__crm.state.busy&&!document.querySelector('[data-crm-ack]:disabled'));
    return ackCalls()-before;
  };
  assert.equal(await ackDuringPull(()=>{notice616.at='2026-12-14T05:10:00Z';notice616.count++}),0,
    'A newer request for the same task must not be acknowledged by an earlier click');
  assert.match(await notice.textContent(),/×4/);
  assert.equal(await ackDuringPull(()=>{crm.damaged=true}),0,'Do not acknowledge an unverified copy retained after an incomplete pull');
  assert.equal(await dayBadge.textContent(),'2');
  crm.damaged=false;
  const retryStart=crm.calls.length;
  await notice.locator('[data-crm-ack]').click();
  await notice.locator('[data-crm-ack]').waitFor({state:'detached'});
  assert.deepEqual(crm.calls.slice(retryStart).filter(b=>['pull','reminder-seen'].includes(b.action)).map(b=>b.action),
    ['pull','reminder-seen'],'Retry verifies the incomplete response before writing');
  crm.notice=true;
  await syncNow();
  assert.equal(await ackDuringPull(()=>{}),1,'A matching reminder is acknowledged exactly once after sync, including seen=0');
  await notice.locator('[data-crm-ack]').waitFor({state:'detached'});
  assert.equal(await notice.locator('[data-day-ack]').count(),1,'CRM acknowledgement does not read Supabase requests');
  assert.equal(await dayBadge.textContent(),'1');
  assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('fintech-crm-day:'+cloudSession.user.id)).products[0][1].reminders.length),0);
  crm.notice=true;
  await syncNow();
  const beforeMove=crm.calls.length;
  crm.shared=true;
  await page.evaluate(()=>loadSharedProjects());
  await page.locator('#myTasksNav').click();
  await page.locator('[data-my-filter=overdue]').click();
  await page.locator('#addInboxTask').click();
  await page.locator('#standaloneCrm').check();
  await page.locator('#standaloneProject').selectOption('Общий');
  assert.ok(await page.locator('#standaloneCrm').isHidden()&&!(await page.locator('#standaloneCrm').isChecked()),'A shared task cannot be sent to a personal CRM account');
  assert.ok(await page.locator('#standalonePriority').isVisible(),'Switching to a shared project restores the local priority selector');
  await page.locator('#cancelStandaloneTask').click();
  const moveRow=page.locator('#taskStream .mytask-row',{hasText:'Карточка 379'});
  await moveRow.locator('.ws-more').click();
  await page.locator('#workspaceMenu [data-choice=hide]').click();
  await page.locator('#myTasksVisibility').selectOption('hidden');
  await moveRow.locator('.ws-more').click();
  await page.locator('#workspaceMenu [data-choice=project]').click();
  assert.deepEqual(await page.locator('.move-modal [data-project-index]').evaluateAll(list=>list.map(b=>b.firstChild.textContent)),['Личный'],'Only personal projects support CRM synchronization');
  await page.locator('.move-modal [data-project-index]').click();
  assert.equal(await moveRow.getAttribute('data-my-project'),'Личный');
  await page.evaluate(()=>{data[0].tasks[0].crm.upd=true;renderMyTasks()});
  assert.ok(await moveRow.locator('.crm-fresh.upd').isVisible());
  await moveRow.locator('.mytask-title').click();
  assert.equal(await page.evaluate(()=>currentDrawerTask().crm.upd),false,'Opening a project card clears its local update marker');
  await page.locator('#removeFromProject').click();
  await page.locator('.friendly-dialog .btn.primary').click();
  assert.equal(await moveRow.getAttribute('data-my-project'),'','The task stays hidden when returned to the inbox');
  await moveRow.locator('.mytask-title').click();
  await page.locator('#standaloneToProject').click();
  await page.locator('.move-modal [data-project-index]').click();
  await page.locator('#myTasksVisibility').selectOption('visible');
  await syncNow();
  assert.deepEqual(await page.evaluate(()=>[...allTasks(),...standaloneTasks].filter(t=>t.crm?.id==='379').map(t=>[t.crm.productId,t.project||''])),[[7,'Личный'],[8,'']],'Sync preserves the project and does not duplicate or move the other direction');
  assert.ok(crm.calls.slice(beforeMove).every(b=>['pull','task','comments'].includes(b.action)),'Local moves and visibility do not write to CRM');
  await page.evaluate(()=>shareActiveProject());
  assert.equal(await page.locator('.friendly-dialog').count(),0);
  assert.match(await page.locator('#toast').textContent(),/задачи CRM/);
  crm.shared=false;
  await page.evaluate(()=>loadSharedProjects());
  assert.equal((await titles()).length,3);
  assert.equal(await page.evaluate(()=>deadlineItems().filter(d=>d.kind==='overdue').length),3);
  const syncInfo=page.locator('#crmSyncInfo');
  await syncInfo.locator('summary').click();
  await syncInfo.locator('input').fill('379');
  await syncInfo.locator('form button').click();
  assert.match(await syncInfo.locator('output').textContent(),/Личный.*Яковлев В\..*скрыта/);
  assert.match(await syncInfo.locator('[data-crm-summary]').textContent(),/поручено 3.*напоминаний 1.*полное обновление/);
  await page.setViewportSize({width:360,height:720});
  await syncInfo.locator('form button').click({trial:true});
  assert.ok(await syncInfo.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Diagnostics fit a phone');
  await page.setViewportSize({width:1280,height:850});
  const stamp=await page.evaluate(()=>crmDayForUser().lastSuccess);
  crm.damaged=true;
  const beforeDamage=crm.calls.length;
  await syncNow();
  assert.match(await page.locator('#crmLoadWarning').textContent(),/частично/);
  assert.equal(await page.evaluate(()=>crmDayForUser().lastSuccess),stamp);
  assert.equal(crm.calls.slice(beforeDamage).filter(c=>c.action==='task').length,0);
  assert.deepEqual(await page.evaluate(()=>[crmDayReminders().length,crmDelegation(standaloneTasks.find(t=>t.crm.id==='617')),data[0].tasks[0].title]),[1,true,'Карточка 379']);
  crm.damaged=false;
  crm.restore=await page.evaluate(()=>currentCloudState());
  crm.offline=true;
  await page.reload();
  await page.locator('#crmLoadWarning').waitFor();
  assert.equal(await page.evaluate(()=>crmDayReminders().length),1,'Reload with failed sync retains reminders');
  const beforeRetry=ackCalls();
  await page.locator('#dayNav').click();
  await notice.locator('[data-crm-ack]').click();
  await page.waitForFunction(()=>!window.__crm.state.busy&&document.querySelector('[data-crm-ack]:enabled'));
  assert.equal(ackCalls(),beforeRetry,'Cached reminders are not written while offline');
  crm.offline=false;
  await notice.locator('[data-crm-ack]').click();
  await notice.locator('[data-crm-ack]').waitFor({state:'detached'});
  assert.equal(ackCalls(),beforeRetry+1,'One click verifies the saved reminder and acknowledges it after reconnecting');
  crm.offline=true;crm.notice=true;
  await syncNow();
  await page.locator('[data-my-delegated]').click();
  assert.equal((await titles()).length,3,'Reload retains assignments');
  crm.offline=false;
  await page.locator('#crmLoadWarning').getByRole('button',{name:'Повторить'}).click();
  await page.locator('#crmLoadWarning').waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>data[0].tasks[0].crm.id),'379');
  crm.tasks.find(t=>t.id==='575').assigneeId='105';
  crm.tasks.find(t=>t.id==='575').assignee='Другой';
  await syncNow();
  assert.equal((await ST('575')).owner,'Другой','Same-version assignment name changed');
  await page.locator('[data-my-day="no"]').click();
  await page.locator('[data-my-filter="active"]').click();
  assert.ok(!(await titles()).some(t=>t.includes('575')));
  crm.legacy=true;
  await syncNow();
  assert.match(await syncInfo.textContent(),/предыдущая версия/);
  assert.ok(await page.locator('#crmLoadWarning').isVisible());
  assert.equal((await ST('617')).crm.gone,false);
  crm.legacy=false;
  await syncNow();
  await page.locator('[data-my-day="yes"]').click();
  crm.notice=false;
  await syncNow();
  assert.equal(await notice.locator('[data-crm-ack]').count(),0,'Another client read the reminder');
  crm.notice=true;await syncNow();
  await notice.locator('[data-crm-reply]').click();
  await page.locator('#newComment').fill('Проверил');
  await page.evaluate(()=>commitDraftComment());
  await page.locator('#closeDrawer').click();
  await notice.locator('[data-crm-ack]').waitFor({state:'detached',timeout:10000});
  assert.equal(crm.calls.filter(b=>b.action==='comment'&&b.id==='616'&&b.body==='Проверил').length,1);
  await syncNow();
  await page.evaluate(()=>openMyDayTask('',standaloneTasks.find(t=>t.crm.id==='616').id));
  await page.locator('[data-crm-done]').click();
  await notice.locator('[data-crm-ack]').waitFor({state:'detached'});
  await until(()=>page.evaluate(()=>!window.__crm.state.busy));
  await page.locator('#closeDrawer').click();
  crm.tasks.find(t=>t.id==='616').status='active';crm.tasks.find(t=>t.id==='616').version++;
  await syncNow();
  assert.equal(await notice.locator('[data-crm-ack]').count(),1);
  assert.equal((await ST('616')).completedAt,undefined,'Reopened task is active');
  crm.rejectUpdate=true;
  await page.evaluate(()=>{standaloneTasks.find(t=>t.crm.id==='616').description='Мой черновик';save()});
  await syncNow();
  assert.ok(await page.locator('#crmLoadWarning').isVisible());
  assert.equal((await ST('616')).description,'Мой черновик');
  assert.equal((await ST('616')).crm.snap.description,'');
  assert.equal(await notice.locator('[data-crm-ack]').count(),1,'Failed update does not clear a report');
  crm.rejectUpdate=false;crm.notice=false;
  await syncNow();
  assert.equal(crm.tasks.find(t=>t.id==='616').description,'Мой черновик');
  assert.equal((await ST('616')).crm.snap.description,'Мой черновик');
  let releaseUpdate;
  crm.holdUpdate=new Promise(resolve=>{releaseUpdate=resolve});
  const updating=page.waitForRequest(r=>r.url().endsWith('/crm-sync')&&r.postDataJSON()?.action==='update');
  await page.evaluate(()=>{
    standaloneTasks.find(t=>t.crm.id==='616').description='Версия 1';
    window.pendingUpdate=window.__crm.sync(true);
  });
  await updating;
  await page.evaluate(()=>{standaloneTasks.find(t=>t.crm.id==='616').description='Версия 2';save()});
  releaseUpdate();
  await page.evaluate(()=>window.pendingUpdate);
  const pendingEdit=await ST('616');
  assert.equal(pendingEdit.crm.snap.description,'Версия 1');
  assert.equal(pendingEdit.description,'Версия 2','An edit made during PATCH must stay pending');
  await syncNow();
  assert.equal(crm.tasks.find(t=>t.id==='616').description,'Версия 2');
  const beforeQuick=crm.calls.length;
  await page.locator('#myTasksNav').click();
  await page.locator('[data-my-filter=active]').click();
  const target=page.locator('#taskStream .mytask-row',{hasText:'Карточка 622'});
  await target.locator('.ws-quick').click();
  await syncNow();
  assert.equal((await ST('622')).crm.st,'done');
  await page.locator('#undoToast button').click();
  await syncNow();
  assert.equal((await ST('622')).crm.st,'new');
  assert.deepEqual(crm.calls.slice(beforeQuick).filter(b=>b.action==='update').map(b=>[b.productId,b.id,b.fields]),
    [[7,'622',{status:'done'}],[7,'622',{status:'new'}]],'Quick completion and undo only update the selected task');
  await page.locator('#dayNav').click();
  const budgetStart=crm.calls.length;
  for(let i=0;i<13;i++)crm.tasks.push(task(800+i,{clTotal:1,checklist:[{id:String(i+1),title:'Проверить',completed:false}]}));
  crm.comments.push({id:'1001',task_id:'616',body:'Новый ответ',created_at:'2026-12-14T05:10:00Z',author_name:'Коллега'});
  crm.tasks.find(t=>t.id==='616').comments++;
  await syncNow();
  assert.equal(crm.calls.slice(budgetStart).filter(b=>b.action!=='pull').length,12,'Bound follow-up requests per sync');
  assert.match((await ST('616')).comment,/Новый ответ/,'Checklist backlog does not block comments');
  assert.match(await page.locator('#crmLoadWarning').textContent(),/следующем обновлении/);
  await syncNow();
  assert.equal((await ST('812')).checklist[0].text,'Проверить');
  assert.ok(await page.locator('#crmLoadWarning').isHidden());
  assert.ok(crm.calls.slice(budgetStart).every(b=>['pull','task','comments'].includes(b.action)));
  crm.notice=true;
  notice616.at='2026-12-14T05:23:00Z';
  await syncNow();
  assert.equal(await notice.locator('[data-crm-ack]').count(),1);
  await page.locator('#workspaceNotes .qn-input').fill('Черновик первого пользователя');
  await page.locator('#globalSearch').fill('Карточка');
  await page.evaluate(()=>openStandaloneTask(standaloneTasks.find(t=>t.crm?.id==='622').id));
  await page.locator('#crmInfo [data-crm-detach]').click();
  await page.locator('.crm-dialog').waitFor();
  let releasePull;
  crm.holdPull=new Promise(resolve=>{releasePull=resolve});
  const pendingRequest=page.waitForRequest(r=>r.url().endsWith('/crm-sync')&&r.postDataJSON()?.action==='pull');
  await page.evaluate(()=>{window.delayedSync=window.__crm.sync(true)});
  await pendingRequest;
  const beforeSwitch=ackCalls();
  await page.evaluate(()=>{
    const n=crmDayReminders()[0];
    if(!n)throw new Error('Expected a pending reminder before sign-out');
    window.delayedAck=window.__crm.ackReminder(n);
  });
  const switched=await page.evaluate(async()=>{
    await clearLocalCloudSession('Тест');
    cloudSession={user:{id:'other-user'},access_token:'mock-other'};
    projectMeta={__crm__:{enabled:true}};data=[{name:'Другой',tasks:[]}];standaloneTasks=[];
    renderMyTasks();
    return [crmDayReminders().length,dayReminderCount(),document.querySelector('#myTasksView').textContent.includes('Сергей'),window.__crm.state.ready];
  });
  assert.deepEqual(switched,[0,0,false,false]);
  assert.equal(await page.evaluate(()=>window.__undo.size()),0,'Undo history is private to the previous account');
  assert.equal(await page.locator('.crm-dialog,#drawer.open,#overlay.show,#crmInfo').count(),0,'No previous account task or CRM form after sign-out');
  assert.equal(await page.locator('#globalSearch').inputValue(),'');
  assert.equal(await page.locator('#globalSearchResults button').count(),0);
  assert.equal(await page.locator('#workspaceNotes .qn-input').inputValue(),'');
  releasePull();
  await page.evaluate(()=>Promise.all([window.delayedSync,window.delayedAck]));
  assert.equal(ackCalls(),beforeSwitch,'A queued acknowledgement cannot cross a session change');
  assert.deepEqual(await page.evaluate(()=>[crmDayReminders().length,standaloneTasks.length,window.__crm.state.ready]),[0,0,false]);
  if (pageErrors.length) throw new Error('Page errors: ' + pageErrors.join('; '));
  console.log('CRM sync OK');
} finally {
  await browser.close();
  server.close();
}
