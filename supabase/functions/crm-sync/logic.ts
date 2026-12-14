// Чистая логика синхронизации с CRM «Этажи» без Deno и сети.
// Ответы CRM считаются внешними данными: каждое поле приводится к типу и обрезается.

export const CRM_STATUSES = ["new", "active", "waiting", "done", "cancelled"] as const;
export const DEFAULT_TZ = "Asia/Yekaterinburg";
const str = (v: unknown, n: number) => String(v ?? "").slice(0, n);
const zones = new Map<string, Intl.DateTimeFormat>();

export function validTz(tz: unknown): string {
  const s = String(tz ?? "");
  if (!s) return DEFAULT_TZ;
  try { zoneFormatter(s); return s; } catch { return DEFAULT_TZ; }
}
function zoneFormatter(tz: string) {
  let fmt = zones.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    zones.set(tz, fmt);
  }
  return fmt;
}

// Один расчёт на карточку, включая зоны со сменой смещения в течение суток.
function zonedDateTime(iso: unknown, tz: string) {
  const d = new Date(String(iso ?? ""));
  if (isNaN(d.getTime())) return { date: "", time: "", iso: "" };
  const p = Object.fromEntries(zoneFormatter(tz).formatToParts(d).map(({ type, value }) => [type, value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, iso: d.toISOString() };
}
export function ymdInZone(iso: unknown, tz: string): string {
  return zonedDateTime(iso, tz).date;
}
export function hmInZone(iso: unknown, tz: string): string {
  return zonedDateTime(iso, tz).time;
}
// Проверяем оба возможных смещения около перехода на летнее время.
export function offsetOf(tz: string, ymd: string, time = "12:00"): string {
  const wall = `${ymd}T${time}:00`;
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" });
  for (const delta of [-86400000, 86400000]) {
    const name = fmt.formatToParts(Date.parse(wall+"Z")+delta).find(x => x.type === "timeZoneName")?.value;
    const offset = name?.slice(3) || "+00:00";
    const check = zonedDateTime(wall+offset, tz);
    if (check.date === ymd && check.time === time) return offset;
  }
  return "";
}
function validDay(s: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
}
// SQL DATE приходит как полночь по часовому поясу сервера CRM: сдвиг на 12 часов даёт верную дату при любом смещении до ±12 ч.
export function dateOnly(v: unknown): string {
  const s = String(v ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return validDay(s) ? s : "";
  const d = new Date(s);
  if (isNaN(d.getTime())) return "";
  return new Date(d.getTime() + 12 * 3600_000).toISOString().slice(0, 10);
}

export type CrmTask = {
  id: string; productId: number; title: string; description: string; status: string; priority: number;
  due: string; dueTime: string; dueTz: string; dueAt: string; assignee: string; requester: string; requesterId: string; protocolId: string;
  version: number; createdAt: string; updatedAt: string; archived: boolean; comments: number;
  start: string; clTotal: number; clDone: number; checklist: CrmItem[] | null;
  assigneeId: string; additional: string[]; additionalNames: string[]; additionalPeople: { id: string; name: string }[];
};
export type CrmItem = { id: string; title: string; completed: boolean };

// Пункт чек-листа CRM (в CRM подзадачи — это и есть пункты чек-листа). Удалённые пропускаются.
export function normalizeItem(i: any): CrmItem | null {
  if (!i || typeof i !== "object" || !crmId(i.id)) return null;
  if (i.deleted === true || i.deleted_at) return null;
  const title = str(i.title ?? i.text ?? i.name, 500).trim();
  if (!title) return null;
  return { id: str(i.id, 40), title, completed: !!(i.completed ?? i.done ?? i.completed_at) };
}

export function normalizeTask(t: any): CrmTask | null {
  if (!t || typeof t !== "object" || !crmId(t.id)) return null;
  const tz = validTz(t.due_timezone);
  const instant = t.due_at ? zonedDateTime(t.due_at, tz) : null;
  const status = CRM_STATUSES.includes(t.status) ? String(t.status) : "new";
  return {
    id: str(t.id, 40),
    productId: Number(t.product_id) || 0,
    title: str(t.title, 200),
    description: str(t.description, 10000),
    status,
    priority: Math.min(5, Math.max(1, Number(t.priority) || 3)),
    due: instant?.date ?? dateOnly(t.due_date),
    dueTime: instant?.time ?? "",
    dueTz: tz,
    dueAt: instant?.iso ?? "",
    assignee: str(t.assignee_name, 100),
    requester: str(t.requester_name || t.creator_name, 100),
    requesterId: crmId(t.requester_id ?? t.created_by),
    protocolId: t.protocol_id ? str(t.protocol_id, 40) : "",
    version: Number(t.version) || 0,
    createdAt: str(t.created_at, 40),
    updatedAt: str(t.updated_at, 40),
    archived: !!t.archived_at,
    comments: Number(t.comment_count) || 0,
    start: dateOnly(t.start_date ?? t.startDate),
    assigneeId: crmId(t.assigned_to),
    ...additionalOf(t),
    ...checklistOf(t),
  };
}
function crmId(value: unknown): string {
  const id = typeof value === "string" || Number.isSafeInteger(value) ? String(value).trim() : "";
  return /^[1-9]\d{0,19}$/.test(id) ? id : "";
}
// CRM сортирует объекты по имени, порядок массива ID может отличаться.
function additionalOf(t: any) {
  const ids = Array.isArray(t.additional_assignee_ids) ? t.additional_assignee_ids : [];
  const objs: any[] = Array.isArray(t.additional_assignees) ? t.additional_assignees : [];
  const additionalPeople = objs.slice(0, 20).map(o => ({ id: crmId(o?.id), name: str(o?.name, 100).trim() }));
  const additional = [...new Set<string>([...ids.map(crmId), ...additionalPeople.map(o => o.id)].filter(Boolean))].slice(0, 20);
  return { additional, additionalNames: additionalPeople.map(o => o.name).filter(Boolean), additionalPeople };
}
// Список id дополнительных ответственных из запроса клиента: не больше 20, без повторов и без основного.
export function cleanAdditional(v: unknown, main = ""): string[] | { error: string } {
  if (!Array.isArray(v)) return { error: "Неверный список дополнительных ответственных." };
  const out: string[] = [];
  for (const x of v) {
    const id = String(x ?? "").trim();
    if (!/^\d{1,20}$/.test(id)) return { error: "Неверный дополнительный ответственный." };
    if (id !== main && !out.includes(id)) out.push(id);
  }
  if (out.length > 20) return { error: "Не больше 20 дополнительных ответственных." };
  return out;
}
function checklistOf(t: any): { clTotal: number; clDone: number; checklist: CrmItem[] | null } {
  if (Array.isArray(t.checklist)) {
    const list = t.checklist.map(normalizeItem).filter(Boolean).slice(0, 100) as CrmItem[];
    return { checklist: list, clTotal: list.length, clDone: list.filter((i) => i.completed).length };
  }
  const clTotal = Number(t.checklist_total) || 0, clDone = Number(t.checklist_done) || 0;
  // В текущей CRM список уже содержит все активные пункты. Неполное превью
  // нельзя принимать за удаление: в таком случае клиент запросит карточку.
  const preview = t.checklist_preview;
  if (Array.isArray(preview) && clTotal > 0 && clTotal <= 100 && preview.length === clTotal &&
      preview.every(i => typeof i?.completed === "boolean" && typeof i.title === "string")) {
    const items = preview.map(normalizeItem).filter(Boolean) as CrmItem[];
    if (new Set(items.map(i => i.id)).size === clTotal && items.filter(i => i.completed).length === clDone)
      return { checklist: items, clTotal, clDone };
  }
  return { checklist: null, clTotal, clDone };
}

export type UpdateFields = { title?: string; description?: string; status?: string; due?: string; start?: string; additionalAssigneeIds?: string[] };
export type Base = { version: number; dueTime?: string; dueTz?: string };

// Проверка запроса клиента на изменение и сборка тела PATCH для CRM.
export function buildPatch(base: Base, fields: UpdateFields): { body: Record<string, unknown> } | { error: string } {
  const version = Number(base?.version);
  if (!Number.isSafeInteger(version) || version < 1) return { error: "Нет версии задачи." };
  const body: Record<string, unknown> = { version };
  const f = fields && typeof fields === "object" ? fields : {};
  if (typeof f.title === "string") { const t = f.title.trim().slice(0, 200); if (!t) return { error: "Пустое название." }; body.title = t; }
  if (typeof f.description === "string") body.description = f.description.slice(0, 10000);
  if (typeof f.status === "string") { if (!CRM_STATUSES.includes(f.status as any)) return { error: "Неизвестный статус." }; body.status = f.status; }
  if (typeof f.due === "string") {
    const due = f.due.trim();
    const tz = validTz(base.dueTz);
    const time = /^\d{2}:\d{2}$/.test(String(base.dueTime ?? "")) ? String(base.dueTime) : "";
    if (!due) {
      if (time) { body.dueAt = null; body.repeat = "none"; }
      body.dueDate = null;
      if (typeof f.start !== "string") body.startDate = null;
    } else {
      if (!validDay(due)) return { error: "Неверная дата." };
      if (time) {
        const offset = offsetOf(tz, due, time);
        if (!offset) return { error: "В этом часовом поясе такого времени в выбранный день нет." };
        body.dueAt = `${due}T${time}:00${offset}`; body.dueTimezone = tz;
      }
      else body.dueDate = due;
    }
  }
  if (typeof f.start === "string") {
    const st = f.start.trim();
    if (!st) body.startDate = null;
    else if (!validDay(st)) return { error: "Неверная дата начала." };
    else body.startDate = st;
  }
  if (f.additionalAssigneeIds !== undefined) {
    const a = cleanAdditional(f.additionalAssigneeIds);
    if (!Array.isArray(a)) return a;
    body.additionalAssigneeIds = a;
  }
  if (Object.keys(body).length < 2) return { error: "Нечего менять." };
  return { body };
}

export type CreateInput = { requestKey?: string; title?: string; description?: string; assignedTo?: string; additionalAssigneeIds?: unknown; due?: string; start?: string; status?: string; checklist?: unknown };
export function buildCreate(input: CreateInput): { body: Record<string, unknown>; items: string[] } | { error: string } {
  const key = String(input?.requestKey ?? "");
  if (!/^[A-Za-z0-9_-]{12,128}$/.test(key)) return { error: "Нет ключа операции." };
  const title = String(input?.title ?? "").trim().slice(0, 200);
  if (!title) return { error: "Пустое название." };
  const status = CRM_STATUSES.includes(input?.status as any) && input?.status !== "cancelled" ? String(input?.status) : "new";
  const body: Record<string, unknown> = { requestKey: key, title, status, priority: 3 };
  const desc = String(input?.description ?? "").slice(0, 10000);
  if (desc.trim()) body.description = desc;
  const who = String(input?.assignedTo ?? "").trim();
  if (who) { if (!/^\d{1,20}$/.test(who)) return { error: "Неверный ответственный." }; body.assignedTo = who; }
  if (input?.additionalAssigneeIds !== undefined && !(Array.isArray(input.additionalAssigneeIds) && input.additionalAssigneeIds.length === 0)) {
    const a = cleanAdditional(input.additionalAssigneeIds, who);
    if (!Array.isArray(a)) return a;
    if (a.length) body.additionalAssigneeIds = a;
  }
  const due = String(input?.due ?? "").trim();
  if (due) { if (!validDay(due)) return { error: "Неверная дата." }; body.dueDate = due; }
  // Дата начала в CRM требует срока и не может быть позже него.
  const start = String(input?.start ?? "").trim();
  if (start && due && validDay(start) && start <= due) body.startDate = start;
  const items = (Array.isArray(input?.checklist) ? input.checklist : []).map((x) => String(x ?? "").trim().slice(0, 500)).filter(Boolean).slice(0, 100);
  return { body, items };
}

export type ChecklistInput = { requestKey?: string; version?: number; op?: string; title?: string; itemId?: string; completed?: boolean };
// Операции с чек-листом; version — версия родительской задачи.
export function buildChecklist(input: ChecklistInput): { method: "POST" | "PATCH"; suffix: string; body: Record<string, unknown> } | { error: string } {
  const version = Number(input?.version);
  if (!Number.isSafeInteger(version) || version < 1) return { error: "Нет версии задачи." };
  const itemId = String(input?.itemId ?? "");
  if (input?.op === "add") {
    const key = String(input?.requestKey ?? "");
    if (!/^[A-Za-z0-9_-]{12,128}$/.test(key)) return { error: "Нет ключа операции." };
    const title = String(input?.title ?? "").trim().slice(0, 500);
    if (!title) return { error: "Пустой пункт." };
    return { method: "POST", suffix: "", body: { version, requestKey: key, title } };
  }
  if (!/^\d{1,20}$/.test(itemId)) return { error: "Нет пункта." };
  if (input?.op === "set") return { method: "PATCH", suffix: `/${itemId}`, body: { version, completed: input?.completed === true } };
  if (input?.op === "delete") return { method: "PATCH", suffix: `/${itemId}`, body: { version, deleted: true } };
  return { error: "Неизвестная операция." };
}

export type CrmComment = { id: string; body: string; createdAt: string; author: string; by: string };
export function normalizeComment(c: any): CrmComment | null {
  if (!c || typeof c !== "object" || !crmId(c.id)) return null;
  const body = str(c.body, 4000).trim();
  if (!body) return null;
  return { id: str(c.id, 40), body, createdAt: str(c.created_at, 40), author: str(c.author_name || c.creator_name || c.created_by_name, 100), by: str(c.created_by, 40) };
}

// В карточке CRM комментарии идут от новых к старым, по 30. Не запрашиваем всю историю при каждом ответе.
export async function commentPages(id: string, count: number, get: (path: string) => Promise<any>, cursor?: string) {
  const comments = new Map<string, CrmComment>();
  const expected = Number.isSafeInteger(count) && count > 0 ? count : 0;
  let before = crmId(cursor);
  for (let page = 0; page < 5; page++) {
    const r = await get(`/api/tasks/${id}/comments${before ? "?before=" + before : ""}`).catch(() => null);
    if (!Array.isArray(r?.items)) break;
    for (const raw of r.items) {
      const c = normalizeComment(raw);
      if (!c || comments.has(c.id)) return { comments: [...comments.values()], complete: false };
      comments.set(c.id, c);
      before = c.id;
    }
    if (comments.size >= expected || r.items.length < 30) return { comments: [...comments.values()], complete: comments.size >= expected };
  }
  return { comments: [...comments.values()], complete: false, before: comments.size ? before : undefined };
}

export function buildComment(input: { requestKey?: string; body?: string }): { body: Record<string, unknown> } | { error: string } {
  const key = String(input?.requestKey ?? "");
  if (!/^[A-Za-z0-9_-]{12,128}$/.test(key)) return { error: "Нет ключа операции." };
  const text = String(input?.body ?? "").trim().slice(0, 4000);
  if (!text) return { error: "Пустой комментарий." };
  return { body: { requestKey: key, body: text } };
}


// Не превращать повреждённую строку в пустую карточку поверх локальных данных.
export function productTask(raw: any, product: number): CrmTask | null {
  if (typeof raw?.title !== "string" || !raw.title.trim() || !CRM_STATUSES.includes(raw.status) ||
      !Number.isSafeInteger(Number(raw.version)) || Number(raw.version) < 1 ||
      [raw.checklist_total, raw.checklist_done, raw.comment_count].some(n => n != null && (!Number.isSafeInteger(n) || n < 0)) ||
      raw.checklist_done > raw.checklist_total ||
      (raw.assigned_to != null && !crmId(raw.assigned_to)) ||
      (raw.requester_id != null && !crmId(raw.requester_id)) ||
      (raw.additional_assignee_ids != null && (!Array.isArray(raw.additional_assignee_ids) || raw.additional_assignee_ids.some((id: unknown) => !crmId(id)))) ||
      (raw.additional_assignees != null && (!Array.isArray(raw.additional_assignees) || raw.additional_assignees.some((o: any) => !crmId(o?.id)))) ||
      (raw.product_id != null && Number(raw.product_id) !== product)) return null;
  const task = normalizeTask(raw);
  if (!task || (raw.due_at && !task.dueAt) || (raw.due_date && !task.due) ||
      (raw.checklist != null && (!Array.isArray(raw.checklist) || !task.checklist || raw.checklist.length !== task.checklist.length ||
       (raw.checklist_total != null && raw.checklist_total !== task.clTotal) || (raw.checklist_done != null && raw.checklist_done !== task.clDone) ||
       new Set(task.checklist.map(item => item.id)).size !== task.checklist.length))) return null;
  return { ...task, productId: product };
}

type Reminder = { id: string; sender: string; at: string; count: number };
// Обе выборки имеют собственный курсор. Сбой одной не должен скрыть данные другой.
export async function pullProduct(product: number, get: (path: string) => Promise<any>, includeDay = true) {
  const issues: string[] = [];
  const tasks = new Map<string, CrmTask>();
  const add = (task: CrmTask) => {
    const old = tasks.get(task.id);
    if (!old || task.version > old.version) tasks.set(task.id, task);
  };
  async function list(filter: string, label: string) {
    const ids = new Set<string>(), cursors = new Set<string>();
    let before = "", invalid = false;
    const fail = (why: string) => { issues.push(`${label}: ${why}`); return { ids, complete: false }; };
    for (let page = 0; page < 40; page++) {
      const path = `/api/tasks?scope=search&status=all&archived=false&${filter}${before ? "&before=" + before : ""}`;
      const response = await get(path).catch(() => null);
      if (!Array.isArray(response?.items)) return fail(response ? "неверный ответ" : "нет ответа");
      for (const raw of response.items) {
        const task = productTask(raw, product);
        if (!task) { invalid = true; continue; }
        ids.add(task.id);
        add(task);
      }
      const total = response.total;
      if (!Number.isSafeInteger(total) || total < 0) invalid = true;
      if (response.items.length < 50 || total === ids.size) {
        if (invalid) return fail("повреждённые данные");
        if (total !== undefined && ids.size !== total) return fail(`получено ${ids.size} из ${total}`);
        return { ids, complete: true };
      }
      before = crmId(response.items.at(-1)?.id);
      if (!before || cursors.has(before)) return fail("сбой постраничной загрузки");
      cursors.add(before);
    }
    return fail("достигнут лимит страниц");
  }
  if (!includeDay) {
    const mine = await list("assignee=mine", "Назначенные");
    return { tasks: [...tasks.values()], complete: mine.complete, issues };
  }
  const [mine, delegated, day] = await Promise.all([
    list("assignee=mine", "Назначенные"), list("requestedByMe=1", "Поручения"), get("/api/tasks/my-day").catch(() => null)
  ]);
  const reminders = new Map<string, Reminder>();
  let remindersComplete = Array.isArray(day?.reminders);
  for (const raw of remindersComplete ? day.reminders : []) {
    const task = productTask(raw, product);
    if (!task || task.archived || ["done", "cancelled"].includes(task.status) ||
        !Number.isFinite(Date.parse(raw.reminded_at)) || !Number.isSafeInteger(raw.reminder_count) || raw.reminder_count < 1) {
      remindersComplete = false;
      continue;
    }
    add(task);
    const old = reminders.get(task.id);
    if (!old || Date.parse(old.at) <= Date.parse(raw.reminded_at)) {
      reminders.set(task.id, { id: task.id, sender: str(raw.reminded_by, 100), at: str(raw.reminded_at, 40), count: raw.reminder_count });
    }
  }
  const total = day?.counts?.reminders;
  if (!remindersComplete) issues.push("Напоминания: нет ответа или повреждены данные");
  else if (total !== reminders.size) {
    remindersComplete = false;
    issues.push(Number.isSafeInteger(total) ? `Напоминания: получено ${reminders.size} из ${total}` : "Напоминания: нет счётчика");
  }
  // Остальные группы строятся из полных списков, а не из первых 30 строк «Моего дня».
  const dayLimits: string[] = [];
  for (const [key, title] of Object.entries({ ownBurning: "Горит", incoming: "Новое мне", critical: "Критичные", upcoming: "Ближайшие", control: "На контроле" })) {
    const n = day?.counts?.[key], length = day?.[key]?.length;
    if (Number.isSafeInteger(n) && Array.isArray(day[key]) && n > length) dayLimits.push(`${title}: CRM вернула ${length} из ${n}`);
  }
  return { tasks: [...tasks.values()], complete: mine.complete && delegated.complete, issues, dayLimits,
    mineIds: [...mine.ids], mineComplete: mine.complete, delegatedIds: [...delegated.ids], delegatedComplete: delegated.complete,
    reminders: Array.isArray(day?.reminders) ? [...reminders.values()] : null, remindersComplete };
}
