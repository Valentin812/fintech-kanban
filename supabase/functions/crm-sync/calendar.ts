// Календарь: чтение, список коллег, их занятость и создание встреч через API CRM.
type Get = (path: string) => Promise<any>;
type Post = (path: string, body: unknown) => Promise<any>;
type Source = "crm" | "google";
const text = (value: unknown, n = 200) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const stamp = (s: string) => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(s) && Number.isFinite(Date.parse(s));
const date = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
function https(value: unknown) {
  try {
    const url = new URL(String(value));
    if (url.protocol === "https:" && !url.username && !url.password && url.href.length <= 2048) return url.href;
  } catch { /* Нет ссылки. */ }
  return "";
}

function event(raw: any, source: Source) {
  const crmMeetingId = text(raw?.crmMeetingId), id = text(raw?.id) || crmMeetingId;
  const allDay = raw?.allDay === true, start = text(raw?.start, 45), end = text(raw?.end, 45);
  if (!id || !(allDay ? date(start) && date(end) : stamp(start) && stamp(end)) || Date.parse(end) < Date.parse(start)) return null;
  return { id, crmMeetingId, source, start, end, allDay, title: text(raw.title) || "Без названия",
    location: text(raw.location), video: https(raw.video), link: https(raw.link) };
}
type Event = NonNullable<ReturnType<typeof event>>;

export async function readCalendar(input: {from: string; to: string; accountId: string}, get: Get) {
  const { from, to, accountId } = input;
  if (typeof from !== "string" || typeof to !== "string" || !stamp(from) || !stamp(to) ||
      Date.parse(to) <= Date.parse(from) || Date.parse(to) - Date.parse(from) > 8 * 86400000 ||
      typeof accountId !== "string" || !/^[1-9]\d{0,19}$/.test(accountId)) return { error: "Некорректный диапазон календаря." };
  if (String((await get("/api/me"))?.id) !== accountId) return { error: "Аккаунт CRM изменился. Обновите CRM." };
  const query = new URLSearchParams({ from, to });
  const excluded = new Set<string>();
  async function load(source: Source) {
    const events: Event[] = [];
    try {
      if (source === "google") {
        const status = await get("/api/me/google-calendar");
        if (status?.connected === false) return { status: "off", events };
        if (status?.connected !== true) throw new Error();
      }
      const path = source === "crm" ? "/api/calendar/meetings" : "/api/me/google-calendar/events";
      const { items } = await get(`${path}?${query}`);
      if (!Array.isArray(items)) throw new Error();
      let partial = items.length > 1000;
      for (const raw of items.slice(0, 1000)) {
        if (raw?.pultTaskId || /^pult\d+$/.test(raw?.id)) continue;
        const cancelled = [raw?.status, raw?.syncStatus].some(s => s === "cancelled" || s === "canceled");
        const declined = Array.isArray(raw?.attendees) && raw.attendees.some((a: any) => a?.self && (a.responseStatus ?? a.status) === "declined");
        if (cancelled || declined) {
          // Отмена в CRM не должна вернуться из ещё не обновившейся копии Google.
          if (source === "crm" || declined) for (const id of [text(raw.id), text(raw.crmMeetingId)]) if (id) excluded.add(id);
          continue;
        }
        const item = event(raw, source);
        if (item) events.push(item);
        else partial = true;
      }
      return { status: partial ? "partial" : "ok", events };
    } catch { return { status: "error", events }; }
  }
  const [crm, google] = await Promise.all([load("crm"), load("google")]);
  // CRM — источник времени и названия. Google может дополнить запись ссылкой на звонок.
  const events: Event[] = [], byId = new Map<string, Event>();
  for (const item of [...crm.events, ...google.events]) {
    if (excluded.has(item.id) || excluded.has(item.crmMeetingId)) continue;
    if (!item.allDay && (Date.parse(item.start) >= Date.parse(to) || Date.parse(item.end) < Date.parse(from))) continue;
    const old = byId.get(item.crmMeetingId) || byId.get(item.id);
    if (old) {
      old.video ||= item.video;
      old.link ||= item.link;
      old.location ||= item.location;
    } else events.push(item);
    byId.set(item.id, old || item);
    if (item.crmMeetingId) byId.set(item.crmMeetingId, old || item);
  }
  return { accountId, events, crm: crm.status, google: google.status };
}

