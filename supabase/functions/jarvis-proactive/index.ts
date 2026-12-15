import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { assignedToOwner, coachMode, withOwner } from "../_shared/coach.ts";
import { buildMessage, decideSend, localParts, repeatedPrompt, taskInsights, type ProactiveKind, type StatusRequest } from "./logic.ts";

// Проактивный Джарвис: вызывает cron (pg_cron + pg_net, см. миграцию),
// проверяет задачи каждого привязанного пользователя и пишет только когда
// есть повод: утро, вечер или срочное. Антиспам — в logic.ts (decideSend).
const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const cronSecret = Deno.env.get("JARVIS_CRON_SECRET") ?? "";
const tzOffset = Number(Deno.env.get("JARVIS_TZ_OFFSET_HOURS") ?? "3") || 3;

const db = createClient(supabaseUrl, serviceRoleKey);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function telegramSend(chatId: string, text: string): Promise<boolean> {
  if (!botToken) return false;
  try {
    const r = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    });
    return r.ok;
  } catch { return false; }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!cronSecret) return json({ error: "JARVIS_CRON_SECRET is not set" }, 503);
  if ((req.headers.get("x-jarvis-secret") ?? "") !== cronSecret) return json({ error: "Forbidden" }, 403);

  const now = new Date();
  const { dateStr } = localParts(now, tzOffset);
  const { data: accounts, error: accError } = await db
    .from("messenger_accounts").select("user_id,provider_user_id").eq("provider", "telegram").limit(500);
  if (accError) return json({ error: "Could not load accounts" }, 502);

  let sent = 0, skipped = 0;
  for (const acc of accounts ?? []) {
    const userId = acc.user_id as string;
    const [{ data: stateRow, error: stateError }, { data: metaRow, error: metaError }] = await Promise.all([
      db.from("kanban_state").select("state").eq("user_id", userId).maybeSingle(),
      db.from("jarvis_proactive").select("last_sent_at,snooze_until,digest_date,evening_date").eq("user_id", userId).maybeSingle(),
    ]);
    if (stateError || metaError || !stateRow?.state || coachMode(stateRow.state) === "quiet") { skipped++; continue; }
    // Общие проекты («горит» из общих) и просьбы отчитаться нужно передавать так же,
    // как личные просрочки: без них Джарвис видит картину наполовину.
    const [{ data: memberships }, { data: profile }] = await Promise.all([
      db.from("shared_project_members").select("project_id").eq("user_id", userId),
      db.from("kanban_profiles").select("display_name,email").eq("user_id", userId).maybeSingle(),
    ]);
    const owner = { ...profile, id: userId };
    let scoped = withOwner(stateRow.state, owner);
    const sharedIds = (memberships ?? []).map((m: any) => m.project_id);
    const projectNameById = new Map<string, string>();
    let sharedProjects: any[] = [];
    if (sharedIds.length) {
      const [{ data: projs }, { data: stasks }, me] = await Promise.all([
        db.from("shared_projects").select("id,name").in("id", sharedIds),
        db.from("shared_tasks").select("project_id,data").in("project_id", sharedIds).limit(2000),
        db.auth.admin.getUserById(userId).catch(() => ({ data: { user: null } })),
      ]);
      for (const p of projs ?? []) projectNameById.set(p.id, String(p.name ?? ""));
      scoped = withOwner(stateRow.state, { ...owner, ...me.data.user });
      const byProject = new Map<string, any[]>();
      for (const r of stasks ?? []) {
        const t: any = r.data;
        if (!assignedToOwner(scoped, t)) continue;
        const arr = byProject.get(r.project_id) ?? [];
        arr.push(t);
        byProject.set(r.project_id, arr);
      }
      sharedProjects = [...byProject.entries()].map(([pid, tasks]) => ({ name: projectNameById.get(pid) || "Общий проект", tasks }));
    }
    const { data: reqRows } = await db.from("notifications")
      .select("title,sender_name,task_id,project_id")
      .eq("recipient_id", userId).eq("kind", "status_request").is("read_at", null)
      .order("created_at", { ascending: false }).limit(20);
    const seenReq = new Set<string>();
    const statusRequests: StatusRequest[] = [];
    for (const n of reqRows ?? []) {
      const key = n.project_id && n.task_id ? `${n.project_id}:${n.task_id}` : String(n.title ?? "");
      if (seenReq.has(key)) continue;
      seenReq.add(key);
      statusRequests.push({
        sender: String(n.sender_name ?? "").replace(/\s*\(.*$/, "").trim(),
        title: String(n.title ?? ""),
        taskId: n.task_id != null ? Number(n.task_id) : null,
        project: n.project_id ? projectNameById.get(String(n.project_id)) ?? "" : "",
      });
    }
    const mergedState = { ...scoped, data: [...(Array.isArray(scoped.data) ? scoped.data : []), ...sharedProjects] };
    const ins = taskInsights(mergedState, dateStr, statusRequests, tzOffset, now);
    const kind: ProactiveKind | null = decideSend(metaRow ?? null, ins, now, tzOffset);
    if (!kind) { skipped++; continue; }
    const { title, text } = buildMessage(kind, ins);
    const { data: dlg, error: dialogError } = await db.from("telegram_dialog").select("history,updated_at").eq("user_id", userId).maybeSingle();
    const prev = Array.isArray(dlg?.history) && +now - Date.parse(dlg.updated_at) <= 12 * 3600000 ? dlg.history : [];
    if (kind === "urgent" && repeatedPrompt(text, prev, metaRow?.last_sent_at, dateStr, tzOffset)) { skipped++; continue; }
    const tgOk = await telegramSend(String(acc.provider_user_id), text);
    // Колокольчик в приложении — всегда, даже без Telegram.
    const { error: notifError } = await db.from("notifications").insert({
      recipient_id: userId, sender_id: null, sender_name: "Джарвис",
      kind: "jarvis", title, project: "", due: "",
    });
    if (!tgOk && notifError) { skipped++; continue; }
    // Сообщение — часть диалога: дописываем в историю, чтобы ответы вида «да давай» понимались в контексте.
    if (tgOk && !dialogError) try {
      const entry = { history: [...prev, { role: "assistant", content: text }].slice(-20), updated_at: now.toISOString() };
      // Не затираем ответ, пришедший между чтением диалога и отправкой сводки.
      if (dlg) await db.from("telegram_dialog").update(entry).eq("user_id", userId).eq("updated_at", dlg.updated_at);
      else await db.from("telegram_dialog").insert({ user_id: userId, ...entry });
    } catch (e) { console.error("dialog append failed:", String(e).slice(0, 200)); }
    await db.from("jarvis_proactive").upsert({
      user_id: userId,
      last_sent_at: now.toISOString(),
      digest_date: kind === "morning" ? dateStr : metaRow?.digest_date ?? null,
      evening_date: kind === "evening" ? dateStr : metaRow?.evening_date ?? null,
      updated_at: now.toISOString(),
    }, { onConflict: "user_id" });
    sent++;
  }
  return json({ sent, skipped });
});
