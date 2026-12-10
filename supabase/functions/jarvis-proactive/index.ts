import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildMessage, decideSend, localParts, taskInsights, type ProactiveKind } from "./logic.ts";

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
    const [{ data: stateRow }, { data: metaRow }] = await Promise.all([
      db.from("kanban_state").select("state").eq("user_id", userId).maybeSingle(),
      db.from("jarvis_proactive").select("last_sent_at,snooze_until,digest_date,evening_date").eq("user_id", userId).maybeSingle(),
    ]);
    const ins = taskInsights(stateRow?.state ?? {}, dateStr);
    const kind: ProactiveKind | null = decideSend(metaRow ?? null, ins, now, tzOffset);
    if (!kind) { skipped++; continue; }
    const { title, text } = buildMessage(kind, ins);
    const tgOk = await telegramSend(String(acc.provider_user_id), text);
    // Колокольчик в приложении — всегда, даже без Telegram.
    const { error: notifError } = await db.from("notifications").insert({
      recipient_id: userId, sender_id: null, sender_name: "Джарвис",
      kind: "jarvis", title, project: "", due: "",
    });
    if (!tgOk && notifError) { skipped++; continue; }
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
