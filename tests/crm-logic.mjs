// node --experimental-strip-types tests/crm-logic.mjs
import assert from 'node:assert/strict';
const { pullProduct, commentPages, cleanAdditional, normalizeComment, buildComment, normalizeTask, buildPatch, buildCreate, buildChecklist, dateOnly, offsetOf, ymdInZone, hmInZone } = await import('../supabase/functions/crm-sync/logic.ts');

// Даты: SQL DATE как полночь сервера в любом поясе, due_at в поясе задачи.
assert.equal(dateOnly('2026-11-10T00:00:00.000Z'), '2026-11-10');
assert.equal(dateOnly('2026-11-09T19:00:00.000Z'), '2026-11-10');
assert.equal(dateOnly('2026-11-10'), '2026-11-10');
assert.equal(dateOnly(null), '');
assert.equal(offsetOf('Asia/Yekaterinburg', '2026-11-10'), '+05:00');
assert.equal(ymdInZone('2026-11-10T20:00:00.000Z', 'Asia/Yekaterinburg'), '2026-11-11');
assert.equal(hmInZone('2026-11-10T13:00:00.000Z', 'Asia/Yekaterinburg'), '18:00');

const t = normalizeTask({ id: '501', product_id: 7, title: 'Смета', description: 'x', status: 'waiting', priority: 9, due_date: '2026-11-10T00:00:00.000Z', due_at: '2026-11-10T13:00:00.000Z', due_timezone: 'Asia/Yekaterinburg', assignee_name: 'Валентин', creator_name: 'Сергей', protocol_id: '35', version: 7, archived_at: null, comment_count: 2, password: 'leak' });
assert.deepEqual([t.id, t.productId, t.status, t.priority, t.due, t.dueTime, t.requester, t.protocolId, t.version, t.archived], ['501', 7, 'waiting', 5, '2026-11-10', '18:00', 'Сергей', '35', 7, false]);
assert.equal('password' in t, false, 'Unknown fields are dropped');
assert.equal(normalizeTask({ id: 1, status: 'weird', due_timezone: 'Nope/Zone' }).status, 'new');
assert.equal(normalizeTask({ id: 1, due_timezone: 'Nope/Zone' }).dueTz, 'Asia/Yekaterinburg');
assert.equal(normalizeTask(null), null);

// PATCH: версия обязательна, точное время сохраняется при смене даты.
assert.ok('error' in buildPatch({}, { status: 'done' }));
assert.ok('error' in buildPatch({ version: 3 }, {}));
assert.ok('error' in buildPatch({ version: 3 }, { status: 'closed' }));
assert.deepEqual(buildPatch({ version: 3 }, { status: 'done', title: ' Новое ' }).body, { version: 3, status: 'done', title: 'Новое' });
assert.deepEqual(buildPatch({ version: 3, dueTime: '18:00', dueTz: 'Asia/Yekaterinburg' }, { due: '2026-11-12' }).body, { version: 3, dueAt: '2026-11-12T18:00:00+05:00', dueTimezone: 'Asia/Yekaterinburg' });
assert.deepEqual(buildPatch({ version: 3 }, { due: '2026-11-12' }).body, { version: 3, dueDate: '2026-11-12' });
assert.deepEqual(buildPatch({ version: 3, dueTime: '18:00' }, { due: '' }).body, { version: 3, dueAt: null, repeat: 'none', dueDate: null, startDate: null });
assert.ok('error' in buildPatch({ version: 3 }, { due: '12.11.2026' }));
assert.ok('error' in buildPatch({version:1},{due:'2026-02-29'}));
assert.equal(buildPatch({version:1,dueTz:'America/New_York',dueTime:'01:30'},{due:'2026-03-08'}).body.dueAt,'2026-03-08T01:30:00-05:00');
assert.equal(buildPatch({version:1,dueTz:'America/New_York',dueTime:'03:30'},{due:'2026-03-08'}).body.dueAt,'2026-03-08T03:30:00-04:00');
assert.ok('error' in buildPatch({version:1,dueTz:'America/New_York',dueTime:'02:30'},{due:'2026-03-08'}));

