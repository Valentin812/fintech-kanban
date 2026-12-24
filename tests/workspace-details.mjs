import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { readCalendar } from '../supabase/functions/crm-sync/calendar.ts';
import { boardReview, withOwner } from '../supabase/functions/_shared/coach.ts';
import { buildContext } from '../supabase/functions/assistant/logic.ts';

const now='2026-12-15T07:00:00Z', today='2026-12-15';
const range={from:'2026-12-14T19:00:00.000Z',to:'2026-12-21T19:00:00.000Z',accountId:'101'};
const event={id:'crm-1',crmMeetingId:'m-1',start:'2026-12-14T23:30:00Z',end:'2026-12-15T00:30:00Z',title:'Обсудить релиз',description:'Закрытые данные'};
let failure='',googleConnected=true;
const get=async path=>{
  if(path==='/api/me')return {id:101};
  if(path==='/api/me/google-calendar')return {connected:googleConnected};
  const url=new URL(path,'https://example.test');
  assert.deepEqual(Object.fromEntries(url.searchParams),{from:range.from,to:range.to});
  if(url.pathname==='/api/calendar/meetings'){
    if(failure==='crm')throw Error('offline');
    return {items:[event,{...event,id:'crm-2',crmMeetingId:'m-2',title:'Одно время, другая встреча'}]};
  }
  assert.equal(url.pathname,'/api/me/google-calendar/events');
  if(failure==='google')throw Error('offline');
  return {items:[
    {...event,id:'google-1',title:'Устаревший заголовок',video:'https://meet.example.test/1',attendees:[{email:'private@example.test'}]},
    {id:'google-2',allDay:true,start:'2026-12-14',end:'2026-12-16',title:'Выезд',video:'javascript:alert(1)'},
    {id:'google-3',start:'2026-12-15T18:45:00Z',end:'2026-12-15T20:00:00Z',title:'Вечерний созвон'},
    {...event,id:'declined',crmMeetingId:'',attendees:[{self:true,status:'declined'}]},
    {...event,id:'pult123',crmMeetingId:''},{...event,id:'skip',crmMeetingId:'',status:'cancelled'},
  ]};
};
const full=await readCalendar(range,get);
assert.deepEqual(full.events.map(e=>e.id),['crm-1','crm-2','google-2','google-3']);
assert.equal(full.events[0].video,'https://meet.example.test/1');
assert.doesNotMatch(JSON.stringify(full),/Закрытые данные|private@example|javascript|Устаревший/);
failure='crm';
const partial=await readCalendar(range,get);
assert.equal(partial.crm,'error');
assert.equal(partial.events[0].id,'google-1','Google still loads if CRM meetings are down');
failure='google';
assert.equal((await readCalendar(range,get)).events.length,2);
googleConnected=false;
assert.equal((await readCalendar(range,get)).google,'off');
googleConnected=true;
failure='';
assert.ok((await readCalendar({...range,accountId:'102'},get)).error);
assert.ok((await readCalendar({...range,to:'2027-01-01T00:00:00Z'},()=>assert.fail('Unbounded range'))).error);
const cancelled=await readCalendar(range,async path=>{
  if(path==='/api/me')return {id:101};
  if(path==='/api/me/google-calendar')return {connected:true};
  return path.startsWith('/api/calendar/meetings')?{items:[{...event,syncStatus:'cancelled'}]}:
    {items:[{...event,id:'stale-copy'},{...event,id:'future',crmMeetingId:'',start:range.to,end:range.to}]};
});
assert.deepEqual(cancelled.events,[],'A stale Google mirror cannot undo a cancellation in CRM');

