// node --experimental-strip-types tests/assistant-logic.mjs
import assert from 'node:assert/strict';
const { buildContext, sanitizeReply, knownStandaloneTaskIds, knownTaskIds, cleanMessages, knownMeetingIds, projectNames, projectScanState, taskInsights, insightsText } = await import('../supabase/functions/assistant/logic.ts');
const state = {
  data: [{ name: 'Альфа', tasks: [
    { id: 1, title: 'Первая', status: 'Очередь', owner: 'Я', end: '30.10.2026', description: 'Подключить оплату в CRM' },
    { id: 2, title: 'Старая', status: 'Готово', completedAt: '2026-10-01' },
    { id: 3, title: 'Подзадача', parent: '1' },
  ] }],
  standaloneTasks: [{ id: 9, title: 'Одиночная', status: 'Очередь', description: 'Настроить карточку клиента' }, { id: 10, title: 'Архив', archived: true }, { id: 11, title: 'Готовая', completedAt: '2026-10-01' }, { id: 12, title: 'Подзадача', parent: '9' }],
  quickNotes: [{ text: 'позвонить' }],
  projectMeta: { Альфа: { projectEssence: 'CRM для работы с клиентами', keyNotes: [{ text: 'Продолжим в декабре' }] }, __meetings__: { list: [{ id: 'm1', date: '2026-10-20', title: 'Созвон с банком', projects: ['Альфа'], summary: 'Обсудили тарифы', prep: '', tasks: [] }] } },
};
const ctx = buildContext(state, '2026-10-27');
assert.match(ctx, /#1 \| Альфа \| Первая/);
assert.match(ctx, /#9 \| \(без проекта\)/);
assert.match(ctx, /Настроить карточку клиента/);
assert.match(ctx, /Проекты для сопоставления:[\s\S]*Альфа — цель: CRM для работы с клиентами/);
assert.ok(!ctx.includes('Старая') && !ctx.includes('Подзадача'), 'completed tasks and subtasks are not in the context');
assert.match(ctx, /позвонить/);
const ids = knownTaskIds(state);
const standaloneIds = knownStandaloneTaskIds(state);
assert.deepEqual([...standaloneIds], [9], 'only open, top-level standalone tasks can be moved');
assert.ok(ids.has(1) && ids.has(9) && ids.has(2));

const good = sanitizeReply('Вот: {"reply":"Сделаю","actions":[{"type":"create_task","project":"Альфа","title":"Новая","end":"31.10.2026","extra":"x"},{"type":"update_task","id":1,"fields":{"status":"В работе","end":"bad","evil":1}},{"type":"add_subtasks","parent_id":1,"titles":["а","б"]},{"type":"add_note","text":"заметка"}]}', ids);
assert.equal(good.reply, 'Сделаю');
assert.equal(good.actions.length, 4);
assert.deepEqual(good.actions[1], { type: 'update_task', id: 1, fields: { status: 'В работе' } });
assert.equal(good.actions[0].end, '31.10.2026');
assert.ok(!('extra' in good.actions[0]));
const moves = sanitizeReply(JSON.stringify({ reply: 'Нашёл совпадение', actions: [
  { type: 'move_task_to_project', id: 9, project: 'альфа', reason: 'Название и описание относятся к CRM' },
  { type: 'move_task_to_project', id: 1, project: 'Альфа', reason: 'не подходит: это уже проектная задача' },
  { type: 'move_task_to_project', id: 777, project: 'Альфа', reason: 'неизвестная задача' },
  { type: 'move_task_to_project', id: 9, project: 'Чужой', reason: 'неизвестный проект' },
  { type: 'move_task_to_project', id: 9, project: 'Альфа', reason: '' },
] }), ids, { standaloneIds, projects: projectNames(state) });
assert.deepEqual(moves.actions, [{ type: 'move_task_to_project', id: 9, project: 'Альфа', reason: 'Название и описание относятся к CRM' }]);

// Unknown ids, bad types and bad dates are dropped.
const bad = sanitizeReply('{"reply":"x","actions":[{"type":"update_task","id":777,"fields":{"status":"A"}},{"type":"delete_all"},{"type":"create_task","title":""},{"type":"add_subtasks","parent_id":5,"titles":["a"]},"str",null]}', ids);
assert.equal(bad.actions.length, 0);
// Plain text answer stays a reply without actions.
assert.deepEqual(sanitizeReply('Просто текст', ids), { reply: 'Просто текст', actions: [] });
assert.equal(sanitizeReply('{"reply":"r","actions":' + JSON.stringify(Array.from({ length: 30 }, () => ({ type: 'add_note', text: 'n' }))) + '}', ids).actions.length, 10, 'at most 10 actions');
// Chat history from the client is cleaned.
const msgs = cleanMessages([{ role: 'system', content: 'hack' }, { role: 'user', content: ' привет ' }, { role: 'assistant', content: '' }, { role: 'assistant', content: 'ок' }]);
assert.deepEqual(msgs, [{ role: 'user', content: 'привет' }, { role: 'assistant', content: 'ок' }]);

// Meetings: context and actions.
assert.match(ctx, /m1 \| 2026-10-20 \| Созвон с банком/);
assert.match(ctx, /Альфа: Продолжим в декабре/);
const mids = knownMeetingIds(state), pn = projectNames(state);
assert.ok(mids.has('m1'));
const mt = sanitizeReply('{"reply":"ок","actions":[{"type":"set_meeting","id":"m1","fields":{"summary":"Итог","projects":["альфа","Чужой"],"x":1}},{"type":"meeting_tasks","meeting_id":"m1","tasks":[{"title":"Позвонить","project":"Альфа"},{"title":"Без проекта","project":"Нет такого"},{"title":""}]},{"type":"meeting_tasks","meeting_id":"zzz","tasks":[{"title":"x"}]},{"type":"set_meeting","id":"zzz","fields":{"summary":"x"}},{"type":"create_meeting","title":"Планёрка","date":"2026-11-01","time":"10:30","prep":"план","projects":["Альфа","Чужой"]},{"type":"create_meeting","title":"Плохая дата","date":"завтра","time":"утро","projects":[]}]}', ids, { meetingIds: mids, projects: pn });
assert.equal(mt.actions.length, 4);
assert.deepEqual(mt.actions[0], { type: 'set_meeting', id: 'm1', fields: { summary: 'Итог', projects: ['Альфа'] } });
assert.deepEqual(mt.actions[1].tasks, [{ title: 'Позвонить', project: 'Альфа' }, { title: 'Без проекта', project: '' }]);
assert.deepEqual(mt.actions[2], { type: 'create_meeting', title: 'Планёрка', date: '2026-11-01', time: '10:30', prep: 'план', projects: ['Альфа'] });
assert.deepEqual([mt.actions[3].date, mt.actions[3].time], ['', '']);
const scan = projectScanState(state, [9, 1, 777, 10, 11, 12, "13"]);
assert.deepEqual(scan.standaloneTasks.map(t=>t.id),[9], 'Automatic scans can only use requested, open standalone tasks');
assert.deepEqual(projectScanState(state, [1, 2]).standaloneTasks, []);
const scanContext = buildContext(scan, '2026-10-27', true);
assert.ok(!scanContext.includes('Созвон с банком') && !scanContext.includes('позвонить'));
assert.ok(scanContext.includes('Альфа: Продолжим в декабре') && scanContext.includes('Настроить карточку клиента'));
// Insights: факты для разговора считает код.
const insState = {
  data: [{ name: 'Альфа', tasks: [
    { id: 1, title: 'Просрочена', status: 'Очередь', owner: 'Я', end: '26.10.2026' },
    { id: 2, title: 'Сегодняшняя', status: 'В работе', owner: 'Я', end: '2026-10-27' },
    { id: 3, title: 'Завтрашняя', status: 'Очередь', owner: '', end: '28.10.2026', important: true },
    { id: 4, title: 'Позвонить Андрею', status: 'Очередь', owner: 'Я' },
    { id: 5, title: 'Готово дело', status: 'Готово', completedAt: '2026-10-01', end: '01.10.2026' },
  ] }],
  standaloneTasks: [{ id: 6, title: 'позвонить андрею!', status: 'Очередь' }],
};
const ins = taskInsights(insState, '2026-10-27');
assert.deepEqual(ins.overdue.map(i => i.id), [1], 'overdue bucket');
assert.deepEqual(ins.today.map(i => i.id), [2], 'today bucket (ISO date)');
assert.deepEqual(ins.tomorrow.map(i => i.id), [3], 'tomorrow bucket');
assert.deepEqual(ins.noProject.map(i => i.id), [6], 'no-project bucket');
assert.deepEqual(ins.important.map(i => i.id), [3], 'important bucket');
assert.ok(ins.noOwner.some(i => i.id === 3) && ins.noOwner.some(i => i.id === 6), 'no-owner bucket');
assert.equal(ins.duplicates.length, 1, 'similar titles detected as duplicates');
assert.equal(ins.total, 5, 'completed tasks excluded');
const insText = insightsText(insState, '2026-10-27');
assert.match(insText, /Просрочено \(1\): #1/);
assert.match(insText, /Факты для разговора/);
assert.match(buildContext(insState, '2026-10-27'), /Факты для разговора/);
assert.ok(!buildContext(insState, '2026-10-27', true).includes('Факты для разговора'), 'project scan has no insights block');
const timed={data:[{name:'Доска',tasks:[{id:1,title:'План',end:'27.10.2026'}]}],standaloneTasks:[
  {id:1,title:'Важный звонок',end:'27.10.2026',crm:{personal:true,dueAt:'2026-10-27T04:30:00Z',priority:5}},
  {id:2,title:'Другое назначение',end:'26.10.2026',crm:{personal:false}},
  {id:3,title:'Перенесено локально',end:'28.10.2026',crm:{dueAt:'2026-10-27T04:30:00Z',snap:{end:'27.10.2026'}}},
]};
const local=taskInsights(timed,'2026-10-27',new Date('2026-10-27T05:00:00Z'));
assert.deepEqual(local.important.map(t=>t.title),['Важный звонок']);
assert.deepEqual(local.overdue.map(t=>t.title),['Важный звонок']);
assert.deepEqual(local.tomorrow.map(t=>t.title),['Перенесено локально']);
assert.deepEqual([...knownStandaloneTaskIds(timed)],[1,3]);
console.log('Assistant logic OK');
