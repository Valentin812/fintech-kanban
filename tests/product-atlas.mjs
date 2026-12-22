import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { buildContext } from '../supabase/functions/assistant/logic.ts';

const html=await readFile('index.html');
const site='https://atlas.test/',api='https://vdlfdnhfiiltdyrucdtn.supabase.co';
const user={id:crypto.randomUUID(),email:'owner@example.test',user_metadata:{}};
const session={user,access_token:crypto.randomUUID(),refresh_token:crypto.randomUUID()};
const task=(id,title,fields={})=>({id,title,status:'В работе',owner:user.email,...fields});
const done={status:'Готово',archived:true,completedAt:'2026-10-28'};
let board={
  data:[
    {name:'Чеки',tasks:[task(1,'Сверить тарифы',{end:'01.10.2026'}),task(2,'Запуск модуля',done),
      task(3,'Без даты',{status:'Готово',archived:true}),task(4,'Предыдущий этап',{...done,completedAt:'2026-09-30'}),
      task(5,'Чужой аккаунт',{crm:{accountId:'2',st:'active'}}),task(6,'Не принято',{...done,crm:{st:'active'}}),
      task(7,'Скрытая задача',done),task(8,'Отменено',{crm:{cancelled:true}})]},
    {name:'Почта',tasks:[task(1,'Доставить чек')]},
    {name:'Кабинет',tasks:[task(1,'Заявка на доступ',{crm:{id:123,productId:8,st:'active'},owner:'Поддержка'})]}
  ],
  projectMeta:{Чеки:{group:'Касса',docs:[{title:'Контракт API',url:'https://example.test/contract',also:['Почта'],taskIds:[1,5,7],movedTaskKeys:['Почта\u00011']},
    {title:'Некорректный адрес',url:'javascript:alert(1)'}],keyNotes:[{text:'Раздельный учёт'}]},
    Почта:{group:'Уведомления'},Кабинет:{milestones:[
      {name:'После запуска',start:'2027-01-20'},
      {name:'Доступ партнёров',status:'В работе',start:'10.12.2026',end:'19.12.2026',taskIds:[1]},
      {name:'Закрытый этап',status:'Готово',end:'18.12.2026'},
      {name:'Прошедший этап',end:'16.12.2026'},
      {name:'Без точной даты'},
    ]},__jarvis__:{mode:'quiet'},__crm__:{enabled:true},
    __meetings__:{list:[{id:'m',title:'Протокол',summary:'Договорились о сроке',projects:['Чеки','Почта'],date:'2026-11-02',status:'done'}]}},
  standaloneTasks:[task(11,'Задача направления',{crm:{id:123,st:'new',productId:7,pn:'Касса'}})],members:[]
};
const release={title:'Общий запуск',released_on:'2026-12-01',owner_id:user.id,tags:['grp:test','prj:Чеки','prj:Почта','prj:Кабинет'],changes:['Новая интеграция']};
const releases=[
  {...release,project_name:'Чеки',id:'r1'},{...release,project_name:'Почта',id:'r2'},
  {...release,id:'r3',project_name:'Кабинет',title:'Будущий релиз',released_on:'2027-01-15',tags:[],changes:['Вторая волна']},
  {...release,id:'r4',project_name:'Чеки',title:'Чужой релиз',owner_id:'other',tags:[]}
];
let stamp='2026-12-17T06:00:00Z',unavailable=true,reads=0,hold;
const errors=[],requests=[],writes=[];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try{
  const page=await browser.newPage({offline:true,viewport:{width:1360,height:910},timezoneId:'Asia/Yekaterinburg'});
  page.setDefaultTimeout(7500);
  page.on('pageerror',err=>errors.push(err.message));
  await page.clock.setFixedTime(new Date('2026-12-17T06:00:00Z'));
  await page.addInitScript(s=>{
    localStorage.setItem('fintech-kanban-session',JSON.stringify(s));
    localStorage.setItem('fintech-kanban-hidden-tasks:'+s.user.id,JSON.stringify(['Чеки\u00017']));
    localStorage.setItem('fintech-kanban-jarvis-popup-snooze',String(Date.now()+3600000));
    sessionStorage.setItem('fintech-crm-day:'+s.user.id,JSON.stringify({user:s.user.id,id:'1',products:[]}));
  },session);
  await page.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url()),ok=json=>r.fulfill({json});
    if(url.href===site)return r.fulfill({contentType:'text/html;charset=utf-8',body:html});
    if(url.origin!==api)return r.abort();
    if(url.pathname==='/auth/v1/user')return ok(user);
    if(url.pathname==='/rest/v1/kanban_state'){
      if(req.method()==='GET')return ok(url.searchParams.has('updated_at')?[]:[{state:board,user_id:user.id,updated_at:stamp}]);
      const body=req.postDataJSON();board=body.state;stamp=body.updated_at;writes.push(board);
      return r.fulfill({status:201,body:''});
    }
    if(url.pathname==='/rest/v1/project_releases'){
      if(req.method()!=='GET')errors.push('Unexpected release mutation');
      reads++;if(hold)await hold;
      return unavailable?r.fulfill({status:503,json:{}}):ok(releases);
    }
    if(url.pathname==='/functions/v1/assistant'){
      requests.push(req.postDataJSON());
      return ok({reply:'[{"from":"Касса","to":"Биллинг","type":"needs","label":"Расчёт цены"}]',
        actions:[{type:'create_task',title:'Не исполнять'}]});
    }
    return ok([]);
  });
  const $=s=>page.locator(s),click=s=>$(s).click(),tab=t=>click(`[data-atlas=${t}]`);
  const view=()=>$('#productMap').innerText(),data=()=>page.evaluate(()=>currentCloudState());
  const submit=()=>click('#atlasEditor [type=submit]');
  const upload=(obj,name='map.json')=>$('#atlasFile').setInputFiles({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(obj))});
  const checkWidth=async()=>{
    assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('#productMap,.atlas-table,.atlas-canvas,.atlas-grid,.atlas-row,.atlas-map,.atlas-edge')]
      .filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+2).map(el=>el.className)),[]);
  };
  await page.goto(site);
  await $('.app').waitFor();
  await click('#productMapButton');
  assert.equal(reads,0,'Opening the original result cards does not download the release catalogue');
  await tab('overview');
  await $('#atlasRetry').waitFor();
  assert.match(await view(),/Сверить тарифы/);
  unavailable=false;await click('#atlasRetry');
  await $('.atlas-banner').filter({hasText:'Запущен'}).waitFor();
  assert.match(await view(),/IV квартал 2026/);
  assert.deepEqual(await $('.atlas-metrics strong').allTextContents(),['1','1','2','1']);
  assert.match(await view(),/Предыдущий период: 1/);
  assert.doesNotMatch(await view(),/Скрытая|Отменено|Не принято|Чужой/);
  await tab('graph');
  assert.deepEqual(await $('.atlas-canvas [data-neighbor] b').allTextContents(),['Уведомления']);
  assert.match(await view(),/Контракт API/);assert.match(await view(),/Общий запуск/);
  assert.equal(await $('.atlas-source').count(),3,'A document, a meeting and one joint release');
  const contract=$('.atlas-source').filter({hasText:'Контракт API'});
  await contract.locator('summary').click();
  assert.deepEqual(await contract.locator('[data-jump]').allTextContents(),['Сверить тарифы','Доставить чек'],
    'Only visible bound tasks, including moved tasks, are navigable');
  await tab('library');await $('#atlasProduct').selectOption('');
  assert.doesNotMatch(await view(),/Скрытая|Отменено|Не принято|Чужой|Некорректный/);
  await $('#atlasSearch').fill('интеграция');
  assert.equal(await $('.atlas-source').count(),1,'One source per release group, ignoring stale tag names');
  await $('#atlasSearch').fill('раздельный');
  assert.match(await view(),/Раздельный учёт/);
  await $('#atlasProduct').selectOption('кабинет');await tab('overview');
  assert.doesNotMatch(await $('.atlas-banner').innerText(),/Запущен/);
  assert.match(await view(),/Доступ партнёров/);assert.match(await view(),/Будущий релиз/);
  assert.doesNotMatch(await view(),/Задача направления/,'Equal task IDs in different CRM products are independent');
  await tab('graph');
  await page.evaluate(()=>applyTheme('observatory'));
  const milestone=$('.atlas-map .atlas-milestone');
  assert.ok(await milestone.isVisible());
  assert.equal(await milestone.innerText(),'Ближайший этап · Доступ партнёров · 19.12.2026');
  await page.evaluate(()=>applyTheme('light'));
  assert.ok(await milestone.isHidden());
  await tab('overview');
  await $('#atlasProduct').selectOption('касса');
  assert.deepEqual(writes,[]);
  await click('#atlasStage');await $('#atlasStageValue').selectOption('Пилот');
  await $('#atlasGoal').fill('Первые десять клиентов');
  await $('#atlasTeam').fill('Команда расчётов');
  await page.evaluate(()=>renderAll());await submit();
  assert.match(await $('.atlas-banner').innerText(),/Пилот[\s\S]+Первые десять клиентов/);
  const record={product:'Касса',kind:'План',title:'Обмен данными',text:'Зависимость от интеграции <img onerror=x>',
    source:'https://example.test/planning',links:[{from:'Касса',to:'Биллинг',type:'needs',label:'Сумма платежа'}]};
  const bundle={format:'kanban-map-1',materials:[record,{...record,title:'Выставление',product:'Кабинет',
    links:[{from:'Биллинг',to:'Кабинет',type:'flow',label:'Счёт'}]},record]};
  await tab('add');await upload({...bundle,materials:[record,{...record,source:'javascript:bad()'}]});
  await $('#atlasEditor [role=alert]').filter({hasText:'http'}).waitFor();
  assert.ok(!(await data()).projectMeta.__jarvis__.atlas.materials,'Invalid batch is atomic');
  await upload(bundle);await $('.atlas-check').first().waitFor();
  assert.equal(await $('#atlasEditor [onerror]').count(),0);
  await submit();
  assert.equal((await data()).projectMeta.__jarvis__.atlas.materials.length,2);
  await $('#atlasMode').selectOption('plan');
  assert.match(await view(),/Сумма платежа/);assert.match(await view(),/Биллинг · Кабинет/);
  assert.doesNotMatch(await view(),/Общий запуск/);
  await click('.atlas-map [data-focus="биллинг"]');
  assert.equal(await $('.atlas-canvas [data-neighbor]').count(),2);
  await $('#atlasMode').selectOption('impact');
  assert.match(await $('.atlas-impact').innerText(),/Касса — Команда расчётов/);
  assert.match(await $('.atlas-impact').innerText(),/Кабинет — Поддержка/);
  await $('#atlasProduct').selectOption('касса');
  assert.equal(await $('.atlas-canvas [data-neighbor]').count(),0,'An upstream provider is not a consumer');
  await $('#atlasMode').selectOption('');await $('#atlasProduct').selectOption('биллинг');
  await checkWidth();
  await page.setViewportSize({width:360,height:720});
  await checkWidth();
  await $('#atlasProduct').selectOption('касса');await tab('money');
  await click('#atlasScenario');await $('#atlasName').fill('Модель А');
  await $('#estimate-low').fill('-1 000');
  await $('#estimate-base').fill('25 000');await $('#estimate-high').fill('23 000');await submit();
  assert.match(await view(),/порядок сумм/);
  await $('#estimate-high').fill('32 000');await submit();
  assert.match(await view(),/Модель А/);
  const saveMonth=async(month,plan,fact)=>{
    await $('#atlasMonth').fill(month);
    await click('#atlasEditMoney');
    for(const [side,fields] of Object.entries({plan,fact}))for(const [k,v] of Object.entries(fields))
      await $(`[name="${side}-${k}"]`).fill(String(v));
    await checkWidth();await submit();
  };
  await saveMonth('2026-10',{income:1000,cost:300},{leads:20,deals:4,ticket:2000,fee:'12,5',saving:200,hours:2,rate:100,cost:100});
  await saveMonth('2026-11',{cost:700},{leads:80,deals:6,income:1200,hours:1,rate:300,ticket:1000,fee:10});
  const fact=async k=>(await $(`[data-total="${k}"] td`).nth(2).innerText()).replace(/\s/g,'');
  assert.equal(await fact('team'),'500₽');
  assert.equal(await fact('net'),'1800₽','Actual income overrides calculated commission; forecasts are separate');
  assert.equal(await fact('conversion'),'10%','Quarterly conversion uses totals, not a mean of rates');
  assert.equal(await fact('volume'),'14000₽');
  assert.equal(await fact('ticket'),'1400₽','Weight average ticket by deal count');
  assert.equal(await fact('rate'),'166,67₽');
  assert.equal(await fact('fee'),'11,43%','Weight commission by transaction volume');
  assert.equal(await fact('roi'),'300%');
  assert.match(await view(),/Остаток бюджета: 400/);
  await click('[data-month-edit="2026-10"]');
  assert.equal(await $('[name="fact-fee"]').inputValue(),'12.5');
  await click('[data-cancel]');await $('#atlasMonth').fill('2026-11');
  await $('#atlasSpan').selectOption('1');assert.equal(await fact('net'),'900₽');
  await $('#atlasSpan').selectOption('12');assert.equal(await fact('net'),'1800₽');
  await checkWidth();
  await tab('add');
  await $('#atlasFile').setInputFiles({name:'source.md',mimeType:'text/markdown',buffer:Buffer.from('[[Касса]] → [[Личный кабинет]]: Акты')});
  await $('[data-to]').waitFor();assert.equal(await $('[data-to]').inputValue(),'Личный кабинет');
  await checkWidth();
  await click('#atlasAI');await page.waitForFunction(()=>document.querySelector('[data-to]')?.value==='Биллинг');
  assert.equal(requests.length,1);assert.doesNotMatch(JSON.stringify(requests),/Модель А|25000|Первые десять/);
  await submit();
  assert.ok(!(await data()).standaloneTasks.some(t=>t.title==='Не исполнять'));
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:1360,height:900});
  await page.evaluate(()=>window.__ai.ask('На карту: Касса зависит от Биллинг: приватный тариф'));
  assert.equal(await $('[data-to]').inputValue(),'Биллинг');
  assert.equal(await $('.atlas-edge select').inputValue(),'needs');
  assert.equal(requests.length,1);
  await submit();await page.keyboard.press('Escape');
  await page.evaluate(()=>window.__ai.ask('Другое сообщение'));
  assert.doesNotMatch(JSON.stringify(requests),/приватный тариф/);
  await page.waitForFunction(()=>!cloudBusy&&cloudRevision===cloudWritten);
  assert.ok(writes.length);
  assert.doesNotMatch(buildContext(board,'2026-12-17'),/приватный тариф|25000|Модель А/);
  assert.equal(board.projectMeta.__jarvis__.mode,'quiet');
  await page.reload();await $('.app').waitFor();
  await page.evaluate(()=>window.__ai.ask('Покажи финансы продукта Неизвестный'));
  assert.match(await view(),/не найден/);assert.doesNotMatch(await view(),/Модель А/);
  await page.keyboard.press('Escape');
  await page.evaluate(()=>window.__ai.ask('Покажи динамику продукта Касса'));
  await $('.atlas-banner').filter({hasText:'Пилот'}).waitFor();
  await page.evaluate(()=>{
    projectMeta.Чеки.mapId='checks';
    projectMeta.__jarvis__.profiles=[
      {key:'checks',product:'Касса',confirmedAt:'2026-11-02',autoExamples:false,examples:[]},
      {key:'hidden',product:'Касса',confirmedAt:null}
    ];
    data.push({name:'Не показывать',tasks:[{id:1,title:'Закрытые детали',status:'В работе'}]});
    projectMeta['Не показывать']={mapId:'hidden'};
    renderAll();
  });
  assert.match(await view(),/Закрытые детали/);
  await tab('report');await $('#atlasPrint:enabled').waitFor();
  await $('#atlasInclude').check();await page.emulateMedia({media:'print'});
  assert.ok(await $('.app').isHidden());assert.match(await view(),/Модель А/);
  assert.ok((await $('#productMap header').boundingBox()).y>=0,'A multi-page print starts at the heading');
  assert.ok(await $('.atlas-appendix .atlas-canvas').isVisible());
  assert.match(await $('.atlas-appendix').innerText(),/Сумма платежа/);
  assert.doesNotMatch(await view(),/Закрытые детали|Не показывать|Запуск модуля/);
  assert.equal(await $('#productMap button:visible').count(),0);
  await page.emulateMedia({media:'screen'});await tab('overview');
  await tab('library');await $('#atlasSearch').fill('Обмен данными');
  await click('.atlas-source summary');await click('[data-material]');
  await $('#atlasText').fill('Не перезаписать');
  await page.evaluate(()=>{projectMeta.__jarvis__.atlas.materials[0].title='Из другой вкладки';renderAll()});
  await submit();assert.match(await view(),/Карта изменилась/);
  await click('[data-cancel]');await $('#atlasSearch').fill('Сверить тарифы');
  assert.equal(await $('.atlas-source').count(),2,'Search matches the task and its bound document');
  await $('#atlasKindFilter').selectOption('Открытые задачи');
  await click('.atlas-source summary');await click('[data-jump]');
  assert.ok(await $('#drawer.open').isVisible());await click('#closeDrawer');
  await click('#productMapButton');await tab('library');await $('#atlasSearch').fill('Общий запуск');
  await click('.atlas-source summary');await click('[data-jump]');
  await $('#releasesView .rl-changes').filter({hasText:'Новая интеграция'}).waitFor();

  // Two boards under one product: shared evidence is visible, but is not a dependency.
  await page.evaluate(()=>{
    projectMeta.Почта.group='Касса';activeProject='Чеки';switchView('tasks');renderAll();
  });
  const projectLinks=async()=>(await data()).projectMeta.__jarvis__.atlas.projectLinks;
  const center=()=>$('.atlas-center b').innerText();
  await click('#projectGraph');
  await $('.atlas-source').filter({hasText:'Общий запуск'}).waitFor();
  assert.equal(await center(),'Чеки');
  assert.deepEqual(await $('.atlas-canvas [data-neighbor] b').allTextContents(),['Почта']);
  assert.equal(await $('.atlas-source').count(),3);
  assert.doesNotMatch(await view(),/Без проекта|приватный тариф|Модель А|Скрытая задача/);
  await $('#atlasMode').selectOption('impact');
  assert.equal(await $('.atlas-canvas [data-neighbor]').count(),0);
  await $('#atlasMode').selectOption('');
  await click('#atlasNewLink');
  assert.equal(await $('#atlasProjectTo option:checked').innerText(),'Почта');
  await $('#atlasProjectLabel').fill('Ждём API доставки');
  await $('#atlasProjectTo').selectOption({label:'Чеки'});await submit();
  assert.match(await view(),/разных проекта/);
  assert.equal((await data()).projectMeta.Почта.mapId,undefined,'Browsing and invalid submissions do not assign stable IDs');
  await $('#atlasProjectTo').selectOption({label:'Почта'});
  await $('#atlasProjectSource').fill('https://example.test/mail');await submit();
  const mailId=(await data()).projectMeta.Почта.mapId;
  assert.ok(mailId);
  assert.deepEqual(await projectLinks(),[{from:'checks',to:mailId,type:'needs',label:'Ждём API доставки',source:'https://example.test/mail',planned:false}]);
  await click('#atlasNewLink');await $('#atlasProjectLabel').fill('ждём  API доставки');await submit();
  assert.match(await view(),/уже есть/);await click('[data-cancel]');
  await tab('add');await $('#atlasProjectTo').selectOption({label:'Кабинет'});
  await $('#atlasProjectType').selectOption('flow');await $('#atlasProjectPlan').check();
  await $('#atlasProjectLabel').fill('Отправка чека');await submit();
  await $('#atlasMode').selectOption('plan');
  assert.equal(await $('.atlas-canvas path[stroke-dasharray]').count(),1);
  await $('#atlasProduct').selectOption({label:'Почта'});
  await $('#atlasMode').selectOption('impact');
  assert.match(await $('.atlas-impact').innerText(),/Чеки[\s\S]+Кабинет — Поддержка/,'Impact propagates to a second project through a data flow');
  await click('[data-scope=products]');
  assert.equal(await center(),'Касса');
  assert.equal(await $('.atlas-canvas [data-neighbor] b').filter({hasText:'Касса'}).count(),0,'An internal dependency never creates a self-loop');
  await $('.atlas-canvas [data-neighbor]').filter({hasText:'Кабинет'}).click();
  assert.match(await view(),/Отправка чека/);
  await $('.atlas-source').filter({hasText:'Связь проектов'}).locator('summary').click();
  await click('[data-project-link]');assert.equal(await center(),'Чеки');
  await tab('overview');
  assert.equal(await $('#atlasStage').count(),0);
  assert.doesNotMatch(await view(),/Первые десять клиентов|Модель А/);
  await tab('report');await $('#atlasInclude').check();
  assert.match(await $('.atlas-appendix').innerText(),/Ждём API доставки/);
  assert.match(await $('.atlas-appendix').innerText(),/Отправка чека/);
  await tab('overview');await tab('money');
  assert.equal(await $('#atlasProduct').inputValue(),'касса','Project finances open the parent product');
  await tab('projects');await $('.map-branches article').filter({hasText:'Почта'}).locator('[data-project-graph]').click();
  await click('.atlas-map [data-board]');
  assert.equal(await page.evaluate(()=>activeProject),'Чеки');
  await page.waitForFunction(()=>!cloudBusy&&cloudRevision===cloudWritten);
  assert.doesNotMatch(buildContext(board,'2026-12-17'),/Ждём API доставки|Отправка чека/);
  await page.reload();await $('.app').waitFor();
  await page.evaluate(()=>window.__ai.ask('Покажи связи проекта Почта'));
  assert.equal(await center(),'Почта');
  const dep=$('.atlas-source').filter({hasText:'Связь проектов'});
  await dep.locator('summary').click();await dep.locator('[data-project-link]').click();
  await $('#atlasProjectLabel').fill('Ожидаем API доставки');await submit();
  assert.equal(await center(),'Почта');
  assert.match(await view(),/Ожидаем API доставки/);
  await page.keyboard.press('Escape');
  await page.evaluate(()=>{activeProject='Почта';switchView('tasks');renderAll()});
  await page.setViewportSize({width:360,height:720});
  await click('#tabsMore');await click('#tabsMoreMenu [data-go=projectGraph]');
  await dep.locator('summary').waitFor();await checkWidth();
  await dep.locator('summary').click();await dep.locator('[data-project-link]').click();
  await checkWidth();await click('#atlasUnlink');await click('#atlasUnlink');
  assert.equal((await projectLinks()).length,1);
  assert.doesNotMatch(await view(),/Ожидаем API доставки/);assert.match(await view(),/Контракт API/);
  await page.keyboard.press('Escape');await page.setViewportSize({width:1360,height:900});
  await page.evaluate(()=>switchView('mytasks'));
  let release;
  hold=new Promise(resolve=>{release=resolve});
  const request=page.waitForRequest(r=>r.url().includes('/project_releases?'));
  await click('#productMapButton');await tab('graph');await request;
  await page.evaluate(()=>clearLocalCloudSession('Выход'));release();
  await $('#productMap').waitFor({state:'hidden'});
  assert.equal(await $('#productMap').textContent(),'');
  assert.deepEqual(errors,[]);
  console.log('Product atlas OK: evidence, import, stage, plan vs actual, privacy and account change');
}finally{await browser.close()}
