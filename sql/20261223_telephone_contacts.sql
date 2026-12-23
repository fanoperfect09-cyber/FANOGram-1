-- FANOGram : numéro de téléphone obligatoire (jamais de code SMS), recherche de contacts, numéro masqué.
-- Additif et rejouable. À exécuter une fois dans le SQL Editor (ou par l'IA connectée à la base).
-- Règles : un numéro = un compte ; seul son propriétaire et les personnes qu'il a enregistrées en contact voient son numéro.

alter table public.profile_private add column if not exists phone_norm text;

-- Chiffres seulement (le « 00 » devant devient « + », les espaces et tirets disparaissent)
create or replace function public.sx_norm_phone(p text) returns text language sql immutable as $$
  select nullif(regexp_replace(regexp_replace(coalesce(p, ''), '^\s*00', '+'), '[^0-9]', '', 'g'), '')
$$;

-- Numéros déjà saisis : on garde le premier titulaire si deux comptes ont le même
update public.profile_private pp set phone_norm = x.n
  from (select user_id, public.sx_norm_phone(phone) n,
               row_number() over (partition by public.sx_norm_phone(phone) order by user_id) rn
          from public.profile_private where phone is not null) x
 where pp.user_id = x.user_id and x.rn = 1 and x.n is not null and pp.phone_norm is null;

create unique index if not exists profile_private_phone_norm_key on public.profile_private (phone_norm) where phone_norm is not null;

-- Enregistre MON numéro (avec indicatif obligatoire : +33…, 00237…)
create or replace function public.sx_set_phone(p_phone text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare n text := public.sx_norm_phone(p_phone);
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  if btrim(coalesce(p_phone, '')) !~ '^(\+|00)' or n is null or char_length(n) not between 8 and 15 then
    raise exception 'Numéro invalide : indique-le avec l’indicatif du pays (ex. +33612345678).';
  end if;
  if exists (select 1 from public.profile_private where phone_norm = n and user_id <> auth.uid()) then
    raise exception 'Ce numéro est déjà utilisé par un autre compte.';
  end if;
  insert into public.profile_private(user_id, phone, phone_norm) values (auth.uid(), '+' || n, n)
    on conflict (user_id) do update set phone = excluded.phone, phone_norm = excluded.phone_norm;
end $$;

-- Parmi ces numéros (carnet d'adresses), lesquels sont sur FANOGram ? (500 max ; ni moi, ni comptes désactivés ou bloqués)
create or replace function public.sx_find_contacts(p_phones text[])
returns table(user_id uuid, phone_norm text)
language sql stable security definer set search_path to 'public' as $$
  select pp.user_id, pp.phone_norm
    from public.profile_private pp join public.profiles p on p.id = pp.user_id
   where auth.uid() is not null
     and pp.phone_norm = any (select public.sx_norm_phone(x) from unnest(p_phones[1:500]) x)
     and pp.user_id <> auth.uid() and p.deactivated_at is null
     and not exists (select 1 from public.blocked_users b
                      where (b.user_id = pp.user_id and b.blocked_id = auth.uid()) or (b.user_id = auth.uid() and b.blocked_id = pp.user_id));
$$;

-- Le numéro de quelqu'un : visible par lui-même et par les personnes qu'IL a enregistrées en contact ; sinon NULL (« numéro masqué »)
create or replace function public.sx_phone_of(p_user uuid) returns text
language sql stable security definer set search_path to 'public' as $$
  select case when p_user = auth.uid()
                or exists (select 1 from public.contacts c where c.owner_id = p_user and c.contact_id = auth.uid())
              then (select phone from public.profile_private where user_id = p_user) end;
$$;

revoke execute on function public.sx_set_phone(text), public.sx_find_contacts(text[]), public.sx_phone_of(uuid) from public, anon;
grant execute on function public.sx_set_phone(text), public.sx_find_contacts(text[]), public.sx_phone_of(uuid) to authenticated;
