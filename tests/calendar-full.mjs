import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createMeeting, readBusy, readCalendar, readPeople } from '../supabase/functions/crm-sync/calendar.ts';

const now='2026-12-15T07:00:00Z', today='2026-12-15';

// Серверная часть: ответы CRM очищаются, лишние поля не проходят.
const posted=[];
const people=await readPeople({q:'ив'},async path=>{
  assert.match(path,/^\/api\/me\/google-calendar\/people\?q=/);
  return {items:[{id:'5',name:'Иван',email:'Ivan@Example.test',secret:'x'},{id:'6',name:'Без почты',email:'bad'}]};
});
assert.deepEqual(people.items,[{id:'5',name:'Иван',email:'ivan@example.test'}]);
assert.deepEqual((await readPeople({q:'и'},()=>assert.fail('Short query'))).items,[]);
const busy=await readBusy({emails:['Ivan@example.test','oops'],from:'2026-12-15T00:00:00Z',to:'2026-12-16T00:00:00Z'},async(path,body)=>{
  assert.equal(path,'/api/calendar/busy');
  assert.deepEqual(body.emails,['ivan@example.test']);
  return {email:'me@example.test',calendars:[{email:'ivan@example.test',known:true,busy:[{start:'2026-12-15T05:00:00Z',end:'2026-12-15T06:00:00Z',summary:'Секрет'},{start:'bad',end:'bad'}]}]};
});
assert.deepEqual(busy.calendars[0].busy,[{start:'2026-12-15T05:00:00Z',end:'2026-12-15T06:00:00Z'}]);
assert.doesNotMatch(JSON.stringify(busy),/Секрет/);
assert.ok((await readBusy({emails:['a@example.test'],from:'2026-12-15T00:00:00Z',to:'2027-02-16T00:00:00Z'},()=>assert.fail('Long range'))).error);
const meet={title:'Планёрка',start:'2026-12-16T05:00:00Z',end:'2026-12-16T06:00:00Z',attendees:['ivan@example.test'],requestKey:'abcdefghijklmnop',video:true};
const made=await createMeeting(meet,async(path,body)=>{
  posted.push([path,body]);
  return {syncStatus:'synced',event:{id:'crm-1',title:'Планёрка',start:meet.start,end:meet.end,video:'https://t.example.test/1',link:'javascript:1'}};
});
assert.equal(posted[0][0],'/api/calendar/meetings');
assert.deepEqual(posted[0][1].attendees,['ivan@example.test']);
assert.equal(made.event.video,'https://t.example.test/1');
assert.equal(made.event.link,'');
for(const bad of [{...meet,title:' '},{...meet,end:meet.start},{...meet,attendees:['bad']},{...meet,requestKey:'short'}])
  assert.ok((await createMeeting(bad,()=>assert.fail('Invalid meeting'))).error);

