-- Initial schema for a new Supabase project.
-- Brands are client accounts. Workspaces are internal responsibility scopes;
-- each video belongs to both a brand and a workspace in the same agency.

do $$
begin
  if to_regclass('public.agencies') is not null
     or to_regclass('public.workspaces') is not null
     or to_regclass('public.profiles') is not null
     or to_regclass('public.platform_admins') is not null
     or to_regclass('public.agency_members') is not null
     or to_regclass('public.brand_members') is not null
     or to_regclass('public.brands') is not null
     or to_regclass('public.videos') is not null
     or to_regclass('public.video_versions') is not null
     or to_regclass('public.comments') is not null
     or to_regclass('public.approvals') is not null
     or to_regclass('public."Clients"') is not null
     or to_regclass('public."Jobs"') is not null then
    raise exception 'This is a fresh-project baseline. Existing application tables were found; stop and migrate them explicitly.';
  end if;
end;
$$;

create extension if not exists pgcrypto;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table public.agencies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now(),
  unique (id, name)
);
create unique index agencies_name_lower_uidx on public.agencies (lower(name));

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies (id) on delete restrict,
  name text not null,
  created_at timestamptz not null default now(),
  unique (id, agency_id),
  unique (agency_id, name)
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text check (full_name is null or length(trim(full_name)) between 1 and 60),
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.agency_members (
  agency_id uuid not null references public.agencies (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('admin', 'monteur')),
  created_at timestamptz not null default now(),
  primary key (agency_id, user_id)
);
create index agency_members_user_idx on public.agency_members (user_id);

create table public.brands (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies (id) on delete restrict,
  name text not null check (length(trim(name)) between 1 and 80),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  -- Compatibility fields consumed by the existing n8n workflow. User-facing
  -- access to these columns is deliberately withheld; see brand_styles.
  style jsonb,
  style_sync text check (style_sync is null or style_sync in ('pending', 'done')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, agency_id)
);
create unique index brands_agency_name_lower_uidx on public.brands (agency_id, lower(name));
create index brands_agency_idx on public.brands (agency_id);

create table public.brand_members (
  agency_id uuid not null,
  brand_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (brand_id, user_id),
  foreign key (brand_id, agency_id)
    references public.brands (id, agency_id) on delete cascade
);
create index brand_members_user_idx on public.brand_members (user_id);

create table public.videos (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null,
  brand_id uuid not null,
  workspace_id uuid not null,
  campaign text check (campaign is null or length(trim(campaign)) between 1 and 80),
  title text not null check (length(trim(title)) between 1 and 160),
  status text not null default 'needs_review'
    check (status in ('to_subtitle', 'in_progress', 'requires_validation', 'needs_review', 'changes', 'approved')),
  aspect text not null default '9:16' check (aspect in ('9:16', '16:9', '1:1', '4:5')),
  due_at timestamptz,
  regen_state text check (regen_state is null or regen_state in ('pending', 'taken')),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (brand_id, agency_id)
    references public.brands (id, agency_id) on delete restrict,
  foreign key (workspace_id, agency_id)
    references public.workspaces (id, agency_id) on delete restrict,
  unique (id, brand_id)
);
create index videos_agency_workspace_idx on public.videos (agency_id, workspace_id);
create index videos_brand_idx on public.videos (brand_id);
create index videos_status_idx on public.videos (status);
create index videos_created_by_idx on public.videos (created_by);

create table public.video_versions (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.videos (id) on delete cascade,
  number integer not null check (number > 0),
  storage_path text not null,
  thumb_path text,
  duration numeric,
  width integer,
  height integer,
  size_bytes bigint,
  note text,
  subtitle_state text,
  uploaded_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (video_id, number),
  unique (video_id, number, id)
);
create index video_versions_uploaded_by_idx on public.video_versions (uploaded_by);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null,
  version integer not null,
  parent_id uuid,
  author_id uuid references auth.users (id) on delete set null default auth.uid(),
  time_sec numeric,
  x numeric check (x is null or x between 0 and 100),
  y numeric check (y is null or y between 0 and 100),
  body text not null check (length(body) between 1 and 5000),
  resolved boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (video_id, version)
    references public.video_versions (video_id, number) on delete cascade,
  unique (id, video_id),
  foreign key (parent_id, video_id)
    references public.comments (id, video_id) on delete cascade
);
create index comments_video_idx on public.comments (video_id, version);
create index comments_parent_idx on public.comments (parent_id);
create index comments_author_idx on public.comments (author_id);

create table public.approvals (
  video_id uuid not null,
  version integer not null,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (video_id, version),
  foreign key (video_id, version)
    references public.video_versions (video_id, number) on delete cascade
);
create index approvals_user_idx on public.approvals (user_id);

-- Profile metadata is display-only; role assignments are never read from signup metadata.
create or replace function private.create_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (
    new.id,
    nullif(left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'), 60), '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function private.create_profile() from public, anon, authenticated;
drop trigger if exists create_profile on auth.users;
create trigger create_profile
after insert on auth.users
for each row execute function private.create_profile();

insert into public.profiles (id, full_name)
select
  u.id,
  nullif(left(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'), 60), '')
from auth.users u
on conflict (id) do nothing;

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.touch_updated_at() from public, anon, authenticated;

create trigger profiles_touch_updated_at before update on public.profiles
for each row execute function private.touch_updated_at();
create trigger brands_touch_updated_at before update on public.brands
for each row execute function private.touch_updated_at();
create trigger videos_touch_updated_at before update on public.videos
for each row execute function private.touch_updated_at();

-- Preserve the existing review workflow: a top-level human comment requests changes.
create or replace function private.set_status_on_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.parent_id is null and new.author_id is not null then
    update public.videos
       set status = 'changes', updated_at = now()
     where id = new.video_id and status not in ('changes', 'approved');
  end if;
  return new;
end;
$$;
revoke all on function private.set_status_on_comment() from public, anon, authenticated;
create trigger comments_set_status after insert on public.comments
for each row execute function private.set_status_on_comment();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('videos', 'videos', false, 52428800, array['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v']),
  ('thumbnails', 'thumbnails', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

do $$
declare table_name text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach table_name in array array['profiles', 'brands', 'videos', 'video_versions', 'comments', 'approvals']
    loop
      if not exists (
        select 1
          from pg_publication_tables
         where pubname = 'supabase_realtime'
           and schemaname = 'public'
           and tablename = table_name
      ) then
        execute format('alter publication supabase_realtime add table public.%I', table_name);
      end if;
    end loop;
  end if;
end;
$$;

-- Tables remain inaccessible through the API until the final RLS migration is applied.
alter table public.agencies enable row level security;
alter table public.workspaces enable row level security;
alter table public.profiles enable row level security;
alter table public.platform_admins enable row level security;
alter table public.agency_members enable row level security;
alter table public.brands enable row level security;
alter table public.brand_members enable row level security;
alter table public.videos enable row level security;
alter table public.video_versions enable row level security;
alter table public.comments enable row level security;
alter table public.approvals enable row level security;
revoke all on public.agencies, public.workspaces, public.profiles, public.platform_admins,
  public.agency_members, public.brands, public.brand_members, public.videos,
  public.video_versions, public.comments, public.approvals
from anon, authenticated;
