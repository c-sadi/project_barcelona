-- =====================================================================
-- 0004 — Offres (Créateur, Studio, Agence, Sur-mesure), quotas et invitations
-- Idempotent et rétrocompatible : aucune colonne existante n'est supprimée.
--
-- Offres (limites appliquées par la base, l'interface les affiche) :
--   createur   : 1 place, 20 vidéos / mois, 1 seul client et 1 style modifiable 2 fois / mois,
--                pas d'accès invités (clients), pas de rôles
--   studio     : 5 places, 40 vidéos / mois, styles illimités, invités illimités
--   agence     : 15 places, 120 vidéos / mois, styles illimités, invités illimités
--   sur_mesure : selon contrat (quota_videos / quota_places, vides = illimité)
-- Les limites ne s'appliquent qu'aux actions faites depuis la plateforme (utilisateur connecté) :
-- n8n et le robot (accès administrateur) ne sont jamais bloqués.
-- =====================================================================

alter table public.organizations add column if not exists slug text;
alter table public.organizations add column if not exists plan text not null default 'studio';
alter table public.organizations add column if not exists quota_videos integer;
alter table public.organizations add column if not exists quota_places integer;
alter table public.organizations drop constraint if exists organizations_plan_check;
alter table public.organizations add constraint organizations_plan_check
  check (plan in ('createur', 'studio', 'agence', 'sur_mesure'));
create unique index if not exists organizations_slug_key on public.organizations(slug);

update public.organizations set slug = 'captproduction' where name = 'Capt Production' and slug is null;

-- ---------- Limites de l'offre ----------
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

create or replace function private.brand_org(b uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select organization_id from public.brands where id = b
$$;

-- ---------- Journal des modifications de style (offre Créateur : 2 par mois) ----------
create table if not exists public.style_edits (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  brand_id uuid references public.brands(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists style_edits_org_idx on public.style_edits(organization_id, created_at);
alter table public.style_edits enable row level security;
drop policy if exists "style edits read" on public.style_edits;
create policy "style edits read" on public.style_edits for select to authenticated
  using ((select private.my_role()) = 'oncue' or organization_id = (select private.my_org()));

create or replace function private.guard_style_edit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare lim record; used integer;
begin
  if (select auth.uid()) is null or old.style is null or new.style is not distinct from old.style then
    return new;
  end if;
  select * into lim from private.org_limits(new.organization_id);
  if lim.style_edits is not null then
    select count(*) into used from public.style_edits
     where organization_id = new.organization_id and created_at >= date_trunc('month', now());
    if used >= lim.style_edits then
      raise exception 'Offre Créateur : le style ne peut être modifié que % fois par mois (déjà % ce mois-ci).', lim.style_edits, used
        using errcode = 'P0001';
    end if;
  end if;
  insert into public.style_edits (organization_id, brand_id, created_by) values (new.organization_id, new.id, auth.uid());
  return new;
end $$;
drop trigger if exists brands_guard_style_edit on public.brands;
create trigger brands_guard_style_edit before update of style on public.brands
  for each row execute function private.guard_style_edit();

-- ---------- Quota de vidéos par mois ----------
create or replace function private.guard_video_quota() returns trigger
language plpgsql security definer set search_path = '' as $$
declare o uuid; lim record; used integer;
begin
  if (select auth.uid()) is null or new.is_demo then return new; end if;
  o := private.brand_org(new.brand_id);
  select * into lim from private.org_limits(o);
  if lim.videos is null then return new; end if;
  select count(*) into used from public.videos v join public.brands b on b.id = v.brand_id
   where b.organization_id = o and not v.is_demo and v.created_at >= date_trunc('month', now());
  if used >= lim.videos then
    raise exception 'Quota atteint : % vidéos ce mois-ci, le maximum de votre offre.', lim.videos using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists videos_guard_quota on public.videos;
create trigger videos_guard_quota before insert on public.videos
  for each row execute function private.guard_video_quota();

-- ---------- Offre Créateur : un seul client ----------
create or replace function private.guard_brand_count() returns trigger
language plpgsql security definer set search_path = '' as $$
declare lim record;
begin
  if (select auth.uid()) is null or new.organization_id is null then return new; end if;
  select * into lim from private.org_limits(new.organization_id);
  if lim.styles_max is not null
     and (select count(*) from public.brands where organization_id = new.organization_id) >= lim.styles_max then
    raise exception 'Offre Créateur : un seul client et un seul style. Passez à l''offre Studio pour en ajouter.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists brands_guard_count on public.brands;
create trigger brands_guard_count before insert on public.brands
  for each row execute function private.guard_brand_count();

-- ---------- Invitations d'équipe ----------
create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null check (email = lower(trim(email)) and email like '%_@_%'),
  role text not null check (role in ('founder', 'monteur', 'client')),
  brand_ids uuid[] not null default '{}',
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz
);
create unique index if not exists invitations_pending_email on public.invitations(email) where accepted_at is null;
alter table public.invitations enable row level security;
drop policy if exists "invitations read" on public.invitations;
create policy "invitations read" on public.invitations for select to authenticated
  using ((select private.my_role()) = 'oncue'
         or ((select private.my_role()) = 'founder' and organization_id = (select private.my_org())));
drop policy if exists "invitations write" on public.invitations;
create policy "invitations write" on public.invitations for insert to authenticated
  with check ((select private.my_role()) = 'oncue'
              or ((select private.my_role()) = 'founder' and organization_id = (select private.my_org())));
drop policy if exists "invitations delete" on public.invitations;
create policy "invitations delete" on public.invitations for delete to authenticated
  using (accepted_at is null and ((select private.my_role()) = 'oncue'
         or ((select private.my_role()) = 'founder' and organization_id = (select private.my_org()))));

-- Places de l'offre (membres + invitations en attente), accès invités selon l'offre
create or replace function private.guard_seats(o uuid, r text, exclude_user uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
declare lim record; used integer;
begin
  select * into lim from private.org_limits(o);
  if lim.plan is null then return; end if;
  if r = 'client' then
    if not lim.invites then
      raise exception 'L''offre Créateur n''inclut pas les accès invités (validation client).' using errcode = 'P0001';
    end if;
    return;
  end if;
  if lim.places is null then return; end if;
  used := (select count(*) from public.memberships m
            where m.organization_id = o and m.role in ('founder', 'monteur') and m.user_id is distinct from exclude_user)
        + (select count(*) from public.invitations i
            where i.organization_id = o and i.accepted_at is null and i.role in ('founder', 'monteur'));
  if used >= lim.places then
    raise exception 'Toutes les places de votre offre sont utilisées (% sur %).', used, lim.places using errcode = 'P0001';
  end if;
end $$;

create or replace function private.guard_invitation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'client' and coalesce(array_length(new.brand_ids, 1), 0) <> 1 then
    raise exception 'Un accès client se donne pour un seul workspace client.' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(new.brand_ids) b where private.brand_org(b) is distinct from new.organization_id) then
    raise exception 'Workspace client inconnu dans cette agence.' using errcode = 'P0001';
  end if;
  if exists (select 1 from auth.users u join public.memberships m on m.user_id = u.id where lower(u.email) = new.email) then
    raise exception 'Cette adresse a déjà un compte Oncue.' using errcode = 'P0001';
  end if;
  perform private.guard_seats(new.organization_id, new.role, null);
  new.invited_by := coalesce(new.invited_by, auth.uid());
  return new;
end $$;
drop trigger if exists invitations_guard on public.invitations;
create trigger invitations_guard before insert on public.invitations
  for each row execute function private.guard_invitation();

create or replace function private.guard_membership() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then return new; end if;   -- comptes créés par un administrateur
  if new.role in ('founder', 'monteur') and new.organization_id is not null then
    perform private.guard_seats(new.organization_id, new.role, new.user_id);
  elsif new.role = 'client' and new.brand_id is not null then
    perform private.guard_seats(private.brand_org(new.brand_id), 'client', new.user_id);
  end if;
  return new;
end $$;
drop trigger if exists memberships_guard on public.memberships;
create trigger memberships_guard before insert or update of role, organization_id on public.memberships
  for each row execute function private.guard_membership();

-- Création du compte d'une personne invitée : son rôle et ses accès sont posés automatiquement
create or replace function private.accept_invitation() returns trigger
language plpgsql security definer set search_path = '' as $$
declare inv public.invitations;
begin
  select * into inv from public.invitations
   where email = lower(new.email) and accepted_at is null order by created_at desc limit 1;
  if inv.id is null then return new; end if;
  insert into public.memberships (user_id, role, organization_id, brand_id)
  values (new.id, inv.role,
          case when inv.role = 'client' then null else inv.organization_id end,
          case when inv.role = 'client' then inv.brand_ids[1] end)
  on conflict (user_id) do nothing;
  if inv.role = 'monteur' then
    insert into public.workspace_assignments (user_id, brand_id)
    select new.id, b from unnest(inv.brand_ids) b on conflict do nothing;
  end if;
  update public.invitations set accepted_at = now() where id = inv.id;
  return new;
end $$;
drop trigger if exists accept_invitation on auth.users;
create trigger accept_invitation after insert on auth.users
  for each row execute function private.accept_invitation();

-- Le founder peut retirer un membre de son agence (pas lui-même)
drop policy if exists "membership delete founder" on public.memberships;
create policy "membership delete founder" on public.memberships for delete to authenticated
  using ((select private.my_role()) = 'founder' and user_id <> (select auth.uid())
         and (organization_id = (select private.my_org()) or private.brand_org(brand_id) = (select private.my_org())));

-- ---------- Suppression d'un client par le founder (vidéos, styles, accès compris) ----------
create or replace function public.delete_client(b uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not ((select private.my_role()) in ('oncue', 'founder') and private.ws_access(b)) then
    raise exception 'Seul le founder de l''agence peut supprimer ce client.' using errcode = '42501';
  end if;
  delete from public.videos where brand_id = b;     -- versions, commentaires, validations : en cascade
  delete from public.brands where id = b;           -- styles, historique, accès : en cascade
end $$;

-- ---------- Utilisation du mois en cours (affichée dans l'interface)
create or replace function public.org_usage(o uuid)
returns table (plan text, places integer, places_used integer, videos integer, videos_used integer,
               invites boolean, style_edits integer, style_edits_used integer)
language sql stable security definer set search_path = '' as $$
  select l.plan, l.places,
         ((select count(*) from public.memberships m where m.organization_id = o and m.role in ('founder', 'monteur'))
          + (select count(*) from public.invitations i where i.organization_id = o and i.accepted_at is null and i.role in ('founder', 'monteur')))::int,
         l.videos,
         (select count(*) from public.videos v join public.brands b on b.id = v.brand_id
           where b.organization_id = o and not v.is_demo and v.created_at >= date_trunc('month', now()))::int,
         l.invites, l.style_edits,
         (select count(*) from public.style_edits e where e.organization_id = o and e.created_at >= date_trunc('month', now()))::int
    from private.org_limits(o) l
   where (select private.my_role()) = 'oncue' or o = (select private.my_org())
$$;

revoke all on function public.delete_client(uuid) from public, anon;
grant execute on function public.delete_client(uuid) to authenticated;
revoke all on function public.org_usage(uuid) from public, anon;
grant execute on function public.org_usage(uuid) to authenticated;
