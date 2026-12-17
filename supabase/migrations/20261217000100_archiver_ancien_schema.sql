-- =====================================================================
-- Passage à la structure du site Oncue : mise de côté de l'ancienne structure.
--
-- RIEN N'EST SUPPRIMÉ : les anciennes tables (agences, workspaces, marques, vidéos, commentaires…)
-- et leurs données sont déplacées telles quelles dans le schéma « ancien ». Elles ne sont plus
-- lisibles par les comptes du site (ni par l'API) ; seule la clé secrète (service) y a accès.
-- Les fichiers du stockage ne bougent pas : les nouvelles tables pointent vers les mêmes chemins.
--
-- Ce qui est retiré de l'ancienne structure (parce que la nouvelle recrée les mêmes noms) :
--   - les déclencheurs des anciennes tables (dont create_profile sur auth.users) ;
--   - les règles d'accès des anciennes tables et du stockage (video_media_*) ;
--   - les anciennes fonctions du schéma private (déplacées, elles aussi, dans « ancien »).
--
-- Rejouable : ne fait rien si l'ancienne structure a déjà été mise de côté.
-- =====================================================================

create schema if not exists ancien;
revoke all on schema ancien from public, anon, authenticated;
grant usage on schema ancien to service_role;

do $$
declare
  tables text[] := array['agencies', 'agency_members', 'approvals', 'brand_members', 'brand_style_versions',
                         'brand_styles', 'brands', 'comments', 'corrections', 'glossary_terms', 'llm_calls',
                         'pipeline_runs', 'platform_admins', 'profiles', 'prompt_rule_versions', 'prompt_rules',
                         'video_versions', 'videos', 'workspaces'];
  vues text[] := array['commentaires_par_video', 'llm_quota_du_jour'];
  t text;
  r record;
begin
  -- L'ancienne structure se reconnaît à la table des agences (absente de la nouvelle).
  if to_regclass('public.agencies') is null then
    raise notice 'Ancienne structure déjà mise de côté : rien à faire.';
    return;
  end if;

  -- 1. Règles d'accès du stockage qui appellent les anciennes fonctions
  drop policy if exists video_media_read on storage.objects;
  drop policy if exists video_media_add on storage.objects;
  drop policy if exists video_media_update on storage.objects;
  drop policy if exists video_media_remove on storage.objects;

  -- 2. Profil créé à l'inscription : la nouvelle structure recrée ce déclencheur
  drop trigger if exists create_profile on auth.users;

  -- 3. Vues, puis tables : déclencheurs et règles retirés, accès fermé, temps réel coupé, déplacement
  foreach t in array vues loop
    if to_regclass('public.' || t) is not null and to_regclass('ancien.' || t) is null then
      execute format('alter view public.%I set schema ancien', t);
      execute format('revoke all on ancien.%I from public, anon, authenticated', t);
    end if;
  end loop;

  foreach t in array tables loop
    continue when to_regclass('public.' || t) is null or to_regclass('ancien.' || t) is not null;
    for r in select tgname from pg_trigger where tgrelid = ('public.' || t)::regclass and not tgisinternal loop
      execute format('drop trigger %I on public.%I', r.tgname, t);
    end loop;
    for r in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', r.policyname, t);
    end loop;
    if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime drop table public.%I', t);
    end if;
    execute format('alter table public.%I set schema ancien', t);
    execute format('revoke all on ancien.%I from public, anon, authenticated', t);
    execute format('grant all on ancien.%I to service_role', t);
  end loop;

  -- 4. Anciennes fonctions (schéma private et restaurations publiques) : déplacées, pas supprimées
  for r in
    select p.oid::regprocedure as fn, p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where (n.nspname = 'private')
        or (n.nspname = 'public' and p.proname in ('restore_brand_style', 'restore_prompt_rule'))
  loop
    if not exists (select 1 from pg_proc p2 join pg_namespace n2 on n2.oid = p2.pronamespace
                    where n2.nspname = 'ancien' and p2.proname = r.proname) then
      execute format('alter function %s set schema ancien', r.fn);
      execute format('revoke all on function ancien.%s from public, anon, authenticated',
                     regexp_replace(r.fn::text, '^[^.]*\.', ''));
    end if;
  end loop;
end $$;

-- Nouvelles fonctions des migrations suivantes : le schéma private reste fermé au public
revoke all on schema private from public;
