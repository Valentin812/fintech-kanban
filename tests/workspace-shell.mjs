import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });
const user = { id: '00000000-0000-4000-8000-000000000001', email: 'owner@example.test', user_metadata: {} };
const html = await readFile('index.html');
const requests = [], errors = [], sent = [];
const task = (id, title, extra={}) => ({id, title, owner:user.email, status:'Очередь', description:'', comment:'', end:'', ...extra});
const state = {
  data: [
    {name:'Альфа',tasks:[task(1,'Сверить показатели'),task(2,'Итоги за месяц',{checklist:[1,2,3,4].map(n=>({text:`Шаг ${n}`,done:n===1}))}),task(3,'Проверить обновление',{status:'В работе'})]},
    {name:'Бета',tasks:[task(1,'Запросить документы'),task(4,'Проверить протокол',{owner:'Анна, Борис',delegatedBy:user.id,status:'На анализе'})]},
  ],
  projectMeta:{Альфа:{extraStatuses:['Тестирование']}},
  standaloneTasks:[task(1,'Звонок партнёру'),task(6,'Личная заметка',{owner:''}),task(7,'Задание коллеге',{owner:'Анна'})],
  quickNotes:[],members:[],
};
try {
  const page=await browser.newPage({viewport:{width:1230,height:820}});
  page.setDefaultTimeout(6000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const req=route.request(), url=new URL(req.url());
    if(url.href==='http://workspace.test/')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
    const ok=json=>route.fulfill({json});
    if(url.hostname==='vdlfdnhfiiltdyrucdtn.supabase.co'){
      const path=url.pathname;
      if(path==='/auth/v1/user')return ok(user);
      if(path==='/rest/v1/kanban_state')return ok(req.method()==='GET'?[{state,user_id:user.id}]:[]);
      if(path.startsWith('/rest/v1/')&&req.method()==='GET')return ok([]);
      if(path==='/functions/v1/admin-users')return route.fulfill({status:403,json:{}});
      if(path==='/functions/v1/assistant'&&req.postDataJSON().mode==='project_suggestions')return ok({actions:[]});
      if(path==='/functions/v1/telegram-notify'){sent.push(req.postDataJSON());return ok({in_app:true})}
    }
    requests.push(`${req.method()} ${url.pathname}`);
    return route.abort();
  });
  await page.addInitScript(user=>{
    localStorage.setItem('fintech-kanban-session',JSON.stringify({user,access_token:'mock',refresh_token:'mock'}));
    localStorage.setItem('fintech-kanban-jarvis-popup-snooze',String(Date.now()+3600000));
  },user);
  await page.goto('http://workspace.test/');
  await page.locator('.app').waitFor();
  await page.evaluate(()=>{
    const date=d=>new Date(Date.now()+86400000*d).toLocaleDateString('ru-RU');
    data[0].tasks[0].end=date(-2);
    data[0].tasks[1].end=date(0);
    data[1].tasks[1].end=date(-1);
    projectMeta.__meetings__={list:[{id:'m1',date:localDateKey(),time:'16:00',title:'Проверка релиза',status:'planned',tasks:[],projects:['Альфа']},
      {id:'m2',date:localDateKey(),time:'09:00',title:'Планёрка',status:'planned',tasks:[],projects:[]},
      {id:'m3',date:'2001-01-01',time:'10:00',title:'Старая встреча',tasks:[],projects:[]}]};
    renderAll();
  });
  const $=s=>page.locator(s);
  const row=title=>$('#taskStream .mytask-row').filter({hasText:title});
  const fill=button=>button.evaluate(b=>getComputedStyle(b,'::before').backgroundImage);
  const circleFill=title=>fill(row(title).locator('.ws-quick'));
  const mode=k=>$(`[data-ws-mode="${k}"]`);
  const moreFilters=$('.ws-expand-filters');
  const filterMenu=$('#workspaceMenu:popover-open');
  const checkFilterMenu=async()=>{
    const bar=$('.ws-tabs [role=group]');
    await bar.locator('.ws-overflow').first().waitFor({state:'attached'});
    const before=await bar.boundingBox();
    const taskTop=(await $('.mytask-row').first().boundingBox()).y;
    await moreFilters.click();
    assert.equal(await moreFilters.getAttribute('aria-expanded'),'true');
    assert.deepEqual(await bar.boundingBox(),before,'Opening filters keeps the row in place');
    assert.equal((await $('.mytask-row').first().boundingBox()).y,taskTop,'The menu never pushes tasks down');
    assert.equal(await filterMenu.locator('button').count(),await bar.locator('button').count(),'The menu offers every filter');
    const box=await filterMenu.boundingBox();
    assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=page.viewportSize().width&&box.y+box.height<=page.viewportSize().height);
  };
  assert.equal(await $('#dayNav').getAttribute('aria-pressed'),'true');
  assert.equal(await $('#taskStream h2').textContent(),'Мой день');
  await page.evaluate(()=>{
    projectMeta.Альфа.mapId='alpha';
    projectMeta.Бета={...projectMeta.Бета,mapId:'beta'};
    projectMeta.__jarvis__={...projectMeta.__jarvis__,atlas:{projectLinks:[
      {from:'alpha',to:'beta',type:'needs',label:'Проверка',task:{project:'alpha',id:1}},
    ]}};
    renderAll();
  });
  await $('.myday-dependencies .mytask-title').first().click();
  assert.match(await $('#drawerRelations').innerText(),/Зависит от: Бета/);
  assert.ok(await $('#drawerNextDone').isHidden());
  await $('#drawerNextInput').fill('Сверить итог');
  await $('#drawerNextAdd button').click();
  assert.equal(await $('#drawerNextText').innerText(),'Сверить итог');
  await $('#drawerNextDone').click();
  assert.equal(await $('#drawerNextText').innerText(),'Все пункты выполнены.');
  await $('#checklistItems [data-remove-check="0"]').click();
  await $('#closeDrawer').click();
  const attention=$('.day-attention');
  assert.equal(await $('#taskStream section').first().getAttribute('class'),'day-attention');
  assert.deepEqual(await attention.locator('article strong').allTextContents(),['Сверить показатели','Проверить протокол','Итоги за месяц']);
  assert.match(await attention.locator('article').first().innerText(),/Связь проекта: Зависит от: Бета — Проверка/);
  assert.match(await attention.locator('article').nth(1).innerText(),/Ответственный: Анна, Борис/);
  assert.match(await attention.locator('article').last().innerText(),/Следующий пункт: Шаг 2/);
  await attention.getByRole('button',{name:'Открыть задачу: Итоги за месяц'}).click();
  assert.equal(await $('#dTitle').innerText(),'Итоги за месяц');
  assert.equal(await $('#drawerNextText').innerText(),'Шаг 2');
  assert.ok(await $('#drawerNextAdd').isHidden());
  await $('#closeDrawer').click();
  await page.evaluate(()=>{projectMeta.__jarvis__.atlas.projectLinks=[];renderAll()});
  await $('.myday-tabs').getByRole('button',{name:'Календарь',exact:true}).click();
  await $('#agenda[open] [data-day="0"]').waitFor();
  await page.keyboard.press('Escape');
  assert.ok(await $('#calendarNav').evaluate(b=>b===document.activeElement));
  await $('#myTasksNav').click();
  assert.equal(await $('#myTasksNav').getAttribute('aria-pressed'),'true');
  assert.equal(await $('#workspaceAside .ws-event').count(),2);
  assert.match(await $('.ws-event').first().textContent(),/Планёрка/);
  assert.ok((await $('.mytask-row').first().boundingBox()).y<275,'First task above the fold on a laptop');
  assert.equal(await $('.mytask-group-overdue .mytask-title').textContent(),'Сверить показатели');
  assert.equal(await $('.mytask-group-today .mytask-title').textContent(),'Итоги за месяц');
  assert.match(await circleFill('Итоги за месяц'),/25%/,'One checked item out of four fills a quarter circle');
  await checkFilterMenu();
  assert.match(await filterMenu.locator('[aria-pressed=true]').textContent(),/Главное/);
  await page.keyboard.press('Escape');
  assert.ok(await filterMenu.isHidden()&&await moreFilters.getAttribute('aria-expanded')==='false');
  assert.ok(await moreFilters.evaluate(b=>document.activeElement===b),'Escape returns focus to More');
  await page.keyboard.press('Shift+Tab');
  assert.ok(await $('.mytask-filter-buttons').evaluate(bar=>bar.contains(document.activeElement)&&bar.scrollLeft===0),'Tab skips buttons outside the visible row');
  await checkFilterMenu();
  await filterMenu.getByRole('button',{name:/Завершённые/}).click();
  assert.ok(await filterMenu.isHidden());
  assert.equal(await $('[data-my-filter=done]').getAttribute('aria-pressed'),'true');
  await $('[data-my-filter=focus]').click();
  const firstIdea=await $('#workspaceFocus p').textContent();
  await $('#workspaceFocus [aria-label="Следующая подсказка"]').click();
  assert.notEqual(await $('#workspaceFocus p').textContent(),firstIdea);
  await $('#workspaceFocus [aria-label="Предыдущая подсказка"]').click();
  assert.equal(await $('#workspaceFocus p').textContent(),firstIdea);
  await $('#dayNav').click();
  await $('#dayNote').click();
  assert.ok(await $('#qnPop .qn-input').evaluate(e=>e===document.activeElement));
  await page.keyboard.press('Escape');
  assert.ok(await $('#dayNote').evaluate(e=>e===document.activeElement));
  const explain=$('.myday-today .ws-describe');
  await explain.click();
  assert.ok(await $('#day-today-hint').isVisible());
  assert.match(await $('#day-today-hint').textContent(),/сегодняшнего дня/);
  await explain.click();
  assert.ok(await $('#day-today-hint').isHidden());
  assert.match(await fill($('.myday-today .ws-quick')),/25%/);
  await $('.myday-today [data-day-task] .mytask-title').click();
  assert.equal(await $('#dTitle').textContent(),'Итоги за месяц');
  await $('#drawerNextDone').click();
  assert.ok(await $('#checklistItems [data-check="1"]').isChecked());
  assert.equal(await $('#drawerNextText').innerText(),'Шаг 3');
  await $('#closeDrawer').click();
  assert.match(await fill($('.myday-today .ws-quick')),/50%/,'My Day reflects checklist changes on close');
  await $('.myday-today .ws-quick').click();
  assert.equal(await $('.myday-today [data-day-task]').count(),0);
  await $('#undoToast button').click();
  assert.equal(await $('.myday-today .mytask-title').textContent(),'Итоги за месяц');
  await $('#myTasksNav').click();
  const streamWidth=async()=>(await $('#taskStream').boundingBox()).width;
  const width=await streamWidth();
  await $('#workspaceNotes .qn-input').fill('Незаконченная заметка');
  await $('#workspaceClose').click();
  assert.ok(await streamWidth()>width+250);
  await $('#navFold').click();
  assert.ok((await $('.sidebar').boundingBox()).width<75);
  assert.ok(await $('#calendarNav .ws-icon').isVisible(),'The calendar is identifiable in the collapsed sidebar');
  await $('#navFold').click();
  const grip=$('.side-resizer');
  await grip.hover();
  await page.mouse.down();
  await page.mouse.move(432,260,{steps:6});
  await page.mouse.up();
  assert.ok((await $('.sidebar').boundingBox()).width>400);
  await page.setViewportSize({width:840,height:820});
  const handle=await grip.boundingBox(),side=await $('.sidebar').boundingBox();
  assert.ok(Math.abs(handle.x+handle.width/2-side.width)<1,'After resizing, the grip stays at the sidebar edge instead of covering tasks');
  await grip.dblclick();
  await page.setViewportSize({width:1230,height:820});
  await $('#workspaceClose').click();
  await $('[data-my-filter=today]').click();
  assert.deepEqual(await $('.mytask-title').allTextContents(),['Итоги за месяц']);
  await mode('board').click();
  assert.ok(await $('#workspaceAside').isHidden());
  assert.equal(await $('.ws-lane .mytask-row').count(),1);
  await row('Итоги за месяц').dragTo($('[data-ws-status="В работе"]'));
  await $('[data-ws-status="В работе"] .mytask-row').waitFor();
  await $('#undoToast button').click();
  assert.equal(await $('[data-ws-status="Очередь"] .mytask-row').count(),1);
  await $('[data-my-filter=active]').click();
  await row('Сверить показатели').dragTo($('[data-ws-status="На анализе"]'));
  assert.deepEqual(await page.evaluate(()=>[data[0].tasks[0].status,data[1].tasks[0].status,standaloneTasks[0].status]),['На анализе','Очередь','Очередь']);
  await mode('list').click();
  assert.equal(await $('#workspaceNotes .qn-input').inputValue(),'Незаконченная заметка','Draft survives a list refresh');
  assert.match(await circleFill('Сверить показатели'),/75%/,'Review has a three-quarter circle after changing status');
  assert.equal(await row('Сверить показатели').locator('.ws-quick').evaluate(b=>getComputedStyle(b).borderColor),
    await row('Проверить обновление').locator('.ws-quick').evaluate(b=>getComputedStyle(b).borderColor),'Both steps use the same blue ring');
  assert.equal(await circleFill('Запросить документы'),'none','Queued tasks have an empty circle');
  await row('Проверить обновление').locator('.ws-quick').hover();
  assert.equal(await circleFill('Проверить обновление'),'none','Hover clears the fill for the completion checkmark');
  await row('Сверить показатели').locator('.mytask-status').click();
  await $('#workspaceMenu').getByText('Тестирование').click();
  assert.equal(await page.evaluate(()=>data[0].tasks[0].status),'Тестирование');
  await row('Запросить документы').locator('.ws-quick').click();
  assert.ok(await page.evaluate(()=>data[1].tasks[0].archived&&data[1].tasks[0].completedAt));
  assert.equal(await $('#projects [data-project="Бета"] .count').textContent(),'1','Project counts exclude completed tasks');
  await $('#undoToast button').click();
  assert.ok(await page.evaluate(()=>!taskClosed(data[1].tasks[0])));
  assert.equal(await $('#projects [data-project="Бета"] .count').textContent(),'2');
  await $('[data-my-filter=noproject]').click();
  await row('Задание коллеге').locator('.ws-quick').click();
  await $('[data-my-filter=done]').click();
  await row('Задание коллеге').locator('.ws-quick').click();
  assert.ok(await page.evaluate(()=>!taskClosed(standaloneTasks.find(t=>t.id===7))));
  await $('[data-my-filter=active]').click();
  await $('.mytask-group-overdue [data-ws-group]').click();
  assert.ok(await row('Сверить показатели').isHidden());
  await $('.mytask-group-overdue [data-ws-group]').click();
  await row('Сверить показатели').locator('.ws-due').click();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'wsNewDue');
  assert.ok(await $('#drawer.open').count()===0);
  const previousDue=await $('#wsNewDue').inputValue();
  await $('#wsNewDue').fill('2099-12-01');
  await $('#workspaceMenu').getByText('Отмена',{exact:true}).click();
  await row('Сверить показатели').locator('.ws-due').click();
  assert.equal(await $('#wsNewDue').inputValue(),previousDue);
  await $('#wsNewDue').fill('2099-12-01');
  await $('#workspaceMenu').getByText('Сохранить',{exact:true}).click();
  assert.equal(await page.evaluate(()=>data[0].tasks[0].end),'01.12.2099');
  assert.equal(await $('.mytask-group-overdue').getByText('Сверить показатели',{exact:true}).count(),0);
  await $('#delegatedNav').click();
  assert.equal(await row('Проверить протокол').count(),1,'One task with two owners');
  assert.match(await $('.ws-employee h4').textContent(),/Анна.*Просрочено: 1/);
  await $('[data-delegated-owner="борис"]').click();
  assert.match(await $('.ws-employee h4').textContent(),/Борис/);
  assert.equal(await circleFill('Проверить протокол'),'none','The status circle does not cover the comment button');
  await row('Проверить протокол').locator('.ws-quick').click();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'newComment');
  assert.equal(sent.length,0);
  await $('#closeDrawer').click();
  await $('#myTasksNav').click();
  await page.keyboard.press('Control+k');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'globalSearch');
  await $('#globalSearch').fill('Звонок партнёру');
  await page.keyboard.press('Enter');
  assert.equal(await $('#drawer.open #dTitle').textContent(),'Звонок партнёру');
  await $('#closeDrawer').click();
  await $('#globalSearch').fill('Бета');
  await $('#globalSearchResults button').first().click();
  assert.ok(await $('#board').isVisible() && await page.evaluate(()=>activeProject==='Бета'));
  await $('#homeNav').click();
  await $('#homeOpenInbox').click();
  assert.equal(await $('#taskStream [data-my-project="Альфа"]').count(),0);
  assert.ok(await row('Звонок партнёру').isVisible());
  await $('#homeNav').click();
  await $('#homeShowAllTasks').click();
  assert.ok(await row('Звонок партнёру').isVisible()&&await row('Запросить документы').isVisible(),'All tasks includes projects and inbox');
  // В двух проектах и в списке без проекта уже есть карточки с одинаковым локальным номером.
  await page.evaluate(()=>{
    data[1].tasks.push({id:9,parent:'1',title:'Уточнить реквизиты',status:'Очередь'});
    Object.assign(projectMeta.Бета??={},{
      milestones:[{name:'Договор',taskIds:[1,4]}],
      docs:[{title:'Памятка',url:'https://example.test/guide',taskIds:['1',4]}],
      links:[{title:'Карточка клиента',url:'https://example.test/customer',taskIds:[1]}]
    });
    projectMeta.__myorder__={list:[pinKey('Альфа',1),pinKey('Бета',1)]};
  });
  await row('Запросить документы').locator('.mytask-pin').click();
  await row('Запросить документы').locator('.mytask-title').click();
  await $('#dNewDoc').fill('Проект договора https://example.test/a.pdf');
  await $('#removeFromProject').click();
  await $('.friendly-dialog button.primary').click();
  await $('[data-my-filter=pinned]').click();
  assert.equal(await row('Запросить документы').getAttribute('data-my-project'),'','Pinned inbox tasks are available in Pinned');
  await row('Запросить документы').locator('.mytask-title').click();
  assert.equal(await $('#dLinks a').count(),3,'Direct and project-bound materials are available without a project');
  await $('#dRelatedTasks button').click();
  assert.equal(await $('#dTitle').textContent(),'Уточнить реквизиты');
  assert.ok(await $('#standaloneToProject').isHidden());
  await $('#dDescription').fill('Нужен номер счёта');
  await $('#dRelatedTasks button').click();
  assert.equal(await $('#dTitle').textContent(),'Запросить документы');
  await $('#deleteTask').click();
  assert.ok(await page.evaluate(()=>!standaloneTasks.some(t=>t.title==='Уточнить реквизиты'||t.title==='Запросить документы')),'No orphaned subtask after deleting the parent');
  await $('#undoToast button').click();
  await row('Запросить документы').locator('.mytask-title').click();
  assert.match(await $('#dRelatedTasks').textContent(),/Уточнить реквизиты/);
  assert.equal(await $('#pinTask').getAttribute('aria-pressed'),'true');
  await $('#pinTask').click();
  await $('#pinTask').click();
  await $('#standaloneToProject').click();
  await $('.move-modal-search').fill('Альфа');
  await $('.move-project-option[data-project-index]').click();
  assert.ok(await page.evaluate(()=>{
    const moved=data[0].tasks.find(t=>t.title==='Запросить документы');
    return moved&&isPinned('Альфа',moved.id)&&!isPinned('Бета',1)&&!isPinned('Альфа',1)&&
      projectMeta.__myorder__.list.join()===[pinKey('Альфа',1),pinKey('Альфа',moved.id)].join()&&
      moved.documents[0].title==='Проект договора'&&moved.documents[0].url==='https://example.test/a.pdf'&&
      data[0].tasks.some(t=>t.title==='Уточнить реквизиты'&&t.parent===String(moved.id)&&t.description==='Нужен номер счёта')&&
      data[1].tasks.length===1&&standaloneTasks.length===3&&standaloneTasks[0].title==='Звонок партнёру';
  }),'Task, subtask, pin and order follow both moves without touching namesakes');
  await page.evaluate(()=>{activeProject='Бета';switchView('roadmap');renderManualRoadmap()});
  assert.equal(await $('.milestone-task').count(),2,'Both tasks are still linked to their original milestone');
  await $('.milestone-task').filter({hasText:'Запросить документы'}).getByRole('button').click();
  assert.equal(await $('#dProject').textContent(),'Альфа');
  assert.equal(await $('#dLinks a').count(),3);
  await $('#dLinks .task-link-row').filter({hasText:'Карточка клиента'}).locator('[data-remove-link]').click();
  await $('#standaloneToProject').click();
  await $('.move-project-option[data-project-index]').click();
  assert.ok(await page.evaluate(()=>{
    const meta=projectMeta.Бета,task=data[1].tasks.find(t=>t.title==='Запросить документы');
    return [meta.milestones[0],meta.docs[0]].every(x=>x.taskIds.includes(task.id)&&x.taskIds.includes(4)&&x.taskIds.length===2)&&
      !meta.links[0].taskIds.length;
  }),'Returning to the original project restores local IDs and respects an explicit unlink');
  await $('#myTasksNav').click();
  await $('#globalSearch').fill('Уточнить реквизиты');
  await $('#globalSearch').press('Enter');
  assert.equal(await $('#dDescription').inputValue(),'Нужен номер счёта');
  await $('#closeDrawer').click();
  await $('[data-my-filter=active]').click();
  const custom=row('Сверить показатели');
  await custom.locator('.ws-more').click();
  await $('#workspaceMenu [data-choice=hide]').click();
  await $('#myTasksVisibility').selectOption('hidden');
  await page.evaluate(()=>window.__undoRebase());
  await custom.locator('.mytask-title').click();
  await $('#standaloneToProject').click();
  const destination=$('.move-modal [data-project-index]');
  assert.match(await destination.textContent(),/Бета.*Очередь/,'Missing custom column: show destination status before moving');
  await destination.click();
  const checkMoved=async(project,status)=>{
    assert.equal(await custom.getAttribute('data-my-project'),project);
    assert.equal(await custom.locator('.mytask-status').textContent(),status);
    assert.ok(await custom.evaluate(el=>dayHiddenKeys().has(el.dataset.myKey)&&!('hidden' in currentCloudState())));
  };
  await checkMoved('Бета','Очередь');
  await page.keyboard.press('Control+z');
  await checkMoved('Альфа','Тестирование');
  await page.keyboard.press('Control+Shift+z');
  await checkMoved('Бета','Очередь');
  await custom.locator('.ws-more').click();
  await $('#workspaceMenu [data-choice=hide]').click();
  await $('#myTasksVisibility').selectOption('visible');
  await $('.ws-event').first().click();
  assert.match(await $('#meetingsView:not([hidden])').textContent(),/Планёрка/);
  await $('#myTasksNav').click();
  await page.setViewportSize({width:840,height:820});
  await $('#myTasksProject').selectOption('Альфа');
  await $('#addInboxTask').click();
  assert.equal(await $('#standaloneProject').inputValue(),'Альфа','New task uses the selected project by default');
  await $('#standaloneTitle').fill('Согласовать договор');
  await $('#standaloneOwner').fill('Анна');
  await $('#confirmStandaloneTask').click();
  await $('#delegatedNav').click();
  assert.equal(await row('Согласовать договор').getAttribute('data-my-project'),'Альфа');
  await $('#myTasksProject').selectOption('');
  await $('#myTasksNav').click();
  await mode('board').click();
  const boardAfterFrame=()=>page.evaluate(()=>new Promise(resolve=>{
    requestAnimationFrame(()=>resolve(document.querySelector('.ws-board').scrollLeft));
  }));
  const left=await $('.ws-board').evaluate(el=>{
    el.scrollLeft=el.scrollWidth;
    return el.scrollLeft;
  });
  assert.ok(left>0,'Narrow board scrolls to the last column');
  assert.equal(await boardAfterFrame(),left,'Opening the board must not undo the first scroll');
  await page.evaluate(()=>renderAll());
  assert.equal(await boardAfterFrame(),left,'A background refresh preserves the visible column');
  await page.evaluate(()=>{
    renderAll();
    document.querySelector('.ws-board').scrollLeft=0;
  });
  assert.equal(await boardAfterFrame(),0,'A newer scroll takes precedence over the position before refresh');
  await $('[data-ws-done]').click();
  assert.equal(await $('[data-my-filter=done]').getAttribute('aria-pressed'),'true');
  assert.equal(await boardAfterFrame(),left,'Showing completed tasks scrolls to the last column');
  await $('[data-my-filter=active]').click();
  await mode('list').click();
  for(const w of [1440,1230,1080,1024,1000,991,990,840,720,701,700,390,360,320]){
    await page.setViewportSize({width:w,height:820});
    await page.waitForFunction(()=>matchMedia('(max-width:700px)').matches===!!document.querySelector('#mobileTools #cloudButton'));
    if(w>=991)await $('#workspaceAside').waitFor({state:'visible'});
    const overflow=await page.evaluate(()=>['.app','.main','.top','#taskStream','#workspaceAside','#workspaceNotes','#mobileBar'].filter(s=>{
      const el=document.querySelector(s);return el.offsetWidth&&el.scrollWidth>el.clientWidth+1;
    }));
    assert.deepEqual(overflow,[],`No page or panel overflow at ${w}px`);
    assert.match(await circleFill('Проверить обновление'),/50%/,`In progress has a half circle at ${w}px`);
    await page.waitForFunction(()=>{
      const bar=document.querySelector('.mytask-filter-buttons');
      const box=bar.getBoundingClientRect();
      if(bar.scrollHeight>bar.clientHeight+1||new Set([...bar.children].map(b=>b.offsetTop)).size!==1)return false;
      const shown=[...bar.children].filter(b=>{
        const r=b.getBoundingClientRect();
        return r.right>box.left+1 && r.left<box.right-1;
      });
      return shown.includes(bar.querySelector('[aria-pressed=true]')) && shown.every(b=>{
        const r=b.getBoundingClientRect();
        return r.left>=box.left-1&&r.right<=box.right+1&&r.top>=box.top-1&&r.bottom<=box.bottom+1;
      });
    });
    if(w>=991)assert.ok(await $('#workspaceAside').isVisible(),`Assistant fits at ${w}px`);
    if(w===1000){
      const top=(await $('#homeNav').boundingBox()).y;
      await $('#delegatedNav').click();
      assert.match(await $('#delegatedNav').innerText(),/Поручения/);
      assert.equal((await $('#homeNav').boundingBox()).y,top,'Switching to assignments keeps project navigation in place');
      assert.equal(await $('#taskStream h2').textContent(),'Порученные мной');
      await moreFilters.waitFor({state:'hidden'});
      await $('#myTasksNav').click();
    }
    if(w<=700){
      await $('#workspaceToggle').click();
      assert.ok(await $('#workspaceAside').isVisible());
      await page.keyboard.press('Escape');
      assert.ok(await $('#workspaceAside').isHidden());
    }
  }
  await $('#globalSearch').fill('Запросить документы');
  await $('#globalSearch').press('Enter');
  const childButton=$('#dRelatedTasks button');
  assert.ok((await childButton.boundingBox()).height>=44,'Phone: the subtask is a full touch target');
  await childButton.click();
  assert.equal(await $('#dTitle').textContent(),'Уточнить реквизиты');
  await $('#closeDrawer').click();
  await $('#workspaceToggle').click();
  await $('#workspaceFocus button').first().click();
  assert.ok(await $('#workspaceAside').isHidden()&&await $('#workspaceShade').isHidden(),'An assistant suggestion releases the phone screen to the task');
  await $('#drawer.open #closeDrawer').click();
  await $('#workspaceToggle').click();
  await page.keyboard.press('Control+k');
  assert.ok(await $('#workspaceAside').isHidden()&&await page.evaluate(()=>document.activeElement.id==='globalSearch'), 'Keyboard search replaces the assistant sheet');
  await $('#workspaceToggle').click();
  await $('[data-mb="day"]').click();
  assert.ok(await $('#myDayReminders').isVisible() && await $('#workspaceAside').isHidden(),'Bottom navigation is reachable from the assistant');
  await $('[data-mb="delegated"]').click();
  await checkFilterMenu();
  await filterMenu.getByRole('button',{name:/Борис/}).click();
  assert.equal(await $('[data-delegated-owner="борис"]').getAttribute('aria-pressed'),'true');
  assert.ok(await $('.delegated-assignee-filter.active').evaluate(b=>{
    const name=b.querySelector('span').getBoundingClientRect(),stats=b.querySelector('small').getBoundingClientRect();
    return name.right<=stats.left&&stats.top<name.bottom&&name.top<stats.bottom;
  }),'Employee and counters share a line');
  await $('[data-mb="mytasks"]').click();
  await $('[data-mb="calendar"]').click();
  await $('#agenda[open] [data-day="0"]').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await $('#taskStream h2').textContent(),'Мои задачи','Calendar closes back to the same section on a phone');
  await $('[data-mb="add"]').click();
  assert.equal(await $('#standaloneProject').inputValue(),'');
  await $('#standaloneTitle').fill('Задача с телефона');
  await $('#standaloneProject').selectOption('Бета');
  await $('#confirmStandaloneTask').click();
  assert.equal(await page.evaluate(()=>data[1].tasks.at(-1).title),'Задача с телефона');
  await checkFilterMenu();
  assert.ok(await $('.mytask-filter-buttons').evaluate(e=>e.scrollHeight<=e.clientHeight+1),'Phone: filters remain in a single row');
  const allOption=filterMenu.getByRole('button',{name:/^Все\s+\d+$/});
  await allOption.scrollIntoViewIfNeeded();
  assert.ok(await allOption.evaluate(b=>{
    const r=b.getBoundingClientRect(),box=b.closest('[popover]').getBoundingClientRect();
    return r.left>=box.left&&r.right<=box.right&&r.top>=box.top&&r.bottom<=box.bottom;
  }),'Phone: the last filter is shown in full');
  await allOption.click();
  assert.ok(await filterMenu.isHidden());
  await page.evaluate(()=>renderAll());
  await page.waitForFunction(()=>{
    const active=document.querySelector('[data-my-filter=all][aria-pressed=true]');
    const r=active.getBoundingClientRect(),box=active.parentNode.getBoundingClientRect();
    return r.left>=box.left-1&&r.right<=box.right+1&&r.top>=box.top-1&&r.bottom<=box.bottom+1;
  });
  const phoneRow=row('Задача с телефона');
  await phoneRow.locator('.ws-more').click();
  await $('#workspaceMenu [data-choice=status]').click();
  await $('#workspaceMenu').getByRole('button',{name:'В работе',exact:true}).click();
  assert.equal(await page.evaluate(()=>data[1].tasks.at(-1).status),'В работе','Phone: status can be changed through row actions');
  await $('#undoToast button').click();
  assert.equal(await page.evaluate(()=>data[1].tasks.at(-1).status),'Очередь');
  await $('#mobileProjects').click();
  await $('#projects .project').first().click();
  assert.ok(await $('#board').isVisible());
  await $('[data-mb="calendar"]').click();
  await $('#agenda[open]').waitFor();
  await page.keyboard.press('Escape');
  assert.ok(await $('#board').isVisible(),'Opening the calendar from a project preserves the board');
  await page.setViewportSize({width:1230,height:820});
  await $('#homeNav').click();
  await $('[data-home-project-row]').first().click();
  assert.equal(await $('#editProjectOverview').isVisible(),true);
  assert.deepEqual(requests,[]);
  assert.deepEqual(errors,[]);
  console.log('Workspace OK: navigation, deadlines, board drag, undo, actions, notes, meetings, search and responsive panels');
} finally {
  await browser.close();
}
