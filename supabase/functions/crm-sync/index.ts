// Синхронизация задач с CRM «Этажи» через её API (код CRM не меняется).
// Вход в CRM — логин и пароль владельца из секретов функции; токен CRM не покидает сервер.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cleanCreds, decryptSecret, encryptSecret, MIN_KEY_LENGTH } from "./creds.ts";
import { createMeeting, readBusy, readCalendar, readPeople } from "./calendar.ts";
import { productTask, pullProduct, commentPages, buildChecklist, buildComment, buildCreate, buildPatch, normalizeComment, normalizeTask } from "./logic.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const crmBase = (Deno.env.get("CRM_BASE_URL") ?? "https://crmdop.ru").replace(/\/+$/, "");
const crmLogin = Deno.env.get("CRM_LOGIN") ?? "";
const crmPassword = Deno.env.get("CRM_PASSWORD") ?? "";
const credKey = Deno.env.get("CRM_CRED_KEY") ?? "";
const allowedEmail = (Deno.env.get("CRM_ALLOWED_EMAIL") ?? "").trim().toLowerCase();
const allowedOrigin = Deno.env.get("ASSISTANT_ALLOWED_ORIGIN") ?? "https://valentin812.github.io";
const db = createClient(supabaseUrl, serviceRoleKey);

const cors = (extra: Record<string, string> = {}) => ({
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  Vary: "Origin",
  ...extra,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors({ "Content-Type": "application/json" }) });

class CrmError extends Error { constructor(public status: number, message: string, public body: any = null, public auth = false) { super(message); } }

