-- FANOGram 4.5 : durcissement de la sécurité (issu de l'audit du 23/12/2026).
-- 1) Les fichiers du dossier « social-media » ne sont plus lisibles par tous les comptes connectés :
--    seulement par leur propriétaire, les participants de la conversation, les personnes qui peuvent voir le statut / le groupe.
-- 2) Vue unique : le destinataire reçoit un accès temporaire (10 min) au moment de l'ouverture, le fichier est ensuite supprimé.
-- 3) Recherche de contacts limitée à 12 appels par heure.
-- 4) Droits inutiles retirés aux visiteurs non connectés.

-- ---------- Index pour que les vérifications restent rapides ----------
create index if not exists dm_messages_file_path_idx on public.dm_messages (file_path) where file_path is not null;
create index if not exists dm_messages_thumb_path_idx on public.dm_messages (thumb_path) where thumb_path is not null;
create index if not exists space_messages_file_path_idx on public.space_messages (file_path) where file_path is not null;
create index if not exists space_messages_thumb_path_idx on public.space_messages (thumb_path) where thumb_path is not null;
create index if not exists stories_media_path_idx on public.stories (media_path) where media_path is not null;
create index if not exists stories_thumb_path_idx on public.stories (thumb_path) where thumb_path is not null;

-- ---------- Accès temporaires pour la vue unique ----------
create table if not exists public.view_once_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  path text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes'
);
alter table public.view_once_grants enable row level security;
revoke all on public.view_once_grants from anon, authenticated;
create index if not exists view_once_grants_lookup on public.view_once_grants (user_id, path);
create index if not exists view_once_grants_expiry on public.view_once_grants (expires_at);

create or replace function public.open_view_once(mid uuid) returns text
language plpgsql security definer set search_path to 'public' as $$
declare m record; p text;
begin
  select * into m from public.dm_messages where id = mid;
  if not found or auth.uid() is null or not public.is_dm_member(m.conversation_id) or m.sender_id = auth.uid() or not m.view_once or m.file_path is null then return null; end if;
  p := m.file_path;
  insert into public.view_once_grants (user_id, path) values (auth.uid(), p);
  if m.thumb_path is not null then insert into public.view_once_grants (user_id, path) values (auth.uid(), m.thumb_path); end if;
  perform set_config('app.bypass_guard', '1', true);
  update public.dm_messages set file_path = null, thumb_path = null, view_once_opened_at = now() where id = mid;
  perform set_config('app.bypass_guard', '0', true);
  return p;
end $$;

-- fichiers de vue unique dont l'accès a expiré : à supprimer du stockage (appelé par la fonction cleanup-media)
create or replace function public.sx_view_once_due() returns setof text
language sql stable security definer set search_path to 'public' as $$
  select distinct path from public.view_once_grants where expires_at < now() - interval '5 minutes'
$$;
revoke execute on function public.sx_view_once_due() from public, anon, authenticated;

