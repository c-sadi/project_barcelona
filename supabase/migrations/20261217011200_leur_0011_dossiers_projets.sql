-- 0011 : dossiers « projets » dans chaque workspace client.
--
-- Une vidéo est rangée dans un projet par sa colonne videos.campaign (inchangée, déjà utilisée).
-- Jusqu'ici un projet n'existait que s'il contenait une vidéo. La table projects permet de créer
-- un dossier vide, de le renommer (les vidéos suivent) et de le retrouver à l'import.
-- Droits : lecture pour tous ceux qui voient le workspace ; création, renommage et suppression
-- pour Oncue, les founders et les monteurs du workspace. Rétrocompatible et idempotent.

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists projects_brand_name on public.projects (brand_id, lower(name));

alter table public.projects enable row level security;
revoke all on public.projects from anon;
grant select, insert, update, delete on public.projects to authenticated;

drop policy if exists projects_read on public.projects;
create policy projects_read on public.projects for select to authenticated
  using (private.ws_access(brand_id));

drop policy if exists projects_write on public.projects;
create policy projects_write on public.projects for all to authenticated
  using (private.my_role() in ('oncue', 'founder', 'monteur') and private.ws_edit(brand_id))
  with check (private.my_role() in ('oncue', 'founder', 'monteur') and private.ws_edit(brand_id));

-- Les projets déjà utilisés par des vidéos deviennent des dossiers
insert into public.projects (brand_id, name, created_by)
select distinct v.brand_id, trim(v.campaign), null::uuid
  from public.videos v
 where v.campaign is not null and trim(v.campaign) <> ''
on conflict do nothing;

-- Renommer un dossier : le dossier et toutes ses vidéos changent de nom ensemble.
-- SECURITY INVOKER : les règles RLS de la personne s'appliquent.
create or replace function public.rename_project(b uuid, old_name text, new_name text) returns void
language plpgsql security invoker set search_path = '' as $$
declare n text := trim(coalesce(new_name, ''));
begin
  if n = '' then raise exception 'Donnez un nom au dossier.' using errcode = 'P0001'; end if;
  if length(n) > 80 then raise exception 'Nom trop long (80 caractères maximum).' using errcode = 'P0001'; end if;
  if coalesce(private.my_role(), '') not in ('oncue', 'founder', 'monteur') or not private.ws_edit(b) then
    raise exception 'Vous ne pouvez pas modifier les dossiers de ce workspace.' using errcode = 'P0001';
  end if;
  if lower(n) <> lower(old_name) and exists (select 1 from public.projects p where p.brand_id = b and lower(p.name) = lower(n)) then
    raise exception 'Un dossier porte déjà ce nom dans ce workspace.' using errcode = 'P0001';
  end if;
  update public.projects set name = n where brand_id = b and lower(name) = lower(old_name);
  if not found then
    insert into public.projects (brand_id, name) values (b, n);
  end if;
  update public.videos set campaign = n where brand_id = b and campaign = old_name;
end $$;

revoke all on function public.rename_project(uuid, text, text) from public, anon;
grant execute on function public.rename_project(uuid, text, text) to authenticated;

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'projects') then
    alter publication supabase_realtime add table public.projects;
  end if;
end $$;