const html=await readFile('index.html');
const user={id:'00000000-0000-4000-8000-000000000001',email:'me@example.test'};
const task=(id,title,extra={})=>({id,title,status:'В работе',owner:user.email,end:'',...extra});
let state={
  data:[{name:'Оплата',tasks:[task(1,'Сверить тарифы',{end:'15.12.2026'}),task(2,'Подготовить отчёт',{end:'17.12.2026'})]}],
  projectMeta:{Оплата:{},__crm__:{enabled:true},__meetings__:{list:[{id:'local',date:today,time:'08:15',title:'Наша встреча',projects:[],tasks:[],status:'planned'}]}},
  standaloneTasks:[],quickNotes:[],members:[],
};
const calls=[],errors=[];
const range={accountId:'101'};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try{
  const page=await browser.newPage({viewport:{width:1366,height:900},timezoneId:'Asia/Yekaterinburg'});
  page.setDefaultTimeout(7500);
  page.on('pageerror',e=>errors.push(e.message));
  await page.clock.setFixedTime(new Date(now));
  await page.addInitScript(u=>{
    localStorage.setItem('fintech-kanban-session',JSON.stringify({user:u,access_token:'mock',refresh_token:'mock'}));
    localStorage.setItem('fintech-kanban-jarvis-popup-snooze',String(Date.now()+3600000));
  },user);
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    const ok=json=>route.fulfill({json});
    if(url.href==='http://calendar.test/')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
    if(url.hostname!=='vdlfdnhfiiltdyrucdtn.supabase.co')return route.abort();
    if(path==='/auth/v1/user')return ok(user);
    if(path==='/rest/v1/kanban_state'){
      if(req.method()==='GET')return ok([{state,user_id:user.id}]);
      state=req.postDataJSON().state;return ok([]);
    }
    if(path==='/functions/v1/admin-users')return route.fulfill({status:403,json:{}});
    if(path==='/functions/v1/crm-sync'){
      const b=req.postDataJSON();
      if(b.action==='pull')return ok({me:{id:'101',name:'Владелец'},products:[{id:7,name:'Финтех',tasks:[],mineIds:[],delegatedIds:[],reminders:[],complete:true,mineComplete:true,delegatedComplete:true,remindersComplete:true}]});
      calls.push(b);
      if(b.action==='calendar'){
        const inRange=(s,e)=>Date.parse(s)<Date.parse(b.to)&&Date.parse(e)>Date.parse(b.from);
        const events=[{id:'crm-9',crmMeetingId:'m-9',source:'crm',start:'2026-12-22T05:00:00Z',end:'2026-12-22T06:00:00Z',allDay:false,title:'Встреча на следующей неделе'}].filter(e=>inRange(e.start,e.end));
        return ok({accountId:b.accountId,crm:'ok',google:'off',events});
      }
      if(b.action==='calendar-people')return ok({items:[{id:'5',name:'Иван Петров',email:'ivan@example.test'}]});
      if(b.action==='calendar-busy')return ok({email:'me@example.test',calendars:b.emails.map(email=>({email,known:true,busy:[{start:'2026-12-15T05:00:00Z',end:'2026-12-15T06:00:00Z'}]}))});
      if(b.action==='calendar-create')return route.fulfill({status:201,json:{syncStatus:'synced',event:{id:'crm-new',title:b.title,start:b.start,end:b.end}}});
      errors.push('Unexpected '+b.action);return route.abort();
    }
    if(path==='/functions/v1/assistant'){errors.push('Unexpected AI request');return ok({actions:[]})}
    return ok([]);
  });
  const $=s=>page.locator(s);
  await page.goto('http://calendar.test/');
  await $('.ws-event').first().waitFor();
  await $('#calendarNav').click();
  await $('#agenda[open] [data-mode="week"]').waitFor();

  // Неделя: срок задачи виден, встреча следующей недели не видна.
  await $('[data-mode="week"]').click();
  assert.match(await $('#agendaList').textContent(),/Сверить тарифы/);
  assert.match(await $('#agendaList').textContent(),/Подготовить отчёт/);
  assert.doesNotMatch(await $('#agendaList').textContent(),/следующей неделе/);

  // Следующая неделя подгружается отдельным запросом.
  await $('#agendaNext').click();
  await $('#agendaList .cal-chip').filter({hasText:'следующей неделе'}).waitFor();
  await $('#agendaToday').click();

  // Месяц и переход в день.
  await $('[data-mode="month"]').click();
  assert.equal(await $('.cal-cell').count(),42);
  await $('.cal-cell[data-cell="2026-12-15"] .cal-num').click();
  assert.equal(await $('[data-mode="day"]').getAttribute('aria-pressed'),'true');
  assert.match(await $('#agendaList').textContent(),/Сверить тарифы/);

  // Перенос срока выбором даты и перетаскиванием.
  await $('[data-due-move="0"]').fill('2026-12-18');
  await page.waitForFunction(()=>data[0].tasks[0].end==='18.12.2026');
  await $('[data-mode="week"]').click();
  await $('.cal-due').filter({hasText:'Подготовить отчёт'}).dragTo($('.cal-col[data-cell="2026-12-19"]'));
  await page.waitForFunction(()=>data[0].tasks[1].end==='19.12.2026');
  assert.match(await $('.cal-col[data-cell="2026-12-19"]').textContent(),/Подготовить отчёт/);

  // Занятость коллеги.
  await $('#agendaMeet').click();
  await $('#agendaNew[open] #agendaTitle2').fill('Синк по оплате');
  await $('#agendaFind input').fill('ив');
  await $('.cal-found-item').filter({hasText:'Иван Петров'}).click();
  await $('#agendaDate').fill('2026-12-15');
  await $('#agendaFrom').fill('10:00');
  await $('#agendaTo').fill('11:00');
  await $('#agendaFree').filter({hasText:'занят'}).waitFor();
  await $('#agendaFrom').fill('12:00');
  await $('#agendaTo').fill('13:00');
  await $('#agendaFree').filter({hasText:'свободен'}).waitFor();
  await $('#agendaForm').evaluate(f=>f.requestSubmit());
  await $('#agendaNew').waitFor({state:'hidden'});
  const created=calls.find(c=>c.action==='calendar-create');
  assert.equal(created.title,'Синк по оплате');
  assert.deepEqual(created.attendees,['ivan@example.test']);
  assert.equal(created.start,'2026-12-15T07:00:00.000Z');
  assert.match(created.requestKey,/^[A-Za-z0-9_-]{12,128}$/);
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('fintech-kanban-cal-people')).map(p=>p.email)),['ivan@example.test']);

  // Выбранный коллега показывается в календаре.
  await $('[data-mode="day"]').click();
  await $('#agendaToday').click();
  await $('[data-person="0"]').check();
  await $('#agendaList h4').filter({hasText:'Занятость коллег'}).waitFor();
  assert.match(await $('#agendaList .cal-busy').textContent(),/10:00–11:00.*Иван Петров/);
  assert.doesNotMatch(await $('#agendaList').textContent(),/Секрет/);

  assert.deepEqual(errors,[]);
  console.log('Calendar OK: week, month, deadlines, moving, colleagues and new meetings');
}finally{await browser.close()}