-- ---------- Qui a le droit de lire un fichier ? ----------
create or replace function public.sx_media_ok(p_name text) returns boolean
language plpgsql stable security definer set search_path to 'public', 'storage' as $$
declare me uuid := auth.uid();
begin
  if me is null or p_name is null then return false; end if;
  -- 1. mes propres fichiers
  if (storage.foldername(p_name))[1] = me::text then return true; end if;
  -- 2. accès temporaire à une vue unique que je viens d'ouvrir
  if exists (select 1 from public.view_once_grants g where g.user_id = me and g.path = p_name and g.expires_at > now()) then return true; end if;
  -- 3. un fichier de vue unique ne se lit jamais sans ouverture (le destinataire ne peut pas le récupérer avant)
  if exists (select 1 from public.dm_messages v where v.view_once and v.sender_id <> me and (v.file_path = p_name or v.thumb_path = p_name)) then return false; end if;
  -- 4. messages privés dont je suis l'un des deux participants
  if exists (select 1 from public.dm_messages m where (m.file_path = p_name or m.thumb_path = p_name)
             and public.is_dm_member(m.conversation_id) and (m.expires_at is null or m.expires_at > now())) then return true; end if;
  -- 5. messages de groupes et canaux que je peux voir
  if exists (select 1 from public.space_messages s where (s.file_path = p_name or s.thumb_path = p_name)
             and public.space_visible(s.space_id) and (s.expires_at is null or s.expires_at > now())) then return true; end if;
  -- 6. mes messages enregistrés
  if exists (select 1 from public.saved_messages sv where sv.owner_id = me and (sv.file_path = p_name or sv.thumb_path = p_name)) then return true; end if;
  -- 7. statuts que je peux voir
  if exists (select 1 from public.stories st where (st.media_path = p_name or st.thumb_path = p_name) and public.can_see_story(st.id)) then return true; end if;
  -- 8. photos, couvertures et musiques de profil (visibles par tous les comptes connectés)
  if exists (select 1 from public.profiles p where p.deactivated_at is null
             and (p.photo_path = p_name or p.cover_path = p_name or p.avatar_video_path = p_name or p.profile_music_path = p_name)) then return true; end if;
  -- 9. photos et couvertures de groupes visibles
  if exists (select 1 from public.spaces sp where (sp.photo_path = p_name or sp.cover_path = p_name) and public.space_visible(sp.id)) then return true; end if;
  if exists (select 1 from public.space_photos ph where ph.path = p_name and public.space_visible(ph.space_id)) then return true; end if;
  -- 10. stickers de mes paquets ou de paquets publics
  if exists (select 1 from public.stickers k join public.sticker_packs kp on kp.id = k.pack_id
             where k.file_path = p_name and (k.owner_id = me or kp.is_public)) then return true; end if;
  return false;
end $$;
revoke execute on function public.sx_media_ok(text) from public, anon;
grant execute on function public.sx_media_ok(text) to authenticated;

drop policy if exists social_media_read on storage.objects;
create policy social_media_read on storage.objects for select to authenticated
  using (bucket_id = 'social-media' and public.sx_media_ok(name));

-- ---------- Recherche de contacts : 12 appels par heure ----------
create table if not exists public.sx_lookup_log (user_id uuid not null, at timestamptz not null default now());
alter table public.sx_lookup_log enable row level security;
revoke all on public.sx_lookup_log from anon, authenticated;
create index if not exists sx_lookup_log_idx on public.sx_lookup_log (user_id, at desc);

create or replace function public.sx_find_contacts(p_phones text[])
returns table(user_id uuid, phone_norm text)
language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is null then return; end if;
  if (select count(*) from public.sx_lookup_log l where l.user_id = auth.uid() and l.at > now() - interval '1 hour') >= 12 then
    raise exception 'rate_limit';
  end if;
  insert into public.sx_lookup_log (user_id) values (auth.uid());
  delete from public.sx_lookup_log l where l.at < now() - interval '1 day';
  return query
    select pp.user_id, pp.phone_norm
      from public.profile_private pp join public.profiles p on p.id = pp.user_id
     where pp.phone_norm = any (select public.sx_norm_phone(x) from unnest(p_phones[1:500]) x)
       and pp.user_id <> auth.uid() and p.deactivated_at is null
       and not exists (select 1 from public.blocked_users b
                        where (b.user_id = pp.user_id and b.blocked_id = auth.uid()) or (b.user_id = auth.uid() and b.blocked_id = pp.user_id));
end $$;
revoke execute on function public.sx_find_contacts(text[]) from public, anon;
grant execute on function public.sx_find_contacts(text[]) to authenticated;

-- ---------- Petits durcissements ----------
alter function public.sx_norm_phone(text) set search_path to 'public';
revoke all on public.moderators, public.user_bans, public.stickers, public.sticker_packs, public.sticker_saved, public.space_photos from anon;