let crmToken: { value: string; expires: number } | null = null;
// Данные для входа: сначала введённые в приложении (в базе, зашифрованы), потом секреты функции.
async function loadCreds(): Promise<{ login: string; password: string; source: "db" | "env"; updatedAt: string } | null> {
  if (credKey.length >= MIN_KEY_LENGTH) {
    try {
      const { data } = await db.from("crm_credentials").select("login,password_enc,updated_at").eq("id", true).maybeSingle();
      if (data?.login && data?.password_enc) return { login: String(data.login), password: await decryptSecret(String(data.password_enc), credKey), source: "db", updatedAt: String(data.updated_at ?? "") };
    } catch (_e) { console.error("CRM credentials could not be loaded"); }
  }
  if (crmLogin && crmPassword) return { login: crmLogin, password: crmPassword, source: "env", updatedAt: "" };
  return null;
}
async function rawLogin(login: string, password: string): Promise<{ value: string; expires: number }> {
  const r = await fetch(`${crmBase}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ login, password }),
    signal: AbortSignal.timeout(15000),
  });
  const b = await r.json().catch(() => null);
  if (!r.ok || !b?.token) {
    console.error("CRM login failed:", r.status);
    if (r.status === 429) throw new CrmError(502, "CRM временно ограничила вход, попробуйте позже.");
    if (r.status === 400 || r.status === 401 || r.status === 403) throw new CrmError(502, "CRM не приняла логин или пароль. Обновите данные для входа.", null, true);
    throw new CrmError(502, "Не удалось войти в CRM.");
  }
  return { value: String(b.token), expires: Date.now() + Math.max(60, Number(b.expiresIn) || 28800) * 1000 };
}
async function login(): Promise<string> {
  const c = await loadCreds();
  if (!c) throw new CrmError(502, "Нет данных для входа в CRM. Укажите логин и пароль.", { needCreds: true });
  crmToken = await rawLogin(c.login, c.password);
  return crmToken.value;
}
async function crm(path: string, init: { method?: string; product?: number; body?: unknown } = {}, retry = true): Promise<any> {
  const token = crmToken && crmToken.expires - 5 * 60_000 > Date.now() ? crmToken.value : await login();
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  if (init.product) headers["X-Product-Id"] = String(init.product);
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  const r = await fetch(`${crmBase}${path}`, { method: init.method ?? "GET", headers, body: init.body === undefined ? undefined : JSON.stringify(init.body), signal: AbortSignal.timeout(20000) });
  if (r.status === 401 && retry) { crmToken = null; return crm(path, init, false); }
  const b = await r.json().catch(() => null);
  if (!r.ok) throw new CrmError(r.status, String(b?.error ?? `CRM: HTTP ${r.status}`).slice(0, 300), b);
  return b;
}

// По умолчанию GET карточки в CRM регистрирует просмотр исполнителем.
async function readTask(id: string, product: number) {
  const task = productTask(await crm(`/api/tasks/${id}?view=0`, { product }), product);
  if (!task || task.id !== id) throw new CrmError(502, "Не удалось проверить карточку CRM.");
  return task;
}

const saves = new Map<string, number[]>();
function saveAllowed(id: string) {
  const now = Date.now();
  const l = (saves.get(id) ?? []).filter((t) => now - t < 3600_000);
  if (l.length >= 10) { saves.set(id, l); return false; }
  l.push(now); saves.set(id, l); return true;
}
const hits = new Map<string, number[]>();
function allowed(id: string) {
  const now = Date.now();
  const l = (hits.get(id) ?? []).filter((t) => now - t < 3600_000);
  if (l.length >= 240) { hits.set(id, l); return false; }
  l.push(now); hits.set(id, l); return true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors() });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth } = token ? await db.auth.getUser(token) : { data: { user: null } };
  const user = auth?.user;
  if (!user) return json({ error: "Нужен вход в аккаунт." }, 401);
  if (!allowedEmail) return json({ error: "Интеграция с CRM не настроена.", disabled: true }, 503);
  // Интеграция личная: работает только для владельца учётки CRM.
  if (String(user.email ?? "").toLowerCase() !== allowedEmail) return json({ error: "Интеграция с CRM недоступна.", disabled: true }, 403);
  if (!allowed(user.id)) return json({ error: "Слишком много запросов к CRM." }, 429);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Некорректный запрос." }, 400); }
  const product = Number(body?.productId) || 0;
  try {
    if (body?.action === "creds-status") {
      const c = await loadCreds();
      return json({ configured: !!c, source: c?.source ?? "", login: c?.login ?? "", updatedAt: c?.updatedAt ?? "", keyReady: credKey.length >= MIN_KEY_LENGTH });
    }
    if (body?.action === "creds-save") {
      if (!saveAllowed(user.id)) return json({ error: "Слишком много попыток входа. Подождите час." }, 429);
      if (credKey.length < MIN_KEY_LENGTH) return json({ error: "На сервере не настроен ключ шифрования (секрет CRM_CRED_KEY).", needKey: true }, 400);
      const c = cleanCreds(body?.login, body?.password);
      if ("error" in c) return json({ error: c.error }, 400);
      let session: { value: string; expires: number };
      try { session = await rawLogin(c.login, c.password); }
      catch (e) { return json({ error: (e as Error).message, authFailed: (e as CrmError).auth === true }, 400); }
      const { error } = await db.from("crm_credentials").upsert({ id: true, login: c.login, password_enc: await encryptSecret(c.password, credKey), updated_at: new Date().toISOString(), updated_by: user.id });
      if (error) { console.error("CRM credentials save failed"); return json({ error: "Не удалось сохранить данные." }, 500); }
      crmToken = session;
      return json({ ok: true, login: c.login });
    }
    if (body?.action === "reminder-seen") {
      const id = String(body.id ?? "");
      if (!/^[1-9]\d{0,19}$/.test(id) || !Number.isSafeInteger(product) || product < 1) return json({ error: "Нет задачи." }, 400);
      const result = await crm(`/api/tasks/${id}/reminder-seen`, { method: "POST", product, body: {} });
      if (!Number.isSafeInteger(result?.seen) || result.seen < 0) return json({ error: "CRM не подтвердила прочтение." }, 502);
      return json({ seen: result.seen });
    }
    if (body?.action === "calendar") {
      const result = await readCalendar(body, crm);
      return json(result, "error" in result ? 400 : 200);
    }
    if (body?.action === "calendar-people") return json(await readPeople(body, path => crm(path, { product })));
    if (body?.action === "calendar-busy") {
      const result = await readBusy(body, (path, payload) => crm(path, { method: "POST", product, body: payload }));
      return json(result, "error" in result ? 400 : 200);
    }
    if (body?.action === "calendar-create") {
      const result = await createMeeting(body, (path, payload) => crm(path, { method: "POST", product, body: payload }));
      return json(result, "error" in result ? 400 : 201);
    }

    if (body?.action === "pull") {
      const me = await crm("/api/me");
      if (!/^[1-9]\d{0,19}$/.test(String(me?.id))) throw new CrmError(502, "Не удалось определить пользователя CRM.");
      const productsRaw = await crm("/api/products");
      if (!Array.isArray(productsRaw)) throw new CrmError(502, "CRM не вернула список направлений.");
      const products = productsRaw.map(p => ({ id: Number(p?.id), name: String(p?.name ?? "").slice(0, 80) }))
        .filter((p, i, all) => Number.isSafeInteger(p.id) && p.id > 0 && all.findIndex(x => x.id === p.id) === i).slice(0, 20);
      const out = [];
      // Не запускать новые страницы бесконечно при медленной CRM. Остаток помечается неполным.
      const until = Date.now() + 55_000;
      let budget = 120;
      for (const p of products) {
        const get = async (path: string) => {
          if (budget-- <= 0 || Date.now() >= until) throw new Error("pull limit");
          return await crm(path, { product: p.id });
        };
        // Старый клиент считает каждую полученную карточку личной.
        try { out.push({ ...p, ...(await pullProduct(p.id, get, body.includeDay === true)) }); }
        catch { out.push({ ...p, tasks: [], complete: false, issues: ["Сбой загрузки направления"] }); }
      }
      return json({ me: { id: String(me.id), name: String(me.name ?? "").slice(0, 100) }, crmUrl: crmBase, products: out, truncated: productsRaw.length !== products.length });
    }
    if (body?.action === "update") {
      const id = String(body?.id ?? "");
      if (!/^\d{1,20}$/.test(id) || !product) return json({ error: "Нет задачи." }, 400);
      const built = buildPatch(body?.base, body?.fields);
      if ("error" in built) return json({ error: built.error }, 400);
      try {
        const t = await crm(`/api/tasks/${id}`, { method: "PATCH", product, body: built.body });
        const task = productTask(t, product);
        if (!task || task.id !== id) throw new CrmError(502, "CRM не подтвердила изменение задачи.");
        return json({ task });
      } catch (e) {
        if (e instanceof CrmError && e.status === 409) {
          return json({ conflict: true, task: await readTask(id, product).catch(() => null) }, 409);
        }
        throw e;
      }
    }
    if (body?.action === "create") {
      if (!product) return json({ error: "Нет проекта." }, 400);
      const built = buildCreate(body);
      if ("error" in built) return json({ error: built.error }, 400);
      const r = await crm("/api/tasks", { method: "POST", product, body: built.body });
      let task = normalizeTask(r?.task);
      let failed = false;
      // Пункты чек-листа добавляются по одному: каждая запись меняет версию задачи.
      if (task && !r?.duplicate) {
        for (let i = 0; i < built.items.length; i++) {
          try {
            const c = await crm(`/api/tasks/${task.id}/checklist`, { method: "POST", product, body: { version: task.version, requestKey: `${body.requestKey}-c${i}`.slice(0, 128), title: built.items[i] } });
            task = normalizeTask(c?.task) ?? task;
          } catch (e) { console.error("CRM checklist on create failed:", (e as Error).message); failed = true; break; }
        }
      }
      return json({ task, duplicate: !!r?.duplicate, checklistFailed: failed });
    }
    if (body?.action === "task") {
      const id = String(body?.id ?? "");
      if (!/^\d{1,20}$/.test(id) || !product) return json({ error: "Нет задачи." }, 400);
      return json({ task: await readTask(id, product) });
    }
    if (body?.action === "checklist") {
      const id = String(body?.id ?? "");
      if (!/^\d{1,20}$/.test(id) || !product) return json({ error: "Нет задачи." }, 400);
      const built = buildChecklist(body);
      if ("error" in built) return json({ error: built.error }, 400);
      try {
        const r = await crm(`/api/tasks/${id}/checklist${built.suffix}`, { method: built.method, product, body: built.body });
        const task = productTask(r?.task ?? r, product);
        if (!task?.checklist || task.id !== id) throw new CrmError(502, "CRM не подтвердила изменение чек-листа.");
        return json({ task, duplicate: !!r?.duplicate });
      } catch (e) {
        if (e instanceof CrmError && e.status === 409) {
          return json({ conflict: true, task: await readTask(id, product).catch(() => null) }, 409);
        }
        throw e;
      }
    }
    if (body?.action === "products") {
      const list = await crm("/api/products");
      return json({ products: (Array.isArray(list) ? list : []).map((p: any) => ({ id: Number(p?.id) || 0, name: String(p?.name ?? "").slice(0, 80) })).filter((p: any) => p.id).slice(0, 20) });
    }
    if (body?.action === "metrics") {
      // Без X-Product-Id CRM читает домашнее направление подключённой учётки.
      const result = await crm("/api/metrics");
      if (!Array.isArray(result?.items)) return json({ error: "CRM не вернула список метрик." }, 502);
      const adoption = result.items.find((item: any) => item?.kind === "akk_er_adoption");
      const tbank = result.items.find((item: any) => item?.kind === "tbank_daily");
      const series = adoption?.analytics?.series;
      function facts(values: unknown, monthly: boolean, source: any) {
        const pattern = monthly ? /^\d{4}-(0[1-9]|1[0-2])$/ : /^\d{4}-\d{2}-\d{2}$/;
        const entries = Object.entries(values && typeof values === "object" ? values : {})
          .filter(([date]) => pattern.test(date) && (monthly || (Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date)))
          .map(([date, count]) => [date, typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : null]);
        return { values: Object.fromEntries(entries), stale: !!source?.lastError };
      }
      return json({ facts: {
        er: facts(Array.isArray(series) && series.find((row: any) => row?.name === "ЭР")?.values, true, adoption),
        akk: facts(adoption?.analytics?.accreditives?.values, true, adoption),
        deposits: facts(tbank?.analytics?.parts?.deposits?.totals, false, tbank),
      } });
    }
    if (body?.action === "comment") {
      const id = String(body?.id ?? "");
      if (!/^\d{1,20}$/.test(id) || !product) return json({ error: "Нет задачи." }, 400);
      const built = buildComment(body);
      if ("error" in built) return json({ error: built.error }, 400);
      const r = await crm(`/api/tasks/${id}/comments`, { method: "POST", product, body: built.body });
      return json({ comment: normalizeComment(r?.comment), version: Number(r?.task?.version) || 0, duplicate: !!r?.duplicate });
    }
    if (body?.action === "comments") {
      const id = String(body?.id ?? "");
      if (!/^\d{1,20}$/.test(id) || !product) return json({ error: "Нет задачи." }, 400);
      return json(await commentPages(id, body.count, path => crm(path, { product }), body.before));
    }
    if (body?.action === "operators") {
      if (!product) return json({ error: "Нет проекта." }, 400);
      const list = await crm("/api/operators", { product });
      return json({ operators: (Array.isArray(list) ? list : []).filter((o: any) => o?.active).map((o: any) => ({ id: String(o.id), name: String(o.name ?? "").slice(0, 100) })).slice(0, 500) });
    }
    return json({ error: "Неизвестное действие." }, 400);
  } catch (e) {
    const status = e instanceof CrmError ? (e.status >= 500 || e.status === 401 ? 502 : e.status) : 502;
    console.error("CRM error:", e instanceof CrmError ? e.status : "", String((e as Error)?.message ?? e).slice(0, 200));
    const flags = e instanceof CrmError ? { ...(e.auth ? { authFailed: true } : {}), ...(e.body?.needCreds ? { needCreds: true } : {}) } : {};
    return json({ error: e instanceof CrmError ? e.message : "CRM недоступна.", ...flags }, status);
  }
});
