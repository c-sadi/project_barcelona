-- =====================================================================
-- 0001 — Organisations, rôles et règles d'accès (Oncue.)
-- Idempotent : peut être rejoué sans erreur. Rétrocompatible : aucune
-- colonne existante n'est supprimée ni renommée.
--
-- Modèle : organisation (agence) → workspaces clients (= lignes de brands)
--          → vidéos / versions / commentaires / approbations.
-- Rôles   : oncue (tout), founder (toute son organisation),
--           monteur (workspaces assignés), client (son workspace, lecture
--           + commentaires + téléchargement).
--
-- n8n et le robot utilisent un accès administrateur (service role) :
-- ils ne sont pas concernés par ces règles.
-- =====================================================================

-- ---------- Tables ----------
create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 1 and 80),
  created_at timestamptz not null default now()
);

alter table public.brands add column if not exists organization_id uuid references public.organizations(id);
create index if not exists brands_organization_id_idx on public.brands(organization_id);

create table if not exists public.memberships (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('oncue', 'founder', 'monteur', 'client')),
  organization_id uuid references public.organizations(id) on delete cascade,
  brand_id uuid references public.brands(id) on delete cascade,
  created_at timestamptz not null default now(),
  -- oncue : aucune organisation ; founder / monteur : une organisation ; client : un workspace
  constraint memberships_scope check (
    (role = 'oncue')
    or (role in ('founder', 'monteur') and organization_id is not null)
    or (role = 'client' and brand_id is not null)
  )
);
create index if not exists memberships_organization_id_idx on public.memberships(organization_id);
create index if not exists memberships_brand_id_idx on public.memberships(brand_id);

create table if not exists public.workspace_assignments (
  user_id uuid not null references auth.users(id) on delete cascade,
  brand_id uuid not null references public.brands(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, brand_id)
);
create index if not exists workspace_assignments_brand_id_idx on public.workspace_assignments(brand_id);

-- Vidéos d'exemple : jamais traitées par le robot, fichiers jamais supprimés
alter table public.videos add column if not exists is_demo boolean not null default false;

-- Nouveau statut « failed » (échec du rendu), les anciens restent valides
alter table public.videos drop constraint if exists videos_status_check;
alter table public.videos add constraint videos_status_check check (
  status in ('to_subtitle', 'in_progress', 'requires_validation', 'needs_review', 'changes', 'approved', 'failed')
);

-- ---------- Organisation Capt Production (données existantes) ----------
insert into public.organizations (name) values ('Capt Production') on conflict (name) do nothing;
update public.brands
   set organization_id = (select id from public.organizations where name = 'Capt Production')
 where organization_id is null;

-- ---------- Fonctions d'accès (schéma privé, non exposé par l'API) ----------
-- SECURITY DEFINER est nécessaire ici : les règles de brands appellent ces fonctions,
-- qui relisent brands / memberships (sinon récursion infinie des règles).
-- Elles ne renvoient qu'un booléen sur l'utilisateur connecté (auth.uid()).
create schema if not exists private;

create or replace function private.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select role from public.memberships where user_id = (select auth.uid())
$$;

create or replace function private.my_org() returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(m.organization_id, b.organization_id)
    from public.memberships m left join public.brands b on b.id = m.brand_id
   where m.user_id = (select auth.uid())
$$;

create or replace function private.ws_access(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case m.role
      when 'oncue' then true
      when 'founder' then exists (select 1 from public.brands x where x.id = b and x.organization_id = m.organization_id)
      when 'monteur' then exists (
        select 1 from public.workspace_assignments wa join public.brands x on x.id = wa.brand_id
         where wa.user_id = m.user_id and wa.brand_id = b and x.organization_id = m.organization_id)
      when 'client' then m.brand_id = b
      else false end
    from public.memberships m where m.user_id = (select auth.uid())
  ), false)
$$;

