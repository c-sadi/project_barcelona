-- 0013 : glossaire et mémoire des agents IA, gérés depuis la plateforme.
--
-- glossary_terms : mots à écrire exactement ainsi dans les sous-titres (noms de marque, produits, sigles...).
--   brand_id null = le mot vaut pour toutes les marques de l'agence ; sinon pour une seule marque.
-- agent_memories : améliorations demandées que les agents doivent retenir.
--   Créées par l'agent « retours » quand un commentaire exprime une préférence durable (source = commentaire),
--   ou ajoutées à la main (source = manuel). active = false : gardée mais plus envoyée aux agents.
-- public.agent_context(video, code) : ce que n8n envoie aux agents (glossaire + mémoire de la marque).
--   Réservée au rôle service (n8n) : ni anon ni les comptes connectés ne peuvent l'appeler.
-- Lecture et écriture : Oncue, founders de l'agence, monteurs (agence entière ou marques qui leur sont confiées).
-- Les clients n'y ont pas accès. Idempotent et rétrocompatible : aucune table existante n'est modifiée.

create table if not exists public.glossary_terms (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  brand_id uuid references public.brands(id) on delete cascade,
  term text not null check (length(trim(term)) between 1 and 80),
  note text check (note is null or length(note) <= 200),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists glossary_terms_unique
  on public.glossary_terms (organization_id, coalesce(brand_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(trim(term)));
create index if not exists glossary_terms_brand on public.glossary_terms (brand_id);

create table if not exists public.agent_memories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  brand_id uuid references public.brands(id) on delete cascade,
  lesson text not null check (length(trim(lesson)) between 3 and 300),
  source text not null default 'manuel' check (source in ('manuel', 'commentaire')),
  comment_id uuid references public.comments(id) on delete set null,
  video_id uuid references public.videos(id) on delete set null,
  active boolean not null default true,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists agent_memories_unique
  on public.agent_memories (organization_id, coalesce(brand_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(trim(lesson)));
create index if not exists agent_memories_brand on public.agent_memories (brand_id);

-- La marque doit appartenir à l'agence de la ligne
create or replace function private.check_agent_scope() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.brand_id is not null and not exists (
    select 1 from public.brands b where b.id = new.brand_id and b.organization_id = new.organization_id) then
    raise exception 'Cette marque n''appartient pas à cette agence.';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists glossary_terms_scope on public.glossary_terms;
create trigger glossary_terms_scope before insert or update on public.glossary_terms
  for each row execute function private.check_agent_scope();
drop trigger if exists agent_memories_scope on public.agent_memories;
create trigger agent_memories_scope before insert or update on public.agent_memories
  for each row execute function private.check_agent_scope();

-- Droits : même règle pour les deux tables
create or replace function private.agent_scope_ok(org uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case private.my_role()
    when 'oncue' then true
    when 'founder' then org = private.my_org()
    when 'monteur' then org = private.my_org() and (b is null or private.ws_access(b))
    else false end
$$;
grant execute on function private.agent_scope_ok(uuid, uuid) to authenticated;
revoke execute on function private.agent_scope_ok(uuid, uuid) from anon, public;

do $$
declare t text;
begin
  foreach t in array array['glossary_terms', 'agent_memories'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_access', t);
    execute format('create policy %I on public.%I for all to authenticated
                      using (private.agent_scope_ok(organization_id, brand_id))
                      with check (private.agent_scope_ok(organization_id, brand_id))', t || '_access', t);
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Contexte envoyé aux agents par n8n. La marque est trouvée par la vidéo, sinon par le code du client du robot
-- (nom de la marque sans accents, espaces ni ponctuation, comme le fait n8n en créant le client).
create or replace function public.agent_context(p_video uuid default null, p_code text default null)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with marque as (
    select b.id, b.organization_id from public.videos v join public.brands b on b.id = v.brand_id
     where v.id = p_video
    union all
    select b.id, b.organization_id from public.brands b
     where p_video is null and p_code is not null
       and lower(regexp_replace(translate(b.name,
             'àâäáãåçéèêëíìîïñóòôöõúùûüýÿÀÂÄÁÃÅÇÉÈÊËÍÌÎÏÑÓÒÔÖÕÚÙÛÜÝ',
             'aaaaaaceeeeiiiinooooouuuuyyAAAAAACEEEEIIIINOOOOOUUUUY'), '[^a-zA-Z0-9]+', '', 'g')) = lower(p_code)
    limit 1
  )
  select coalesce((select jsonb_build_object(
    'brand_id', m.id,
    'organization_id', m.organization_id,
    'glossaire', coalesce((
      select jsonb_agg(jsonb_build_object('ecrire', g.term, 'note', g.note) order by g.brand_id nulls last, lower(g.term))
        from public.glossary_terms g
       where g.organization_id = m.organization_id and (g.brand_id is null or g.brand_id = m.id)), '[]'::jsonb),
    'lecons', coalesce((
      select jsonb_agg(x.lesson order by x.created_at)
        from (select a.lesson, a.created_at from public.agent_memories a
               where a.organization_id = m.organization_id and a.active
                 and (a.brand_id is null or a.brand_id = m.id)
               order by a.created_at desc limit 40) x), '[]'::jsonb))
  from marque m), '{"brand_id": null, "glossaire": [], "lecons": []}'::jsonb)
$$;
revoke execute on function public.agent_context(uuid, text) from public, anon, authenticated;
grant execute on function public.agent_context(uuid, text) to service_role;