// Создание: ключ операции, ответственный — числовой ID CRM.
assert.ok('error' in buildCreate({ title: 'a' }));
assert.ok('error' in buildCreate({ requestKey: 'kanban-0000000001', title: ' ' }));
assert.ok('error' in buildCreate({ requestKey: 'kanban-0000000001', title: 'a', assignedTo: '1; drop' }));
assert.deepEqual(buildCreate({ requestKey: 'kanban-0000000001', title: 'Проверить', assignedTo: '102', due: '2026-11-10', description: 'd' }).body, { requestKey: 'kanban-0000000001', title: 'Проверить', status: 'new', priority: 3, description: 'd', assignedTo: '102', dueDate: '2026-11-10' });
assert.ok('error' in buildCreate({requestKey:'kanban-0000000001',title:'Проверить',due:'2026-11-31'}));
assert.deepEqual(normalizeComment({ id: 700, body: ' Привет ', created_at: '2026-10-28T11:00:00Z', created_by: 101, author_name: 'Иван', secret: 'x' }), { id: '700', body: 'Привет', createdAt: '2026-10-28T11:00:00Z', author: 'Иван', by: '101' });
assert.equal(normalizeComment({ id: 1, body: '  ' }), null);
assert.ok('error' in buildComment({ body: 'x' }));
assert.ok('error' in buildComment({ requestKey: 'kanban-0000000001', body: ' ' }));
assert.deepEqual(buildComment({ requestKey: 'kanban-0000000001', body: ' Ок ' }).body, { requestKey: 'kanban-0000000001', body: 'Ок' });

// Дата начала: в PATCH и при создании (только вместе со сроком и не позже него).
assert.deepEqual(buildPatch({ version: 3 }, { start: '2026-11-01' }).body, { version: 3, startDate: '2026-11-01' });
assert.deepEqual(buildPatch({ version: 3 }, { start: '' }).body, { version: 3, startDate: null });
assert.ok('error' in buildPatch({ version: 3 }, { start: '01.11.2026' }));
assert.equal(normalizeTask({ id: 1, start_date: '2026-11-01T00:00:00.000Z' }).start, '2026-11-01');
assert.equal(normalizeTask({ id: 1 }).start, '');
const cr = buildCreate({ requestKey: 'kanban-0000000001', title: 'A', due: '2026-11-10', start: '2026-11-01', status: 'active', checklist: [' один ', '', 'два'] });
assert.deepEqual([cr.body.startDate, cr.body.status, cr.items], ['2026-11-01', 'active', ['один', 'два']]);
assert.equal('startDate' in buildCreate({ requestKey: 'kanban-0000000001', title: 'A', start: '2026-11-01' }).body, false);
assert.equal('startDate' in buildCreate({ requestKey: 'kanban-0000000001', title: 'A', due: '2026-10-01', start: '2026-11-01' }).body, false);
assert.equal(buildCreate({ requestKey: 'kanban-0000000001', title: 'A', status: 'cancelled' }).body.status, 'new');

