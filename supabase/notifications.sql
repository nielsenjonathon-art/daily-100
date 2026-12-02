-- Daily 100: workout reminder notifications (step 5).
-- Paste all of this into Supabase → SQL Editor → New query → Run. Safe to run more than once.

-- Each phone/browser that turned on reminders. The "endpoint" is the delivery address
-- Apple (or Google/Mozilla) gave that device; p256dh/auth are its encryption keys.
create table if not exists public.push_subs (
  endpoint   text primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  tz         text not null default 'UTC',   -- the device's time zone, e.g. America/New_York
  created_at timestamptz not null default now(),
  last_ok    timestamptz
);

alter table public.push_subs enable row level security;
revoke all on public.push_subs from anon;
grant select, insert, update, delete on public.push_subs to authenticated;
grant select, insert, update, delete on public.push_subs to service_role;   -- the reminder function

drop policy if exists "Own devices" on public.push_subs;
create policy "Own devices" on public.push_subs
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Which reminders were already sent each day, so nobody gets the same nudge twice.
-- Only the server (Edge Function) touches this table.
create table if not exists public.push_sent (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  kind    text not null,             -- 'nudge' or 'last'
  sent_at timestamptz not null default now(),
  primary key (user_id, day, kind)
);
alter table public.push_sent enable row level security;
revoke all on public.push_sent from anon, authenticated;
grant select, insert, update, delete on public.push_sent to service_role;   -- only the reminder function
