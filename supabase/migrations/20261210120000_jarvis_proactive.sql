-- Проактивный Джарвис: когда писал, «позже»/«молчи» и расписание cron.
-- Функция jarvis-proactive вызывается pg_cron каждые 15 минут и сама решает,
-- писать ли (утро / вечер / срочное), с тихими часами и кулдауном.
-- Перед применением: создать секрет vault 'jarvis_cron_secret' и задать тот же
-- JARVIS_CRON_SECRET в окружении функции jarvis-proactive.

create table if not exists public.jarvis_proactive (
  user_id uuid primary key references auth.users (id) on delete cascade,
  last_sent_at timestamptz,
  snooze_until timestamptz,
  digest_date text,
  evening_date text,
  updated_at timestamptz not null default now()
);

alter table public.jarvis_proactive enable row level security;

revoke all on table public.jarvis_proactive from public, anon, authenticated;

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Планировщик ставим только если секрет задан владельцем (без секрета — пропуск).
do $mig$
begin
  if exists (select 1 from vault.decrypted_secrets where name = 'jarvis_cron_secret') then
    perform cron.schedule(
      'jarvis-proactive',
      '*/15 * * * *',
      $$select net.http_post(
        url := 'https://vdlfdnhfiiltdyrucdtn.supabase.co/functions/v1/jarvis-proactive',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-jarvis-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'jarvis_cron_secret')
        ),
        body := '{}'::jsonb
      );$$
    );
  end if;
end
$mig$;