// Чек-лист: список в карточке и в списке (счётчики), операции над пунктами.
const withList = normalizeTask({ id: 1, checklist: [{ id: 5, title: ' Пункт ', completed: true }, { id: 6, text: 'Второй' }, { id: 7, title: 'Удалён', deleted_at: '2026-10-28' }, { title: 'без id' }] });
assert.deepEqual(withList.checklist, [{ id: '5', title: 'Пункт', completed: true }, { id: '6', title: 'Второй', completed: false }]);
assert.deepEqual([withList.clTotal, withList.clDone], [2, 1]);
const preview = normalizeTask({ id: 1, checklist_total: 3, checklist_done: 1, checklist_preview: [] });
assert.deepEqual([preview.checklist, preview.clTotal, preview.clDone], [null, 3, 1]);
const previewItems = [{id:8,title:'Смета',completed:true},{id:9,title:'Сроки',completed:false}];
const fromList = (items) => normalizeTask({id:1,checklist_total:2,checklist_done:1,checklist_preview:items}).checklist;
assert.deepEqual(fromList(previewItems),previewItems.map(i=>({...i,id:String(i.id)})));
assert.equal(fromList([previewItems[0],{...previewItems[1],id:8}]),null);
assert.equal(fromList(previewItems.map(i=>({...i,completed:true}))),null);
assert.deepEqual(buildChecklist({ op: 'add', version: 4, requestKey: 'kanban-0000000001-c0', title: ' Новый ' }), { method: 'POST', suffix: '', body: { version: 4, requestKey: 'kanban-0000000001-c0', title: 'Новый' } });
assert.deepEqual(buildChecklist({ op: 'set', version: 4, itemId: '602', completed: true }), { method: 'PATCH', suffix: '/602', body: { version: 4, completed: true } });
assert.deepEqual(buildChecklist({ op: 'delete', version: 4, itemId: '602' }), { method: 'PATCH', suffix: '/602', body: { version: 4, deleted: true } });
assert.ok('error' in buildChecklist({ op: 'set', version: 0, itemId: '602' }));
assert.ok('error' in buildChecklist({ op: 'set', version: 4, itemId: '6/../' }));
assert.ok('error' in buildChecklist({ op: 'add', version: 4, requestKey: 'short', title: 'x' }));
assert.ok('error' in buildChecklist({ op: 'nope', version: 4 }));
// Дополнительные ответственные.
const ta = normalizeTask({ id: '9', assigned_to: '102', additional_assignee_ids: ['103', 104, 'x', '103'], additional_assignees: [{ id: 103, name: 'Иванов' }, { id: 104, name: 'Петров' }] });
assert.equal(ta.assigneeId, '102');
assert.deepEqual(ta.additional, ['103', '104']);
assert.deepEqual(ta.additionalNames, ['Иванов', 'Петров']);
assert.deepEqual(normalizeTask({ id: 1 }).additional, []);
assert.deepEqual(cleanAdditional(['103', 103, '104'], '104'), ['103']);
assert.ok(cleanAdditional('103').error);
assert.ok(cleanAdditional(['a']).error);
assert.ok(cleanAdditional(Array.from({ length: 21 }, (_, i) => String(100 + i))).error);
const pa = buildPatch({ version: 7 }, { additionalAssigneeIds: ['103', '104'] });
assert.deepEqual(pa.body, { version: 7, additionalAssigneeIds: ['103', '104'] });
assert.deepEqual(buildPatch({ version: 7 }, { additionalAssigneeIds: [] }).body, { version: 7, additionalAssigneeIds: [] });
assert.ok(buildPatch({ version: 7 }, { additionalAssigneeIds: 'x' }).error);
const ca = buildCreate({ requestKey: 'kanban-abcdefgh1234', title: 'Смета', assignedTo: '102', additionalAssigneeIds: ['102', '103', '104'] });
assert.deepEqual(ca.body.additionalAssigneeIds, ['103', '104']);
assert.equal(buildCreate({ requestKey: 'kanban-abcdefgh1234', title: 'Смета', additionalAssigneeIds: [] }).body.additionalAssigneeIds, undefined);
assert.ok(buildCreate({ requestKey: 'kanban-abcdefgh1234', title: 'Смета', additionalAssigneeIds: ['q'] }).error);

const row = (id, fields={}) => ({ id, title:`Задача ${id}`, status:'active', version:1, product_id:7, ...fields });
const reminder = (id, fields={}) => row(id, {reminded_by:'Сергей', reminder_count:2, reminded_at:'2026-12-14T04:43:00Z', ...fields});
const day = (reminders=[]) => ({reminders, counts:{reminders:reminders.length}});
const product = await pullProduct(7, async path => {
  if (path === '/api/tasks/my-day') return day([reminder(616,{secret:'ignored'})]);
  if (path.includes('requestedByMe=1')) return {total:2,items:[row(596),row(379)]};
  if (path.includes('assignee=mine')) return {total:1,items:[row(379,{version:3})]};
  throw new Error(path);
});
assert.equal(product.complete,true);
assert.equal(product.remindersComplete,true);
assert.deepEqual(product.mineIds,['379']);
assert.deepEqual(product.delegatedIds,['596','379']);
assert.deepEqual(product.tasks.map(t=>t.id).sort(),['379','596','616']);
assert.equal(product.tasks.find(t=>t.id==='379').version,3);
assert.deepEqual(product.reminders,[{id:'616',sender:'Сергей',at:'2026-12-14T04:43:00Z',count:2}]);
const partial = await pullProduct(7, async path => {
  if(path.includes('assignee=mine'))return {total:1,items:[row(379)]};
  throw new Error('offline');
});
assert.equal(partial.complete,false);
assert.equal(partial.remindersComplete,false);
assert.equal(partial.tasks[0].id,'379');
assert.equal(partial.mineComplete,true);
assert.equal(partial.delegatedComplete,false);
assert.ok(!JSON.stringify(partial).includes('offline'));

