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
const remoteState = { data: [proj('Альфа'), proj('Бета'), proj('Гамма')], projectMeta: {}, standaloneTasks: [], members: [] };
let lastState = null;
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
  const order = () => page.locator('#projects .project').evaluateAll((els) => els.map((e) => e.dataset.project));
  // Группа через меню проекта: новая группа «ЭР».
  await page.evaluate(() => { activeProject = 'Бета'; renderAll(); });
  await page.locator('#projectMenuButton').click();
  await page.locator('[data-project-action="__group"]').click();
  await page.locator('.friendly-dialog select[name=f0]').selectOption('__new');
  await page.locator('.friendly-dialog input[name=f1]').fill('ЭР');
  await page.locator('.friendly-dialog button[type=submit]').click();
  await page.evaluate(() => { setProjectGroup('Гамма', 'ЭР'); });
  const heads = () => page.locator('#projects .proj-group-head').evaluateAll((els) => els.map((e) => e.dataset.group));
  assert((await heads()).join() === 'ЭР', 'Group header shown: ' + (await heads()));
  assert((await order()).join() === 'Альфа,Бета,Гамма', 'Grouped projects stay together, ungrouped first: ' + (await order()));
  const ind = await page.evaluate(() => { const g = getComputedStyle(document.querySelector('#projects .project[data-project="Бета"]')).marginLeft; const u = getComputedStyle(document.querySelector('#projects .project[data-project="Альфа"]')).marginLeft; return [parseFloat(g), parseFloat(u)]; });
  assert(ind[0] > ind[1] + 8, 'Projects of a group are indented: ' + ind);
  // Свернуть: скрываются все проекты группы, даже выбранный.
  await page.evaluate(() => { activeProject = 'Бета'; switchView('tasks'); renderAll(); });
  assert(await page.evaluate(() => projectMeta['Бета']?.group) === 'ЭР', 'The selected project is in the group');
  assert(await page.locator('#projects .project[data-project="Бета"].active').count() === 1, 'The project in the group is selected');
  await page.locator('.proj-group-head').click();
  const vis = () => page.locator('#projects .project').evaluateAll((els) => els.filter((e) => e.style.display !== 'none').map((e) => e.dataset.project));
  assert((await vis()).join() === 'Альфа', 'Collapsed group hides all its projects, even the selected one: ' + (await vis()));
  await page.locator('.proj-group-head').click();
  assert((await vis()).length === 3, 'Expanded again');
  // Перетаскивание проекта на подпись группы и на проект другой группы.
  await page.locator('#projects .project[data-project="Альфа"]').dragTo(page.locator('.proj-group-head[data-group="ЭР"]'));
  assert(await page.evaluate(() => projectMeta['Альфа']?.group) === 'ЭР', 'Drop on a group header assigns the group');
  await page.locator('#projects .project[data-project="Гамма"]').dragTo(page.locator('#projects .project[data-project="Бета"]'), { targetPosition: { x: 20, y: 2 } });
  await page.evaluate(() => { setProjectGroup('Альфа', ''); });
  await page.locator('#projects .project[data-project="Альфа"]').dragTo(page.locator('#projects .project[data-project="Гамма"]'), { targetPosition: { x: 20, y: 2 } });
  assert(await page.evaluate(() => projectMeta['Альфа']?.group) === 'ЭР', 'Drop on a project of a group joins that group: ' + await page.evaluate(() => JSON.stringify(projectMeta)));
  await page.evaluate(() => { setProjectGroup('Альфа', ''); });
  // Порядок групп: группа стоит там, где её проекты; её можно ставить между любыми проектами.
  await page.evaluate(() => { setProjectGroup('Альфа', 'НС'); });
  assert((await heads()).join() === 'НС,ЭР', 'Groups follow the order of their projects: ' + (await heads()));
  await page.locator('.proj-group-head[data-group="НС"]').dragTo(page.locator('.proj-group-head[data-group="ЭР"]'), { targetPosition: { x: 20, y: 25 } });
  assert((await heads()).join() === 'ЭР,НС', 'Dragging a group header below another moves it: ' + (await heads()));
  await page.locator('.proj-group-head[data-group="НС"]').dragTo(page.locator('.proj-group-head[data-group="ЭР"]'), { targetPosition: { x: 20, y: 2 } });
  assert((await heads()).join() === 'НС,ЭР', 'Dragging a group header above another moves it up: ' + (await heads()));
  await page.locator('.proj-group-head[data-group="НС"]').dragTo(page.locator('#projects .project[data-project="Гамма"]'));
  assert((await heads()).join() === 'ЭР,НС', 'Dropping a group on a project of a lower group puts it after: ' + (await heads()));
  await page.locator('.proj-group-head[data-group="НС"]').dragTo(page.locator('#projects .project[data-project="Бета"]'));
  assert((await heads()).join() === 'НС,ЭР', 'Dropping a group on a project of an upper group puts it before: ' + (await heads()));
  // Группа между обычными проектами.
  await page.evaluate(() => { data.push({ name: 'Дельта', tasks: [] }); data.push({ name: 'Эпсилон', tasks: [] }); renderAll(); });
  const all = () => page.locator('#projects > *').evaluateAll((els) => els.map((e) => e.dataset.project || ('[' + e.dataset.group + ']')));
  assert((await all()).join() === '[НС],Альфа,[ЭР],Гамма,Бета,Дельта,Эпсилон', 'Plain projects follow groups in order: ' + (await all()));
  // dragTo прокручивает список до цели ещё до первого движения мыши.
  // Начинаем перетаскивание за заголовок, затем прокручиваем список с зажатой кнопкой.
  const dragGroupTo = async (project, after) => {
    const head=page.locator('.proj-group-head[data-group="ЭР"]');
    const target=page.locator(`#projects .project[data-project="${project}"]`);
    await head.hover();
    const start=await head.boundingBox();
    await page.mouse.down();
    await page.mouse.move(start.x+start.width/2+12,start.y+start.height/2,{steps:3});
    assert(await head.evaluate(e=>e.classList.contains('dragging')), 'Dragging the group, not a single project');
    await target.scrollIntoViewIfNeeded();
    const end=await target.boundingBox();
    await page.mouse.move(end.x+20,end.y+(after?end.height-6:6),{steps:5});
    await page.mouse.up();
  };
  await dragGroupTo('Эпсилон',true);
  assert((await all()).join() === '[НС],Альфа,Дельта,Эпсилон,[ЭР],Гамма,Бета', 'Group dropped below a plain project: ' + (await all()));
  await dragGroupTo('Дельта',false);
  assert((await all()).join() === '[НС],Альфа,[ЭР],Гамма,Бета,Дельта,Эпсилон', 'Group dropped above a plain project: ' + (await all()));
  await page.evaluate(() => { data.splice(data.findIndex((p) => p.name === 'Дельта'), 1); data.splice(data.findIndex((p) => p.name === 'Эпсилон'), 1); projectOrder = data.map((p) => p.name); renderAll(); });
  await page.evaluate(() => { setProjectGroup('Альфа', ''); });
  assert((await heads()).join() === 'ЭР', 'Empty group disappears: ' + (await heads()));
  // Сохранение и перезагрузка.
  await page.evaluate(() => cloudWriteNow());
  await page.waitForTimeout(300);
  const st = Array.isArray(lastState) ? lastState[0] : lastState;
  assert(st?.state?.projectMeta?.['Бета']?.group === 'ЭР', 'Group saved to the cloud: ' + JSON.stringify(st?.state?.projectMeta));
  await page.reload();
  await page.locator('.app').waitFor({ state: 'visible' });
  assert((await heads()).join() === 'ЭР', 'Group remembered after reload');
  // Переименование проекта переносит группу; «Без группы» снимает её.
  await page.evaluate(() => { activeProject = 'Бета'; renderAll(); editProjectGroup(); });
  await page.locator('.friendly-dialog select[name=f0]').selectOption('');
  await page.locator('.friendly-dialog button[type=submit]').click();
  assert(await page.evaluate(() => !projectMeta['Бета']?.group), 'Group removed');
  assert((await order()).join() === 'Альфа,Гамма,Бета', 'Order: ' + (await order()));
  // Чек-лист: Enter добавляет, Esc очищает, кнопки «Добавить» нет.
  await page.evaluate(() => { activeProject = 'Альфа'; renderAll(); switchView('tasks'); });
  await page.locator('article.task').first().locator('.tasktitle').click();
  await page.waitForFunction(() => document.querySelector('#drawer').classList.contains('open'));
  assert(await page.locator('#addChecklistItem').count() === 0, 'The add button is gone');
  await page.locator('#newChecklistItem').fill('Первый пункт');
  await page.keyboard.press('Enter');
  assert(await page.locator('#checklistItems .checklist-row').count() === 0, 'Plain Enter does not add a checklist item');
  await page.keyboard.press('Control+Enter');
  assert(await page.locator('#checklistItems .checklist-row').count() === 1, 'Ctrl+Enter adds a checklist item');
  assert(await page.locator('#newChecklistItem').inputValue() === '', 'Input cleared after Enter');
  await page.locator('#newChecklistItem').fill('Не нужно');
  await page.keyboard.press('Escape');
  assert(await page.locator('#newChecklistItem').inputValue() === '' && await page.locator('#drawer.open').count() === 1, 'Esc clears the input and keeps the card open');
  assert(await page.locator('#checklistItems .checklist-row').count() === 1, 'Esc adds nothing');
  // Ширина списка ограничена доступным местом, заметки остаются в своей колонке.
  await page.evaluate(() => { standaloneTasks.push({ id: 9001, title: 'Без проекта', status: 'Очередь', owner: '', end: '', description: '', comment: '' }); window.myTasksFilter = 'focus'; openPersonalSection('mytasks'); window.renderQuickNotes && window.renderQuickNotes(); });
  await page.keyboard.press('Escape');
  const edges = () => page.evaluate(() => {
    const stream=document.querySelector('#taskStream'), style=getComputedStyle(stream);
    const l=stream.querySelector('.mytask-list').getBoundingClientRect(), q=document.querySelector('#workspaceAside .qn-panel').getBoundingClientRect();
    return { l:l.width, q:q.width, gap:q.left-l.right, available:stream.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight) };
  });
  const initial=await edges();
  for (const w of [520, 860, 1000]) {
    await page.evaluate((v) => __listWidth.set(v), w);
    const e = await edges();
    assert(e.q > 200 && e.q===initial.q && e.gap>0, `Notes stay to the right at ${w}: ${JSON.stringify(e)}`);
    assert(Math.abs(e.l-Math.min(w,e.available))<2, `List follows the width ${w}: ${JSON.stringify(e)}`);
  }
  await page.evaluate(() => __listWidth.set(0));
  // Пустая группа: создаётся без переноса проекта, держится после перезагрузки, удаляется крестиком, принимает проект.
  await page.evaluate(() => { activeProject = 'Альфа'; renderAll(); });
  const grpBefore = await page.evaluate(() => projectMeta['Альфа'] && projectMeta['Альфа'].group || '');
  await page.locator('#projectMenuButton').click();
  await page.locator('[data-project-action="__group"]').click();
  await page.locator('.friendly-dialog select[name=f0]').selectOption('__empty');
  await page.locator('.friendly-dialog input[name=f1]').fill('Пустая');
  await page.locator('.friendly-dialog button[type=submit]').click();
  assert((await heads()).includes('Пустая'), 'Empty group header shown: ' + (await heads()));
  assert((await page.evaluate(() => projectMeta['Альфа'] && projectMeta['Альфа'].group || '')) === grpBefore, 'Project is not moved into an empty group');
  assert((await page.locator('#projects .proj-group-head[data-group="Пустая"] .count').innerText()).toLowerCase().includes('пусто'), 'Empty group is marked');
  await page.evaluate(() => { setProjectGroup('Альфа', 'Пустая'); });
  assert((await page.locator('#projects .proj-group-head[data-group="Пустая"] .count').innerText()) === '1', 'Project joins the empty group');
  await page.evaluate(() => { setProjectGroup('Альфа', ''); });
  assert(!(await heads()).includes('Пустая'), 'Group without projects disappears as before');
  await page.evaluate(() => { activeProject = 'Альфа'; renderAll(); });
  await page.locator('#projectMenuButton').click();
  await page.locator('[data-project-action="__group"]').click();
  await page.locator('.friendly-dialog select[name=f0]').selectOption('__empty');
  await page.locator('.friendly-dialog input[name=f1]').fill('Ещё');
  await page.locator('.friendly-dialog button[type=submit]').click();
  await page.locator('#projects .proj-group-head[data-group="Ещё"] [data-gdel]').click();
  assert(!(await heads()).includes('Ещё'), 'Empty group deleted by the cross');
  // С длинным портфелем проверяем именно видимую область проектов, а не высоту всего меню.
  await page.evaluate(()=>{
    for(let i=1;i<=30;i++){
      const name='Тестовый проект '+i;
      data.push({name,tasks:[]});
      projectMeta[name]={group:'Группа '+Math.ceil(i/5)};
    }
    renderProjects();
  });
  for(const height of [950,768]){
    await page.setViewportSize({width:1440,height});
    const layout=await page.evaluate(()=>{
      const list=document.querySelector('#projects'),side=list.closest('.sidebar');
      list.scrollTop=0;
      const bounds=list.getBoundingClientRect();
      const rows=[...list.querySelectorAll('.project')].map(e=>e.getBoundingClientRect());
      const count=rows.filter(r=>r.height&&r.top>=bounds.top&&r.bottom<=bounds.bottom).length;
      const tools=document.querySelector('#workspaceTools').getBoundingClientRect();
      list.scrollTop=list.scrollHeight;
      const last=list.lastElementChild.getBoundingClientRect(),account=document.querySelector('#workspaceAccount').getBoundingClientRect();
      return {space:list.clientHeight,count,lastReachable:last.bottom<=bounds.bottom+1,scrolled:list.scrollTop>0,
        toolsFixed:tools.top===document.querySelector('#workspaceTools').getBoundingClientRect().top,
        fits:account.bottom<=innerHeight+1&&side.scrollHeight<=side.clientHeight+1};
    });
    console.log(`Sidebar ${height}px: project list ${layout.space}px, ${layout.count} complete project rows`);
    assert(layout.space>=height*.40&&layout.count>=(height===950?10:7),`Projects need room at ${height}px: ${JSON.stringify(layout)}`);
    assert(layout.lastReachable&&layout.scrolled&&layout.toolsFixed&&layout.fits,'All projects are reachable without scrolling tools or account off screen');
  }
  assert(!errors.length, 'Page errors: ' + errors.join('; '));
  console.log('Project groups OK: menu, header, collapse, saved, checklist Enter/Esc');
} finally {
  await browser.close();
  await new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
}
