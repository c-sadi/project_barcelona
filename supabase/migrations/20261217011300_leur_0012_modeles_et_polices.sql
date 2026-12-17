-- 0012 : modèles de styles modifiables depuis la plateforme + polices importées.
--
-- style_templates : les tuiles « Modèles » de l'éditeur de styles.
--   organization_id null = modèle commun (créé et modifié par Oncue), sinon modèle d'une agence.
--   Un modèle d'agence portant le même nom qu'un modèle commun le remplace pour cette agence.
-- Bucket « fonts » : polices importées depuis l'éditeur. Public en lecture (le robot de rendu
-- télécharge la police par son lien), écriture réservée à Oncue, founders et monteurs.
-- Idempotent et rétrocompatible.

create table if not exists public.style_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 40),
  data jsonb not null,
  position int not null default 100,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists style_templates_nom
  on public.style_templates (coalesce(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));
create index if not exists style_templates_org on public.style_templates (organization_id);

alter table public.style_templates enable row level security;
revoke all on public.style_templates from anon;
grant select, insert, update, delete on public.style_templates to authenticated;

drop policy if exists style_templates_read on public.style_templates;
create policy style_templates_read on public.style_templates for select to authenticated
  using (
    private.my_role() = 'oncue'
    or (private.my_role() in ('founder', 'monteur') and (organization_id is null or organization_id = private.my_org()))
  );

drop policy if exists style_templates_write on public.style_templates;
create policy style_templates_write on public.style_templates for all to authenticated
  using (
    private.my_role() = 'oncue'
    or (private.my_role() in ('founder', 'monteur') and organization_id = private.my_org())
  )
  with check (
    private.my_role() = 'oncue'
    or (private.my_role() in ('founder', 'monteur') and organization_id = private.my_org())
  );

create or replace function private.touch_style_template() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists style_templates_touch on public.style_templates;
create trigger style_templates_touch before update on public.style_templates
  for each row execute function private.touch_style_template();

-- Modèles communs de départ (mêmes réglages que les tuiles d'origine de l'éditeur)
insert into public.style_templates (organization_id, name, position, data, created_by) values
  (null, 'Sobre', 1, '{}'::jsonb, null),
  (null, 'Impact', 2, '{"motsAffiches":3,"police":{"font":"inter-tight-black","taille":80,"casse":"majuscules"},"position":{"verticale":60},"couleurs":{"principale":"#FFD400"},"motsCles":{"echelle":1.3},"contour":{"actif":true,"epaisseur":"epais","couleur":"#000000"},"ombre":{"active":false},"animations":{"bloc":"aucune","mot":"pop"}}'::jsonb, null),
  (null, 'Karaoké', 3, '{"motsAffiches":3,"police":{"font":"inter-bold","taille":72,"casse":"majuscules"},"couleurs":{"inactif":"#B8B8B8","principale":"#FFD400"},"contour":{"actif":true,"epaisseur":"epais","couleur":"#000000"},"ombre":{"active":false},"animations":{"bloc":"aucune","mot":"karaoke"}}'::jsonb, null),
  (null, 'Élégant', 4, '{"police":{"font":"halyard-medium","taille":58},"position":{"verticale":50},"couleurs":{"texte":"#F5F1E8","inactif":"#F5F1E8","principale":"#C9A96E","deuxieme":"#F5F1E8","troisieme":"#F5F1E8"},"ombre":{"taille":"grande"}}'::jsonb, null)
on conflict do nothing;

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'style_templates') then
    alter publication supabase_realtime add table public.style_templates;
  end if;
end $$;

-- Polices importées
insert into storage.buckets (id, name, public, file_size_limit)
values ('fonts', 'fonts', true, 20971520)
on conflict (id) do update set public = true, file_size_limit = 20971520;

drop policy if exists fonts_upload on storage.objects;
create policy fonts_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'fonts' and private.my_role() in ('oncue', 'founder', 'monteur')
              and lower(storage.extension(name)) in ('ttf', 'otf'));
