import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Вход до получения сессии (verify_jwt=false). Пароль проверяет Supabase Auth.
const url = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, options);
const origin = "https://valentin812.github.io";
const headers = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const denied = () => Response.json({ error: "Неверный логин или пароль." }, { status: 401, headers });
const unavailable = () => Response.json({ error: "Вход по логину недоступен. Используй email." }, { status: 503, headers });
const limited = () => Response.json({ error: "Слишком много попыток. Попробуй позже." }, { status: 429, headers });

// Дополнительное ограничение на экземпляр функции, помимо лимитов Supabase Auth.
let attempts: number[] = [];
Deno.serve(async (req) => {
  if (req.headers.get("origin") !== origin) return new Response(null, { status: 403, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return new Response(null, { status: 405, headers });
  if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json" ||
      Number(req.headers.get("content-length")) > 8192) return denied();
  const body = await req.json().catch(() => null);
  if (typeof body?.login !== "string" || body.login.trim().toLowerCase() !== "valentin" ||
      typeof body.password !== "string" || !body.password || body.password.length > 4096) return denied();

  const now = Date.now();
  attempts = attempts.filter(t => now - t < 60_000);
  if (attempts.length >= 10) return limited();
  attempts.push(now);
  try {
    // Только единственный владелец. Не принимаем от клиента ни ID, ни почту для подстановки.
    const owner = await admin.from("kanban_admins").select("user_id").eq("is_owner", true).single();
    const id = owner.data?.user_id;
    if (owner.error || !id) return unavailable();
    const account = await admin.auth.admin.getUserById(id);
    const user = account.data?.user;
    if (account.error || !user?.email || user.id !== id) return unavailable();

    // У каждого запроса свой обычный клиент: сессия не попадёт в административный.
    const client = createClient(url, anonKey, options);
    const { data, error } = await client.auth.signInWithPassword({ email: user.email, password: body.password });
    if (error?.status === 429) return limited();
    if (error) return error.status && error.status < 500 ? denied() : unavailable();
    const session = data?.session;
    if (!session?.access_token || !session.refresh_token || session.user?.id !== id) return denied();
    attempts = [];
    return Response.json(session, { headers });
  } catch {
    return unavailable();
  }
});
