-- Suivi des publications : une vidéo approuvée a été publiée sur un réseau (YouTube, TikTok, Instagram, LinkedIn),
-- marquée à la main depuis la fenêtre « Publier » du site (le site ne publie rien lui-même).
create table if not exists public.publications (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null,
  version integer not null,
  reseau text not null check (reseau in ('youtube', 'tiktok', 'instagram', 'linkedin')),
  lien text check (lien is null or (lien ~* '^https://\S+$' and length(lien) <= 500)),
  publie_par uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (video_id, version) references public.video_versions (video_id, number) on delete cascade
);
create index if not exists publications_video_idx on public.publications (video_id);

alter table public.publications enable row level security;
grant select, insert, delete on public.publications to authenticated;
grant select, insert, update, delete on public.publications to service_role;

-- Lecture et ajout pour toute personne qui a accès à la vidéo (client compris : il publie sur ses propres comptes)
drop policy if exists "publications read" on public.publications;
create policy "publications read" on public.publications for select to authenticated
  using (private.ws_access(private.video_brand(video_id)));
drop policy if exists "publications insert" on public.publications;
create policy "publications insert" on public.publications for insert to authenticated
  with check (publie_par = (select auth.uid()) and private.ws_access(private.video_brand(video_id)));
-- Retrait : par la personne qui l'a marquée, ou par un rôle d'édition
drop policy if exists "publications delete" on public.publications;
create policy "publications delete" on public.publications for delete to authenticated
  using (private.ws_edit(private.video_brand(video_id))
         or (publie_par = (select auth.uid()) and private.ws_access(private.video_brand(video_id))));
