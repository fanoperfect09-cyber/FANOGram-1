-- FANOGram 4.4 : modération, bannissement, limite de messages par minute, limite de statuts, statistiques de canal.
-- À exécuter une seule fois (Supabase → SQL Editor). Sans danger pour les données existantes.
-- Ensuite, pour nommer un modérateur :
--   insert into public.moderators (user_id) select id from public.profiles where lower(username) = lower('TON_NOM_UTILISATEUR');

create table if not exists public.moderators (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.moderators enable row level security;
drop policy if exists mods_self on public.moderators;
create policy mods_self on public.moderators for select to authenticated using (user_id = auth.uid());

create or replace function public.sx_is_mod() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.moderators where user_id = auth.uid())
$$;

create table if not exists public.user_bans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  until_at timestamptz not null,
  reason text,
  banned_by uuid,
  created_at timestamptz not null default now()
);
alter table public.user_bans enable row level security;
drop policy if exists user_bans_self on public.user_bans;
create policy user_bans_self on public.user_bans for select to authenticated using (user_id = auth.uid());

alter table public.reports
  add column if not exists category text,
  add column if not exists status text not null default 'open',
  add column if not exists handled_by uuid,
  add column if not exists handled_at timestamptz,
  add column if not exists note text;
create index if not exists reports_status_created on public.reports (status, created_at desc);
create index if not exists reports_reporter_created on public.reports (reporter_id, created_at desc);

