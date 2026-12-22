import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const html = await readFile('index.html');
const server = createServer((request, response) => {
  if (request.url !== '/') {
    response.writeHead(404).end('Not found');
    return;
  }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const launchOptions = { headless: true };
if (process.env.CHROMIUM_EXECUTABLE) launchOptions.executablePath = process.env.CHROMIUM_EXECUTABLE;
const browser = await chromium.launch(launchOptions);

try {
  const page = await browser.newPage();
  await page.clock.install();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.route('https://vdlfdnhfiiltdyrucdtn.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/token' && request.method() === 'POST') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: 'mock-access-token',
          refresh_token: 'mock-refresh-token',
          token_type: 'bearer',
          expires_in: 3600,
          user: {
            id: '00000000-0000-4000-8000-000000000001',
            aud: 'authenticated',
            role: 'authenticated',
            email: 'smoke@example.test',
            app_metadata: {},
            user_metadata: {},
          },
        }),
      });
      return;
    }
    if (url.pathname === '/rest/v1/kanban_state' && request.method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      return;
    }
    if ((url.pathname === '/rest/v1/telegram_inbox' || url.pathname === '/rest/v1/kanban_avatars') && request.method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      return;
    }
    if (url.pathname === '/rest/v1/shared_projects' && request.method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      return;
    }
    if (url.pathname === '/rest/v1/notifications' && request.method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      return;
    }
    if (url.pathname === '/rest/v1/kanban_profiles' && request.method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ user_id: '00000000-0000-4000-8000-000000000002', display_name: 'Илья Бекетов', email: 'beketov@example.test', created_at: '2026-01-01T00:00:00Z' }]) });
      return;
    }
    if (url.pathname === '/rest/v1/kanban_state' && request.method() === 'POST') {
      try { globalThis.__lastState = JSON.parse(request.postData()); } catch {}
      await route.fulfill({ status: 201, body: '' });
      return;
    }
    if (url.pathname === '/functions/v1/assistant') {
      const body = JSON.parse(request.postData() || '{}');
      if (body.mode === 'project_suggestions') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({actions:[]}) });
        return;
      }
      globalThis.__asked = body;
      const last = body.messages[body.messages.length - 1].content;
      const reply = last.includes('ошибка')
        ? null
        : last.includes('без проекта')
          ? { reply: 'Нашёл подходящий проект.', actions: [{ type: 'move_task_to_project', id: 9001, project: 'CRM', reason: 'Название и описание относятся к работе с клиентами.' }] }
          : { reply: 'Предлагаю создать задачу и заметку.', actions: [{ type: 'create_task', project: '', title: 'Позвонить Азату', description: '', owner: '', end: '30.10.2026' }, { type: 'add_note', text: 'Купить воды' }] };
      if (!reply) { await route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'Ассистент временно недоступен.' }) }); return; }
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(reply) });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await page.goto(`http://127.0.0.1:${port}/`);
  if (await page.locator('#aiTopButton').isVisible()) throw new Error('Assistant button must be hidden before login');
  await page.locator('#authEmail').fill('smoke@example.test');
  await page.locator('#authPassword').fill('mock-password');
  await page.locator('#authSubmit').click();
  await page.locator('.app').waitFor({ state: 'visible' });
  await page.locator('#aiTopButton').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('#aiTopButton').click();
  await page.locator('#aiPanel.show').waitFor();
  await page.locator('#aiInput').fill('Создай задачу позвонить Азату');
  await page.locator('#aiInput').press('Enter');
  await page.locator('.ai-actions').waitFor();
  if (!(await page.locator('.ai-actions').textContent()).includes('Позвонить Азату')) throw new Error('Action list should describe the task');
  const savedHistory = await page.evaluate(() => localStorage.getItem('fintech-kanban-ai-history') || '');
  if (!savedHistory.includes('позвонить Азату')) throw new Error('Assistant history must be saved for the next visit');
  const sent = globalThis.__asked;
  if (!sent || !Array.isArray(sent.messages)) throw new Error('Request body missing');
  if (JSON.stringify(sent).includes('mock-access-token')) throw new Error('Token must not be in the body');
  // Nothing changes until «Применить».
  if (await page.evaluate(() => standaloneTasks.some((t) => t.title === 'Позвонить Азату'))) throw new Error('Task must not exist before confirmation');
  await page.locator('[data-ai-apply]').click();
  const done = await page.evaluate(() => ({ task: standaloneTasks.find((t) => t.title === 'Позвонить Азату'), note: quickNotes.some((n) => n.text === 'Купить воды') }));
  if (!done.task || done.task.end !== '30.10.2026' || !done.note) throw new Error('Applied actions missing: ' + JSON.stringify(done));
  if (await page.locator('.ai-actions').count()) throw new Error('Action box should close after applying');
  await page.locator('#aiInput').press('ArrowUp');
  if ((await page.locator('#aiInput').inputValue()) !== 'Создай задачу позвонить Азату') throw new Error('ArrowUp should recall previous request');
  await page.locator('#aiInput').fill('');
  // «Не нужно» changes nothing.
  await page.locator('#aiInput').fill('ещё');
  await page.locator('#aiInput').press('Enter');
  await page.locator('[data-ai-skip]').waitFor();
  await page.locator('[data-ai-skip]').click();
  if ((await page.evaluate(() => standaloneTasks.filter((t) => t.title === 'Позвонить Азату').length)) !== 1) throw new Error('Skip must not create anything');
  // Ассистент не создаёт дубль уже существующей задачи.
  await page.locator('#aiInput').fill('ещё раз');
  await page.locator('#aiInput').press('Enter');
  await page.locator('.ai-actions').waitFor();
  if (!(await page.locator('.ai-actions').textContent()).includes('Уже есть')) throw new Error('Duplicate must be flagged: ' + (await page.locator('.ai-actions').textContent()));
  await page.locator('[data-ai-apply]').click();
  if ((await page.evaluate(() => standaloneTasks.filter((t) => t.title === 'Позвонить Азату').length)) !== 1) throw new Error('Assistant must not duplicate an existing task');
  // Поиск проекта предлагает перенос, но не меняет задачу до подтверждения.
  await page.evaluate(() => {
    data.push({ name: 'CRM', tasks: [] });
    projectMeta.CRM = { projectEssence: 'CRM для работы с клиентами' };
    standaloneTasks.push({ id: 9001, title: 'Обновить карточку клиента', description: 'Проверить поля клиента в CRM', start: '01.12.2026', end: '', status: 'Очередь', owner: '' });
    save();renderAll();
  });
  await page.locator('#aiChips button', { hasText: 'Разобрать без проекта' }).click();
  await page.locator('.ai-actions').waitFor();
  const proposal = await page.locator('.ai-actions').textContent();
  if (!proposal.includes('CRM') || !proposal.includes('работе с клиентами')) throw new Error('Move proposal should show project and reason: ' + proposal);
  if (!(await page.evaluate(() => standaloneTasks.some((t) => t.id === 9001)))) throw new Error('Task must stay standalone until confirmation');
  await page.locator('[data-ai-apply]').click();
  const moved = await page.evaluate(() => ({ standalone: standaloneTasks.some((t) => t.id === 9001), projectTask: data.find((p) => p.name === 'CRM')?.tasks.find((t) => t.title === 'Обновить карточку клиента') }));
  if (moved.standalone || !moved.projectTask || moved.projectTask.id === 9001) throw new Error('Confirmed task move failed: ' + JSON.stringify(moved));
  // Server error is shown politely.
  await page.locator('#aiInput').fill('вызови ошибка');
  await page.locator('#aiInput').press('Enter');
  await page.locator('.ai-msg', { hasText: 'временно недоступен' }).waitFor();
  // Стартовая сводка — карточкой со счётчиками и одной задачей, а не текстом-свалкой.
  await page.evaluate(() => { inAppNotifications = [{ id: 'r1', kind: 'status_request', read_at: null, title: 'Проанализировать доработки', sender_name: 'Сергей', project_id: null, task_id: null }]; document.getElementById('aiClear').click(); });
  await page.locator('.ai-briefing').waitFor();
  const brief = await page.locator('.ai-briefing').textContent();
  if (!brief.includes('Просят отчитаться') || !brief.includes('Без проекта') || !brief.includes('Позвонить Азату') || !brief.includes('Открыть задачу')) throw new Error('Briefing card should show metrics, one focus task and actions: ' + brief);
  // «Разобрать со мной» передаёт контекст фокусной задачи, а не только текст.
  await page.locator('.ai-briefing .ai-brief-actions .btn.primary').click();
  await page.locator('.ai-actions').waitFor();
  const talkSent = JSON.stringify(globalThis.__asked?.messages || []);
  if (!talkSent.includes('Контекст') || !talkSent.includes('Позвонить Азату')) throw new Error('Talk button must send focus-task context: ' + talkSent);
  await page.locator('[data-ai-skip]').click();
  // «Какие задачи требуют внимания» — структура, а не список-свалка.
  await page.locator('#aiInput').fill('какие задачи требуют внимания');
  await page.locator('#aiInput').press('Enter');
  await page.locator('.ai-msg', { hasText: 'Начнём с этой' }).waitFor();
  const attnBubble = await page.locator('.ai-msg', { hasText: 'Начнём с этой' }).textContent();
  if (!attnBubble.includes('Позвонить Азату') || !attnBubble.includes('Сейчас:')) throw new Error('Attention reply should be structured with counts and one focus task: ' + attnBubble);
  await page.locator('#aiInput').fill('дальше');
  await page.locator('#aiInput').press('Enter');
  await page.locator('.ai-msg', { hasText: 'Начнём с этой' }).last().waitFor();
  const nextBubble = await page.locator('.ai-msg', { hasText: 'Начнём с этой' }).last().textContent();
  if (!nextBubble.includes('Начнём с этой')) throw new Error('«Дальше» should show the next task, not create one from the word: ' + nextBubble);
  // Быстрые команды: «перенеси на следующую неделю» — сразу действие с датой, без сети и вопросов.
  const in7 = (() => { const d = new Date(); d.setDate(d.getDate() + 7); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`; })();
  await page.locator('#aiInput').fill('перенеси на следующую неделю');
  await page.locator('#aiInput').press('Enter');
  await page.locator('.ai-actions').waitFor();
  const qaText = await page.locator('.ai-actions').textContent();
  if (!qaText.includes(in7)) throw new Error('Quick move should propose date ' + in7 + ': ' + qaText);
  await page.locator('[data-ai-apply]').click();
  const movedEnd = await page.evaluate(() => standaloneTasks.find((t) => t.title === 'Позвонить Азату')?.end);
  if (movedEnd !== in7) throw new Error('Quick move must set end date, got ' + movedEnd);
  // «Закрой» — тоже с одной фразы.
  await page.locator('#aiInput').fill('закрой её');
  await page.locator('#aiInput').press('Enter');
  await page.locator('.ai-actions').waitFor();
  await page.locator('[data-ai-apply]').click();
  const closedStatus = await page.evaluate(() => standaloneTasks.find((t) => t.title === 'Позвонить Азату')?.status);
  if (closedStatus !== 'Готово') throw new Error('Quick close must set status Готово, got ' + closedStatus);
  // Просьба отчитаться по общей задаче: фокус карточки и «понятно» закрывают просьбу.
  await page.evaluate(() => {
    data.push({ name: 'Общий тест', shared: { id: 'proj-1' }, tasks: [{ id: 777, title: 'Общая задача для отчёта', status: 'Очередь', owner: 'smoke@example.test', start: '01.12.2026', end: '01.12.2026' }] });
    inAppNotifications = [{ id: 'r2', kind: 'status_request', read_at: null, title: 'Общая задача для отчёта', sender_name: 'Сергей', project_id: 'proj-1', task_id: 777 }];
    document.getElementById('aiLog').innerHTML = '';
    window.__ai.open(true);
    window.__ai.ask('понятно');
  });
  await page.locator('.ai-briefing').waitFor();
  const reqBrief = await page.locator('.ai-briefing').textContent();
  if (!reqBrief.includes('попросили отчитаться') || !reqBrief.includes('Общая задача для отчёта')) throw new Error('Briefing should focus the report-request task: ' + reqBrief);
  await page.locator('.ai-msg', { hasText: 'отмечаю просьбу' }).waitFor();
  await page.waitForFunction(() => inAppNotifications.some(n => String(n.id) === 'r2' && n.read_at), null, { timeout: 10000 });
  // Всплывающее окно Джарвиса: срочная задача + ответ прямо в окне открывает чат.
  await page.evaluate(() => {
    standaloneTasks.push({ id: 9100, title: 'Срочный звонок', start: '01.12.2026', end: '01.12.2026', status: 'Очередь', owner: 'smoke@example.test' });
    for(let i=0;i<20;i++)standaloneTasks.push({id:9200+i,title:`Строка ${i}`,status:'Очередь'});
    activeProject='CRM';switchView('tasks');save();renderAll();
  });
  await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now()+2000)));
  await page.locator('#aiClose').click();
  // Таймер срабатывает, пока курсор уже над местом сброса колонки или карточки.
  const queue=page.locator('#board .column[data-status="Очередь"]');
  const dragOnBoard=async (source,target)=>{
    const box=await target.boundingBox();
    const y=box.y+Math.min(60,box.height/2);
    await source.hover();
    await page.mouse.down();
    await page.mouse.move(box.x+12,y,{steps:6});
    await page.clock.fastForward(14000);
    const shift=(await target.boundingBox()).y-box.y;
    if(await page.locator('.jarvis-popup').count()||Math.abs(shift)>1)throw new Error(`Jarvis shifted the board by ${shift}px during drag`);
    await page.mouse.move(box.x+10,y);
    await page.mouse.up();
  };
  await dragOnBoard(page.locator('#board .column[data-status="На анализе"] .col-grip'),queue);
  if(await page.locator('#board .column').first().getAttribute('data-status')!=='На анализе')throw new Error('Column drop failed during timer tick');
  const destination=page.locator('#board .column[data-status="В работе"] .cards');
  await dragOnBoard(queue.locator('article.task').first(),destination);
  if(!await destination.locator('article.task').count())throw new Error('Card drop failed during timer tick');
  await page.evaluate(()=>{window.myTasksFilter='focus';openPersonalSection('mytasks')});
  const grip=page.locator('#myTasksView [data-my-grip]').first();
  await grip.hover();
  await page.mouse.down();
  await page.locator('.mytask-row.is-dragging').waitFor();
  const top=(await grip.boundingBox()).y;
  await page.clock.fastForward(14000);
  if(await page.locator('.jarvis-popup').count()||Math.abs((await grip.boundingBox()).y-top)>1)throw new Error('Jarvis shifted the list while dragging');
  await page.mouse.up();
  await page.clock.fastForward(3000);
  await page.clock.resume();
  await page.locator('.jarvis-popup').waitFor({ timeout: 25000 });
  if (await page.locator('.jarvis-popup').evaluate(el => ['fixed','absolute'].includes(getComputedStyle(el).position))) throw new Error('Jarvis must not overlay tasks');
  const popText = await page.locator('.jarvis-popup').textContent();
  if (!popText.includes('Срочный звонок') || !popText.includes('Позже')) throw new Error('Jarvis popup should name the urgent task and offer reply/later: ' + popText);
  await page.evaluate(()=>{
    inAppNotifications=[{id:'later',kind:'status_request',title:'Новый отчёт',sender_name:'Анна',read_at:null}];
    refreshDayReminders();
  });
  await page.locator('#workspaceFocus',{hasText:'Новый отчёт'}).getByRole('button').first().click({trial:true});
  if(await page.locator('.jarvis-popup').isVisible())throw new Error('An existing suggestion must yield to a new report request');
  await page.evaluate(()=>{inAppNotifications=[];refreshDayReminders()});
  await page.setViewportSize({width:360,height:640});
  const popup=page.locator('.jarvis-popup');
  if(!await popup.isHidden())throw new Error('Phone must start with the assistant sheet closed');
  await page.locator('#workspaceToggle').click();
  await popup.waitFor({state:'visible'});
  if(!await popup.evaluate(e=>e.scrollWidth<=e.clientWidth+1))throw new Error('Jarvis overflows phone viewport');
  await popup.getByRole('button',{name:'Позже'}).click({trial:true});
  await page.locator('#workspaceClose').click();
  await page.locator('#myTasksView .mytask-row').last().click({trial:true});
  if(!await popup.isHidden() || !await page.locator('#workspaceShade').isHidden())throw new Error('Assistant sheet must release the list');
  await page.locator('#mobileBar [data-mb="add"]').click({trial:true});
  await page.setViewportSize({width:1280,height:850});
  await page.locator('.jarvis-popup-form input').fill('Что именно горит?');
  await page.locator('.jarvis-popup-form button[type="submit"]').click();
  await page.locator('#aiPanel.show').waitFor();
  await page.locator('.ai-actions').waitFor();
  const popSent = JSON.stringify(globalThis.__asked?.messages || []);
  if (!popSent.includes('Контекст') || !popSent.includes('Срочный звонок')) throw new Error('Popup reply must carry focus-task context: ' + popSent);
  // Phone: panel fits the screen.
  await page.setViewportSize({ width: 390, height: 800 });
  const fits = await page.evaluate(() => { const r = document.getElementById('aiPanel').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; });
  if (!fits) throw new Error('Assistant panel must fit on a phone');
  // Phone: the close button stays inside the screen, is large enough to tap, and the panel closes.
  const close = await page.evaluate(() => { const b = document.getElementById('aiClose').getBoundingClientRect(), p = document.getElementById('aiPanel').getBoundingClientRect(); return { top: b.top, right: b.right, w: b.width, h: b.height, panelTop: p.top }; });
  if (close.top < 0 || close.right > 390 || close.w < 40 || close.h < 36 || close.panelTop < 0) throw new Error('Close button must be reachable on a phone: ' + JSON.stringify(close));
  await page.locator('#aiClose').click();
  if (await page.locator('#aiPanel.show').count()) throw new Error('Panel must close on tap');
  await page.evaluate(() => window.__ai.open(true));
  await page.keyboard.press('Escape');
  if (await page.locator('#aiPanel.show').count()) throw new Error('Escape must close the panel');
  await page.locator('#workspaceToggle').click();
  await page.locator('#workspaceChat').click();
  await page.locator('#aiClear').click();
  await page.locator('#aiPanel.show .ai-briefing button').first().click();
  await page.locator('#drawer.open #closeDrawer').click();
  if(await page.locator('#aiPanel.show,#workspaceAside:visible').count())throw new Error('Opening a task from chat should release the screen');
  await page.evaluate(()=>openStandaloneTask(9100));
  await page.locator('#drawer.open #closeDrawer').click({trial:true});
  if(await page.locator('.jarvis-popup:visible').count())throw new Error('Suggestion covers open task');
  await page.locator('#closeDrawer').click();
  // Одинаковое число просрочек, но приоритет сместился в другой проект с тем же номером задачи.
  await page.setViewportSize({width:1280,height:850});
  await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now()+2000)));
  await page.evaluate(()=>{
    const make=title=>({id:711,title,status:'В работе',owner:cloudSession.user.email,end:'01.01.2025'});
    data=[{name:'Первая',tasks:[make('Проверить договор')]},{name:'Вторая',tasks:[make('Сверить оплату')]}];
    activeProject='Первая';standaloneTasks=[];inAppNotifications=[];
    window.__ai.open(true);
    document.getElementById('aiClear').click();
    data[1].tasks[0].important=true;
  });
  await page.locator('#aiInput').fill('Пишу ответ');
  await page.clock.fastForward(31*60000);
  if(await page.locator('[data-ai-later]').count())throw new Error('No interruption while composing');
  await page.locator('#aiInput').fill('');
  await page.clock.fastForward(61000);
  const prompt=page.locator('#aiLog .ai-msg.bot').last();
  if(!(await prompt.textContent()).includes('Сверить оплату'))throw new Error('Jarvis missed the new priority');
  await page.locator('#aiInput').fill('закрой её');
  await page.locator('#aiInput').press('Enter');
  if(!(await page.locator('.ai-actions').textContent()).includes('Сверить оплату'))throw new Error('The reply lost focus across projects');
  if(await page.evaluate(()=>data.some(p=>p.tasks[0].status!=='В работе')))throw new Error('Focus suggestion changed a task before confirmation');
  await page.locator('[data-ai-apply]').click();
  if(await page.evaluate(()=>data.map(p=>p.tasks[0].status).join())!=='В работе,Готово')throw new Error('Confirmation must use the exact project and task');
  await page.clock.fastForward(31*60000);
  if(!(await prompt.textContent()).includes('Проверить договор'))throw new Error('After completion the next overdue task should take priority');
  await page.locator('[data-ai-later]').click();
  await page.evaluate(()=>{data[0].tasks[0].title='Задача во время паузы'});
  await page.clock.fastForward(60*60000);
  if(!(await prompt.textContent()).includes('12 часов')||await page.locator('[data-ai-later]').count())throw new Error('Pause should suppress follow-ups in this account');
  // Карта и итоги показывают примеры локально, но они не должны уйти модели через историю следующего запроса.
  await page.evaluate(async()=>{
    data[0].tasks.push({id:712,title:'Черновой результат',status:'Готово',owner:cloudSession.user.email,completedAt:new Date().toISOString()});
    await window.__ai.ask('Итоги недели');
    await window.__ai.ask('Мои результаты');
    window.__ai.reset();
    window.__ai.open(true);
  });
  if(await page.locator('#aiLog .ai-msg.bot',{hasText:'Черновой результат'}).count()!==2)throw new Error('Both local replies must stay available to the owner');
  await page.evaluate(()=>window.__ai.ask('Как лучше показать результат?'));
  const followup=JSON.stringify(globalThis.__asked.messages);
  if(!followup.includes('Как лучше показать результат?')||!followup.includes('за 7 дней завершено')||followup.includes('Черновой результат'))throw new Error('Only the summary should go to the model after a local review');
  if (pageErrors.length) throw new Error('Page errors: ' + pageErrors.join('; '));
  console.log('Assistant UI OK');
} finally {
  await browser.close();
  server.close();
}
