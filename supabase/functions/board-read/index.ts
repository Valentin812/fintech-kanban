import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const url = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const origin = "https://valentin812.github.io";
const headers = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Cache-Control": "private, no-store",
};
const fail = (status: number) => new Response(null, { status, headers });
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
// 8 КиБ сжатых данных вместе с base64 и метками занимают меньше 12 КиБ.
const PART_BYTES = 8192;
const MAX_PARTS = 1024;

Deno.serve(async (req) => {
  if (req.headers.get("origin") !== origin) return fail(403);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "GET") return fail(405);
  const authorization = req.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return fail(401);
  const params = new URL(req.url).searchParams;
  const index = params.get("part") ?? "";
  if ([...params].length !== 1 || !/^(0|[1-9]\d{0,3})$/.test(index) || Number(index) >= MAX_PARTS) return fail(400);

  try {
    // Проверяем сеанс для каждой части. Запрос к таблице выполняется с правами пользователя и RLS.
    const client = createClient(url, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError?.status === 429) return fail(429);
    if (authError && (!authError.status || authError.status >= 500)) return fail(503);
    const user = auth?.user;
    if (authError || !user?.id) return fail(401);
    if (user.banned_until && Date.parse(user.banned_until) > Date.now()) return fail(403);

    const { data: row, error } = await client.from("kanban_state")
      .select("user_id,updated_at,state").eq("user_id", user.id).maybeSingle();
    if (error) return fail(502);
    if (!row || row.user_id !== user.id || !row.updated_at || !Array.isArray(row.state?.data)) return fail(409);

    // Сжимаем всю строку, включая владельца и версию: граница части может пройти внутри любого поля.
    const stream = new Blob([JSON.stringify(row)]).stream().pipeThrough(new CompressionStream("deflate"));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    if (bytes.length > PART_BYTES * MAX_PARTS) return fail(413);
    const part = Number(index), offset = part * PART_BYTES;
    if (offset >= bytes.length) return fail(416);
    const hash = base64(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
    return Response.json({
      user_id: user.id, updated_at: row.updated_at, part, bytes: bytes.length, hash,
      chunk: base64(bytes.subarray(offset, offset + PART_BYTES)),
    }, { headers });
  } catch {
    return fail(503);
  }
});