-- anti-abus : 10 signalements par heure et par personne
create or replace function public.sx_guard_report() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is null then return new; end if;
  if (select count(*) from public.reports where reporter_id = new.reporter_id and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'rate_limit';
  end if;
  new.reason := left(coalesce(new.reason, ''), 1000);
  return new;
end $$;
drop trigger if exists sx_guard_report_t on public.reports;
create trigger sx_guard_report_t before insert on public.reports for each row execute function public.sx_guard_report();

create or replace function public.sx_mod_reports(p_status text default 'open')
returns table(id uuid, created_at timestamptz, category text, reason text, status text, target_kind text, target_id uuid,
              reporter_id uuid, reporter_name text, subject_id uuid, subject_name text, snippet text, banned boolean)
language sql stable security definer set search_path to 'public' as $$
  with r as (
    select rp.* from public.reports rp where public.sx_is_mod() and rp.status = p_status order by rp.created_at desc limit 100
  ), res as (
    select r.*,
      case r.target_kind
        when 'user' then r.target_id
        when 'message' then coalesce((select m.sender_id from public.dm_messages m where m.id = r.target_id),
                                     (select s.author_id from public.space_messages s where s.id = r.target_id))
        when 'space' then (select sp.owner_id from public.spaces sp where sp.id = r.target_id)
      end as subj,
      case r.target_kind
        when 'message' then coalesce((select left(m.content, 300) from public.dm_messages m where m.id = r.target_id),
                                     (select left(s.content, 300) from public.space_messages s where s.id = r.target_id))
        when 'space' then (select sp.name from public.spaces sp where sp.id = r.target_id)
      end as snip
    from r
  )
  select res.id, res.created_at, res.category, res.reason, res.status, res.target_kind, res.target_id,
         res.reporter_id, (select p.pseudo from public.profiles p where p.id = res.reporter_id),
         res.subj, (select p.pseudo from public.profiles p where p.id = res.subj), res.snip,
         exists (select 1 from public.user_bans b where b.user_id = res.subj and b.until_at > now())
  from res order by res.created_at desc
$$;

create or replace function public.sx_mod_resolve(p_report uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.sx_is_mod() then raise exception 'forbidden'; end if;
  if p_status not in ('open', 'reviewed', 'dismissed', 'actioned') then raise exception 'invalid status'; end if;
  update public.reports set status = p_status, handled_by = auth.uid(), handled_at = now(), note = left(p_note, 500) where id = p_report;
end $$;

create or replace function public.sx_mod_ban(p_user uuid, p_hours int, p_reason text, p_report uuid default null) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.sx_is_mod() then raise exception 'forbidden'; end if;
  if p_user is null or p_user = auth.uid() then raise exception 'invalid target'; end if;
  if exists (select 1 from public.moderators where user_id = p_user) then raise exception 'cannot ban a moderator'; end if;
  insert into public.user_bans (user_id, until_at, reason, banned_by)
  values (p_user, case when coalesce(p_hours, 0) <= 0 then now() + interval '100 years' else now() + make_interval(hours => p_hours) end, left(p_reason, 300), auth.uid())
  on conflict (user_id) do update set until_at = excluded.until_at, reason = excluded.reason, banned_by = excluded.banned_by, created_at = now();
  if p_report is not null then
    update public.reports set status = 'actioned', handled_by = auth.uid(), handled_at = now() where id = p_report;
  end if;
end $$;

create or replace function public.sx_mod_unban(p_user uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.sx_is_mod() then raise exception 'forbidden'; end if;
  delete from public.user_bans where user_id = p_user;
end $$;

create or replace function public.sx_mod_bans() returns table(user_id uuid, pseudo text, until_at timestamptz, reason text)
language sql stable security definer set search_path to 'public' as $$
  select b.user_id, p.pseudo, b.until_at, b.reason
  from public.user_bans b left join public.profiles p on p.id = b.user_id
  where public.sx_is_mod() and b.until_at > now() order by b.created_at desc limit 100
$$;

-- limite de messages par minute (40 en gratuit, 80 avec Premium) + refus des comptes suspendus
create index if not exists dm_messages_sender_created on public.dm_messages (sender_id, created_at desc);
create index if not exists space_messages_author_created on public.space_messages (author_id, created_at desc);

create or replace function public.sx_guard_msg() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare who uuid; n int; lim int := 40; j jsonb := to_jsonb(new);
begin
  who := coalesce(j ->> 'sender_id', j ->> 'author_id')::uuid;
  -- bots, messages planifiés et service : jamais limités
  if who is distinct from auth.uid() then return new; end if;
  if exists (select 1 from public.user_bans b where b.user_id = who and b.until_at > now()) then raise exception 'account_banned'; end if;
  n := (select count(*) from public.dm_messages where sender_id = who and created_at > now() - interval '1 minute')
     + (select count(*) from public.space_messages where author_id = who and created_at > now() - interval '1 minute');
  if n >= lim then
    if public.is_premium(who) and n < lim * 2 then return new; end if;
    raise exception 'rate_limit';
  end if;
  return new;
end $$;
drop trigger if exists sx_guard_dm_t on public.dm_messages;
create trigger sx_guard_dm_t before insert on public.dm_messages for each row execute function public.sx_guard_msg();
drop trigger if exists sx_guard_space_t on public.space_messages;
create trigger sx_guard_space_t before insert on public.space_messages for each row execute function public.sx_guard_msg();

-- statuts : 2 actifs en gratuit, 10 avec Premium ; comptes suspendus refusés
create or replace function public.stories_before_insert() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if auth.uid() is not null and exists (select 1 from public.user_bans b where b.user_id = new.author_id and b.until_at > now()) then raise exception 'account_banned'; end if;
  if new.duration_h = 48 and not public.is_premium(new.author_id) then raise exception 'premium_required'; end if;
  if new.space_id is not null and public.space_boost_level(new.space_id) < 1 then raise exception 'boost_required'; end if;
  if new.space_id is null then
    select count(*) into n from public.stories where author_id = new.author_id and space_id is null and expires_at > now();
    if n >= (case when public.is_premium(new.author_id) then 10 else 2 end) then raise exception 'story_limit'; end if;
  end if;
  new.expires_at := now() + make_interval(hours => new.duration_h);
  return new;
end $$;

-- statistiques d'un groupe ou canal (administrateurs seulement)
create or replace function public.sx_space_stats(p_space uuid) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select case when public.is_space_admin(p_space) then jsonb_build_object(
    'members', (select count(*) from public.space_members where space_id = p_space),
    'new7', (select count(*) from public.space_members where space_id = p_space and created_at > now() - interval '7 days'),
    'msgs7', (select count(*) from public.space_messages where space_id = p_space and created_at > now() - interval '7 days'),
    'msgs30', (select count(*) from public.space_messages where space_id = p_space and created_at > now() - interval '30 days'),
    'posters7', (select count(distinct author_id) from public.space_messages where space_id = p_space and created_at > now() - interval '7 days'),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('d', d::date, 'n', (select count(*) from public.space_messages m where m.space_id = p_space and m.created_at >= d and m.created_at < d + interval '1 day')) order by d), '[]'::jsonb)
             from generate_series(date_trunc('day', now()) - interval '6 days', date_trunc('day', now()), interval '1 day') d)
  ) end
$$;

revoke execute on function public.sx_is_mod(), public.sx_mod_reports(text), public.sx_mod_resolve(uuid, text, text), public.sx_mod_ban(uuid, int, text, uuid),
  public.sx_mod_unban(uuid), public.sx_mod_bans(), public.sx_space_stats(uuid) from public, anon;
grant execute on function public.sx_is_mod(), public.sx_mod_reports(text), public.sx_mod_resolve(uuid, text, text), public.sx_mod_ban(uuid, int, text, uuid),
  public.sx_mod_unban(uuid), public.sx_mod_bans(), public.sx_space_stats(uuid) to authenticated;
revoke execute on function public.sx_guard_msg(), public.sx_guard_report() from public, anon, authenticated;
