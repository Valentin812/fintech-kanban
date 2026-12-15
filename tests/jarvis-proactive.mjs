// node --experimental-strip-types tests/jarvis-proactive.mjs
import assert from 'node:assert/strict';
import { withOwner } from '../supabase/functions/_shared/coach.ts';
const { taskInsights, localParts, isQuiet, decideSend, buildMessage, pickFocus, taskLink, repeatedPrompt } = await import('../supabase/functions/jarvis-proactive/logic.ts');

// 2026-10-27T07:00Z = 10:00 МСК
const state = {
  data: [{ name: 'Альфа', tasks: [
    { id: 1, title: 'Просрочена', status: 'Очередь', owner: 'Я', end: '26.10.2026' },
    { id: 2, title: 'Сегодняшняя', status: 'В работе', owner: 'Я', end: '27.10.2026' },
    { id: 3, title: 'Важная завтра', status: 'Очередь', owner: '', end: '28.10.2026', important: true },
    { id: 4, title: 'Закрыта', status: 'Готово', completedAt: '2026-10-01', end: '01.10.2026' },
  ] }],
  standaloneTasks: [{ id: 5, title: 'Без проекта', status: 'Очередь' }],
};
const ins = taskInsights(state, '2026-10-27');
assert.deepEqual(ins.overdue.map(i => i.id), [1]);
assert.deepEqual(ins.today.map(i => i.id), [2]);
assert.deepEqual(ins.tomorrow.map(i => i.id), [3]);
assert.deepEqual(ins.noProject.map(i => i.id), [5]);
assert.deepEqual(ins.important.map(i => i.id), [3]);
assert.equal(ins.total, 4, 'completed excluded');

assert.deepEqual(localParts(new Date('2026-10-27T07:00:00Z'), 3), { hour: 10, dateStr: '2026-10-27' });
assert.equal(isQuiet(23), true); assert.equal(isQuiet(7), true); assert.equal(isQuiet(8), false); assert.equal(isQuiet(9), false);
assert.equal(isQuiet(22), false);

// decideSend: утро один раз в день, срочное с кулдауном, тихие часы, пауза.
const at = (utc) => new Date(utc);
const morning = at('2026-10-27T06:00:00Z'); // 09:00 МСК
assert.equal(decideSend(null, ins, morning), 'morning');
assert.equal(decideSend({ last_sent_at: null, snooze_until: null, digest_date: '2026-10-27', evening_date: null }, ins, morning), 'urgent', 'already digested today, but overdue still urgent after cooldown check');
assert.equal(decideSend({ last_sent_at: morning.toISOString(), snooze_until: null, digest_date: '2026-10-27', evening_date: null }, ins, morning), null, 'cooldown blocks repeat');
assert.equal(decideSend(null, ins, at('2026-10-27T20:30:00Z')), null, '23:30 МСК is quiet'); // 23:30 МСК
assert.equal(decideSend({ last_sent_at: null, snooze_until: '2026-10-28T06:00:00Z', digest_date: null, evening_date: null }, ins, morning), null, 'snoozed');
const evening = at('2026-10-27T18:00:00Z'); // 21:00 МСК
assert.equal(decideSend({ last_sent_at: '2026-10-27T06:00:00Z', snooze_until: null, digest_date: '2026-10-27', evening_date: null }, ins, evening), 'evening');
assert.equal(decideSend({ last_sent_at: '2026-10-27T17:00:00Z', snooze_until: null, digest_date: '2026-10-27', evening_date: '2026-10-27' }, ins, evening), null, 'evening already sent and cooldown active');

