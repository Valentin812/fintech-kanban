import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const html = await readFile('index.html');
const server = createServer((request, response) => {
  if (new URL(request.url, 'http://x').pathname !== '/') { response.writeHead(404).end('Not found'); return; }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const launchOptions = { headless: true };
if (process.env.CHROMIUM_EXECUTABLE) launchOptions.executablePath = process.env.CHROMIUM_EXECUTABLE;
const browser = await chromium.launch(launchOptions);
function assert(c, m) { if (!c) throw new Error(m); }
const ME = '00000000-0000-4000-8000-000000000001';
const session = { access_token: 'm', refresh_token: 'r', user: { id: ME, email: 'o@example.test', user_metadata: {} } };
const proj = (name) => ({ name, tasks: [{ id: name.length * 100 + 1, title: 'T ' + name, status: 'Очередь', owner: '', end: '', description: '', comment: '' }] });
const remoteState = { data: [proj('Альфа'), proj('Бета'), proj('Гамма')], projectMeta: {}, standaloneTasks: [], members: [] };
let lastState = null, holdUpload;
const uploads = [];
const sources = new Map();
try {
  const context = await browser.newContext({ viewport: { width: 1300, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  await page.route('**/*', async (route) => {
    const request = route.request(); const url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    const ok = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.origin !== 'https://vdlfdnhfiiltdyrucdtn.supabase.co') return route.abort();
    if (url.pathname === '/auth/v1/user') return ok(session.user);
    if (url.pathname === '/rest/v1/kanban_state' && request.method() === 'GET') return ok([{ user_id: ME, state: (Array.isArray(lastState) ? lastState[0] : lastState)?.state ?? remoteState }]);
    if (url.pathname === '/rest/v1/kanban_state') { try { lastState = JSON.parse(request.postData()); } catch (e) {} return route.fulfill({ status: 201, body: '' }); }
    if (url.pathname.startsWith('/storage/v1/object/task-files/') && request.method() === 'POST') {
      uploads.push({ path: decodeURIComponent(url.pathname.replace('/storage/v1/object/task-files/', '')), type: request.headers()['content-type'], size: request.postDataBuffer()?.length || 0 });
      if(url.pathname.endsWith('.txt'))sources.set(url.pathname.replace('/object/task-files/','/object/sign/task-files/'),request.postDataBuffer());
      if(holdUpload)await holdUpload;
      return ok({ Key: 'x' });
    }
    if(sources.has(url.pathname)){
      if(request.method()==='POST')return ok({signedURL:url.pathname.slice('/storage/v1'.length)});
      if(request.method()==='GET')return route.fulfill({contentType:'text/plain',body:sources.get(url.pathname)});
    }
    if (url.pathname.startsWith('/storage/v1/object/sign/task-files/')) return ok({ signedURL: '/object/sign/task-files/x?token=t' });
    if (url.pathname.startsWith('/storage/v1/object/sign/')) return ok({ signedURL: '/object/sign/task-files/x?token=t' });
    if (url.pathname === '/functions/v1/admin-users') return ok({ error: 'F' }, 403);
    if (url.pathname.startsWith('/rest/v1/')) return ok([]);
    return ok({}, 501);
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((s) => localStorage.setItem('fintech-kanban-session', JSON.stringify(s)), session);
  await page.goto(`${origin}/`);
  await page.locator('.app').waitFor({ state: 'visible' });
  await page.evaluate(() => { activeProject = 'Альфа'; renderAll(); switchView('tasks'); });
  await page.locator('article.task').first().locator('.tasktitle').click();
  await page.waitForFunction(() => document.querySelector('#drawer').classList.contains('open'));
  assert(await page.locator('#dAttachments [data-att-add]').isVisible(), 'The add-file control is visible even without attachments');
  // Выбор файла кнопкой: PDF с русским именем.
  await page.locator('#dAttachments [data-att-input]').setInputFiles({ name: 'Договор №5.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') });
  await page.locator('#dAttachments .attach-file').waitFor();
  assert(uploads.length === 1 && uploads[0].path.startsWith(ME + '/') && /\.pdf$/.test(uploads[0].path) && /^[\x20-\x7e]+$/.test(uploads[0].path) && uploads[0].type === 'application/pdf', 'PDF uploaded to the user folder with a safe key: ' + JSON.stringify(uploads));
  const att = await page.evaluate(() => currentDrawerTask().attachments);
  assert(att.length === 1 && att[0].name === 'Договор №5.pdf' && att[0].kind === 'file' && att[0].size > 0, 'Attachment stored on the task: ' + JSON.stringify(att));
  assert((await page.locator('#dAttachments .attach-file').textContent()).includes('Договор №5.pdf'), 'File row shows the original name');
  // Перетаскивание файла на карточку.
  await page.evaluate(() => { const dt = new DataTransfer(); dt.items.add(new File(['x'.repeat(10)], 'photo.png', { type: 'image/png' })); const d = document.querySelector('#drawer .field') || document.querySelector('#drawer'); d.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); d.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); });
  await page.waitForFunction(() => currentDrawerTask().attachments.length === 2);
  assert((await page.evaluate(() => currentDrawerTask().attachments[1].kind)) === 'image', 'Dropped image is stored as an image');
  // Неподдерживаемый тип и большой файл не загружаются.
  const before = uploads.length;
  await page.locator('#dAttachments [data-att-input]').setInputFiles({ name: 'run.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('MZ') });
  await page.waitForTimeout(300);
  assert(uploads.length === before && (await page.evaluate(() => currentDrawerTask().attachments.length)) === 2, 'Unsupported types are rejected');
  // Убрать из задачи, сохранить в облаке.
  await page.locator('#dAttachments [data-att-remove="0"]').click();
  assert((await page.evaluate(() => currentDrawerTask().attachments.length)) === 1, 'Attachment removed from the task');
  await page.evaluate(() => cloudWriteNow());
  await page.waitForTimeout(300);
  const st = Array.isArray(lastState) ? lastState[0] : lastState;
  assert(JSON.stringify(st?.state?.data?.[0]?.tasks?.[0]?.attachments || []).includes('photo.png'), 'Attachments are saved with the state');
  // Окно «Новая задача без проекта»: файл не вставляется путём в поле, а прикрепляется к созданной задаче.
  await page.evaluate(() => { closeDrawer(); openPersonalSection('mytasks'); openStandaloneTaskCreate(); });
  await page.locator('#standaloneTitle').fill('Договор с УЦ');
  const upBefore = uploads.length;
  await page.evaluate(() => { const dt = new DataTransfer(); dt.items.add(new File(['doc'], 'Анкета.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })); const ta = document.getElementById('standaloneDescription'); ta.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); ta.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); });
  assert(await page.locator('#standaloneDescription').inputValue() === '', 'File path is not pasted into the description');
  assert((await page.locator('#standaloneTaskModal .mf-chip').textContent()).includes('Анкета.docx'), 'Dropped file is listed in the modal');
  await page.locator('#confirmStandaloneTask').click();
  await page.waitForFunction(() => standaloneTasks.some((t) => t.title === 'Договор с УЦ' && (t.attachments || []).length === 1));
  assert(uploads.length === upBefore + 1 && /\.docx$/.test(uploads[uploads.length - 1].path), 'The file is uploaded for the new task: ' + JSON.stringify(uploads.slice(-1)));
  // Отмена окна ничего не загружает.
  await page.evaluate(() => openStandaloneTaskCreate());
  await page.locator('#standaloneTaskModal input[type=file]').setInputFiles({ name: 'x.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
  await page.locator('#cancelStandaloneTask').click();
  await page.waitForTimeout(300);
  assert(uploads.length === upBefore + 1, 'Cancel does not upload');
  await page.locator('#addInboxTask').click();
  await page.locator('#standaloneTitle').fill('Задача с вложением');
  await page.locator('#standaloneTaskModal input[type=file]').setInputFiles({ name:'Проект.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF') });
  await page.locator('#standaloneProject').selectOption('Бета');
  await page.locator('#standaloneTitle').press('Enter');
  await page.waitForFunction(()=>data.find(p=>p.name==='Бета').tasks.some(t=>t.title==='Задача с вложением'&&t.attachments?.[0].name==='Проект.pdf'));
  assert(uploads.length===upBefore+2 && await page.evaluate(()=>standaloneTasks.length===1&&standaloneTasks[0].attachments.length===1),'File only attached to the newly selected project task');
  // Пока файл загружается, переносим задачу в другой проект через меню строки.
  await page.locator('[data-my-filter=all]').click();
  const task=page.locator('#taskStream .mytask-row',{hasText:'Задача с вложением'});
  await task.locator('.mytask-title').click();
  let release;
  holdUpload=new Promise(resolve=>{release=resolve});
  try{
    const sent=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('/storage/v1/object/task-files/'));
    await page.locator('#dAttachments [data-att-input]').setInputFiles({name:'Финал.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-2.0')});
    await sent;
    await page.locator('#closeDrawer').click();
    await task.locator('.ws-more').click();
    await page.locator('#workspaceMenu [data-choice=move]').click();
    await page.locator('.move-modal [data-project-index]',{hasText:'Гамма'}).click();
    assert(await task.getAttribute('data-my-project')==='Гамма','Task moved before upload finished');
  }finally{release()}
  await page.waitForFunction(()=>data.find(p=>p.name==='Гамма').tasks.some(t=>t.attachments?.length===2));
  assert(await page.evaluate(()=>allTasks().filter(t=>t.title==='Задача с вложением').length===1&&
    data.find(p=>p.name==='Гамма').tasks.at(-1).attachments.map(x=>x.name).join()==='Проект.pdf,Финал.pdf'),'Delayed upload followed the task to the new project');
  // HTML хранится как исходный текст, а при скачивании восстанавливается побайтно.
  const report='Отчёт — проверка №1.html';
  const bytes=Buffer.from('\uFEFF<!doctype html>\r\n<h1>Отчёт</h1>\r\n<script>window.reportRan=true</script>');
  await task.locator('.mytask-title').click();
  await page.locator('[data-att-input]').setInputFiles({name:report,mimeType:'text/html',buffer:bytes});
  const item=page.locator('#dAttachments .attach-item',{hasText:report});
  await item.waitFor();
  const source=uploads.at(-1);
  assert(source.path.startsWith(ME+'/')&&source.path.endsWith('.txt')&&source.type==='text/plain'&&source.size===bytes.length,'HTML is a private text source');
  assert(await item.locator('img,audio,iframe,script').count()===0,'No HTML preview in the drawer');
  await page.evaluate(()=>cloudWriteNow());
  await page.reload();
  await page.locator('.app').waitFor({state:'visible'});
  await page.evaluate(()=>{activeProject='Гамма';renderAll();switchView('tasks')});
  await page.locator('#board .tasktitle',{hasText:'Задача с вложением'}).click();
  for(const button of ['.attach-file','[data-att-download]']){
    const [download]=await Promise.all([page.waitForEvent('download',{timeout:6000}),item.locator(button).click()]);
    assert(download.suggestedFilename()===report,'Download restores the original HTML name');
    assert(bytes.equals(await readFile(await download.path())),'Download preserves BOM, newlines and report bytes');
  }
  assert(context.pages().length===1&&!(await page.evaluate(()=>window.reportRan)),'HTML is downloaded without opening a new tab or running scripts');
  await page.locator('#closeDrawer').click();
  await page.evaluate(()=>{switchView('mytasks');openStandaloneTaskCreate()});
  await page.locator('#standaloneTitle').fill('Отчёт из окна создания');
  await page.evaluate(()=>{
    const dt=new DataTransfer();
    dt.items.add(new File(['<b>Отчёт</b>'],'Сводка.HTM'));
    document.getElementById('standaloneDescription').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));
  });
  assert((await page.locator('#standaloneTaskModal .mf-chip').textContent()).includes('Сводка.HTM'),'Dropped HTM with no MIME is accepted');
  await page.locator('#confirmStandaloneTask').click();
  await page.waitForFunction(()=>standaloneTasks.some(t=>t.title==='Отчёт из окна создания'&&t.attachments?.[0].name==='Сводка.HTM'));
  assert(sources.size===2,'HTML reports use separate storage keys');
  // Личный материал можно создать без задачи и связать позже, не копируя оригинал.
  await page.locator('#workspaceTools').getByRole('button',{name:'Материалы',exact:true}).click();
  const materials=page.locator('#noteMaterials');
  const saveMaterial=()=>materials.getByRole('button',{name:'Сохранить',exact:true}).click();
  await materials.locator('[data-material-new]').click();
  await materials.locator('#materialImportant').check();
  await materials.locator('#materialTopic').check();
  const beforeMaterials=uploads.length;
  await materials.locator('#materialFile').setInputFiles({name:'bad.exe',mimeType:'application/octet-stream',buffer:Buffer.from('x')});
  await saveMaterial();
  await materials.getByRole('alert').filter({hasText:'не поддерживается'}).waitFor();
  assert(uploads.length===beforeMaterials,'Invalid material file was not uploaded');
  await materials.locator('#materialFile').setInputFiles({name:'Общая справка.html',mimeType:'text/html',buffer:bytes});
  await saveMaterial();
  const savedMaterial=materials.getByRole('button',{name:/★ Важно · Общая справка.html/});
  await savedMaterial.waitFor();
  assert(await page.evaluate(()=>personalMaterials().length===1&&!personalMaterials()[0].links.length),'File-only material needs no binding');
  await savedMaterial.click();
  const slides='https://docs.google.com/presentation/d/demo/edit?slide=id.p2&mode=edit#slide=id.p2';
  await context.route('https://docs.google.com/**',r=>r.fulfill({contentType:'text/html',body:'<title>Демо</title>'}));
  await materials.locator('#materialText').fill('Согласованные тарифы\nСправка для нескольких проектов.\n\n'+slides);
  const openSlides=root=>root.getByRole('link',{name:/Открыть презентацию/});
  assert(await openSlides(materials).getAttribute('href')===slides,'Pasting a presentation into the note preserves its slide address');
  await materials.locator('#materialUrl').fill(slides);
  assert(await openSlides(materials).count()===1,'The same URL in both fields has one action');
  await materials.locator('#materialUrl').fill('');
  await materials.locator('summary').click();
  await materials.locator('#materialSearch').fill('Бета');
  await materials.getByLabel('Бета',{exact:true}).check();
  await materials.locator('#materialSearch').fill('Альфа');
  await materials.getByLabel('Альфа → T Альфа',{exact:true}).check();
  await saveMaterial();
  await materials.locator('[data-material-note]').waitFor();
  await page.evaluate(()=>cloudWriteNow());
  await page.reload();await page.locator('.app').waitFor();
  await page.evaluate(()=>{activeProject='Бета';switchView('documents');renderAll()});
  assert(await openSlides(page.locator('#documentsView')).getAttribute('href')===slides,'Text with no URL field works on the project after reload');
  await page.locator('#documentsView [data-material-note]').click();
  assert(await materials.locator('#materialTopic').isChecked(),'An existing material can be kept as a topic without a meeting');
  const [materialDownload]=await Promise.all([page.waitForEvent('download'),materials.getByRole('button',{name:/Скачать · Общая справка/}).click()]);
  assert(materialDownload.suggestedFilename()==='Общая справка.html'&&bytes.equals(await readFile(await materialDownload.path())),'Linked document downloads original bytes after reload');
  await materials.locator('[data-material-close]').click();
  await page.evaluate(()=>{activeProject='Альфа';switchView('tasks');renderAll()});
  await page.locator('#board .tasktitle',{hasText:'T Альфа'}).click();
  assert(await openSlides(page.locator('#dLinks')).getAttribute('href')===slides,'Linked task offers the same slide link');
  await page.locator('#dLinks [data-material-note]').click();
  assert((await materials.locator('#materialText').inputValue()).includes('Справка для нескольких проектов.'),'Task opens the same editable material');
  assert(uploads.length===beforeMaterials+1&&await page.evaluate(()=>personalMaterials().length===1&&personalMaterials()[0].links.length===2&&
    !JSON.stringify(currentDrawerTask()).includes('Общая справка')),'Editing links neither uploads another file nor copies it into task data');
  await materials.locator('[data-material-close]').click();
  await page.locator('#closeDrawer').click();
  await page.evaluate(()=>{const from=active(),to=data.find(p=>p.name==='Гамма');moveWorkspaceTask(from.tasks[0],from,to);save();activeProject=to.name;switchView('tasks');renderAll()});
  await page.locator('#board .tasktitle',{hasText:'T Альфа'}).click();
  assert(await page.locator('#dLinks [data-material-note]').isVisible(),'Material stays linked after a task move and ID change');
  await page.locator('#dLinks [data-material-note]').click();
  await page.setViewportSize({width:360,height:740});
  assert(await materials.evaluate(el=>el.clientWidth>=el.scrollWidth-1),'Material editor fits the phone screen');
  await materials.locator('[data-material-back]').click();
  await materials.locator('[data-material-topics]').check();
  assert(await materials.locator('[data-material-meetings]').isVisible(),'Topic-only materials list offers meeting history');
  await materials.locator('[data-material-topics]').uncheck();
  await materials.locator('[data-material-new]').click();
  await materials.locator('#materialText').fill('Личная запись без вложения');
  await saveMaterial();
  await materials.getByRole('button',{name:'Личная запись без вложения',exact:true}).waitFor();
  assert(await page.evaluate(()=>personalMaterials().some(m=>m.text==='Личная запись без вложения'&&!m.links.length&&!m.files.length)),'Text-only notes do not require a project or a file');
  const [slidePage]=await Promise.all([context.waitForEvent('page'),openSlides(materials).click()]);
  await slidePage.waitForURL(slides);
  await slidePage.close();
  await materials.locator('[data-material-new]').click();
  const urlInput=materials.getByLabel('Ссылка на презентацию или документ');
  await urlInput.fill('file:///example.pdf');await saveMaterial();
  await materials.getByRole('alert').filter({hasText:'Укажи веб-ссылку'}).waitFor();
  const doc='https://example.test/plan.pdf?version=2#page=3';
  await urlInput.fill(doc);await saveMaterial();
  await materials.getByRole('button',{name:doc,exact:true}).click();
  assert(await urlInput.inputValue()===doc,'A URL alone can be saved and reopened for editing');
  await materials.locator('#materialText').fill('Обновлённый план');
  await urlInput.fill('');await saveMaterial();
  assert(!await materials.locator(`a[href="${doc}"]`).count(),'Clearing an explicit URL removes its action');
  assert(uploads.length===beforeMaterials+1,'Web links never upload a file');
  await materials.locator('[data-material-close]').click();
  await page.locator('#closeDrawer').click();
  await page.locator('#mobileBar [data-mb="more"]').click();
  await page.locator('#mobileTools').getByRole('button',{name:'Материалы',exact:true}).click();
  await materials.getByRole('button',{name:'Обновлённый план',exact:true}).waitFor();
  assert(await page.locator('#qnPop').isHidden(),'Materials open directly from the phone menu');
  await materials.locator('[data-material-close]').click();
  await page.locator('#mobileBar [data-mb="more"]').click();
  await page.locator('#mobileTools').getByRole('button',{name:'Сквозные темы',exact:true}).click();
  await materials.getByRole('button',{name:'＋ Новая тема'}).click();
  await materials.locator('#materialText').fill('Стандарты обслуживания');
  await saveMaterial();
  await materials.getByRole('searchbox',{name:'Найти тему'}).fill('стандарты');
  await materials.getByRole('button',{name:'Стандарты обслуживания',exact:true}).waitFor();
  assert(await materials.evaluate(el=>el.clientWidth>=el.scrollWidth-1),'Searchable topic directory fits the phone screen');
  await materials.getByRole('button',{name:'Встречи по теме'}).click();
  await page.getByText('По этой теме встреч не найдено.').waitFor();
  assert(await page.locator('#mobileTools').isHidden(),'The phone menu does not cover the meetings opened from a topic');
  assert(!errors.length, 'Page errors: ' + errors.join('; '));
  console.log('Attachments and personal materials OK: upload, download, links, reload and mobile layout');
} finally {
  await browser.close();
  await new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
}
