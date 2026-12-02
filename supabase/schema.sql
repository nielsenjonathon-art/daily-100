-- Daily 100: database setup. Paste all of this into Supabase → SQL Editor → New query → Run.
-- Safe to run more than once.

-- One row per signed-in person: their whole log as one JSON document
-- (same shape as the app's local data). "version" goes up by 1 on every save,
-- so two devices can't silently overwrite each other.
create table if not exists public.app_state (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  doc        jsonb not null,
  version    bigint not null default 1,
  updated_at timestamptz not null default now()
);

-- Every update bumps the version and timestamp on the server side.
create or replace function public.app_state_bump()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists app_state_bump on public.app_state;
create trigger app_state_bump
  before update on public.app_state
  for each row execute function public.app_state_bump();

-- Table access: signed-in people may read, create and update (the policies below narrow this
-- to their own row). Visitors who aren't signed in get no access at all. Newer Supabase
-- projects don't grant this automatically.
revoke all on public.app_state from anon;
grant select, insert, update on public.app_state to authenticated;
grant select on public.app_state to service_role;   -- the reminder function reads logs to word its messages

-- Row Level Security: each signed-in person can only see and change their own row.
-- Anyone without a sign-in can see nothing.
alter table public.app_state enable row level security;

drop policy if exists "Read own log"   on public.app_state;
drop policy if exists "Create own log" on public.app_state;
drop policy if exists "Update own log" on public.app_state;

create policy "Read own log" on public.app_state
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Create own log" on public.app_state
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Update own log" on public.app_state
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
-- No delete policy: the app never deletes a log.