// buildMessage: диалог по одной задаче, а не список-свалка.
const msg = buildMessage('urgent', ins);
assert.match(msg.text, /просрочено 1/);
assert.match(msg.text, /Начнём с этой:\n«Просрочена»\nПроект: Альфа/);
assert.equal(taskLink({ id: 1, project: 'Альфа' }), 'https://valentin812.github.io/fintech-kanban/#task=1&project=' + encodeURIComponent('Альфа'));
assert.match(msg.text, /Ссылка: https:\/\/valentin812\.github\.io\/fintech-kanban\/#task=1&project=/);
assert.match(msg.text, /Что делаем —/);
assert.ok(!msg.text.includes('Сегодняшняя'), 'only one focus task is named, no dump of the rest');
assert.ok(!msg.text.includes('Закрыта'));
assert.equal(pickFocus(ins)?.id, 1, 'oldest overdue is the focus');
const impState = {
  data: [{ name: 'Альфа', tasks: [
    { id: 11, title: 'Старая обычная', status: 'Очередь', owner: 'Я', end: '01.10.2026' },
    { id: 12, title: 'Новая важная', status: 'Очередь', owner: 'Я', end: '26.10.2026', important: true },
  ] }],
  standaloneTasks: [],
};
assert.equal(pickFocus(taskInsights(impState, '2026-10-27'))?.id, 12, 'important overdue beats older plain overdue');
const calm = buildMessage('morning', taskInsights({ data: [], standaloneTasks: [] }, '2026-10-27'));
assert.match(calm.text, /Всё спокойно/);
// Просьбы отчитаться и горящие задачи из общих проектов тоже доходят до пользователя.
const reqIns = taskInsights({
  data: [{ name: 'Ремонты', tasks: [
    { id: 212, title: 'Проанализировать доработки', status: 'Очередь', owner: 'Валентин', end: '15.12.2026' },
    { id: 379, title: 'Аккредитив для задатков Сбер', status: 'Очередь', owner: 'Валентин', end: '20.10.2026' },
  ] }],
  standaloneTasks: [],
}, '2026-10-27', [{ sender: 'Сергей', title: 'Проанализировать доработки', taskId: 212, project: 'Ремонты' }]);
assert.equal(reqIns.statusRequests.length, 1);
assert.equal(pickFocus(reqIns)?.id, 212, 'status request task is the focus, above overdue');
const reqMsg = buildMessage('urgent', reqIns);
assert.match(reqMsg.text, /просят отчитаться 1/);
assert.match(reqMsg.text, /Тебя попросили отчитаться:/);
assert.match(reqMsg.text, /Сергей ждёт статуса/);
assert.match(reqMsg.text, /Проанализировать доработки/);
const onlyReq = taskInsights({ data: [], standaloneTasks: [] }, '2026-10-27', [{ sender: 'Сергей', title: 'Что-то', taskId: null, project: '' }]);
assert.equal(decideSend(null, onlyReq, at('2026-10-27T07:00:00Z')), 'urgent', 'pending report request alone triggers an urgent message');
const withMode=mode=>taskInsights({...state,projectMeta:{__jarvis__:{mode}}},'2026-10-27');
assert.equal(decideSend(null,withMode('quiet'),morning),null);
assert.equal(decideSend(null,withMode('digest'),morning),'morning');
assert.equal(decideSend(null,withMode('digest'),at('2026-10-27T07:00:00Z')),null);
const work=taskInsights({data:[{name:'Проект',tasks:[
  {id:1,title:'Пилот',status:'Готово',completedAt:'2026-10-26T22:00:00Z',archived:true},
  {id:2,title:'Удалили',status:'Готово',completedAt:'2026-10-27',crm:{cancelled:true}},
  {id:3,title:'Подзадача',parent:'1',completedAt:'2026-10-27'},
  {id:4,title:'Просто в архиве',archived:true},
  {id:5,title:'Архив после завершения',completedAt:'2026-10-13T21:15:00Z',crm:{cancelled:true,why:'archived',st:'done'}},
  {id:6,title:'Сотруднику',end:'21.10.2026',crm:{delegated:true,personal:false}},
  {id:7,title:'Не из CRM',crm:{gone:true}},
]}]},'2026-10-27',[],3);
assert.equal(work.total,0,'A colleague’s assignment is not my own overdue task');
assert.equal(work.review.lateAssigned,1);
assert.deepEqual([work.review.doneToday,work.review.recent,work.review.previous],[1,1,1]);
assert.equal(decideSend(null,work,evening),'evening','An evening review can celebrate a cleared board');
assert.match(buildMessage('evening',work).text,/мои результаты/);
assert.match(buildMessage('morning',work).text,/поручений CRM: 1/);
const missing=taskInsights(state,'2026-10-27',[{sender:'Ольга',title:'Другой проект',taskId:1,project:'Бета'}]);
assert.doesNotMatch(buildMessage('urgent',missing).text,/Просрочена|#task=/,'An unrelated focus cannot stand in for the requested task');
const conversation=[{role:'assistant',content:msg.text},{role:'user',content:'Я помню'}];
assert.ok(repeatedPrompt(msg.text,conversation,morning.toISOString(),'2026-10-27',3));
assert.ok(!repeatedPrompt(reqMsg.text,conversation,morning.toISOString(),'2026-10-27',3));
assert.ok(!repeatedPrompt(msg.text,conversation,morning.toISOString(),'2026-10-28',3));
const localTime=taskInsights({standaloneTasks:[
  {id:1,title:'Прошёл срок',end:'27.10.2026',crm:{dueTime:'11:00',dueTz:'Asia/Yekaterinburg',personal:true}},
  {id:2,title:'Ещё есть время',end:'27.10.2026',crm:{dueTime:'11:00',dueTz:'Europe/Moscow',personal:true}},
  {id:3,title:'Контроль',end:'27.10.2026',crm:{dueTime:'11:25',dueTz:'Asia/Yekaterinburg',delegated:true,personal:false}},
]},'2026-10-27',[],3,new Date('2026-10-27T06:30:00Z'));
assert.deepEqual(localTime.overdue.map(t=>t.id),[1]);
assert.deepEqual(localTime.today.map(t=>t.id),[2]);
assert.equal(localTime.review.lateAssigned,1);
const owner={id:'u1',email:'me@example.test',display_name:'Фёдор'};
const team={members:[{name:'Ф. Иванов',email:owner.email}],data:[{name:'Вместе',tasks:[
  {id:11,title:'Моя',owner:'Коллега; Федор',end:'25.10.2026'},
  {id:12,title:'Коллеги',owner:'Коллега',end:'19.10.2026'},
  {id:13,title:'Совместная',owner:'Ф. Иванов',status:'В работе'},
  {id:14,title:'По ID',assignees:[{id:'u1'}],status:'Готово',completedAt:'2026-10-27'},
  {id:15,title:'Команда',owner:'Коллега',status:'Готово',completedAt:'2026-10-27'},
  {id:16,title:'Тёзка',owner:'Фёдор',crm:{accountId:'1',aid:'2'},end:'23.10.2026'},
  {id:17,title:'Дополнительный',owner:'Коллега',crm:{accountId:'1',aid:'2',add:['1']},end:'27.10.2026'},
]}]};
const personal=taskInsights(withOwner(team,owner),'2026-10-27');
assert.deepEqual(personal.all.map(t=>t.id),[11,13,17]);
assert.deepEqual([personal.review.active,personal.review.doneToday],[1,1]);
assert.match(personal.review.pace,/Среди назначенных тебе/);
assert.equal(taskInsights(team,'2026-10-27').review.doneToday,2,'Without verified identity the totals are explicitly board-wide');
console.log('Jarvis proactive logic OK');
