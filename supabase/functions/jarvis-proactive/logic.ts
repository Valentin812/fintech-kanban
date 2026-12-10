// Чистая логика проактивного Джарвиса: факты о задачах и решение «писать или нет».
// Без Deno/сети — тестируется node --experimental-strip-types.

export type InsightItem = { id: number; title: string; project: string; owner: string; end: string; days: number | null };
export type Insights = {
  overdue: InsightItem[]; today: InsightItem[]; tomorrow: InsightItem[];
  noProject: InsightItem[]; noOwner: InsightItem[]; important: InsightItem[]; total: number;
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

export function taskInsights(state: any, todayStr: string): Insights {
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
  const urgentDue = ins.overdue.length + ins.today.length;
  if (hour === MORNING_HOUR && meta?.digest_date !== dateStr) return "morning";
  if (hour === EVENING_HOUR && ins.total > 0 && meta?.evening_date !== dateStr) return "evening";
  if (urgentDue > 0) {
    const last = meta?.last_sent_at ? new Date(meta.last_sent_at).getTime() : 0;
    if (!last || now.getTime() - last >= COOLDOWN_MS) return "urgent";
  }
  return null;
}

const fmt = (i: InsightItem) => `«${clip(i.title, 60)}»${i.project ? ` · ${clip(i.project, 30)}` : " · без проекта"}${i.end ? ` · до ${i.end}` : ""}${i.owner ? ` · ${clip(i.owner, 30)}` : ""}`;

export function buildMessage(kind: ProactiveKind, ins: Insights): { title: string; text: string } {
  const lines: string[] = [];
  const head = kind === "morning" ? "☀️ Доброе утро! Джарвис на связи."
    : kind === "evening" ? "🌙 Вечерний обзор от Джарвиса."
    : "🔔 Джарвис: это срочно.";
  lines.push(head);
  if (ins.overdue.length) lines.push(`Просрочено (${ins.overdue.length}): ${ins.overdue.slice(0, 3).map(fmt).join("; ")}`);
  if (ins.today.length) lines.push(`Сегодня срок (${ins.today.length}): ${ins.today.slice(0, 3).map(fmt).join("; ")}`);
  if (ins.tomorrow.length) lines.push(`Завтра срок (${ins.tomorrow.length}): ${ins.tomorrow.slice(0, 3).map(fmt).join("; ")}`);
  if (ins.noProject.length) lines.push(`Без проекта: ${ins.noProject.length} — могу предложить проекты.`);
  if (ins.noOwner.length) lines.push(`Без ответственного: ${ins.noOwner.length}.`);
  if (ins.important.length) lines.push(`Важных задач: ${ins.important.length}.`);
  if (!lines.length || lines.length === 1) lines.push(`Открытых задач: ${ins.total}. Всё спокойно.`);
  lines.push(kind === "evening" ? "Что переносим на завтра, а что закрываем?" : "С чего начнём? Напиши «позже», если сейчас некогда, — напомню позже.");
  const text = lines.join("\n");
  return { title: lines[1]?.slice(0, 200) ?? head, text };
}