create or replace function private.ws_edit(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.ws_access(b) and coalesce(private.my_role() <> 'client', false)
$$;

create or replace function private.video_brand(v uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select brand_id from public.videos where id = v
$$;

-- Workspace d'un fichier du stockage : le 1er dossier du chemin est l'id de la vidéo
create or replace function private.path_brand(p text) returns uuid
language sql stable security definer set search_path = '' as $$
  select case when split_part(p, '/', 1) ~ '^[0-9a-f-]{36}$'
              then (select brand_id from public.videos where id = split_part(p, '/', 1)::uuid) end
$$;

-- Un fichier est lisible si une version d'une vidéo accessible y fait référence
-- (les vidéos de démo réutilisent des fichiers existants).
create or replace function private.file_readable(p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.video_versions vv join public.videos v on v.id = vv.video_id
     where (vv.storage_path = p or vv.thumb_path = p) and private.ws_access(v.brand_id)
  ) or coalesce(private.ws_access(private.path_brand(p)), false)
$$;

grant usage on schema private to authenticated;
grant execute on function private.my_org(), private.my_role(), private.ws_access(uuid), private.ws_edit(uuid),
  private.video_brand(uuid), private.path_brand(text), private.file_readable(text) to authenticated;
revoke execute on function private.my_org(), private.my_role(), private.ws_access(uuid), private.ws_edit(uuid),
  private.video_brand(uuid), private.path_brand(text), private.file_readable(text) from anon, public;

-- Un client ne peut pas changer l'état « résolu » d'un commentaire
create or replace function private.guard_comment_resolved() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.resolved is distinct from old.resolved
     and (select auth.uid()) is not null
     and coalesce(private.my_role(), 'client') = 'client' then
    raise exception 'Seuls Oncue, les founders et les monteurs peuvent marquer un commentaire comme résolu.';
  end if;
  return new;
end $$;
drop trigger if exists comments_guard_resolved on public.comments;
create trigger comments_guard_resolved before update on public.comments
  for each row execute function private.guard_comment_resolved();

-- ---------- RLS ----------
alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.workspace_assignments enable row level security;

-- Anciennes règles « accès libre »
drop policy if exists "visitors read brands" on public.brands;
drop policy if exists "visitors add brands" on public.brands;
drop policy if exists "visitors rename brands" on public.brands;
drop policy if exists "visitors read videos" on public.videos;
drop policy if exists "visitors add videos" on public.videos;
drop policy if exists "visitors update videos" on public.videos;
drop policy if exists "visitors delete videos" on public.videos;
drop policy if exists "visitors read versions" on public.video_versions;
drop policy if exists "visitors add versions" on public.video_versions;
drop policy if exists "visitors update versions" on public.video_versions;
drop policy if exists "visitors delete versions" on public.video_versions;
drop policy if exists "visitors read comments" on public.comments;
drop policy if exists "visitors write own comments" on public.comments;
drop policy if exists "visitors update comments" on public.comments;
drop policy if exists "visitors delete comments" on public.comments;
drop policy if exists "visitors read approvals" on public.approvals;
drop policy if exists "own approval" on public.approvals;
drop policy if exists "visitors remove approvals" on public.approvals;
drop policy if exists "visitors read profiles" on public.profiles;
drop policy if exists "visitors read media" on storage.objects;
drop policy if exists "visitors upload media" on storage.objects;
drop policy if exists "visitors update media" on storage.objects;
drop policy if exists "visitors delete media" on storage.objects;

-- organizations
drop policy if exists "org read" on public.organizations;
create policy "org read" on public.organizations for select to authenticated using (
  private.my_role() = 'oncue'
  or id = private.my_org()
);
drop policy if exists "org write oncue" on public.organizations;
create policy "org write oncue" on public.organizations for all to authenticated
  using (private.my_role() = 'oncue') with check (private.my_role() = 'oncue');

-- memberships : chacun voit la sienne ; oncue voit tout ; un founder voit celles de son organisation
drop policy if exists "membership read" on public.memberships;
create policy "membership read" on public.memberships for select to authenticated using (
  user_id = (select auth.uid())
  or private.my_role() = 'oncue'
  or (private.my_role() = 'founder' and (
        organization_id = private.my_org() or private.ws_access(brand_id)))
);
drop policy if exists "membership write oncue" on public.memberships;
create policy "membership write oncue" on public.memberships for all to authenticated
  using (private.my_role() = 'oncue') with check (private.my_role() = 'oncue');

-- workspace_assignments
drop policy if exists "assignment read" on public.workspace_assignments;
create policy "assignment read" on public.workspace_assignments for select to authenticated using (
  user_id = (select auth.uid()) or (private.my_role() in ('oncue', 'founder') and private.ws_access(brand_id))
);
drop policy if exists "assignment write" on public.workspace_assignments;
create policy "assignment write" on public.workspace_assignments for all to authenticated
  using (private.my_role() in ('oncue', 'founder') and private.ws_access(brand_id))
  with check (private.my_role() in ('oncue', 'founder') and private.ws_access(brand_id));

-- brands (workspaces)
drop policy if exists "ws read" on public.brands;
create policy "ws read" on public.brands for select to authenticated using (private.ws_access(id));
drop policy if exists "ws create" on public.brands;
create policy "ws create" on public.brands for insert to authenticated with check (
  private.my_role() = 'oncue'
  or (private.my_role() = 'founder'
      and organization_id = private.my_org())
);
drop policy if exists "ws update" on public.brands;
create policy "ws update" on public.brands for update to authenticated
  using (private.ws_edit(id)) with check (private.ws_edit(id));
drop policy if exists "ws delete" on public.brands;
create policy "ws delete" on public.brands for delete to authenticated
  using (private.my_role() in ('oncue', 'founder') and private.ws_access(id));

-- videos
drop policy if exists "videos read" on public.videos;
create policy "videos read" on public.videos for select to authenticated using (private.ws_access(brand_id));
drop policy if exists "videos insert" on public.videos;
create policy "videos insert" on public.videos for insert to authenticated with check (private.ws_edit(brand_id));
drop policy if exists "videos update" on public.videos;
create policy "videos update" on public.videos for update to authenticated
  using (private.ws_edit(brand_id)) with check (private.ws_edit(brand_id));
drop policy if exists "videos delete" on public.videos;
create policy "videos delete" on public.videos for delete to authenticated using (private.ws_edit(brand_id));

-- video_versions
drop policy if exists "versions read" on public.video_versions;
create policy "versions read" on public.video_versions for select to authenticated using (private.ws_access(private.video_brand(video_id)));
drop policy if exists "versions insert" on public.video_versions;
create policy "versions insert" on public.video_versions for insert to authenticated with check (private.ws_edit(private.video_brand(video_id)));
drop policy if exists "versions update" on public.video_versions;
create policy "versions update" on public.video_versions for update to authenticated
  using (private.ws_edit(private.video_brand(video_id))) with check (private.ws_edit(private.video_brand(video_id)));
drop policy if exists "versions delete" on public.video_versions;
create policy "versions delete" on public.video_versions for delete to authenticated using (private.ws_edit(private.video_brand(video_id)));

-- comments : tout le monde (client compris) lit et écrit sur ses workspaces
drop policy if exists "comments read" on public.comments;
create policy "comments read" on public.comments for select to authenticated using (private.ws_access(private.video_brand(video_id)));
drop policy if exists "comments insert" on public.comments;
create policy "comments insert" on public.comments for insert to authenticated with check (
  author_id = (select auth.uid()) and private.ws_access(private.video_brand(video_id))
);
drop policy if exists "comments update" on public.comments;
create policy "comments update" on public.comments for update to authenticated
  using (private.ws_edit(private.video_brand(video_id)) or (author_id = (select auth.uid()) and private.ws_access(private.video_brand(video_id))))
  with check (private.ws_edit(private.video_brand(video_id)) or (author_id = (select auth.uid()) and private.ws_access(private.video_brand(video_id))));
drop policy if exists "comments delete" on public.comments;
create policy "comments delete" on public.comments for delete to authenticated
  using (private.ws_edit(private.video_brand(video_id)) or (author_id = (select auth.uid()) and private.ws_access(private.video_brand(video_id))));

-- approvals : lecture pour tous les accès, validation réservée aux rôles d'édition
drop policy if exists "approvals read" on public.approvals;
create policy "approvals read" on public.approvals for select to authenticated using (private.ws_access(private.video_brand(video_id)));
drop policy if exists "approvals insert" on public.approvals;
create policy "approvals insert" on public.approvals for insert to authenticated
  with check (user_id = (select auth.uid()) and private.ws_edit(private.video_brand(video_id)));
drop policy if exists "approvals delete" on public.approvals;
create policy "approvals delete" on public.approvals for delete to authenticated using (private.ws_edit(private.video_brand(video_id)));

-- profiles : noms visibles par les personnes qui ont un rôle (pour signer les commentaires)
drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or private.my_role() is not null);

-- storage (buckets privés videos / thumbnails)
drop policy if exists "media read" on storage.objects;
create policy "media read" on storage.objects for select to authenticated
  using (bucket_id in ('videos', 'thumbnails') and private.file_readable(name));
drop policy if exists "media upload" on storage.objects;
create policy "media upload" on storage.objects for insert to authenticated
  with check (bucket_id in ('videos', 'thumbnails') and coalesce(private.ws_edit(private.path_brand(name)), false));
drop policy if exists "media update" on storage.objects;
create policy "media update" on storage.objects for update to authenticated
  using (bucket_id in ('videos', 'thumbnails') and coalesce(private.ws_edit(private.path_brand(name)), false))
  with check (bucket_id in ('videos', 'thumbnails') and coalesce(private.ws_edit(private.path_brand(name)), false));
drop policy if exists "media delete" on storage.objects;
create policy "media delete" on storage.objects for delete to authenticated
  using (bucket_id in ('videos', 'thumbnails') and coalesce(private.ws_edit(private.path_brand(name)), false));

-- ---------- Temps réel ----------
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'memberships') then
    alter publication supabase_realtime add table public.memberships;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'workspace_assignments') then
    alter publication supabase_realtime add table public.workspace_assignments;
  end if;
end $$;
