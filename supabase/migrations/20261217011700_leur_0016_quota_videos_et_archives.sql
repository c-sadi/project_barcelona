-- =====================================================================
-- 0016 — Retour au quota en nombre de vidéos, et archives.
--
-- 1. Les offres limitent le nombre de vidéos présentes en même temps dans l'agence
--    (plus le stockage en Go) : créateur 20, studio 40, agence 120, sur-mesure quota_videos.
--    Ne comptent pas : vidéos de démonstration, vidéos archivées.
-- 2. Archives : un founder ou un monteur peut archiver une vidéo pas encore validée
--    (videos.archived_at). On peut toujours la commenter, mais la régénération est refusée
--    tant qu'elle n'est pas remise dans son workspace (archived_at = null).
--
-- Idempotent et rétrocompatible : les colonnes et fonctions de stockage de 0015 restent
-- en place (plus utilisées pour bloquer), org_usage garde toutes ses colonnes.
-- n8n et le robot (rôle service) ne sont jamais bloqués par le quota.
-- =====================================================================

alter table public.videos add column if not exists archived_at timestamptz;
alter table public.videos add column if not exists archived_by uuid references auth.users(id) on delete set null;

-- ---------- Limites : nombre de vidéos ----------
create or replace function private.org_limits(o uuid)
returns table (plan text, places integer, videos integer, invites boolean, styles_max integer, style_edits integer)
language sql stable security definer set search_path = '' as $$
  select x.plan,
         case x.plan when 'createur' then 1 when 'studio' then 5 when 'agence' then 15 else x.quota_places end,
         case x.plan when 'createur' then 20 when 'studio' then 40 when 'agence' then 120 else x.quota_videos end,
         x.plan <> 'createur',
         case when x.plan = 'createur' then 1 end,
         case when x.plan = 'createur' then 2 end
    from public.organizations x where x.id = o
$$;

-- Vidéos qui comptent : présentes, hors démo, hors archives
create or replace function private.org_videos_used(o uuid)
returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int
    from public.videos v join public.brands b on b.id = v.brand_id
   where b.organization_id = o and not v.is_demo and v.archived_at is null
$$;

-- Garde : nouvelle vidéo, ou vidéo sortie des archives, quand le quota est atteint
create or replace function private.guard_video_quota() returns trigger
language plpgsql security definer set search_path = '' as $$
declare o uuid; lim integer;
begin
  if (select auth.uid()) is null then return new; end if;     -- n8n / robot
  if tg_table_name <> 'videos' or new.is_demo or new.archived_at is not null then return new; end if;
  if tg_op = 'UPDATE' and old.archived_at is null then return new; end if;
  o := private.brand_org(new.brand_id);
  select l.videos into lim from private.org_limits(o) l;
  if lim is null then return new; end if;
  if private.org_videos_used(o) >= lim then
    raise exception 'Quota atteint : % vidéos, le maximum de votre offre. Archivez ou supprimez des vidéos pour en ajouter.', lim
      using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists videos_guard_quota on public.videos;
create trigger videos_guard_quota before insert on public.videos
  for each row execute function private.guard_video_quota();
drop trigger if exists videos_guard_unarchive on public.videos;
create trigger videos_guard_unarchive before update of archived_at on public.videos
  for each row execute function private.guard_video_quota();
-- Les nouvelles versions ne comptent plus (le stockage n'est plus limité)
drop trigger if exists video_versions_guard_quota on public.video_versions;

-- Envoi de fichier : plus de contrôle du stockage
drop policy if exists "media upload" on storage.objects;
create policy "media upload" on storage.objects for insert to authenticated
  with check (bucket_id = any (array['videos', 'thumbnails'])
              and coalesce(private.ws_edit(private.path_brand(name)), false));

-- ---------- Archives ----------
create or replace function private.guard_archive() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Archiver : seulement une vidéo pas encore validée, par Oncue, un founder ou un monteur
  if new.archived_at is not null and old.archived_at is null then
    if (select auth.uid()) is not null and coalesce(private.my_role(), '') not in ('oncue', 'founder', 'monteur') then
      raise exception 'Seuls les founders et les monteurs peuvent archiver une vidéo.' using errcode = 'P0001';
    end if;
    if new.status = 'approved' then
      raise exception 'Une vidéo validée ne peut pas être archivée.' using errcode = 'P0001';
    end if;
    new.archived_by := (select auth.uid());
  elsif new.archived_at is null and old.archived_at is not null then
    new.archived_by := null;
  end if;
  -- Régénération refusée tant que la vidéo est archivée
  if new.archived_at is not null and new.regen_state = 'pending' and old.regen_state is distinct from 'pending' then
    raise exception 'Vidéo archivée : remettez-la dans son workspace pour la régénérer.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists videos_guard_archive on public.videos;
create trigger videos_guard_archive before update on public.videos
  for each row execute function private.guard_archive();

create index if not exists videos_archived_idx on public.videos (brand_id) where archived_at is not null;

-- ---------- Utilisation affichée (mêmes colonnes qu'en 0015) ----------
create or replace function public.org_usage(o uuid)
returns table (plan text, places integer, places_used integer, videos integer, videos_used integer,
               invites boolean, style_edits integer, style_edits_used integer,
               storage_used bigint, storage_limit_gb integer, storage_base_gb integer, storage_max_gb integer)
language sql stable security definer set search_path = '' as $$
  select l.plan, l.places,
         private.seats_used(o),
         l.videos,
         private.org_videos_used(o),
         l.invites, l.style_edits,
         (select count(*) from public.style_edits e where e.organization_id = o and e.created_at >= date_trunc('month', now()))::int,
         private.org_storage_used(o),
         s.limit_gb, s.base_gb, s.max_gb
    from private.org_limits(o) l, private.org_storage_limits(o) s
   where (select private.my_role()) = 'oncue' or o = (select private.my_org())
$$;
revoke execute on function public.org_usage(uuid) from public, anon;
grant execute on function public.org_usage(uuid) to authenticated, service_role;