const html=await readFile('index.html');
const user={id:'00000000-0000-4000-8000-000000000001',email:'me@example.test'};
const task=(id,title,extra={})=>({id,title,status:'В работе',owner:user.email,end:'',...extra});
const done={status:'Готово',completedAt:'2026-12-14T20:00:00Z',archived:true};
let state={
  data:[
    {name:'Оплата',tasks:[
      task(1,'Сверить тарифы',{end:'15.12.2026'}),task(2,'Запустить пилот',done),
      task(3,'Не включать в показ',{...done,completedAt:'2026-12-05'}),task(4,'Отменено в CRM',{...done,crm:{id:'321',productId:7,cancelled:true,asked:true,st:'cancelled',why:'cancelled'}}),
      task(5,'Вложенная задача',{...done,parent:'2'}),task(6,'Аналитика'),task(7,'Интервью'),
      task(8,'Убрано в архив',{status:'Очередь',crm:{id:'322',productId:7,cancelled:true,asked:true,why:'archived',st:'active'}}),task(9,'Скрытый результат',done),
    ]},
    {name:'Документы',tasks:[task(2,'Работа команды',{...done,owner:'Коллега'})]},
  ],
  projectMeta:{Оплата:{group:'Финтех',projectEssence:'Упростить оплату'},Документы:{group:'Финтех'},__crm__:{enabled:true},
    __meetings__:{list:[{id:'local',date:today,time:'08:15',title:'Наша встреча',projects:[],tasks:[],status:'planned'},
      {id:'done',date:today,time:'07:15',title:'Уже завершена',projects:[],tasks:[],status:'done'}]}},
  standaloneTasks:[],quickNotes:[],members:[],
};
const writes=[],errors=[],queries=[];
let fail=false,hold;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try{
  const page=await browser.newPage({viewport:{width:1366,height:850},timezoneId:'Asia/Yekaterinburg'});
  page.setDefaultTimeout(7500);
  page.on('pageerror',e=>errors.push(e.message));
  await page.clock.setFixedTime(new Date(now));
  await page.addInitScript(user=>{
    localStorage.setItem('fintech-kanban-session',JSON.stringify({user,access_token:'mock',refresh_token:'mock'}));
    localStorage.setItem('fintech-kanban-jarvis-popup-snooze',String(Date.now()+3600000));
    localStorage.setItem('fintech-kanban-hidden-tasks:'+user.id,JSON.stringify(['Оплата\u00019']));
  },user);
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    const ok=json=>route.fulfill({json});
    if(url.href==='http://details.test/')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
    if(url.hostname!=='vdlfdnhfiiltdyrucdtn.supabase.co')return route.abort();
    if(path==='/auth/v1/user')return ok(user);
    if(path==='/rest/v1/kanban_state'){
      if(req.method()==='GET')return ok([{state,user_id:user.id}]);
      state=req.postDataJSON().state;writes.push(state);return ok([]);
    }
    if(path==='/functions/v1/admin-users')return route.fulfill({status:403,json:{}});
    if(path==='/functions/v1/crm-sync'){
      const b=req.postDataJSON();
      if(b.action==='pull')return ok({me:{id:'101',name:'Владелец'},products:[{id:7,name:'Финтех',tasks:[],mineIds:[],delegatedIds:[],reminders:[],complete:true,mineComplete:true,delegatedComplete:true,remindersComplete:true}]});
      if(b.action==='calendar'){
        queries.push(b);
        if(hold)await hold;
        if(fail)return route.fulfill({status:502,json:{error:'offline'}});
        return ok(await readCalendar(b,get));
      }
      errors.push(b.action);return route.abort();
    }
    if(path==='/functions/v1/assistant'){errors.push('Unexpected AI request');return ok({actions:[]})}
    return ok([]);
  });
  const $=s=>page.locator(s);
  await page.goto('http://details.test/');
  await $('.ws-event').filter({hasText:'Обсудить релиз'}).waitFor();
  assert.deepEqual(queries,[{action:'calendar',...range}]);
  assert.equal(await $('.ws-event').count(),5);
  assert.match(await $('.ws-event').first().textContent(),/Выезд/);
  assert.match(await $('.ws-event').nth(1).textContent(),/04:30/);
  await $('.ws-event').filter({hasText:'Обсудить релиз'}).click();
  assert.equal(await $('#agenda a').getAttribute('href'),'https://meet.example.test/1');
  assert.match(await $('#agendaList').textContent(),/Сверить тарифы/);
  await $('#agendaDay1').click();
  assert.doesNotMatch(await $('#agendaList').textContent(),/Выезд|Обсудить|Сверить/);
  assert.match(await $('#agendaList').textContent(),/00:00–01:00Вечерний созвон/);
  await page.evaluate(()=>{
    standaloneTasks.push({id:42,title:'Ночной срок',status:'Очередь',end:'15.12.2026',
      crm:{personal:true,aid:'101',dueTz:'Europe/Moscow',dueAt:'2026-12-15T20:30:00Z',dueTime:'23:30'}});
    workspaceAgenda.render();
  });
  assert.match(await $('#agenda [data-due]').textContent(),/01:30Ночной срок.*23:30 Europe\/Moscow/);
  await page.evaluate(()=>standaloneTasks.pop());
  await $('#agendaDay0').click();
  failure='google';await $('#agendaReload').click();
  await $('#agenda [role=status]').filter({hasText:'Google недоступен'}).waitFor();
  assert.equal(await $('.ws-event').count(),3,'CRM and local meetings survive an unavailable Google Calendar');
  fail=true;await $('#agendaReload').click();
  await $('#agenda [role=status]').filter({hasText:'Показаны прошлые данные'}).waitFor();
  assert.equal(await $('.ws-event').count(),3);
  await page.keyboard.press('Escape');
  fail=false;failure='';
  await $('.agenda-more').click();
  await $('#agenda [data-due]').click();
  await $('#drawer.open').getByText('Сверить тарифы',{exact:true}).first().waitFor();
  assert.ok(await $('#agenda').isHidden());
  await $('#closeDrawer').click();
  await $('#productMapButton').click();
  assert.equal(await $('.map-product').count(),1);
  assert.equal(await $('.map-branches article').count(),2);
  assert.ok(await $('#mapPresent').isEnabled(),'The automatic map is ready without confirming any projects');
  assert.match(await $('.map-intro').innerText(),/Продуктов: 1 · Проектов: 2 · Завершено задач: 3/);
  assert.doesNotMatch(await $('#productMap').textContent(),/Черновик|Проверить|Подтвердить|Отменено|Вложенная|Убрано|Скрытый/);
  await $('#mapPresent').click();
  assert.deepEqual(await $('#productMap article li').allTextContents(),['Запустить пилот','Не включать в показ','Работа команды']);
  assert.ok(await $('#mapPrint').isVisible());
  await $('#mapPresent').click();
  assert.ok(await page.evaluate(()=>!projectMeta.__jarvis__&&!projectMeta.Оплата.mapId),'Viewing the automatic selection never saves it as owner-approved');
  await $('[data-map-edit]').first().click();
  assert.equal(await $('#mapProduct').inputValue(),'Финтех');
  assert.ok(await $('#mapAuto').isChecked());
  assert.equal(await $('.map-examples input:checked').count(),2);
  await $('#mapProduct').fill('Новый продукт');
  await page.evaluate(()=>renderAll());
  assert.equal(await $('#mapProduct').inputValue(),'Новый продукт','Sync does not replace an open editor');
  await $('#mapCancel').click();
  assert.ok(await page.evaluate(()=>!projectMeta.__jarvis__));
  await $('[data-map-edit]').first().click();
  await $('#mapProduct').fill('Платежи');
  await $('#mapOutcome').fill('Оплату подключили два банка <svg onload=alert(1)>');
  await $('.map-examples label').filter({hasText:'Не включать в показ'}).locator('input').uncheck();
  assert.equal(await $('#mapAuto').isChecked(),false,'Editing the selection switches it to manual mode');
  await $('#mapEditor button[type=submit]').click();
  await $('#mapPresent').click();
  assert.ok(await $('#mapOnlyPicked').isChecked(),'Keep an explicit hand-picked presentation separate by default');
  const view=await $('#productMap').innerText();
  assert.match(view,/Платежи[\s\S]*Оплату подключили два банка[\s\S]*Запустить пилот/);
  assert.doesNotMatch(view,/Работа команды|Не включать|Документы|Черновик|Скрытый/);
  assert.equal(await $('#productMap [onload]').count(),0);
  await page.emulateMedia({media:'print'});
  assert.ok(await $('.app').isHidden()&&await $('#mapPrint').isHidden()&&await $('#productMap article').isVisible());
  assert.equal(await $('#productMap button:visible').count(),0,'PDF must not include dialog controls');
  await page.emulateMedia({media:'screen'});
  await $('#mapOnlyPicked').uncheck();
  assert.match(await $('#productMap').innerText(),/Работа команды/);
  assert.doesNotMatch(await $('#productMap').innerText(),/Не включать|Скрытый/);
  await page.keyboard.press('Escape');
  await $('#cloudButton').click();
  // Запись карты может ещё идти. Ждём ответ именно на сохранение нового режима.
  await Promise.all([
    page.waitForResponse(r=>r.ok()&&r.url().includes('/rest/v1/kanban_state')&&r.request().method()==='POST'&&
      r.request().postDataJSON().state.projectMeta.__jarvis__?.mode==='quiet'),
    $('#coachMode').selectOption('quiet'),
  ]);
  // Разделы аккаунта: «Внешний вид» свёрнут, «Интеграции» и «Безопасность» открыты; выбор запоминается.
  assert.equal(await $('#cloudFold_look').evaluate(e=>e.open),false);
  assert.equal(await $('#cloudFold_integrations').evaluate(e=>e.open),true);
  assert.equal(await $('#cloudFold_security').evaluate(e=>e.open),true);
  assert.equal(await $('#cloudFold_about').evaluate(e=>e.open),false);
  assert.ok(await $('#themeSamples').isHidden(),'Themes are hidden while the section is folded');
  await $('#cloudFold_look > summary').click();
  assert.equal(await $('#cloudFold_look').evaluate(e=>e.open),true);
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('fintech-kanban-account-folds')||'{}').look===true,null,{timeout:5000});
  assert.equal(JSON.parse(await page.evaluate(()=>localStorage.getItem('fintech-kanban-account-folds'))).look,true,'The fold state is remembered');
  const primaryThemes=['Классика','Тёмная','Ламповая'];
  const visibleThemes=()=>$('#themeSamples button:visible').allTextContents();
  const moreThemes=$('#themeSamples summary');
  assert.ok(await $('#themeToggle').isHidden(),'Only one theme picker should be visible');
  assert.deepEqual(await visibleThemes(),primaryThemes);
  assert.equal(await moreThemes.innerText(),'Ещё темы');
  for(const theme of ['light','dark','lamp','latte','herbarium','observatory','pixel','cappuccino','win95']){
    if(theme==='latte'){
      await moreThemes.press('Enter');
      assert.equal((await visibleThemes()).length,9);
    }
    await $(`#themeSamples [value=${theme}]`).click();
    assert.equal(await $('body').getAttribute('data-theme'),theme);
    assert.equal(await $('#themeSamples [aria-pressed=true]').getAttribute('value'),theme);
    assert.equal(await page.evaluate(()=>localStorage.getItem('fintech-kanban-theme')),theme);
    const issues=await page.evaluate(()=>{
      const check=selector=>{
        const el=document.querySelector(selector);
        return !el.clientWidth||el.scrollWidth>el.clientWidth+1;
      };
      return ['#cloudModal .modalcard','#themeSamples','#coachMode'].filter(check);
    });
    assert.deepEqual(issues,[],theme);
  }
  await $('#settingsClose').click();
  await $('#cloudButton').click();
  assert.deepEqual(await visibleThemes(),primaryThemes);
  assert.match(await moreThemes.innerText(),/Windows 95/);
  await $('#settingsClose').click();
  await $('#aiTopButton').click();
  await $('[data-ai-q="Мой ритм"]').click();
  assert.match(await $('.ai-msg.bot').last().textContent(),/за 7 дней завершено: 1, за предыдущие 7: 1[\s\S]*В работе: 3[\s\S]*Какую закончим/);
  await $('#aiInput').fill('Что я сделал за неделю?');
  await $('#aiInput').press('Enter');
  const weekly=await $('.ai-msg.bot').last().textContent();
  assert.match(weekly,/Запустить пилот/);
  assert.doesNotMatch(weekly,/Работа команды|Не включать|Скрытый|Убрано|Отменено|Вложенная/);
  await $('[data-ai-q="Мои результаты"]').click();
  const results=await $('.ai-msg.bot').last().textContent();
  assert.match(results,/включая работу команды[\s\S]*Платежи → Оплата[\s\S]*Запустить пилот[\s\S]*Финтех → Документы[\s\S]*Работа команды/);
  assert.doesNotMatch(results,/Не включать|Скрытый|Черновик|Верно ли|Сверим/);
  const replies=await $('.ai-msg.bot').count();
  await $('#aiInput').fill('Построй карту продуктов');
  await $('#aiInput').press('Enter');
  assert.equal(await $('.ai-msg.bot').count(),replies+1);
  assert.equal(await $('.ai-msg.bot').last().textContent(),results);
  await $('#aiLog button').filter({hasText:'Открыть карту'}).last().click();
  assert.equal(await $('.map-branches article').filter({hasText:'Твои правки'}).count(),1);
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!cloudBusy);
  assert.ok(writes.length);
  assert.equal(state.projectMeta.__jarvis__.mode,'quiet');
  assert.equal(state.projectMeta.Оплата.group,'Финтех','Corrections never move projects or overwrite their group');
  assert.doesNotMatch(JSON.stringify(state),/Обсудить релиз|meet\.example|Вечерний созвон/);
  const review=boardReview(state,today,5);
  assert.equal(review.products.length,1);
  assert.match(review.products[0],/Платежи → Оплата.*Запустить пилот/);
  assert.doesNotMatch(review.products[0],/Не включать|Скрытый/);
  assert.equal(boardReview(withOwner(state,user),today,5).recent,review.recent-1,'Do not attribute work assigned to the team to the owner');
  assert.match(buildContext(state,today),/Оплату подключили два банка/);
  assert.doesNotMatch(buildContext(state,today,true),/Оплату подключили два банка/);
  await page.reload();
  await $('.ws-event').filter({hasText:'Обсудить релиз'}).waitFor();
  await page.evaluate(()=>applyProjectRename(data[0],'Оплата','Платёжный сервис'));
  const renamed=boardReview(await page.evaluate(()=>currentCloudState()),today,5);
  assert.match(renamed.products[0],/Платежи → Платёжный сервис.*Запустить пилот/);
  await page.setViewportSize({width:320,height:640});
  await $('#mobileBar [data-mb=more]').click();
  await page.evaluate(()=>renderAll());
  assert.ok(await $('#mobileTools #cloudButton').isVisible(),'Refreshing the current board must not close More on the way to settings');
  await $('#mobileTools #cloudButton').click();
  assert.equal(await $('body').getAttribute('data-theme'),'win95');
  assert.deepEqual(await visibleThemes(),primaryThemes);
  assert.match(await moreThemes.innerText(),/Windows 95/,'Saved extra theme remains identifiable without expanding the picker');
  await moreThemes.click();
  await $('#themeSamples [value=pixel]').click();
  assert.ok(await $('#themeSamples').evaluate(el=>[el,...el.querySelectorAll('button,summary')].every(b=>b.scrollWidth<=b.clientWidth+1)));
  await $('#themeSamples [value=lamp]').click();
  assert.deepEqual(await visibleThemes(),primaryThemes);
  assert.equal(await moreThemes.innerText(),'Ещё темы');
  assert.equal(await $('#themeSamples [aria-pressed=true]').innerText(),'Ламповая');
  await $('#settingsClose').click();
  await $('#mobileBar [data-mb=more]').click();
  await $('#mobileTools #productMapButton').click();
  await $('#mapPresent').click();
  assert.match(await $('#productMap').textContent(),/Платежи/);
  assert.equal(await $('#productMap').evaluate(el=>el.clientWidth>=el.scrollWidth-1),true);
  await $('#mapPresent').click();
  await $('#mapProjectFilter').selectOption({label:'Платёжный сервис'});
  await $('[data-map-edit]').first().click();
  assert.equal(await $('#mapAuto').isChecked(),false);
  assert.equal(await $('.map-examples input:checked').count(),1);
  await $('#mapDraft').click();
  assert.ok(await $('#mapPresent').isDisabled());
  assert.deepEqual(boardReview(await page.evaluate(()=>currentCloudState()),today,5).products,[]);
  await $('#mapProjectFilter').selectOption('');
  await $('#mapPresent').click();
  assert.equal(await $('#productMap article').count(),1);
  assert.doesNotMatch(await $('#productMap').innerText(),/Платёжный сервис|Платежи|Запустить пилот/);
  await page.keyboard.press('Escape');
  // Направления CRM и личные результаты без проекта не смешиваются.
  await page.evaluate(done=>{
    standaloneTasks.push({id:40,title:'Результат без проекта',...done},
      {id:41,title:'Результат направления',...done,crm:{id:'402',productId:7,pn:'Банк',st:'done',cancelled:true,why:'archived',asked:true}},
      {id:42,title:'Непринятое закрытие',...done,crm:{id:'403',productId:7,pn:'Банк',st:'active'}},
      {id:43,title:'Другой аккаунт',...done,crm:{id:'404',productId:7,pn:'Банк',st:'done',accountId:'102'}});
    data.push({name:'Без проекта',tasks:[{id:40,title:'Результат одноимённого проекта',...done}]});
  },done);
  await $('#mobileBar [data-mb=more]').click();
  await $('#mobileTools #productMapButton').click();
  assert.doesNotMatch(await $('#productMap').textContent(),/Непринятое закрытие|Другой аккаунт/);
  await $('#mapProjectFilter').selectOption('inbox:local');
  assert.deepEqual(await $('#productMap article li').allTextContents(),['Результат без проекта']);
  await $('#mapProjectFilter').selectOption({label:'Без проекта · Банк'});
  assert.equal(await $('#productMap article').count(),1);
  await $('[data-map-edit]').click();
  assert.equal(await $('#mapProduct').inputValue(),'Банк');
  await $('.map-examples input').check();
  await page.evaluate(()=>{standaloneTasks.find(t=>t.id===41).title='Переименовано в CRM'});
  await $('#mapEditor button[type=submit]').click();
  assert.match(await $('#mapEditor [role=alert]').textContent(),/Данные изменились/);
  await $('#mapCancel').click();
  await $('[data-map-edit]').click();
  await $('#mapAuto').uncheck();
  await $('.map-examples input').check();
  await page.evaluate(()=>{standaloneTasks=structuredClone(standaloneTasks)});
  await $('#mapEditor button[type=submit]').click();
  await $('#mapPresent').click();
  assert.match(await $('#productMap article').innerText(),/Переименовано в CRM/);
  assert.doesNotMatch(await $('#productMap').innerText(),/Результат без проекта|Платёжный сервис/);
  assert.match(boardReview(await page.evaluate(()=>currentCloudState()),today,5).products[0],/Банк.*Переименовано в CRM/);
  await page.keyboard.press('Escape');
  // Поправка продукта не замораживает подборку. Фоновые обновления не добавляют автопримеры в контекст модели.
  await page.evaluate(()=>openPortfolio());
  await $('#mapProjectFilter').selectOption({label:'Документы'});
  await $('[data-map-edit]').click();
  await $('#mapProduct').fill('Оформление');
  await $('#mapEditor button[type=submit]').click();
  await page.evaluate(done=>{
    projectMeta.Документы.group='Изменилась группа';
    for(const [id,title] of ['Первый этап','Проверка','Запуск','Проверка','Подключение'].entries()){
      data[1].tasks.push({id:id+100,title,...done,completedAt:`2026-12-15T0${id}:00:00Z`});
    }
    data[0].tasks.push({id:42,title:'Новая задача скрытого проекта',...done});
    renderAll();
  },done);
  assert.equal(await $('.map-product h3').innerText(),'Оформление');
  assert.deepEqual(await $('#productMap article li').allTextContents(),['Подключение','Проверка','Запуск']);
  assert.equal(await $('#productMap').evaluate(el=>el.clientWidth>=el.scrollWidth-1),true);
  const autoState=await page.evaluate(()=>currentCloudState());
  assert.equal(autoState.projectMeta.Документы.group,'Изменилась группа');
  assert.deepEqual(autoState.projectMeta.__jarvis__.profiles.find(p=>p.product==='Оформление').examples,[]);
  const context=boardReview(autoState,today,5).products.join('\n');
  assert.match(context,/Оформление → Документы/);
  assert.doesNotMatch(context,/Подключение|Проверка|Новая задача скрытого проекта/);
  await $('[data-map-edit]').click();
  await $('.map-examples input:checked').first().uncheck();
  await $('#mapAuto').check();
  assert.equal(await $('.map-examples input:checked').count(),3,'Return to automatic selection');
  await $('#mapCancel').click();
  await page.evaluate(()=>{
    switchView('tasks');
    const task=id=>data[1].tasks.find(t=>t.id===id);
    task(104).status='В работе';
    task(103).title='Проверка договора';
    task(102).crm={id:'410',productId:7,st:'cancelled',cancelled:true,asked:true};
    renderAll();
  });
  assert.deepEqual(await $('#productMap article li').allTextContents(),['Проверка договора','Проверка','Первый этап'],
    'An open map follows renames and replaces reopened and cancelled results on the project screen');
  assert.equal(await $('.map-product h3').innerText(),'Оформление');
  await page.keyboard.press('Escape');
  const grouped=await page.evaluate(done=>{
    const finished=(id,pn,productId)=>({id,title:'Сделано '+id,...done,crm:{st:'done',pn,productId}});
    const samples=[
      {name:'Ипотека: заявки',tasks:[]},{name:'Ипотека — расчёты',tasks:[]},{name:'План: обновление',tasks:[]},
      {name:'Проект А',tasks:[finished(101,'Банк',7),{id:102,status:'В работе',crm:{pn:'Другое',productId:8}}]},
      {name:'Проект Б',tasks:[finished(103,'Банк',7),finished(104,'Другое',8)]},
    ];
    data.push(...samples);
    try{return portfolio().filter(r=>samples.includes(r.p)).map(r=>[r.product,r.show])}
    finally{data.splice(-samples.length)}
  },done);
  assert.deepEqual(grouped,[['Ипотека',false],['Ипотека',false],['План: обновление',false],['Банк',true],['Проект Б',true]]);
  let release;
  hold=new Promise(r=>{release=r});
  const pending=page.waitForRequest(r=>r.url().endsWith('crm-sync')&&r.postDataJSON()?.action==='calendar');
  await page.evaluate(()=>{void workspaceAgenda.refresh(true)});
  await pending;
  await page.evaluate(()=>clearLocalCloudSession('Выход'));
  release();
  assert.equal(await $('#workspaceMeetings').textContent(),'');
  assert.equal(await $('#aiLog').textContent(),'');
  await page.evaluate(()=>{
    cloudSession={user:{id:'another-test-account'}};
    projectMeta={};standaloneTasks=[];data=[{name:'Другая доска',tasks:[]}];cloudStateReady=true;
    window.__ai.open(true);
  });
  assert.match(await $('#aiLog').innerText(),/Привет/);
  assert.doesNotMatch(await $('#aiLog').innerText(),/Платежи|Мои результаты|Запустить пилот|Оплату подключили/);
  assert.deepEqual(errors,[]);
  console.log('Workspace details, calendar, product evidence and personal recommendations OK');
}finally{await browser.close()}
