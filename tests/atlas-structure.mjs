import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {buildContext} from '../supabase/functions/assistant/logic.ts';

const html=await readFile('index.html');
const site='https://structure.test/',api='https://vdlfdnhfiiltdyrucdtn.supabase.co';
const session={user:{id:crypto.randomUUID(),email:'owner@example.test',user_metadata:{}},
  access_token:crypto.randomUUID(),refresh_token:crypto.randomUUID()};
const task=(id,title,extra={})=>({id,title,status:'В работе',owner:'Команда',...extra});
const done={status:'Готово',completedAt:'2026-11-17',archived:true};
let state={
  data:[
    {name:'Заказы',tasks:[
      task(1,'Показать статус',{end:'01.12.2026',checklist:[{text:'Сверить пример',done:true}]}),
      task(2,'Запросить коды',{parent:'1'}),task(3,'Проверить отвязку',done),
      task(4,'Скрытый пункт',{parent:'1'}),task(5,'Другой аккаунт',{parent:'1',crm:{accountId:'2'}}),
      task(6,'Не принято',{...done,crm:{st:'active'}}),task(7,'Отменено',{crm:{cancelled:true,asked:true}}),
      task(8,'Убрано'),task(9,'Деталь убранной задачи',{parent:'8'})]},
    {name:'Чеки',tasks:[task(1,'Распечатать чек',done)]},
    {name:'Шлюз',tasks:[task(1,'Выдать доступ')]},
    {name:'Доработки',tasks:Array.from({length:15},(_,i)=>task(i+1,`Правка ${i+1}`))},
  ],
  projectMeta:{
    Заказы:{group:'Торговля',mapId:'orders',statusLabels:{'В работе':'Разработка'},
      milestones:[{name:'Пилот',taskIds:[1,3,8]},{name:'Приёмка',taskIds:[1]},
        {name:'Тиражирование',status:'Не начато',end:'31.03.2027',taskIds:[]}],
      docs:[{url:'https://example.test/contract',title:'Общий договор',also:['Шлюз']}]},
    Чеки:{group:'Торговля'},Шлюз:{group:'Платформа',mapId:'gateway'},
    __crm__:{enabled:true},__jarvis__:{mode:'quiet',atlas:{projectLinks:[
      {from:'orders',to:'gateway',type:'needs',label:'API статусов',task:{project:'orders',id:1}}
    ]}}
  },standaloneTasks:[task(1,'Без привязки')],members:[]
};
let stamp='2026-12-17T05:00:00Z',saves=0;
const errors=[];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try{
  const page=await browser.newPage({offline:true,viewport:{width:1380,height:920}});
  const $=s=>page.locator(s),click=s=>$(s).click(),tree=()=>$('#atlasTreeBody').innerText();
  const submit=()=>click('#atlasEditor [type=submit]');
  const ready=async()=>{
    await page.goto(site);await $('.app').waitFor();
    await page.waitForFunction(()=>cloudStateReady);
  };
  const saved=()=>page.waitForFunction(()=>!cloudBusy&&cloudRevision===cloudWritten);
  const fits=async()=>assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll(
    '#productMap,#structureView,.at-layout,.at-work,.at-project,.at-tools,.at-head,.at-cross,.at-task,.atlas-grid')]
    .filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+2).map(el=>el.className)),[]);
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(9000);
  await page.clock.setFixedTime(new Date('2026-12-17T08:00:00Z'));
  await page.addInitScript(s=>{
    localStorage.setItem('fintech-kanban-session',JSON.stringify(s));
    localStorage.setItem('fintech-kanban-hidden-tasks:'+s.user.id,JSON.stringify(['Заказы\u00014','Заказы\u00018']));
    sessionStorage.setItem('fintech-crm-day:'+s.user.id,JSON.stringify({user:s.user.id,id:'1',products:[]}));
    localStorage.setItem('fintech-kanban-jarvis-popup-snooze',String(Date.now()+3600000));
  },session);
  await page.route('**/*',r=>{
    const req=r.request(),url=new URL(req.url()),ok=json=>r.fulfill({json});
    if(url.href===site)return r.fulfill({contentType:'text/html;charset=utf-8',body:html});
    if(url.origin!==api)return r.abort();
    if(url.pathname==='/auth/v1/user')return ok(session.user);
    if(url.pathname==='/rest/v1/kanban_state'){
      if(req.method()==='GET')return ok(url.searchParams.has('updated_at')?[]:[{state,user_id:session.user.id,updated_at:stamp}]);
      const body=req.postDataJSON();saves++;state=body.state;stamp=body.updated_at;
      return r.fulfill({status:201,body:''});
    }
    // On login the existing CRM integration requests the day and calendar. All mutations are unexpected.
    if(url.pathname==='/functions/v1/crm-sync'){
      const {action,includeDay,accountId}=req.postDataJSON();
      if(action==='pull'&&includeDay)return ok({me:{id:'1',name:'Команда'},products:[]});
      if(action==='calendar'&&accountId==='1')return ok({accountId,crm:'ok',google:'ok',events:[]});
      errors.push('Unexpected CRM action: '+action);
    }
    if(/\/(assistant|telegram-notify)$/.test(url.pathname))errors.push('Unexpected request: '+url.pathname);
    return ok([]);
  });
  await ready();
  await page.evaluate(()=>switchView('tasks'));
  await click('#tabs [data-view="structure"]');
  assert.equal(await $('#projectName').innerText(),'Заказы');
  assert.match(await $('#structureView').innerText(),/Структура проекта[\s\S]+Пилот[\s\S]+Показать статус/);
  assert.equal(await $('#structureView [data-leaf="1"]').count(),1);
  await click('#structureView .at-leaf summary');
  assert.match(await $('#structureView [data-leaf="1"]').locator('..').innerText(),/Запросить коды[\s\S]+Сверить пример/);
  await click('#structureView [data-leaf="1"]');
   assert.equal(await $('#dTitle').innerText(),'Показать статус');
   assert.match(await $('#drawerRelations').innerText(),/Зависит от: Шлюз.*API статусов/s);
   await click('#drawerRelations [data-related-project]');
   assert.equal(await page.evaluate(()=>activeProject),'Шлюз');
   assert.match(await $('#overviewView').innerText(),/От проекта зависит: Заказы/);
   assert.match(await $('#overviewView [data-relation-task]').innerText(),/Показать статус/);
   await click('#overviewView [data-related-project]');
   await click('#editProjectOverview');
   assert.equal(await $('[data-overview-field="projectEssence"]').isVisible(),true);
   await click('#cancelProjectOverview');
   await click('#tabs [data-view="tasks"]');
   assert.match(await $('#board [data-id="1"] .ux-task-signal').first().innerText(),/Шлюз/);
   await click('#tabs [data-view="structure"]');
   await click('#structureView [data-leaf="1"]');
   await click('#closeDrawer');
  await click('#structureView [data-board]');
  assert.equal(await page.evaluate(()=>activeView),'tasks','Return to the original project board');
  assert.equal(saves,0,'The in-project structure only reads board metadata');
  await page.setViewportSize({width:360,height:770});
  await page.evaluate(()=>switchView('structure'));await fits();
  await page.evaluate(()=>switchView('tasks'));
  await page.setViewportSize({width:1380,height:920});
  await click('#productMapButton');await click('[data-atlas=tree]');
  await $('#atlasTreeBody .at-cross').waitFor();
  assert.deepEqual(await $('[data-branch] b').allTextContents(),['Заказы','Чеки']);
  assert.match(await tree(),/Готово 2 из 3/);
  assert.match(await tree(),/Просрочено 1/);
  assert.match(await tree(),/Пилот[\s\S]+Разработка · Команда[\s\S]+Также: Приёмка/);
  assert.equal(await $('[data-leaf="1"]').count(),1,'One task in two milestones is counted and displayed once');
  assert.match(await tree(),/Тиражирование[\s\S]+Не начато · 31.03.2027/);
  await click('.at-leaf summary');
  assert.match(await tree(),/Запросить коды[\s\S]+Сверить пример/);
  assert.doesNotMatch(await $('#atlasTreeBody').textContent(),/Не принято|Скрытый пункт|Отменено|Убрано|Другой аккаунт|Деталь убранной|Без привязки/);
  await click('.at-common>summary');
  assert.match(await tree(),/Общий договор/);
  assert.equal(await $('#atlasTreeBody .at-cross').count(),1,'Shared documents do not imply a dependency');
  await click('[data-fold-all]');
  assert.equal(await $('#atlasTreeBody .at-leaf').count(),0);
  assert.match(await $('#atlasTreeBody .at-bridges').innerText(),/Шлюз · API статусов/);
  await click('[data-direction=""]');
  assert.equal(await $('#atlasTreeBody .at-project').count(),4,'Each board appears once in the full structure');
  assert.equal(await $('#atlasTreeBody .at-leaf').count(),0);
  await $('#atlasTreeBody .at-root').filter({hasText:'Торговля'}).locator('[data-fold-all]').click();
  assert.equal(await $('#atlasTreeBody .at-leaf').count(),3,'Expanding one direction leaves others collapsed');
  await click('[data-direction="orders"]');
  await click('[data-fold-all]');
  await click('[data-fold-all]');
  assert.equal(await $('#atlasTreeBody .at-leaf').count(),3);
  await $('#atlasTreeFilter').selectOption('late');
  assert.equal(await $('#atlasTreeBody .at-leaf').count(),1);
  assert.doesNotMatch(await tree(),/Тиражирование/);
  await $('#atlasTreeFilter').selectOption('done');
  assert.equal(await $('#atlasTreeBody .at-leaf').count(),2);
  await $('#atlasTreeFilter').selectOption('');
  await $('#atlasTreeSearch').fill('тиражирование');
  assert.match(await tree(),/Нет видимых задач на этом этапе/);
  assert.equal(await $('#atlasTreeBody .at-leaf').count(),0);
  await $('#atlasTreeSearch').fill('коды');
  assert.match(await tree(),/Запросить коды/);
  assert.equal(await $('#atlasTreeBody .at-leaf').count(),1);
  await $('#atlasTreeSearch').fill('Скрытый пункт');
  assert.match(await tree(),/Ничего не найдено/);
  await $('#atlasTreeSearch').fill('');
  await click('#atlasTreeBody .at-leaf [data-tree-focus="gateway"]');
  assert.equal(await $('#atlasTreeBody .at-heading h3').innerText(),'Платформа');
  assert.equal(await $('#atlasTreeBody .at-bound').innerText(),'Показать статус');
  assert.match(await $('[data-leaf="1"]').innerText(),/^Выдать доступ/);
  await click('#atlasTreeBody .at-bound');
  assert.equal(await $('#dTitle').innerText(),'Показать статус');
  assert.equal(await page.evaluate(()=>activeProject),'Заказы','Open the bound task in the original project even if IDs collide');
  await click('#closeDrawer');
  await page.evaluate(()=>window.__ai.ask('Покажи структуру направления Торговля'));
  await $('#atlasTreeBody .at-heading').waitFor();
  assert.equal(await $('#atlasTreeSearch').inputValue(),'Торговля');
  await fits();
  assert.equal(saves,0,'Browsing cannot modify the board');
  const before=await page.evaluate(()=>JSON.stringify(data));
  await click('#atlasEditDirections');await submit();
  assert.match(await $('#atlasEditor [role=alert]').innerText(),/Отметь/);
  for(const name of ['Чеки','Доработки'])await $('#atlasMembers label').filter({hasText:name}).locator('input').check();
  await $('#atlasDirection').fill('Касса и   чеки');await submit();await saved();
  assert.equal(await $('#atlasTreeBody .at-heading h3').innerText(),'Касса и чеки');
  assert.deepEqual(await $('[data-branch] b').allTextContents(),['Чеки','Доработки']);
  assert.equal(state.projectMeta.Чеки.group,'Торговля','The original group is independent');
  assert.equal(state.projectMeta.__jarvis__.atlas.directions.length,2);
  assert.equal(await page.evaluate(()=>portfolio().find(r=>r.p.name==='Чеки').product),'Торговля');
  await $('[data-branch]').filter({hasText:'Доработки'}).click();await click('[data-tree-more]');
  assert.equal(await $('#atlasTreeBody .at-leaf').count(),16);
  await click('[data-fold-all]');await $('[data-branch]').filter({hasText:'Чеки'}).click();
  await click('[data-tree-link]');
  await $('#atlasProjectTo').selectOption('@external');
  await $('#atlasSystem').fill('Сервис <А>');await $('#atlasProjectPlan').check();
  await $('#atlasProjectLabel').fill('API сверки');await $('#atlasLinkTask').selectOption('1');
  await $('#atlasProjectSource').fill('javascript:alert(1)');await submit();
  assert.match(await $('#atlasEditor [role=alert]').innerText(),/http/);
  await $('#atlasProjectSource').fill('https://example.test/status');await submit();await saved();
  assert.equal(await $('#atlasTreeBody .at-cross.planned b').innerText(),'Сервис <А>');
  assert.equal(await $('#atlasTreeBody .at-bound').innerText(),'Распечатать чек');
  assert.equal(await page.evaluate(()=>JSON.stringify(data)),before,'Personal directions and API links do not edit tasks or add projects');
  assert.doesNotMatch(buildContext(state,'2026-12-17'),/Сервис <А>|Касса и чеки|API сверки/);
  await ready();
  await page.evaluate(()=>window.__ai.ask('Покажи структуру направления Торговля'));
  assert.deepEqual(await $('[data-branch] b').allTextContents(),['Заказы'],'Explicit direction selects only its members, even when board groups differ');
  await page.keyboard.press('Escape');
  await page.evaluate(()=>window.__ai.ask('Структура: API сверки'));
  await $('#atlasTreeBody .at-cross.planned').waitFor();
  assert.equal(await $('#atlasTreeBody .at-heading h3').innerText(),'Касса и чеки');
  await page.setViewportSize({width:360,height:770});await fits();
  await click('.at-head [data-project-graph]');
  assert.equal(await $('.atlas-center b').innerText(),'Чеки');
  await $('.atlas-map [data-neighbor]').filter({hasText:'Сервис <А>'}).click();
  assert.equal(await $('.atlas-map [data-board]').count(),0,'An external system has no board');
  await click('.atlas-map [data-focus="system:сервис <а>"]');
  await $('#atlasMode').selectOption('impact');
  assert.match(await $('.atlas-impact').innerText(),/Чеки/);
  await click('[data-atlas=money]');
  assert.equal(await $('#atlasProduct').inputValue(),'торговля','Finances belong to the connected product');
  await click('[data-atlas=tree]');await $('#atlasTreeSearch').fill('API сверки');
  await $('#atlasTreeBody .at-cross [data-project-link]').click();await fits();
  assert.equal(await $('#atlasSystem').inputValue(),'Сервис <А>');
  await $('#atlasProjectLabel').fill('API версии 2');await submit();
  assert.equal(await $('#atlasTreeBody .at-cross').count(),1);
  assert.equal(await $('#atlasTreeBody .at-bound').innerText(),'Распечатать чек');
  await page.evaluate(()=>{
    const src=data.find(p=>p.name==='Чеки'),dst=data.find(p=>p.name==='Доработки');
    moveWorkspaceTask(src.tasks[0],src,dst);renderAll();
  });
  await click('.at-bound');
  assert.equal(await page.evaluate(()=>activeProject),'Доработки','The binding follows a moved task');
  assert.equal(await $('#dTitle').innerText(),'Распечатать чек');
  await click('#closeDrawer');
  await page.evaluate(()=>{
    const src=data.find(p=>p.name==='Доработки');
    moveWorkspaceTask(src.tasks.find(t=>t.title==='Распечатать чек'),src,null);
    openPortfolio({atlas:'tree',text:'API версии 2'});
  });
  assert.equal(await $('#atlasTreeBody .at-bound').innerText(),'Распечатать чек');
  assert.equal(await $('#atlasTreeBody .at-leaf').count(),0,'A linked task outside a project is reachable without adding it to the project totals');
  await click('#atlasTreeBody .at-bound');
  assert.equal(await $('#dTitle').innerText(),'Распечатать чек');
  assert.equal(await $('#dProject').innerText(),'Без проекта');
  await click('#closeDrawer');
  await page.evaluate(()=>window.__ai.ask('Покажи структуру направления Касса и чеки'));
  await click('#atlasEditDirections');
  await $('#atlasMembers label').filter({hasText:/^Чеки/}).locator('input').check();
  await submit();await saved();
  assert.equal(await $('#atlasTreeBody .at-heading h3').innerText(),'Торговля','An empty override restores the original board group');
  assert.equal(state.projectMeta.__jarvis__.atlas.directions.length,1);
  assert.deepEqual(errors,[]);
  console.log('Structure OK: directions, nested tasks, visibility, navigation, crossings, persistence and private bindings');
}finally{await browser.close()}