const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/;
const mail = (v: unknown) => String(v ?? "").trim().toLowerCase();

// Поиск коллег по имени или почте: только имя и почта, для списка участников.
export async function readPeople(input: { q: unknown }, get: Get) {
  const q = text(input?.q, 100);
  if (q.length < 2) return { items: [] };
  const raw = await get(`/api/me/google-calendar/people?${new URLSearchParams({ q })}`);
  const items = (Array.isArray(raw?.items) ? raw.items : []).slice(0, 12)
    .map((p: any) => ({ id: text(p?.id, 20), name: text(p?.name, 100), email: mail(p?.email) }))
    .filter((p: { email: string }) => EMAIL.test(p.email));
  return { items };
}

// Занятость выбранных коллег: что Google открыл им для просмотра (часто только занятое время).
export async function readBusy(input: { emails: unknown; from: unknown; to: unknown }, post: Post) {
  const from = String(input?.from ?? ""), to = String(input?.to ?? "");
  const emails = [...new Set((Array.isArray(input?.emails) ? input.emails : []).map(mail).filter((v: string) => EMAIL.test(v)))].slice(0, 20);
  if (!stamp(from) || !stamp(to) || Date.parse(to) <= Date.parse(from) || Date.parse(to) - Date.parse(from) > 32 * 86400000 || !emails.length)
    return { error: "Некорректный период или список коллег." };
  const raw = await post("/api/calendar/busy", { emails, start: from, end: to });
  const calendars = (Array.isArray(raw?.calendars) ? raw.calendars : []).slice(0, 20).map((c: any) => ({
    email: mail(c?.email), known: c?.known !== false, reason: text(c?.reason, 200),
    busy: (Array.isArray(c?.busy) ? c.busy : []).filter((b: any) => stamp(String(b?.start)) && stamp(String(b?.end))).slice(0, 300)
      .map((b: any) => ({ start: String(b.start), end: String(b.end) })),
  }));
  return { calendars, email: mail(raw?.email) };
}

// Новая встреча CRM: приглашения уходят через Google Календарь владельца, если он подключён.
export async function createMeeting(input: any, post: Post) {
  const title = text(input?.title);
  const start = String(input?.start ?? ""), end = String(input?.end ?? "");
  const attendees = [...new Set((Array.isArray(input?.attendees) ? input.attendees : []).map(mail).filter(Boolean))] as string[];
  if (!title) return { error: "Укажите название встречи." };
  if (!stamp(start) || !stamp(end) || Date.parse(end) <= Date.parse(start) || Date.parse(end) - Date.parse(start) > 14 * 86400000)
    return { error: "Укажите время начала и окончания встречи." };
  if (attendees.length > 50 || attendees.some(v => !EMAIL.test(v))) return { error: "Проверьте почты участников." };
  if (typeof input?.requestKey !== "string" || !/^[A-Za-z0-9_-]{12,128}$/.test(input.requestKey)) return { error: "Нет ключа встречи." };
  const zone = /^[A-Za-z_]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?$/.test(String(input?.timeZone ?? "")) ? String(input.timeZone) : "Asia/Yekaterinburg";
  const body = { title, start, end, timeZone: zone, attendees, video: input?.video === true,
    location: text(input?.location), description: String(input?.description ?? "").slice(0, 4000), requestKey: input.requestKey };
  const made = await post("/api/calendar/meetings", body);
  const ev = made?.event ?? {};
  return { syncStatus: text(made?.syncStatus, 30), syncError: text(made?.syncError, 200),
    event: { id: text(ev.id), title: text(ev.title) || title, start: stamp(String(ev.start)) ? String(ev.start) : start, end: stamp(String(ev.end)) ? String(ev.end) : end,
      video: https(ev.video), link: https(ev.link) } };
}
