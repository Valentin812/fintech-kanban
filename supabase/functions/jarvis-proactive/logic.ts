// Чистая логика проактивного Джарвиса: факты о задачах и решение «писать или нет».
// Без Deno/сети — тестируется node --experimental-strip-types.

export type InsightItem = { id: number; title: string; project: string; owner: string; end: string; days: number | null };
export type StatusRequest = { sender: string; title: string; taskId: number | null; project: string };
export type Insights = {
  overdue: InsightItem[]; today: InsightItem[]; tomorrow: InsightItem[];
  noProject: InsightItem[]; noOwner: InsightItem[]; important: InsightItem[]; total: number;
  all: InsightItem[]; statusRequests: StatusRequest[];
};
export type ProactiveMeta = {
  last_sent_at: string | null; snooze_until: string | null;
  digest_date: string | null; evening_date: string | null;
};
export type ProactiveKind = "morning" | "urgent" | "evening";

const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

function dayNum(v: unknown): number | null {
  const s = String(v ?? "").trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5;
  m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})/);
  if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1]) / 864e5;
  return null;
}

// Локальное время по фиксированному смещению (по умолчанию МСК, +3).
export function localParts(now: Date, offsetHours = 3): { hour: number; dateStr: string } {
  const d = new Date(now.getTime() + offsetHours * 3600_000);
  return {
    hour: d.getUTCHours(),
    dateStr: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`,
  };
}

export function taskInsights(state: any, todayStr: string, statusRequests: StatusRequest[] = []): Insights {
  const open = (t: any) => t && !t.archived && !t.completedAt && !t.done && t.status !== "Готово" && !t.crm?.cancelled && !t.parent;
  const t0 = dayNum(todayStr);
  const all: InsightItem[] = [];
  const importantIds = new Set<number>();
  const add = (t: any, project: string) => {
    if (!open(t)) return;
    const day = dayNum(t.end);
    all.push({
      id: Number(t.id), title: clip(t.title, 120), project: clip(project, 40),
      owner: clip(t.owner, 30), end: clip(t.end, 12),
      days: day !== null && t0 !== null ? day - t0 : null,
    });
    if ((t as any).important) importantIds.add(Number(t.id));
  };
  for (const p of Array.isArray(state?.data) ? state.data : []) for (const t of Array.isArray(p?.tasks) ? p.tasks : []) add(t, String(p?.name ?? ""));
  for (const t of Array.isArray(state?.standaloneTasks) ? state.standaloneTasks : []) add(t, "");
  const byDay = (a: InsightItem, b: InsightItem) => (a.days ?? 9999) - (b.days ?? 9999);
  return {
    overdue: all.filter((i) => i.days !== null && i.days < 0).sort(byDay),
    today: all.filter((i) => i.days === 0),
    tomorrow: all.filter((i) => i.days === 1),
    noProject: all.filter((i) => !i.project),
    noOwner: all.filter((i) => !i.owner),
    important: all.filter((i) => importantIds.has(i.id)),
    total: all.length,
    all,
    statusRequests,
  };
}

export const QUIET_START = 23; // 23:00–08:00 по умолчанию
export const QUIET_END = 8;
export const COOLDOWN_MS = 4 * 3600_000;
export const MORNING_HOUR = 9;
export const EVENING_HOUR = 21;

export function isQuiet(hour: number): boolean {
  return hour >= QUIET_START || hour < QUIET_END;
}

// Решение: писать ли сейчас. Защита от спама: тихие часы, «позже»/«молчи»
// (snooze_until), кулдаун 4 часа для срочных, дайджесты — раз в день.
export function decideSend(meta: ProactiveMeta | null, ins: Insights, now: Date, offsetHours = 3): ProactiveKind | null {
  const { hour, dateStr } = localParts(now, offsetHours);
  if (isQuiet(hour)) return null;
  if (meta?.snooze_until && new Date(meta.snooze_until).getTime() > now.getTime()) return null;
  const urgentDue = ins.overdue.length + ins.today.length + (ins.statusRequests?.length ?? 0);
  if (hour === MORNING_HOUR && meta?.digest_date !== dateStr) return "morning";
  if (hour === EVENING_HOUR && (ins.total > 0 || (ins.statusRequests?.length ?? 0) > 0) && meta?.evening_date !== dateStr) return "evening";
  if (urgentDue > 0) {
    const last = meta?.last_sent_at ? new Date(meta.last_sent_at).getTime() : 0;
    if (!last || now.getTime() - last >= COOLDOWN_MS) return "urgent";
  }
  return null;
}

// Одна задача для разговора: сначала важные просроченные, потом самые старые
// просроченные, потом сегодняшние. Никаких списков — диалог по одной задаче.
export function pickFocus(ins: Insights): InsightItem | null {
  // Сначала просьба отчитаться: человека ждут, это быстрее всего устаревает.
  for (const req of ins.statusRequests ?? []) {
    if (req.taskId === null) continue;
    const hit = ins.all.find((i) => i.id === req.taskId && (!req.project || i.project === req.project));
    if (hit) return hit;
  }
  const imp = new Set(ins.important.map((i) => i.id));
  const pools = [
    ins.overdue.filter((i) => imp.has(i.id)),
    ins.overdue,
    ins.today.filter((i) => imp.has(i.id)),
    ins.today,
    ins.important,
    ins.tomorrow,
    ins.noProject,
  ];
  for (const pool of pools) if (pool.length) return pool[0];
  return null;
}

export const APP_URL = "https://valentin812.github.io/fintech-kanban/";

export function taskLink(item: { id: number; project?: string }): string {
  return `${APP_URL}#task=${item.id}${item.project ? `&project=${encodeURIComponent(item.project)}` : ""}`;
}

export function buildMessage(kind: ProactiveKind, ins: Insights): { title: string; text: string } {
  const head = kind === "morning" ? "☀️ Доброе утро! Посмотрел твои дела — давай разгребать спокойно, по одной задаче."
    : kind === "evening" ? "🌙 Вечер. Давай подведём день спокойно, по одной задаче."
    : "🔔 Джарвис на связи. Есть срочное — давай разберём по одной, без суеты.";
  const counts: string[] = [];
  if ((ins.statusRequests?.length ?? 0) > 0) counts.push(`просят отчитаться ${ins.statusRequests.length}`);
  if (ins.overdue.length) counts.push(`просрочено ${ins.overdue.length}`);
  if (ins.today.length) counts.push(`срок сегодня ${ins.today.length}`);
  if (ins.tomorrow.length) counts.push(`на завтра ${ins.tomorrow.length}`);
  if (ins.noProject.length) counts.push(`без проекта ${ins.noProject.length}`);
  if (ins.noOwner.length) counts.push(`без ответственного ${ins.noOwner.length}`);
  const focus = pickFocus(ins);
  const lines: string[] = [head];
  if (counts.length) lines.push(`Сейчас: ${counts.join(", ")}.`);
  // Просьба отчитаться важнее обычной фокусной задачи.
  if ((ins.statusRequests?.length ?? 0) > 0) {
    const req = ins.statusRequests[0];
    const reqTask = req.taskId !== null ? focus : undefined;
    const reqTitle = clip(reqTask?.title || req.title, 80);
    lines.push(`Тебя попросили отчитаться:\n«${reqTitle}»\n${clip(req.sender, 40) || "коллега"} ждёт статуса. Ответь комментарием, обнови статус задачи или нажми «Понятно» в «Моих задачах».${reqTask ? `\nСсылка: ${taskLink(reqTask)}` : ""}`);
    lines.push("Что делаем: отвечаем сейчас, обновляем статус или откладываем? Напиши «позже», если некогда.");
    return { title: `Джарвис: отчитаться по задаче «${clip(reqTitle, 60)}»`, text: lines.join("\n\n") };
  }
  if (!focus) {
    lines.push(`Открытых задач: ${ins.total}. Всё спокойно, срочного нет.`);
    return { title: "Джарвис: всё спокойно", text: lines.join("\n\n") };
  }
  const deadline = focus.end ? (focus.days !== null && focus.days < 0 ? `Срок был до: ${focus.end}` : `Срок: ${focus.end}`) : "Срок: нет";
  lines.push(`Начнём с этой:\n«${clip(focus.title, 80)}»\nПроект: ${focus.project ? clip(focus.project, 40) : "нет"}\n${deadline}\nОтветственный: ${focus.owner ? clip(focus.owner, 40) : "нет"}\nСсылка: ${taskLink(focus)}`);
  lines.push(kind === "evening"
    ? "Что с ней: закрываем сегодня, переносим на завтра или оставляем как есть? Напиши «позже», если сейчас некогда."
    : "Что делаем — берёмся сейчас, переносим срок или закрываем как неактуальную?");
  return { title: `Джарвис: «${clip(focus.title, 60)}» — с неё начнём?`, text: lines.join("\n\n") };
}
