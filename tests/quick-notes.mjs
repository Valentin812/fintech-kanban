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
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await page.goto(`http://127.0.0.1:${port}/`);
  await page.locator('#authEmail').fill('smoke@example.test');
  await page.locator('#authPassword').fill('mock-password');
  await page.locator('#authSubmit').click();
  await page.locator('.app').waitFor({ state: 'visible' });

  await page.evaluate(() => switchView('mytasks'));
  const panel = page.locator('#myTasksView .qn-panel');
  await panel.waitFor();
  const input = panel.locator('.qn-input');
  const menu = panel.locator('.qn-actions:popover-open');
  const actions = text => panel.locator('.qn-item', { hasText: text }).locator('.qn-more').click();
  await input.fill('Перезвонить Азату');
  await panel.getByRole('button', { name: 'Добавить заметку' }).click();
  await input.fill('Отправить счёт');
  await input.press('Control+Enter');
  if (await panel.locator('.qn-item').count() !== 2) throw new Error('Two notes expected');
  if (!(await page.evaluate(() => document.activeElement?.classList.contains('qn-input')))) throw new Error('Focus should stay in the input for the next note');
  if (await panel.locator('.qn-head .qn-count').innerText() !== '2') throw new Error('Open count should be next to the heading');
  if (await panel.locator('.qn-actions:visible').count()) throw new Error('Actions must not crowd the note list');
  // Shift+Enter makes a new line instead of saving; Ctrl+Enter saves the multi-line note.
  await input.fill('Первая строка');
  await input.press('Shift+Enter');
  await input.type('Вторая строка');
  if (await panel.locator('.qn-item').count() !== 2) throw new Error('Shift+Enter must not save the note');
  await input.press('Control+Enter');
  const multi = panel.locator('.qn-text', { hasText: 'Вторая строка' });
  await multi.waitFor();
  if (!(await multi.evaluate((el) => el.textContent.includes('\n') && getComputedStyle(el).whiteSpace === 'pre-wrap'))) throw new Error('Line break must be kept and shown');
  await actions('Вторая строка');
  await menu.locator('[data-qn-task]').click();
  if (!(await page.evaluate(() => standaloneTasks.some((t) => t.title === 'Первая строка' && t.description === 'Вторая строка')))) throw new Error('First line is the title, the rest is the description');
  // Edit from the menu or text: Esc cancels, Ctrl+Enter saves, outside click saves.
  await actions('Отправить счёт');
  await menu.locator('[data-qn-edit]').click();
  await page.locator('.qn-edit').fill('Отправить счёт (отменить)');
  await page.keyboard.press('Escape');
  if (!(await panel.locator('.qn-text', { hasText: /^Отправить счёт$/ }).count())) throw new Error('Esc should cancel the edit');
  await panel.locator('.qn-text', { hasText: 'Отправить счёт' }).click();
  await page.locator('.qn-edit').fill('Отправить счёт в банк');
  const selection=await page.evaluate(()=>{
    const ed=document.activeElement;
    ed.setSelectionRange(2,7);
    renderAll();
    return [document.activeElement===ed,ed.value,ed.selectionStart,ed.selectionEnd];
  });
  if(JSON.stringify(selection)!==JSON.stringify([true,'Отправить счёт в банк',2,7]))throw new Error('Refresh lost the draft or selection: '+JSON.stringify(selection));
  await page.mouse.click(5, 700);
  await panel.locator('.qn-text', { hasText: 'Отправить счёт в банк' }).waitFor();
  // Done: struck through and listed last; clearing works with undo.
  await panel.locator('.qn-item', { hasText: 'Перезвонить' }).locator('input[type=checkbox]').check();
  const finished = panel.locator('.qn-finished');
  if (await finished.locator('.qn-done').isVisible() || await panel.locator('.qn-head .qn-count').innerText() !== '1') throw new Error('Completed notes must be separate from open ones');
  await finished.locator('summary').click();
  await panel.locator('.qn-item.qn-done', { hasText: 'Перезвонить' }).waitFor();
  if (!(await panel.locator('.qn-item').last().textContent()).includes('Перезвонить')) throw new Error('Done notes go to the end');
  await page.evaluate(() => renderQuickNotes());
  if (!await finished.locator('.qn-text').isVisible()) throw new Error('Refresh collapsed the group');
  await finished.locator('[data-qn-clear]').click();
  if (await finished.count()) throw new Error('Cleared notes must disappear');
  await page.locator('#undoToast button').click();
  await finished.locator('summary').click();
  if (!await finished.locator('[data-qn-toggle]').isChecked()) throw new Error('Undo restores completed notes');
  // Old done notes disappear after a day.
  await page.evaluate(() => { quickNotes.find((n) => n.done).doneAt = Date.now() - 25 * 3600 * 1000; renderQuickNotes(); });
  if (await panel.locator('.qn-item').count() !== 1) throw new Error('Done notes older than a day should be pruned');
  // Note -> standalone task.
  await actions('Отправить счёт в банк');
  await menu.locator('[data-qn-task]').click();
  if (!(await page.evaluate(() => standaloneTasks.some((t) => t.title === 'Отправить счёт в банк')))) throw new Error('Note should become a task');
  if (await page.locator('#myTasksView .qn-item').count() !== 0) throw new Error('Converted note should leave the list');
  // Delete with undo.
  await page.locator('#myTasksView .qn-input').fill('Удалю');
  await page.locator('#myTasksView .qn-input').press('Control+Enter');
  await actions('Удалю');
  await menu.locator('[data-qn-del]').click();
  await page.locator('#undoToast button').click();
  await page.locator('#myTasksView .qn-text', { hasText: 'Удалю' }).waitFor();
  // Saved to the cloud state and shown on the home page too.
  await page.evaluate(() => cloudWriteNow());
  await page.waitForTimeout(300);
  const st = globalThis.__lastState;
  const saved = (Array.isArray(st) ? st[0] : st)?.state?.quickNotes;
  if (!saved || !saved.some((n) => n.text === 'Удалю')) throw new Error('Notes must be saved in the cloud state: ' + JSON.stringify(saved));
  await page.evaluate(() => switchView('home'));
  await page.locator('#homeView .qn-panel .qn-text', { hasText: 'Удалю' }).waitFor();
  await page.locator('#homeView .qn-input').fill('Черновик в обзоре');
  await page.evaluate(() => renderAll());
  if(await page.locator('#homeView .qn-input').inputValue()!=='Черновик в обзоре')throw new Error('Overview draft lost during refresh');
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.setViewportSize({ width: 390, height: 800 });
  const wide = await page.evaluate(() => document.querySelector('#homeView .qn-panel').scrollWidth > document.querySelector('#homeView .qn-panel').clientWidth + 1);
  if (wide) throw new Error('Notes panel overflows on phone');
  // «Заметки» opens the same list from any view (here: the project board).
  await page.setViewportSize({ width: 1300, height: 800 });
  await page.evaluate(() => { switchView('tasks'); });
  await page.locator('#qnTopButton').click();
  await page.locator('#qnPop .qn-input').fill('Из верхней панели');
  await page.locator('#qnPop .qn-input').press('Control+Enter');
  await page.locator('#qnPop .qn-text', { hasText: 'Из верхней панели' }).waitFor();
  await page.locator('#qnPop .qn-text', { hasText: 'Из верхней панели' }).click();
  if(await page.locator('.qn-edit').count()!==1)throw new Error('Only one note editor can be active');
  await page.locator('#qnPop .qn-edit').fill('Правка из меню');
  await page.evaluate(()=>renderQuickNotes());
  await page.keyboard.press('Control+Enter');
  await page.locator('#qnPop .qn-text', { hasText: 'Правка из меню' }).waitFor();
  await page.locator('#qnPop .qn-text', { hasText: 'Правка из меню' }).click();
  await page.locator('#qnPop .qn-edit').fill('Сохранить перед переходом');
  await page.locator('#qnPop .qn-text',{hasText:'Удалю'}).click();
  await page.locator('#qnPop .qn-text',{hasText:'Сохранить перед переходом'}).waitFor();
  await page.locator('#qnPop .qn-edit').fill('Заметка после перехода');
  await page.keyboard.press('Control+k');
  if(await page.locator('.qn-edit').count())throw new Error('Keyboard navigation left a stale note editor');
  if(await page.locator('#qnPop').isVisible() || !await page.locator('#globalSearch').evaluate(e => document.activeElement === e)) throw new Error('Notes should not cover keyboard search');
  await page.locator('#qnTopButton').click();
  await page.locator('#qnPop .qn-text',{hasText:'Заметка после перехода'}).waitFor();
  if (!(await page.locator('#qnTopButton').textContent()).includes('Заметки')) throw new Error('Top button shows the number of open notes');
  await page.keyboard.press('Escape');
  if (!(await page.locator('#qnPop').isHidden())) throw new Error('Escape closes the popover');
  await page.setViewportSize({ width: 390, height: 800 });
  await page.locator('#qnFab').click();
  const box = await page.locator('#qnPop').boundingBox();
  if (box.x < 0 || box.x + box.width > 391) throw new Error('Popover stays inside the phone screen: ' + JSON.stringify(box));
  const more = page.locator('#qnPop .qn-more').last();
  if ((await more.boundingBox()).height < 44) throw new Error('Phone note actions must have a touch target');
  await more.click();
  await page.locator('#qnPop .qn-actions:popover-open').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#qnPop .qn-actions:popover-open').waitFor({ state: 'hidden' });
  if (await page.locator('#qnPop').isHidden() || await page.locator('.qn-actions:popover-open').count()) throw new Error('Escape must only close the nested actions menu');
  await page.locator('#qnFab').click();
  await page.setViewportSize({width:320,height:568});
  await page.evaluate(() => switchView('mytasks'));
  await page.locator('#workspaceToggle').click();
  const long = 'План обсуждения\n' + 'длинная-строка-'.repeat(30);
  await input.fill(long);
  await input.press('Control+Enter');
  const preview = panel.locator('.qn-text').first();
  const size = await preview.locator('span').evaluate(el => [el.clientHeight, el.scrollHeight, el.clientWidth, el.scrollWidth, parseFloat(getComputedStyle(el).lineHeight)]);
  if (size[0] !== 3 * size[4] || size[0] >= size[1] || size[3] > size[2] + 1) throw new Error('Preview should show three full lines and wrap long words: ' + size);
  await panel.locator('[data-qn-all]').click();
  const full = page.locator('#qnPop .qn-text').first();
  if (await full.textContent() !== long.trim() || !await full.evaluate(el => el.scrollHeight <= el.clientHeight + 1)) throw new Error('Full list must show every line of a long note');
  await page.locator('#qnPop [data-qn-close]').click();
  if (await panel.isHidden() || !await page.locator('#qnPop').isHidden()) throw new Error('Close returns to the side panel');
  await panel.locator('[data-qn-all]').click();
  await page.locator('.qn-shade').click({position:{x:3,y:3}});
  if (await page.locator('#qnPop').isVisible() || await panel.isHidden()) throw new Error('Outside click closes the full list only');
  await actions('План обсуждения');
  const actionBox = await menu.boundingBox();
  if (actionBox.x < 0 || actionBox.y < 0 || actionBox.x + actionBox.width > 320 || actionBox.y + actionBox.height > 568) throw new Error('Note actions must be on screen');
  await menu.locator('[data-qn-edit]').click();
  if (await panel.locator('.qn-edit').inputValue() !== long.trim()) throw new Error('Edit must preserve the whole note');
  await page.keyboard.press('Escape');
  // A note sent from Telegram (project_hint "__note__") lands in the notes, not in tasks.
  await page.evaluate(async () => {
    const orig = cloudRequest;
    const row = { id: 777, title: 'Заметка из бота', description: '', due: '', project_hint: '__note__', created_at: new Date().toISOString(), attachment: null, status: 'ready' };
    globalThis.cloudRequest = async (path, opts) => (String(path).includes('telegram_inbox?select') ? [row] : (opts && opts.method === 'PATCH' ? [{}] : orig(path, opts)));
    await importTelegramInbox();
    globalThis.cloudRequest = orig;
  });
  const botNote = await page.evaluate(() => ({ note: quickNotes.some((n) => n.text === 'Заметка из бота'), task: standaloneTasks.some((t) => t.title === 'Заметка из бота') }));
  if (!botNote.note || botNote.task) throw new Error('Bot note must become a quick note only: ' + JSON.stringify(botNote));
  if (pageErrors.length) throw new Error(`Browser page errors: ${pageErrors.join('; ')}`);
  console.log('Quick notes OK: add, edit (Esc/Enter/outside), done + prune, to task, delete + undo, saved, home + phone, top-bar popover, note from Telegram');
} finally {
  await browser.close();
  server.close();
}
