-- Daily 100: friends who can see each other's streak, and send each other a nudge.
-- Paste all of this into Supabase → SQL Editor → New query → Run. Safe to run more than once.
--
-- Privacy: friends never read each other's log (app_state stays own-row only). Each app publishes
-- a small summary (name, streak, today's progress as a percentage) that only linked friends can read.

-- The summary each person shares. Written by their own app whenever they log a set.
create table if not exists public.shared_stats (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  name       text not null default '',
  streak     int  not null default 0 check (streak >= 0),
  pct        int  not null default 0 check (pct between 0 and 100),   -- today's required workouts, percent done
  safe       boolean not null default false,  -- today is finished (or frozen), so the streak is safe
  day        date,                            -- the sharer's local date these numbers are for
  nudges_ok  boolean not null default true,   -- accepts nudges from friends
  updated_at timestamptz not null default now()
);

-- Who is linked to whom. Stored both ways (a→b and b→a) so each person lists their own friends.
create table if not exists public.friend_links (
  a          uuid not null references auth.users (id) on delete cascade,
  b          uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (a, b),
  check (a <> b)
);

-- Short invite codes (valid 24 hours). Only the functions below read them.
create table if not exists public.friend_invites (
  code       text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null default now() + interval '24 hours'
);

-- Nudges sent, one per sender → friend per day. Only the reminder function touches this.
create table if not exists public.nudges_sent (
  from_id uuid not null references auth.users (id) on delete cascade,
  to_id   uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  sent_at timestamptz not null default now(),
  primary key (from_id, to_id, day)
);

-- Names show up in friends' notifications ("Jonathon nudged you"), so only plain names are allowed:
-- letters, spaces, ' and - (no dots, so no web addresses; no numbers or symbols), at most 30 characters.
alter table public.shared_stats drop constraint if exists shared_stats_name_plain;
alter table public.shared_stats add constraint shared_stats_name_plain
  check (char_length(name) <= 30 and name ~ '^[[:alpha:] ''-]*$');

-- Wrong invite codes tried, to stop anyone guessing codes. Only accept_invite uses it.
create table if not exists public.invite_tries (
  user_id uuid not null references auth.users (id) on delete cascade,
  at      timestamptz not null default now()
);
alter table public.invite_tries enable row level security;
revoke all on public.invite_tries from anon, authenticated;

alter table public.shared_stats   enable row level security;
alter table public.friend_links   enable row level security;
alter table public.friend_invites enable row level security;
alter table public.nudges_sent    enable row level security;

revoke all on public.shared_stats, public.friend_links, public.friend_invites, public.nudges_sent from anon;
revoke all on public.friend_invites, public.nudges_sent from authenticated;
grant select, insert, update on public.shared_stats to authenticated;
grant select on public.friend_links to authenticated;
grant select, insert, update, delete on public.shared_stats, public.friend_links, public.friend_invites, public.nudges_sent to service_role;

-- Your own summary, and your friends' summaries, can be read. Only your own can be written.
drop policy if exists "Own or friends" on public.shared_stats;
create policy "Own or friends" on public.shared_stats for select to authenticated
  using (user_id = (select auth.uid())
         or exists (select 1 from public.friend_links f where f.a = (select auth.uid()) and f.b = shared_stats.user_id));
drop policy if exists "Write own" on public.shared_stats;
create policy "Write own" on public.shared_stats for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "Update own" on public.shared_stats;
create policy "Update own" on public.shared_stats for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "Own links" on public.friend_links;
create policy "Own links" on public.friend_links for select to authenticated using (a = (select auth.uid()));

-- Make an invite code for the signed-in person (replaces any earlier one). Letters that are easy
-- to mix up (0/O, 1/I/L) are left out.
create or replace function public.create_invite() returns text
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  abc text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  c text;
begin
  if me is null then raise exception 'not signed in'; end if;
  delete from friend_invites where user_id = me or expires_at < now();
  loop
    c := '';
    for i in 1..8 loop c := c || substr(abc, 1 + floor(random() * length(abc))::int, 1); end loop;
    begin
      insert into friend_invites (code, user_id) values (c, me);
      return c;
    exception when unique_violation then -- try another code
    end;
  end loop;
end $$;

-- Use a friend's code: links both people and uses up the code. Returns the friend's id, or null if the
-- code is wrong or expired. Guessing is limited: after 10 wrong codes in an hour, it stops for that hour.
-- (Wrong codes return null instead of raising an error, so the failed try is kept on record.)
create or replace function public.accept_invite(invite text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  them uuid;
begin
  if me is null then raise exception 'not signed in'; end if;
  delete from invite_tries where at < now() - interval '1 hour';
  if (select count(*) from invite_tries where user_id = me) >= 10 then raise exception 'too many tries'; end if;
  select user_id into them from friend_invites
    where code = upper(regexp_replace(coalesce(invite, ''), '[^A-Za-z0-9]', '', 'g')) and expires_at > now();
  if them is null then insert into invite_tries (user_id) values (me); return null; end if;
  if them = me then raise exception 'own invite'; end if;
  if (select count(*) from friend_links where a = me) >= 20 or (select count(*) from friend_links where a = them) >= 20 then
    raise exception 'too many friends';
  end if;
  insert into friend_links (a, b) values (me, them), (them, me) on conflict do nothing;
  delete from friend_invites where user_id = them;
  return them;
end $$;

-- Remove a friend (both directions).
create or replace function public.remove_friend(friend uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from friend_links where (a = auth.uid() and b = friend) or (a = friend and b = auth.uid());
end $$;

revoke all on function public.create_invite(), public.accept_invite(text), public.remove_friend(uuid) from public, anon;
grant execute on function public.create_invite(), public.accept_invite(text), public.remove_friend(uuid) to authenticated;
