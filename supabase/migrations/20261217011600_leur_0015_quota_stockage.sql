-- =====================================================================
-- 0015 — Les offres limitent le stockage, plus le nombre de vidéos par mois.
-- Idempotent et rétrocompatible : quota_videos reste en place (ignoré),
-- org_usage garde ses colonnes (videos = null, donc « illimité ») et en ajoute.
--
--   createur   : 5 Go
--   studio     : 50 Go, extensible jusqu'à 250 Go
--   agence     : 250 Go, extensible jusqu'à 1 To (1 000 Go)
--   sur_mesure : 1 To (quota_storage_gb peut fixer une autre valeur par contrat)
--
-- Stockage compté : fichiers des buckets videos et thumbnails des vidéos de l'agence
-- (originaux, versions et versions sous-titrées), hors vidéos de démonstration.
-- L'extension (storage_extra_gb) est réglée par Oncue. Seuls les envois faits depuis
-- la plateforme sont bloqués ; n8n et le robot (rôle service) ne le sont jamais.
-- =====================================================================

alter table public.organizations add column if not exists storage_extra_gb integer not null default 0;
alter table public.organizations add column if not exists quota_storage_gb integer;
alter table public.organizations drop constraint if exists organizations_storage_extra_check;
alter table public.organizations add constraint organizations_storage_extra_check
  check (storage_extra_gb >= 0 and storage_extra_gb <= 1000);
alter table public.organizations drop constraint if exists organizations_quota_storage_check;
alter table public.organizations add constraint organizations_quota_storage_check
  check (quota_storage_gb is null or quota_storage_gb > 0);

-- ---------- Limites de stockage (Go) ----------
create or replace function private.org_storage_limits(o uuid)
returns table (base_gb integer, max_gb integer, limit_gb integer)
language sql stable security definer set search_path = '' as $$
  with x as (
    select case plan when 'createur' then 5 when 'studio' then 50 when 'agence' then 250
                     else coalesce(quota_storage_gb, 1000) end as base,
           case plan when 'createur' then 5 when 'studio' then 250 when 'agence' then 1000
                     else coalesce(quota_storage_gb, 1000) end as plafond,
           storage_extra_gb as extra
      from public.organizations where id = o
  )
  select base, plafond, least(base + extra, plafond) from x
$$;

-- ---------- Stockage utilisé (octets) ----------
create or replace function private.org_storage_used(o uuid)
returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum((obj.metadata->>'size')::bigint), 0)::bigint
    from storage.objects obj
    join public.videos v on v.id::text = split_part(obj.name, '/', 1)
    join public.brands b on b.id = v.brand_id
   where obj.bucket_id in ('videos', 'thumbnails')
     and b.organization_id = o
     and not v.is_demo
$$;

-- Reste-t-il de la place pour la marque b ? (toujours vrai pour n8n / le robot)
create or replace function private.storage_room(b uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is null
      or b is null
      or private.org_storage_used(private.brand_org(b))
         < (select l.limit_gb from private.org_storage_limits(private.brand_org(b)) l)::bigint * 1000000000
$$;

-- ---------- Plus de quota de vidéos par mois ----------
create or replace function private.org_limits(o uuid)
returns table (plan text, places integer, videos integer, invites boolean, styles_max integer, style_edits integer)
language sql stable security definer set search_path = '' as $$
  select x.plan,
         case x.plan when 'createur' then 1 when 'studio' then 5 when 'agence' then 15 else x.quota_places end,
         null::integer,
         x.plan <> 'createur',
         case when x.plan = 'createur' then 1 end,
         case when x.plan = 'createur' then 2 end
    from public.organizations x where x.id = o
$$;

-- Le garde des vidéos vérifie désormais le stockage (nouvelle vidéo comme nouvelle version)
create or replace function private.guard_video_quota() returns trigger
language plpgsql security definer set search_path = '' as $$
declare b uuid; lim integer;
begin
  if (select auth.uid()) is null then return new; end if;
  if tg_table_name = 'videos' then
    if new.is_demo then return new; end if;
    b := new.brand_id;
  else
    select brand_id into b from public.videos where id = new.video_id;
  end if;
  if not private.storage_room(b) then
    select l.limit_gb into lim from private.org_storage_limits(private.brand_org(b)) l;
    raise exception 'Stockage plein : les % Go de votre offre sont utilisés. Supprimez des vidéos ou demandez plus d''espace à Oncue.', lim
      using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists videos_guard_quota on public.videos;
create trigger videos_guard_quota before insert on public.videos
  for each row execute function private.guard_video_quota();
drop trigger if exists video_versions_guard_quota on public.video_versions;
create trigger video_versions_guard_quota before insert on public.video_versions
  for each row execute function private.guard_video_quota();

-- Envoi de fichier refusé quand le stockage est plein
drop policy if exists "media upload" on storage.objects;
create policy "media upload" on storage.objects for insert to authenticated
  with check (bucket_id = any (array['videos', 'thumbnails'])
              and coalesce(private.ws_edit(private.path_brand(name)), false)
              and private.storage_room(private.path_brand(name)));

-- ---------- Utilisation affichée ----------
drop function if exists public.org_usage(uuid);
create function public.org_usage(o uuid)
returns table (plan text, places integer, places_used integer, videos integer, videos_used integer,
               invites boolean, style_edits integer, style_edits_used integer,
               storage_used bigint, storage_limit_gb integer, storage_base_gb integer, storage_max_gb integer)
language sql stable security definer set search_path = '' as $$
  select l.plan, l.places,
         private.seats_used(o),
         l.videos,
         (select count(*) from public.videos v join public.brands b on b.id = v.brand_id
           where b.organization_id = o and not v.is_demo and v.created_at >= date_trunc('month', now()))::int,
         l.invites, l.style_edits,
         (select count(*) from public.style_edits e where e.organization_id = o and e.created_at >= date_trunc('month', now()))::int,
         private.org_storage_used(o),
         s.limit_gb, s.base_gb, s.max_gb
    from private.org_limits(o) l, private.org_storage_limits(o) s
   where (select private.my_role()) = 'oncue' or o = (select private.my_org())
$$;
revoke execute on function public.org_usage(uuid) from public, anon;
grant execute on function public.org_usage(uuid) to authenticated, service_role;
