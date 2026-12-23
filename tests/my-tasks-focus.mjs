import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { expect } = require('playwright/test');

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

function assert(condition, message) { if (!condition) throw new Error(message); }

const ME = '00000000-0000-4000-8000-000000000001';
const session = { access_token: 'mock-access-token', refresh_token: 'r', user: { id: ME, email: 'owner@example.test', user_metadata: {} } };
const pad = (n) => String(n).padStart(2, '0');
const ddmmyy = (offsetDays) => { const d = new Date(Date.now() + offsetDays * 864e5); return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)}`; };
const task = (id, title, extra = {}) => ({ id, title, status: 'Очередь', owner: 'Яковлев В.', end: '', description: '', comment: '', ...extra });
let remoteState = {
  data: [
    { name: 'Alpha', tasks: [
      task(1, 'Просроченная', { end: ddmmyy(-3) }),
      task(2, 'Закреплю потом', { owner: 'Сухов Е.' }),
      task(3, 'Помечу важной'),
      task(4, 'На завтра', { end: ddmmyy(1) }),
      task(5, 'Обычная', { end: ddmmyy(20) }),
      task(6, 'Готовая', { status: 'Готово' }),
    ] },
    { name: 'CRM', tasks: [task(7, 'Открытая CRM', { owner: 'Другой ответственный' }), task(8, 'Готовая CRM', { owner: 'Другой ответственный', status: 'Готово' })] },
  ],
  projectMeta: {},
  standaloneTasks: [task(50, 'Быстрая без проекта'), task(51, 'Вторая без проекта')],
  pins: ['Alpha\u00014'],
  members: [{ name: 'Яковлев В.', email: 'owner@example.test', linked: true }],
};
const saves = [];
const sharedId = '00000000-0000-4000-8000-000000000010';
const sharedTask = task(80, 'Обновить статус в общем проекте', { owner: 'colleague@example.test', end: ddmmyy(20), delegatedBy:ME });
let reminders = [], includeShared = false, scans = 0, acknowledged, sentReminder;

try {
  const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
  const errors = [];
  const unexpected = [];
  page.on('pageerror', (error) => errors.push(error.stack || error.message));
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    const ok = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.origin !== 'https://vdlfdnhfiiltdyrucdtn.supabase.co') { unexpected.push(url.href); return route.abort(); }
    if (url.pathname === '/auth/v1/user') return ok(session.user);
    if (url.pathname === '/rest/v1/kanban_state' && request.method() === 'GET') return ok([{ user_id: ME, state: remoteState }]);
    if (url.pathname === '/rest/v1/kanban_state') { saves.push(request.postDataJSON()); return route.fulfill({ status: 201, body: '' }); }
    if (url.pathname === '/functions/v1/assistant' && request.postDataJSON()?.mode === 'project_suggestions') {
      scans++;
      const {taskIds} = request.postDataJSON();
      assert(taskIds.includes(50) && !taskIds.includes(1), 'Scan includes standalone task IDs only');
      return ok({actions:[
        {type:'move_task_to_project',id:50,project:'Alpha',reason:'Подходит по теме Alpha'},
        {type:'move_task_to_project',id:51,project:'CRM',reason:'Подходит по теме CRM'},
        {type:'create_task',title:'Не выполнять автоматически'}
      ]});
    }
    if (url.pathname === '/functions/v1/telegram-notify') {
      sentReminder = request.postDataJSON();
      return ok({in_app:true});
    }
    if (url.pathname === '/rest/v1/notifications') {
      if (request.method() === 'GET') return ok(reminders);
      acknowledged = url.searchParams.get('id');
      reminders.forEach(n=>{n.read_at=request.postDataJSON().read_at});
      return route.fulfill({ status:204 });
    }
    if (includeShared && url.pathname === '/rest/v1/shared_projects') return ok([{id:sharedId,name:'Общий',owner_id:ME,meta:{}}]);
    if (includeShared && url.pathname === '/rest/v1/shared_project_members') return ok([{project_id:sharedId,role:'owner'}]);
    if (includeShared && url.pathname === '/rest/v1/shared_tasks') return ok([{project_id:sharedId,task_id:80,data:sharedTask}]);
    if (url.pathname === '/functions/v1/admin-users') return ok({ error: 'Forbidden' }, 403);
    if (url.pathname.startsWith('/rest/v1/')) return ok([]);
    unexpected.push(`${request.method()} ${url.pathname}`);
    return ok({ error: 'Unexpected mocked request' }, 501);
  });
  await page.addInitScript((saved) => localStorage.setItem('fintech-kanban-session', JSON.stringify(saved)), session);
  await page.goto(`${origin}/`);
  await page.locator('.app').waitFor({ state: 'visible' });
  assert(await page.locator('#myDayReminders').isVisible(), 'My Day opens on startup');
  await page.locator('#jarvisDaySuggestions').waitFor({state:'visible'});
  assert(scans===1, 'Jarvis runs on startup without opening the chat');
  assert(await page.evaluate(()=>standaloneTasks.some(t=>t.id===50)&&standaloneTasks.some(t=>t.id===51)), 'Automatic analysis does not move tasks');
  assert((await page.locator('#jarvisDaySuggestions').textContent()).includes('Подходит по теме Alpha'), 'Suggestion explains its project match');
  await page.locator('#myTasksNav').click();
  const projectFilter = page.locator('#myTasksProject');
  const filterRows = await page.locator('.mytask-filters').evaluate((filters) => {
    const project = filters.querySelector('#myTasksProject').getBoundingClientRect();
    const visibility = filters.querySelector('#myTasksVisibility').getBoundingClientRect();
    const buttons = [...filters.querySelectorAll('[data-my-filter]')];
    return {
      selectsOnSameRow: project.top === visibility.top,
      buttonsBelow: buttons.every((button) => button.getBoundingClientRect().top >= Math.max(project.bottom, visibility.bottom)),
    };
  });
  assert(filterRows.selectsOnSameRow && filterRows.buttonsBelow, 'Project and visibility share the first row above quick filters');
  const visibleTasks = () => page.locator('#myTasksView .mytask-title').allTextContents();
  const visibilityAction = async (label, title) => {
    await page.getByRole('button', { name: `Действия: ${title}`, exact: true }).click();
    await page.getByRole('button', { name: `${label}: ${title}`, exact: true }).click();
  };
  await page.locator('[data-my-filter="all"]').click();
  let visible = await visibleTasks();
  assert(visible.includes('Открытая CRM') && visible.includes('Обычная') && !visible.some(title => title.startsWith('Готовая')), 'All includes open tasks from both projects, regardless of assignee');
  await projectFilter.selectOption('CRM');
  assert((await visibleTasks()).join() === 'Открытая CRM', 'CRM limits open tasks to the selected project');
  const visibility = page.locator('#myTasksVisibility');
  await visibilityAction('Скрыть','Открытая CRM');
  assert((await visibleTasks()).length === 0, 'Hidden task leaves the default open list');
  await visibility.selectOption('withHidden');
  assert((await visibleTasks()).join() === 'Открытая CRM', 'Including hidden tasks preserves the project scope');
  await projectFilter.selectOption('');
  assert((await visibleTasks()).includes('Открытая CRM') && (await visibleTasks()).includes('Обычная'), 'Including hidden shows both kinds of tasks');
  await visibility.selectOption('hidden');
  assert((await visibleTasks()).join() === 'Открытая CRM', 'Only hidden excludes regular tasks');
  await page.reload();
  await page.locator('.app').waitFor({ state: 'visible' });
  assert(await page.locator('#myDayReminders').isVisible(), 'Reload starts on My Day after viewing My Tasks');
  await page.locator('#myTasksNav').click();
  await page.locator('[data-my-filter="all"]').click();
  await visibility.selectOption('hidden');
  assert((await visibleTasks()).join() === 'Открытая CRM', 'Hidden task survives reload');
  await visibilityAction('Вернуть','Открытая CRM');
  assert((await visibleTasks()).length === 0, 'Restoring removes the task from the hidden list');
  await visibility.selectOption('visible');
  await projectFilter.selectOption('CRM');
  assert((await visibleTasks()).join() === 'Открытая CRM', 'Restored task appears in the project again');
  await page.locator('[data-my-filter="done"]').click();
  assert((await visibleTasks()).join() === 'Готовая CRM' && await projectFilter.inputValue() === 'CRM', 'Completed keeps the selected project');
  await projectFilter.selectOption('');
  visible = await visibleTasks();
  assert(visible.includes('Готовая') && visible.includes('Готовая CRM') && !visible.includes('Открытая CRM'), 'All projects combines with Completed');
  await page.evaluate(() => { activeProject = 'Alpha'; switchView('tasks'); renderAll(); });

  assert(await page.evaluate(() => isPinned('Alpha', 4)), 'Pins stored in the cloud state are restored on load');
  await page.evaluate(() => togglePin('Alpha', 4));

  // Pin from the board card and flag a task as important from the drawer.
  await page.locator('article.task[data-id="2"] [data-pin-task]').click();
  assert(await page.locator('article.task[data-id="2"] [data-pin-task]').getAttribute('aria-pressed') === 'true', 'Pin button should show the pinned state');
  assert(await page.evaluate(() => isPinned('Alpha', 2)), 'Task 2 should be pinned');
  assert(!(await page.evaluate(() => document.querySelector('#drawer').classList.contains('open'))), 'Pinning must not open the task');
  await page.locator('article.task[data-id="3"] .tasktitle').click();
  await page.waitForFunction(() => document.querySelector('#drawer').classList.contains('open'));
  assert(await page.locator('#pinTask').isVisible() && await page.locator('#importantTask').isVisible(), 'Drawer offers pin and important');
  await page.locator('#importantTask').click();
  assert(await page.locator('#importantTask').getAttribute('aria-pressed') === 'true', 'Important should be toggled on');
  assert(await page.locator('#dPriority').inputValue()==='5','Marking a local task as important selects critical priority');
  await page.keyboard.press('Escape');

  // «Мои задачи»: сроки, задачи без проекта, закреплённые, важные и остальные.
  await page.evaluate((userId) => {
    data.find((p) => p.name === 'Alpha').tasks.push(
      { id: 91, title: 'Поручение Сергею', status: 'В работе', owner: 'Сухов Е.', delegatedBy: userId },
      { id: 92, title: 'Назначено себе', status: 'Очередь', owner: 'Яковлев В.', delegatedBy: userId },
      { id: 93, title: 'Поручение не мной', status: 'В работе', owner: 'Лена', delegatedBy: '00000000-0000-4000-8000-000000000002' },
      { id: 94, title: 'Поручение завершено', status: 'Готово', owner: 'Сухов Е.', delegatedBy: userId },
    );
    data.find((p) => p.name === 'CRM').tasks.push({ id: 95, title: 'Поручение CRM', status: 'Очередь', owner: 'Лена', crm: { requester: 'Яковлев В.' } });
    standaloneTasks.push({ id: 96, title: 'Поручение без проекта', status: 'Очередь', owner: 'Андрей', delegatedBy: userId });
  }, ME);
  await page.evaluate(() => { window.myTasksFilter = undefined; window.myTasksDelegated = false; switchView('mytasks'); });
  await page.locator('[data-my-delegated="yes"]').click();
  const delegatedTitles = () => page.locator('#myTasksView .mytask-title').allTextContents();
  let delegated = await delegatedTitles();
  assert(delegated.includes('Поручение Сергею') && delegated.includes('Поручение CRM') && delegated.includes('Поручение без проекта'), 'Assigned-by-me view combines project, CRM and standalone tasks');
  assert(!delegated.includes('Назначено себе') && !delegated.includes('Поручение не мной') && !delegated.includes('Поручение завершено'), 'View excludes self-assigned, others\' assignments and completed tasks');
  await page.locator('#myTasksProject').selectOption('CRM');
  assert((await delegatedTitles()).join() === 'Поручение CRM', 'Project filter works in assigned-by-me view');
  await page.locator('#myTasksProject').selectOption('');
  await page.locator('[data-delegated-owner="сухов е."]').click();
  assert((await delegatedTitles()).join() === 'Поручение Сергею', 'Employee filter limits tasks to one responsible person');
  await visibilityAction('Скрыть','Поручение Сергею');
  assert(!(await delegatedTitles()).includes('Поручение Сергею'), 'Hidden delegated task is excluded by default');
  await page.locator('#myTasksVisibility').selectOption('hidden');
  assert((await delegatedTitles()).join() === 'Поручение Сергею', 'Visibility filter can show hidden delegated tasks');
  await visibilityAction('Вернуть','Поручение Сергею');
  await page.locator('#myTasksVisibility').selectOption('visible');
  await page.locator('[data-my-day="no"]').click();

  const chips = await page.locator('.mytask-filters [data-my-filter]').evaluateAll((els) => els.map((e) => e.dataset.myFilter));
  assert(chips.join() === 'focus,overdue,today,active,priority,noproject,pinned,hot,done,all', `Chip order: ${chips}`);
  assert(await page.locator('[data-my-filter="focus"]').getAttribute('aria-pressed') === 'true', '«Главное» is the default');
  const titles = await page.locator('#myTasksView .mytask-group h4').allTextContents();
  assert(titles.map((t) => t.replace(/\s*\d+$/, '')).join('|') === 'Просрочено|Без проекта|Закреплённые|Важные и на завтра|Остальные активные', `Section order: ${titles}`);
  const rows = async (cls) => page.locator(`#myTasksView .mytask-group-${cls} .mytask-title`).allTextContents();
  assert((await rows('noproject')).join('|').includes('Быстрая без проекта'), 'No-project tasks have their own group');
  assert((await rows('pinned')).join('|').includes('Закреплю потом'), 'A pinned task of someone else shows up under pinned');
  const hot = (await rows('hot')).join('|');
  assert((await rows('overdue')).join()==='Просроченная' && !hot.includes('Просроченная') && hot.includes('Помечу важной') && hot.includes('На завтра'), `Separate overdue and hot sections: ${hot}`);
  assert(!hot.includes('Закреплю потом') && (await rows('rest')).join('|').includes('Обычная'), 'Tasks are listed once, plain ones go to the rest');
  assert(!(await page.locator('#myTasksView').textContent()).includes('Готовая'), 'Finished tasks stay out of the main view');
  await visibilityAction('Скрыть','Быстрая без проекта');
  assert(!(await visibleTasks()).includes('Быстрая без проекта'), 'A standalone task can be hidden from the default Focus list');
  await page.locator('[data-my-filter="noproject"]').click();
  assert(!(await visibleTasks()).includes('Быстрая без проекта'), 'Hidden standalone tasks stay out of the regular standalone list');
  await visibility.selectOption('hidden');
  assert(await page.locator('[data-my-filter="noproject"]').getAttribute('aria-pressed') === 'true', 'Visibility keeps the current quick filter');
  assert((await visibleTasks()).join() === 'Быстрая без проекта', 'The standalone filter can show only hidden tasks');
  await page.locator('[data-my-filter="all"]').click();
  assert((await visibleTasks()).join() === 'Быстрая без проекта', 'Hidden standalone tasks can also be found in All');
  await visibilityAction('Вернуть','Быстрая без проекта');
  await visibility.selectOption('visible');
  await page.locator('[data-my-filter="focus"]').click();
  assert((await visibleTasks()).includes('Быстрая без проекта'), 'Restored standalone task returns to Focus');
  const marked = () => page.locator('[data-my-filter]').evaluateAll(buttons => buttons.filter(b=>{
    const line=getComputedStyle(b,'::after');
    return line.content!=='none' && parseFloat(line.height)>=2 && parseFloat(line.width)>=b.offsetWidth-1;
  }).map(b=>b.dataset.myFilter));
  assert((await marked()).join()==='focus','Only the selected filter is underlined');

  // Unpin from the list, filters work, and everything is saved with the state.
  await page.locator('#myTasksView [data-pin-toggle="2"]').click();
  assert(!(await page.evaluate(() => isPinned('Alpha', 2))), 'Unpinning from the list works');
  await page.locator('#myTasksView [data-pin-toggle="5"]').click();
  await page.locator('[data-my-filter="pinned"]').click();
  assert((await marked()).join()==='pinned','The underline follows the selected filter');
  assert((await page.locator('#myTasksView .mytask-title').allTextContents()).join('|').includes('Обычная'), 'Pinned filter lists pinned tasks only');
  await page.locator('[data-my-filter="hot"]').click();
  assert((await page.locator('#myTasksView .mytask-title').count()) === 3, 'Hot filter lists three tasks');
  await page.evaluate(() => cloudWriteNow());
  const last = saves.at(-1);
  assert(last && last.state && JSON.stringify(last.state.pins) === JSON.stringify(['Alpha\u00015']), `Pins are saved with the state: ${JSON.stringify(last?.state?.pins)}`);
  assert(last.state.data[0].tasks.find((t) => t.id === 3).important === true, 'Important flag is saved on the task');

  await page.locator('[data-my-filter=active]').click();
  const priority=title=>page.locator('#taskStream .mytask-row',{hasText:title}).locator('.priority-button');
  const scale=button=>button.locator('.priority-mark rect:visible').evaluateAll(bars=>bars.map(bar=>{
    const style=getComputedStyle(bar);
    return style.fill===style.color?'1':'0';
  }).join(''));
  assert(await scale(priority('Обычная'))==='11100'&&await priority('Обычная').getAttribute('aria-label')==='Приоритет: 3 из 5 · Обычный','Existing tasks start at normal priority');
  await priority('Обычная').click();
  const choices=page.locator('#workspaceMenu [data-priority]');
  assert((await choices.allTextContents()).join('|')==='Критический|Высокий|Обычный|Ниже среднего|Низкий','The chooser explains all five levels');
  assert((await Promise.all((await choices.all()).map(scale))).join()==='11111,11110,11100,11000,10000','Each priority has the correct number of filled bars');
  await page.locator('#workspaceMenu [data-priority="4"]').click();
  assert(!(await page.locator('#drawer').evaluate(el=>el.classList.contains('open'))),'The priority menu does not open the task');
  await page.locator('[data-my-filter=priority]').click();
  assert((await visibleTasks()).join('|')==='Помечу важной|Обычная','Critical is above high, even without a due date');
  assert(await scale(priority('Обычная'))==='11110','The updated priority appears in the list');
  const desktop=page.viewportSize();
  await page.setViewportSize({width:320,height:780});
  assert(await scale(priority('Обычная'))==='11110'&&(await priority('Обычная').boundingBox()).width<=36,'On a phone the scale leaves room for the title');
  await priority('Помечу важной').click();
  assert(await scale(choices.first())==='11111','The full scale is available in the mobile picker');
  await page.locator('#workspaceMenu [data-priority="2"]').click();
  assert((await visibleTasks()).join()==='Обычная','Lowering priority removes the task from the 4–5 filter');
  await page.setViewportSize(desktop);
  await page.evaluate(()=>cloudWriteNow());
  const updated=saves.at(-1).state.data[0].tasks;
  assert(updated.find(t=>t.id===5).priority===4&&!updated.find(t=>t.id===3).important,'Priorities are saved and lowering the level clears the old important flag');

  // The inline «add subtask» form works (Enter creates, Escape cancels) and never throws.
  await page.evaluate(() => { activeProject = 'Alpha'; switchView('tasks'); renderAll(); });
  await page.locator('article.task[data-id="5"] .subtask-add').click();
  await page.locator('.subtask-inline-input').fill('Новая подзадача');
  await page.keyboard.press('Enter');
  assert(await page.evaluate(() => active().tasks.some((t) => t.title === 'Новая подзадача' && t.parent === '5')), 'Enter creates the subtask');
  await page.locator('article.task[data-id="5"] .subtask-add').click();
  await page.locator('.subtask-inline-cancel').click();
  assert(await page.locator('.subtask-inline-editor').count() === 0, 'Cancel closes the inline form');

  assert(!unexpected.length, `Unexpected requests: ${unexpected.join('; ')}`);
  // «＋ Задача без проекта» в «Мои задачи»: новая задача сразу видна в списке без перезагрузки.
  await page.evaluate(() => { window.myTasksFilter = 'noproject'; switchView('mytasks'); });
  await page.locator('#addInboxTask').click();
  await page.locator('#standaloneTaskModal.show').waitFor();
  await page.locator('#standaloneTitle').fill('Создана из списка');
  await page.locator('#standalonePriority').selectOption('4');
  await page.locator('#confirmStandaloneTask').click();
  await page.locator('#myTasksView .mytask-row', { hasText: 'Создана из списка' }).waitFor({ timeout: 3000 });
  assert(await scale(priority('Создана из списка'))==='11110','The new inbox task shows its priority');
  // Перенос в новый проект: создаётся проект, задача переезжает в него.
  await page.evaluate(() => openMoveTaskModal(standaloneTasks.find((x) => x.title === 'Создана из списка').id));
  await page.locator('.move-new-project').click();
  await page.locator('.move-modal-search').fill('Проект из переноса');
  await page.locator('.move-new-project').click();
  await page.waitForFunction(() => data.some((p) => p.name === 'Проект из переноса' && p.tasks.some((t) => t.title === 'Создана из списка')) && !standaloneTasks.some((x) => x.title === 'Создана из списка'), null, { timeout: 3000 });
  assert(await page.evaluate(()=>data.find(p=>p.name==='Проект из переноса').tasks.find(t=>t.title==='Создана из списка').priority===4),'Priority follows the task to its new project');
  // В правой панели заметки не сдвигаются при изменении ширины списка.
  for (const f of ['focus', 'noproject']) {
    await page.evaluate((f) => { window.myTasksFilter = f; switchView('mytasks'); }, f);
    const notes = await page.locator('#workspaceAside .qn-panel').boundingBox();
    for (const w of [0, 600]) {
      await page.evaluate((w) => window.__listWidth.set(w), w);
      const box = await page.locator('#taskStream .mytask-list').first().boundingBox();
      const q = await page.locator('#workspaceAside .qn-panel').boundingBox();
      assert(q.width >= 200 && q.x === notes.x && q.width === notes.width && box.x+box.width < q.x, `Independent notes column (${f}, ${w})`);
      assert(w ? Math.abs(box.width-w)<2 : box.width>600, `List width (${f}, ${w}): ${box.width}`);
    }
  }
  await page.evaluate(() => window.__listWidth.set(0));
  includeShared = true;
  reminders = [21,22].map(id=>({id,kind:'status_request',title:sharedTask.title,sender_name:'Коллега',created_at:new Date().toISOString(),read_at:null,project_id:sharedId,task_id:80}));
  await page.evaluate(async () => {
    await loadSharedProjects();
    await loadNotifications();
    const [alpha] = data;
    alpha.tasks.push({id:82,title:'Поручение коллеге',owner:'Коллега',delegatedBy:cloudSession.user.id,important:true,status:'В работе'});
    alpha.tasks.push({id:83,title:'Критическая CRM',owner:'Яковлев В.',crm:{id:'183',priority:5,st:'new',seen:false,at:2},status:'Очередь'});
    const incoming={owner:'Яковлев В.',status:'В работе',crm:{st:'active',seen:false,at:3}};
    alpha.tasks.push(
      {...incoming,id:84,title:'Новое назначение',crm:{...incoming.crm,id:'184'}},
      {...incoming,id:85,title:'Новый комментарий',crm:{id:'185',st:'waiting',upd:true,at:4},status:'На анализе'},
      {...incoming,id:86,title:'Скрытая из CRM'},
      {...incoming,id:87,title:'Уже завершили',status:'Готово'},
      {...incoming,id:88,title:'Чужая задача',owner:'Коллега'},
      {...incoming,id:89,title:'Вложенная задача',parent:'84'},
    );
    storeHiddenTasks(dayHiddenKeys().add(pinKey(alpha.name,86)));
  });
  await page.locator('[data-my-day="yes"]').click();
  assert((await page.locator('#taskStream .myday-card h4').allTextContents()).map(t=>t.replace(/\s+\d+$/,'')).join('|')==='Напоминания|Просрочено|Сегодня|Новое мне|Приоритет 4–5|Ближайшие 7 дней|На моём контроле|Без проекта','My Day has the requested groups');
  assert((await page.locator('.myday-urgent').textContent()).includes('Просроченная'), 'Overdue task is urgent');
  assert((await page.locator('.myday-upcoming').textContent()).includes('На завтра'), 'Tomorrow appears in upcoming');
  assert((await page.locator('.myday-new').textContent()).includes('Критическая CRM') && (await page.locator('.myday-critical').textContent()).includes('Критическая CRM'), 'Task can be listed in multiple groups');
  const incomingRows=page.locator('.myday-new [data-day-task]');
  const incomingIds=await incomingRows.evaluateAll(rows=>rows.map(r=>r.dataset.dayTask));
  assert(incomingIds.slice(0,3).join()==='84,83,85','Unread assignments first, then CRM changes, then the queue');
  assert(incomingIds.filter(id=>id==='83').length===1,'An unread new task appears only once in the group');
  assert(!incomingIds.some(id=>['86','87','88','89'].includes(id)),'Exclude hidden, closed, other people’s tasks and subtasks');
  assert(await incomingRows.filter({hasText:'Создана из списка'}).count()===1,'A task created via + without an owner stays in the queue after moving to a project');
  assert(Number(await page.locator('.myday-new h4 span').textContent())===incomingIds.length,'Count includes rows beyond the preview');
  assert(await page.locator('.myday-new [data-day-task="84"] .crm-fresh').isVisible(),'Fresh project tasks appear above the fold in the group');
  assert(await scale(page.locator('.myday-new [data-day-task="84"] .priority-button'))==='00000','Missing CRM priority is distinct from a normal task');
  assert(await scale(page.locator('.myday-new [data-day-task="83"] .priority-button'))==='11111','My Day displays the critical CRM priority');
  assert(await page.locator('.myday-critical .mytask-title',{hasText:'Создана из списка'}).count()===1,'My high-priority task stays in My Day when moved to a project without an assignee');
  const dayPriority=page.locator('.myday-critical [data-day-task="84"]');
  await page.locator('.myday-new [data-day-task="84"] .priority-button').click();
  await page.locator('#workspaceMenu [data-priority="4"]').click();
  assert(await dayPriority.locator('.priority-value').textContent()==='4','The chosen level is visible in My Day');
  const levels=await page.locator('.myday-critical .priority-value').allTextContents();
  assert(levels.join('')===levels.slice().sort().reverse().join(''),'Critical tasks precede high-priority ones in My Day');
  await dayPriority.locator('.priority-button').click();
  await page.locator('#workspaceMenu [data-priority="2"]').click();
  assert(await dayPriority.count()===0,'Lowering the priority updates My Day immediately');
  await page.locator('#calendarNav').click();
  await page.locator('#agenda[open] [data-day="0"]').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.myday-new [data-day-task="83"] .mytask-title').click();
  await page.locator('#closeDrawer').click();
  assert(await page.locator('.myday-new [data-day-task="83"]').count()===1,'An opened CRM task in the new status stays in the queue');
  assert(await page.locator('[data-day-task="83"] .crm-fresh').count()===0,'All occurrences lose their unread marker');
  assert((await page.locator('.myday-control').textContent()).includes('Поручение коллеге'), 'Delegated urgent or important tasks are on control');
  assert(await page.locator('#myDayReminders .myday-entry').count()===1, 'Repeated reminders merge by task');
  assert(await page.locator('#dayCount').isVisible() && await page.locator('#dayCount').textContent()==='1', 'One count for repeated requests on the same task');
  const dayCount=Number(await page.locator('#dayUnique').textContent());
  const dayTasks=await page.locator('[data-day-task]').evaluateAll(nodes=>new Set(nodes.map(n=>n.dataset.dayProject+':'+n.dataset.dayTask)).size);
  assert(dayCount===dayTasks+1,'Unique count includes the reminder-only task once');
  await page.locator('#workspaceFocus').getByRole('button',{name:/Ответить/}).click();
  assert(await page.evaluate(()=>currentDrawerTask()?.id===80&&document.activeElement.id==='newComment'), 'Jarvis opens the shared task for a reply');
  await page.locator('#closeDrawer').click();
  assert(!acknowledged, 'Opening the comment field does not acknowledge the request');
  await page.locator('#notifButton').click();
  await page.locator('#notifButton').click();
  assert(!acknowledged, 'Reading the bell does not acknowledge status requests');
  const badges = await page.evaluate(() => {
    const sp = data.find(p => p.shared);
    const t = sp?.tasks.find(x => String(x.id) === '80');
    const prevOwner = t?.owner;
    if (t) t.owner = 'Яковлев В.';
    window.myTasksDay = false; window.myTasksDelegated = false; window.myTasksFilter = 'all';
    renderMyTasks();
    const rows = [...document.querySelectorAll('.mytask-row')];
    const out = {
      reminder: rows.find(r => r.dataset.myOpen === '80')?.textContent || '',
      hot: rows.find(r => r.dataset.myOpen === '1')?.textContent || '',
    };
    if (t) t.owner = prevOwner;
    return out;
  });
  assert(badges.reminder.includes('Просят отчитаться'), 'Main tasks list highlights report-request tasks: ' + badges.reminder.slice(0, 80));
  assert(badges.hot.includes('Горит'), 'Main tasks list highlights overdue tasks: ' + badges.hot.slice(0, 80));
  assert(await page.evaluate(() => getComputedStyle(document.querySelector('.mytask-group h4')).position) === 'sticky', 'Group headers stick while scrolling');
  await page.locator('[data-my-day="yes"]').click();
  await page.locator('#myDayReminders [data-day-open] .mini',{hasText:sharedTask.title}).click();
  await page.locator('#requestTaskStatus').click();
  await page.getByRole('button',{name:'Отправить',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('.friendly-dialog.show'));
  assert(sentReminder?.kind==='status_request' && sentReminder.task_id===80 && sentReminder.shared_project_id===sharedId,'Status request identifies the shared task');
  await page.locator('#closeDrawer').click();
  await page.getByRole('button',{name:'Понятно',exact:true}).click();
  await page.locator('#myDayReminders .myday-entry').waitFor({state:'hidden'});
  assert(acknowledged==='in.(21,22)', 'Acknowledgement persists for each grouped reminder');
  assert(await page.locator('#dayCount').isHidden(), 'The counter disappears along with the last reminder');
  assert(Number(await page.locator('#dayUnique').textContent())===dayTasks, 'Acknowledging clears the reminder-only task from the total');
  sentReminder=null;
  await page.locator('#delegatedNav').click();
  const request=page.getByRole('button',{name:`Запросить статус: ${sharedTask.title}`,exact:true});
  await request.click();
  await page.keyboard.press('Escape');
  assert(!sentReminder, 'Dismissed status request does not send anything');
  await request.click();
  await page.locator('.friendly-dialog button[type=submit]').click();
  await page.waitForFunction(()=>!document.querySelector('.friendly-dialog.show'));
  assert(sentReminder?.kind==='status_request' && sentReminder.owner===sharedTask.owner && sentReminder.task_id===80 && sentReminder.shared_project_id===sharedId,'Request from the list uses its own project and recipient');
  reminders = [{id:23,kind:'status_request',title:sharedTask.title,sender_name:'Коллега',created_at:new Date().toISOString(),read_at:null,project_id:null,task_id:80,project:'Общий'}];
  await page.evaluate(async () => { window.myTasksDay = false; window.myTasksDelegated = false; window.myTasksFilter = 'all'; await loadNotifications(); });
  assert((await page.locator('.mytask-row[data-my-open="80"]').textContent()).includes('Просят отчитаться'), 'Main list refreshes reminder badges after notifications load (fallback by project name)');
  await page.getByRole('button',{name:'Пропустить: Вторая без проекта',exact:true}).click();
  await page.getByRole('button',{name:'Перенести: Быстрая без проекта',exact:true}).click();
  assert(await page.evaluate(()=>!standaloneTasks.some(t=>t.id===50)&&standaloneTasks.some(t=>t.id===51)&&data.find(p=>p.name==='Alpha').tasks.some(t=>t.title==='Быстрая без проекта')), 'Only the confirmed suggestion moves its task');
  assert(scans===1, 'Automatic analysis is not repeated on reload or view changes on the same day');
  // В длинном списке одинаковые локальные id в разных проектах не смешивают метки CRM.
  await page.evaluate(() => {
    const tasks = Array.from({length: 100}, (_, i) => ({
      id: 9000+i, title: `Выполнено ${i}`, status: 'Готово', archived: true, owner: 'owner@example.test',
      completedAt: new Date(Date.UTC(2025,0,1)-i*86400000).toISOString(),
    }));
    data.push({name:'История',tasks}, {name:'Из CRM',tasks:[{...tasks[99],title:'Итог из CRM',crm:{id:135,personal:true,st:'done',priority:4}}]});
    window.myTasksProject='';window.myTasksFilter='done';renderMyTasks();
  });
  const history = page.locator('#taskStream [data-my-project="История"][data-my-open="9099"]');
  const linked = page.locator('#taskStream [data-my-project="Из CRM"][data-my-open="9099"]');
  const badge = linked.locator('.crm-badge');
  await linked.scrollIntoViewIfNeeded();
  await expect(badge).toBeInViewport();
  await expect(badge).toBeVisible();
  // content-visibility:auto может отрисовать текст через несколько кадров после прокрутки.
  await expect(badge).toHaveText(/^CRM №135$/u, { useInnerText: true });
  await expect(history.locator('.crm-badge')).toHaveCount(0);
  await history.locator('[data-my-grip]').click({timeout:4000});
  await history.locator('.mytask-title').click();
  assert(await page.locator('#dTitle').textContent() === 'Выполнено 99', 'A task out of the initial viewport opens the right card');
  assert(!unexpected.length, `Unexpected requests: ${unexpected.join('; ')}`);
  assert(!errors.length, `Browser page errors: ${errors.join('; ')}`);
  console.log('My tasks focus OK: deadlines, no-project, pinned, important, rest; pin + important saved; subtask form');
} finally {
  await browser.close();
  await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
}