const byObject=normalizeTask(row(216,{assigned_to:42,created_by:17,additional_assignees:[{id:'101',name:'Яковлев В.'}],due_at:'2026-12-11T05:00:15Z',due_timezone:'Asia/Yekaterinburg'}));
assert.deepEqual([byObject.assigneeId,byObject.additional,byObject.requesterId,byObject.due,byObject.dueTime,byObject.dueAt],
  ['42',['101'],'17','2026-12-11','10:00','2026-12-11T05:00:15.000Z']);
const pages=[];
const paged=await pullProduct(7,async path=>{
  pages.push(path);
  if(path.endsWith('/my-day'))return {...day(),ownBurning:[row(1)],counts:{reminders:0,ownBurning:33}};
  const start=path.includes('assignee=mine')?1:101;
  return {total:51,items:path.includes('&before=')?[row(start+50)]:Array.from({length:50},(_,i)=>row(start+i))};
});
assert.ok(paged.complete&&paged.remindersComplete);
assert.equal(paged.tasks.length,102);
assert.equal(pages.length,5);
assert.ok(pages.includes('/api/tasks?scope=search&status=all&archived=false&assignee=mine&before=50'));
assert.ok(pages.includes('/api/tasks?scope=search&status=all&archived=false&requestedByMe=1&before=150'));
assert.match(paged.dayLimits[0],/Горит.*1 из 33/);

const damaged=await pullProduct(7,async path=>{
  if(path.endsWith('/my-day'))return {reminders:[reminder(616),reminder(616,{reminded_at:'2026-12-14T05:00:00Z',reminder_count:3})],counts:{reminders:31}};
  if(path.includes('requestedByMe'))return {items:'broken'};
  return {total:11,items:[null,row(1),row(2,{product_id:8}),{id:3},row(4,{due_at:'broken'}),row(5,{status:'broken'}),
    row(6,{additional_assignee_ids:['bad']}),row(7,{checklist:[{id:1}]}),row(8,{due_date:'2026-02-31'}),
    row(9,{checklist_total:2,checklist:[]}),row(10,{comment_count:-1})]};
});
assert.equal(damaged.complete,false);
assert.equal(damaged.remindersComplete,false);
assert.deepEqual(damaged.tasks.map(t=>t.id).sort(),['1','616']);
assert.equal(damaged.reminders.length,1);
assert.equal(damaged.reminders[0].count,3);
assert.match(damaged.issues.join(' '),/1 из 31/);
const short=await pullProduct(7,async path=>path.endsWith('/my-day')?day():{items:[row(42)],total:5});
assert.equal(short.complete,false);
assert.match(short.issues.join(' '),/1 из 5/);
let calls=0;
const loop=await pullProduct(7,async path=>{
  calls++;
  if(path.endsWith('/my-day'))return day();
  if(path.includes('requestedByMe'))return {total:1,items:[row(110)]};
  return {total:100,items:Array.from({length:50},(_,i)=>row(i+1))};
});
assert.equal(calls,4);
assert.ok(!loop.mineComplete&&loop.delegatedComplete);
assert.equal(loop.tasks.length,51);
const legacyPaths=[];
const legacy=await pullProduct(7,async path=>{legacyPaths.push(path);return {total:1,items:[row(1)]}},false);
assert.equal(legacy.complete,true);
assert.deepEqual(legacyPaths,['/api/tasks?scope=search&status=all&archived=false&assignee=mine']);
assert.equal('delegatedIds' in legacy,false);
const noCount=await pullProduct(7,async()=>({items:[]}),false);
assert.equal(noCount.complete,false);
const commentPage=async path=>{
  const start=Number(new URL(path,'https://mock.test').searchParams.get('before')||152)-1;
  return {items:Array.from({length:Math.min(start,30)},(_,i)=>({id:start-i,body:`Сообщение ${start-i}`}))};
};
const first=await commentPages('616',151,commentPage);
assert.equal(first.comments.length,150);
assert.equal(first.complete,false);
assert.equal(first.before,'2');
const rest=await commentPages('616',1,commentPage,first.before);
assert.ok(rest.complete&&rest.comments[0].id==='1');
const stalled=await commentPages('616',31,()=>commentPage('/'));
assert.ok(!stalled.complete&&stalled.comments.length===30);
console.log('CRM logic OK: mapping, two cursors, limits, damaged pages, reminders, old client');
