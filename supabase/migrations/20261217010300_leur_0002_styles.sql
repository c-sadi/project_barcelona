-- =============================================================================
-- 0002 — Plusieurs styles par workspace, historique, demandes de re-rendu
-- Idempotent et rétrocompatible : n'ajoute que des tables. brands.style reste
-- la source lue par n8n (le style « par défaut » y est recopié par le site).
-- =============================================================================

-- ---------------------------------------------------------------- styles
create table if not exists public.styles (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  data jsonb not null,                       -- réglages de l'éditeur (StyleV2, avec "version")
  is_default boolean not null default false, -- le style utilisé par le robot pour ce client
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists styles_brand_idx on public.styles (brand_id);
create unique index if not exists styles_one_default on public.styles (brand_id) where is_default;

drop trigger if exists styles_touch on public.styles;
create trigger styles_touch before update on public.styles
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------- historique
create table if not exists public.style_versions (
  id uuid primary key default gen_random_uuid(),
  style_id uuid not null references public.styles(id) on delete cascade,
  name text not null,
  data jsonb not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists style_versions_style_idx on public.style_versions (style_id, created_at desc);

-- Chaque création ou modification des réglages ajoute une version (écrite par la base, pas par le site)
create or replace function private.style_snapshot() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.data is distinct from old.data then
    insert into public.style_versions (style_id, name, data, created_by)
    values (new.id, new.name, new.data, auth.uid());
  end if;
  return new;
end;
$$;
drop trigger if exists styles_snapshot on public.styles;
create trigger styles_snapshot after insert or update on public.styles
  for each row execute function private.style_snapshot();

-- ---------------------------------------------------------------- demandes de re-rendu
-- Demande « appliquer ce style et refaire le rendu » d'une vidéo.
-- Le workflow principal de n8n ne les traite pas encore (voir docs/styles.md).
create table if not exists public.rerender_requests (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.videos(id) on delete cascade,
  style_id uuid references public.styles(id) on delete set null,
  state text not null default 'pending' check (state in ('pending', 'taken', 'done', 'failed', 'cancelled')),
  requested_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists rerender_one_open on public.rerender_requests (video_id) where state in ('pending', 'taken');

drop trigger if exists rerender_touch on public.rerender_requests;
create trigger rerender_touch before update on public.rerender_requests
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------- droits
revoke all on public.styles, public.style_versions, public.rerender_requests from anon;
grant select, insert, update, delete on public.styles to authenticated;
grant select on public.style_versions to authenticated;
grant select, insert, update on public.rerender_requests to authenticated;

alter table public.styles enable row level security;
alter table public.style_versions enable row level security;
alter table public.rerender_requests enable row level security;

drop policy if exists "styles read" on public.styles;
create policy "styles read" on public.styles for select to authenticated
  using (private.ws_access(brand_id));
drop policy if exists "styles insert" on public.styles;
create policy "styles insert" on public.styles for insert to authenticated
  with check (private.ws_edit(brand_id));
drop policy if exists "styles update" on public.styles;
create policy "styles update" on public.styles for update to authenticated
  using (private.ws_edit(brand_id)) with check (private.ws_edit(brand_id));
drop policy if exists "styles delete" on public.styles;
create policy "styles delete" on public.styles for delete to authenticated
  using (private.ws_edit(brand_id) and not is_default);

drop policy if exists "style versions read" on public.style_versions;
create policy "style versions read" on public.style_versions for select to authenticated
  using (exists (select 1 from public.styles s where s.id = style_id and private.ws_access(s.brand_id)));

drop policy if exists "rerender read" on public.rerender_requests;
create policy "rerender read" on public.rerender_requests for select to authenticated
  using (private.ws_access(private.video_brand(video_id)));
drop policy if exists "rerender insert" on public.rerender_requests;
create policy "rerender insert" on public.rerender_requests for insert to authenticated
  with check (
    state = 'pending'
    and private.ws_edit(private.video_brand(video_id))
    -- jamais les vidéos de démo (elles ne passent pas par le robot)
    and not exists (select 1 from public.videos v where v.id = video_id and v.is_demo)
  );
-- Le site ne peut qu'annuler une demande encore en attente
drop policy if exists "rerender cancel" on public.rerender_requests;
create policy "rerender cancel" on public.rerender_requests for update to authenticated
  using (state = 'pending' and private.ws_edit(private.video_brand(video_id)))
  with check (state = 'cancelled');
