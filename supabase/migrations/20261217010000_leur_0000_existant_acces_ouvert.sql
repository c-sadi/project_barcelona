-- Capt Review : base en accès libre (sessions anonymes Supabase, sans e-mail)
create schema if not exists private;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  full_name text check (full_name is null or length(trim(full_name)) between 1 and 60),
  created_at timestamptz not null default now()
);

create table public.brands (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 1 and 80),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.videos (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete restrict,
  campaign text check (campaign is null or length(trim(campaign)) between 1 and 80),
  title text not null check (length(trim(title)) between 1 and 160),
  status text not null default 'needs_review' check (status in ('in_progress','needs_review','changes','approved')),
  aspect text not null default '9:16' check (aspect in ('9:16','16:9','1:1','4:5')),
  due_at timestamptz,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.video_versions (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.videos(id) on delete cascade,
  number int not null check (number > 0),
  storage_path text not null,
  thumb_path text,
  duration numeric,
  width int,
  height int,
  size_bytes bigint,
  note text,
  uploaded_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (video_id, number)
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.videos(id) on delete cascade,
  version int not null,
  parent_id uuid references public.comments(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null default auth.uid(),
  time_sec numeric,
  x numeric check (x is null or x between 0 and 100),
  y numeric check (y is null or y between 0 and 100),
  body text not null check (length(body) between 1 and 5000),
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.approvals (
  video_id uuid not null references public.videos(id) on delete cascade,
  version int not null,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (video_id, version, user_id)
);

create index videos_brand_id_idx on public.videos(brand_id);
create index videos_created_by_idx on public.videos(created_by);
create index brands_created_by_idx on public.brands(created_by);
create index video_versions_uploaded_by_idx on public.video_versions(uploaded_by);
create index comments_video_id_idx on public.comments(video_id);
create index comments_parent_id_idx on public.comments(parent_id);
create index comments_author_id_idx on public.comments(author_id);
create index approvals_user_id_idx on public.approvals(user_id);

-- Profil créé automatiquement pour chaque visiteur (prénom demandé ensuite)
create or replace function private.create_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on schema private from public;
revoke execute on all functions in schema private from public;
create trigger create_profile after insert on auth.users
  for each row execute function private.create_profile();

create or replace function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end;
$$;
create trigger videos_touch before update on public.videos
  for each row execute function private.touch_updated_at();

-- Droits : tout visiteur (session anonyme) peut lire et contribuer
revoke all on public.profiles, public.brands, public.videos, public.video_versions, public.comments, public.approvals from anon;
grant select, insert, update, delete on public.profiles, public.brands, public.videos,
  public.video_versions, public.comments, public.approvals to authenticated;

alter table public.profiles enable row level security;
alter table public.brands enable row level security;
alter table public.videos enable row level security;
alter table public.video_versions enable row level security;
alter table public.comments enable row level security;
alter table public.approvals enable row level security;

create policy "visitors read profiles" on public.profiles for select to authenticated using (true);
create policy "own profile insert" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy "own profile update" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "visitors read brands" on public.brands for select to authenticated using (true);
create policy "visitors add brands" on public.brands for insert to authenticated with check (true);
create policy "visitors rename brands" on public.brands for update to authenticated using (true) with check (true);

create policy "visitors read videos" on public.videos for select to authenticated using (true);
create policy "visitors add videos" on public.videos for insert to authenticated with check (true);
create policy "visitors update videos" on public.videos for update to authenticated using (true) with check (true);
create policy "visitors delete videos" on public.videos for delete to authenticated using (true);

create policy "visitors read versions" on public.video_versions for select to authenticated using (true);
create policy "visitors add versions" on public.video_versions for insert to authenticated with check (true);
create policy "visitors update versions" on public.video_versions for update to authenticated using (true) with check (true);
create policy "visitors delete versions" on public.video_versions for delete to authenticated using (true);

create policy "visitors read comments" on public.comments for select to authenticated using (true);
create policy "visitors write own comments" on public.comments for insert to authenticated
  with check (author_id = (select auth.uid()));
create policy "visitors update comments" on public.comments for update to authenticated using (true) with check (true);
create policy "visitors delete comments" on public.comments for delete to authenticated using (true);

create policy "visitors read approvals" on public.approvals for select to authenticated using (true);
create policy "own approval" on public.approvals for insert to authenticated with check (user_id = (select auth.uid()));
create policy "remove own approval" on public.approvals for delete to authenticated using (user_id = (select auth.uid()));

-- Stockage privé (liens signés), ouvert aux visiteurs du site
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('videos', 'videos', false, 52428800, array['video/mp4','video/quicktime','video/webm','video/x-m4v']),
  ('thumbnails', 'thumbnails', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "visitors read media" on storage.objects for select to authenticated using (bucket_id in ('videos','thumbnails'));
create policy "visitors upload media" on storage.objects for insert to authenticated with check (bucket_id in ('videos','thumbnails'));
create policy "visitors update media" on storage.objects for update to authenticated
  using (bucket_id in ('videos','thumbnails')) with check (bucket_id in ('videos','thumbnails'));
create policy "visitors delete media" on storage.objects for delete to authenticated using (bucket_id in ('videos','thumbnails'));

insert into public.brands (name, created_by) values
  ('Avi Bitton', null), ('CGI', null), ('Crit', null), ('EDHEC', null), ('Elije', null),
  ('ESARC', null), ('Forvis Mazars', null), ('HETIC', null), ('IFA', null);

-- Statuts « À sous-titrer » / « Requiert validation » et suivi des sous-titres
alter table public.videos drop constraint if exists videos_status_check;
alter table public.videos add constraint videos_status_check
  check (status in ('to_subtitle','in_progress','requires_validation','needs_review','changes','approved'));
alter table public.video_versions add column if not exists subtitle_state text;

-- Temps réel : chaque visiteur voit les ajouts des autres sans recharger
alter publication supabase_realtime add table public.videos, public.video_versions, public.comments,
  public.approvals, public.brands, public.profiles;

-- Style de sous-titres par client (rempli à la création d'un client, recopié par n8n)
alter table public.brands add column if not exists style jsonb;
alter table public.brands add column if not exists style_sync text;

-- Régénération par l'assistant IA : null, pending (demandée) ou taken (prise par n8n)
alter table public.videos add column if not exists regen_state text;

-- Une seule approbation par version de vidéo ; n'importe quel visiteur peut l'annuler
create unique index if not exists approvals_one_per_version on public.approvals (video_id, version);
drop policy if exists "remove own approval" on public.approvals;
create policy "visitors remove approvals" on public.approvals for delete to authenticated using (true);
