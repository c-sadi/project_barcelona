-- Plateforme Oncue : ce que le moteur Python (oncue/, lancé dans GitHub Actions avec la clé secrète)
-- suppose côté site. Statuts (échec, démo, états de traitement), style au format « pack » {style, skill_md},
-- journal des erreurs, cloche de notifications (« Relancer », choix pour une marque inconnue),
-- mémoire des agents, agent_context(). Rejouable, sans perte de données ; les règles RLS existantes
-- ne sont pas élargies.

-- ---------------------------------------------------------------------------
-- 1. Statuts et états de traitement
-- ---------------------------------------------------------------------------
alter table public.videos drop constraint if exists videos_status_check;
alter table public.videos add constraint videos_status_check
  check (status in ('to_subtitle', 'in_progress', 'requires_validation', 'needs_review', 'changes', 'approved', 'failed'));

alter table public.videos drop constraint if exists videos_regen_state_check;
alter table public.videos add constraint videos_regen_state_check
  check (regen_state is null or regen_state in ('pending', 'taken', 'done'));

alter table public.videos add column if not exists is_demo boolean not null default false;

-- attente_marque : la marque n'a pas de style, l'équipe choisit dans la cloche ; arrete : génération arrêtée.
alter table public.video_versions drop constraint if exists video_versions_subtitle_state_check;
alter table public.video_versions add constraint video_versions_subtitle_state_check
  check (subtitle_state is null or subtitle_state in ('pending', 'taken', 'done', 'attente_marque', 'arrete'));

alter table public.brands drop constraint if exists brands_style_sync_check;
alter table public.brands add constraint brands_style_sync_check
  check (style_sync is null or style_sync in ('pending', 'update_pending', 'done', 'introuvable'));

-- L'équipe voit où en est la synchro du style (pas le style brut du robot).
grant select (style_sync) on public.brands to authenticated;

-- Quand le moteur réserve une version, la vidéo passe « en cours ».
create or replace function private.version_prise_en_charge()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.subtitle_state = 'taken' and old.subtitle_state is distinct from 'taken' then
    update public.videos
       set status = 'in_progress'
     where id = new.video_id and status in ('to_subtitle', 'failed');
  end if;
  return new;
end;
$$;
drop trigger if exists video_versions_prise_en_charge on public.video_versions;
create trigger video_versions_prise_en_charge after update of subtitle_state on public.video_versions
for each row execute function private.version_prise_en_charge();

-- ---------------------------------------------------------------------------
-- 2. Style des marques : brands.style = {"style": {...}, "skill_md": "..."}
--    style_sync : pending (nouvelle marque, client robot à créer au premier import), update_pending (à recopier
--    dans Clients.style), done, introuvable (aucun client robot ne correspond au nom de la marque).
-- ---------------------------------------------------------------------------
create or replace function private.style_du_pack(p jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select private.jsonb_deplier(private.jsonb_deplier(p) -> 'style');
$$;

create or replace function private.client_robot_existe(p_nom text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public."Clients" c
     where lower(c.code) <> 'default'
       and (lower(c.code) = lower(p_nom)
            or private.normaliser(c.code) = private.normaliser(p_nom)
            or private.normaliser(c.nom) = private.normaliser(p_nom))
  );
$$;

-- Un style envoyé en texte JSON est déplié en objet.
create or replace function private.brands_normaliser_style()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.style := private.jsonb_deplier(new.style);
  return new;
end;
$$;
drop trigger if exists brands_normaliser_style on public.brands;
create trigger brands_normaliser_style before insert or update of style on public.brands
for each row execute function private.brands_normaliser_style();

create or replace function private.sync_brand_style()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_version integer;
  marque public.brands%rowtype;
begin
  if tg_op = 'INSERT' or new.style is distinct from old.style then
    select coalesce(max(version), 0) + 1
      into next_version
      from public.brand_style_versions
     where brand_id = new.brand_id;

    insert into public.brand_style_versions (brand_id, version, style, author_id)
    values (new.brand_id, next_version, new.style, new.updated_by);
  end if;

  select * into marque from public.brands where id = new.brand_id;
  -- Style recopié depuis le robot : déjà identique, rien à renvoyer.
  if marque.style is not null and private.style_du_pack(marque.style) is not distinct from new.style then
    return new;
  end if;

  update public.brands
     set style = jsonb_build_object('style', new.style,
                                    'skill_md', coalesce(private.jsonb_deplier(marque.style) ->> 'skill_md', '')),
         style_sync = case
                        when marque.style_sync in ('done', 'update_pending', 'introuvable')
                          or private.client_robot_existe(marque.name) then 'update_pending'
                        else 'pending'
                      end
   where id = new.brand_id;
  return new;
end;
$$;

-- « Reprendre le style du robot » (synchro des styles) : l'éditeur du site part du vrai style.
create or replace function private.reprendre_style_robot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare s jsonb;
begin
  s := private.style_du_pack(new.style);
  if new.style_sync = 'done' and s is not null and jsonb_typeof(s) = 'object' then
    insert into public.brand_styles (brand_id, style, updated_by)
    values (new.id, s, null)
    on conflict (brand_id) do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists brands_reprendre_style_robot on public.brands;
create trigger brands_reprendre_style_robot after update of style on public.brands
for each row execute function private.reprendre_style_robot();

-- ---------------------------------------------------------------------------
-- 3. Journal des erreurs (écrit par le moteur) et cloche de notifications
-- ---------------------------------------------------------------------------
create table if not exists public.pipeline_errors (
  id bigint generated by default as identity primary key,
  source text not null default 'moteur',
  workflow text,
  step text,
  message text,
  link text,
  video_id uuid references public.videos (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists pipeline_errors_video_idx on public.pipeline_errors (video_id, created_at desc);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  agency_id uuid references public.agencies (id) on delete cascade,
  video_id uuid references public.videos (id) on delete cascade,
  error_id bigint references public.pipeline_errors (id) on delete set null,
  kind text not null check (kind in ('echec_sous_titres', 'echec_regeneration', 'echec_style', 'marque_inconnue')),
  title text not null,
  body text,
  read_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_video_idx on public.notifications (video_id);

alter table public.pipeline_errors enable row level security;
alter table public.notifications enable row level security;
revoke all on public.pipeline_errors, public.notifications from public, anon, authenticated;
grant select on public.pipeline_errors to authenticated;
grant select, update (read_at) on public.notifications to authenticated;
grant all privileges on public.pipeline_errors, public.notifications to service_role;

drop policy if exists pipeline_errors_team_read on public.pipeline_errors;
create policy pipeline_errors_team_read on public.pipeline_errors
for select to authenticated
using (
  (video_id is not null and private.can_manage_video(video_id))
  or (video_id is null and private.is_platform_admin())
);

drop policy if exists notifications_own_read on public.notifications;
create policy notifications_own_read on public.notifications
for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists notifications_own_update on public.notifications;
create policy notifications_own_update on public.notifications
for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- Une erreur liée à une vidéo : statut « échec » et une notification par membre de l'équipe de l'agence.
-- Les e-mails d'alerte partent ensuite du moteur Python (adresses : destinataires_alerte).
create or replace function private.signaler_echec()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.videos%rowtype;
  marque text;
  dernier_job text;
  derniere_revision integer;
  type_echec text;
  titre text;
begin
  if new.video_id is null then
    return new;
  end if;
  select * into v from public.videos where id = new.video_id;
  if not found then
    return new;
  end if;
  if v.status <> 'approved' then
    update public.videos set status = 'failed' where id = v.id;
  end if;
  -- Une alerte suffit : pas de doublon tant qu'une alerte récente de cette vidéo est ouverte.
  if exists (select 1 from public.notifications n
              where n.video_id = v.id and n.resolved_at is null and n.kind <> 'marque_inconnue'
                and n.created_at > now() - interval '10 minutes') then
    return new;
  end if;

  select b.name into marque from public.brands b where b.id = v.brand_id;
  select j.job_id, j.revision into dernier_job, derniere_revision
    from public."Jobs" j
   where j.platform_video_id = v.id::text
   order by coalesce(j.dispatched_at, j.created_at) desc
   limit 1;
  type_echec := case
                  when dernier_job like 'style-%' then 'echec_style'
                  when coalesce(derniere_revision, 0) > 0 then 'echec_regeneration'
                  else 'echec_sous_titres'
                end;
  titre := case type_echec
             when 'echec_sous_titres' then 'Échec du sous-titrage'
             when 'echec_style' then 'Échec du nouveau style'
             else 'Échec de la nouvelle version'
           end;

  insert into public.notifications (user_id, agency_id, video_id, error_id, kind, title, body)
  select m.user_id, v.agency_id, v.id, new.id, type_echec, titre,
         v.title || coalesce(' (' || marque || ')', '')
    from public.agency_members m
   where m.agency_id = v.agency_id and m.role in ('admin', 'monteur');
  return new;
end;
$$;
drop trigger if exists pipeline_errors_signaler on public.pipeline_errors;
create trigger pipeline_errors_signaler after insert on public.pipeline_errors
for each row execute function private.signaler_echec();

-- Destinataires des e-mails d'alerte d'une vidéo (founders = admins de l'agence, monteurs) et de quoi
-- composer le message. Réservé au moteur (clé secrète).
create or replace function public.destinataires_alerte(p_video uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'notification', (select jsonb_build_object('kind', n.kind, 'video_id', n.video_id)
                       from public.notifications n
                      where n.video_id = p_video
                      order by n.created_at desc limit 1),
    'infos', (select jsonb_build_object('video', v.title, 'client', b.name)
                from public.videos v join public.brands b on b.id = v.brand_id
               where v.id = p_video),
    'destinataires', coalesce((
      select jsonb_agg(jsonb_build_object('email', u.email,
                                          'role', case m.role when 'admin' then 'founder' else m.role end))
        from public.videos v
        join public.agency_members m on m.agency_id = v.agency_id and m.role in ('admin', 'monteur')
        join auth.users u on u.id = m.user_id
       where v.id = p_video and u.email is not null), '[]'::jsonb));
$$;
revoke all on function public.destinataires_alerte(uuid) from public, anon, authenticated;
grant execute on function public.destinataires_alerte(uuid) to service_role;

-- Bouton « Relancer » de la cloche. Remet la vidéo en file d'attente et dit au site quel traitement lancer :
--   sous_titres et regeneration → moteur « plateforme » ; style → moteur « style » (avec video_id).
create or replace function public.relancer_alerte(p_notification uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  n public.notifications%rowtype;
  v public.videos%rowtype;
  action text;
  derniere integer;
begin
  select * into n from public.notifications where id = p_notification and user_id = (select auth.uid());
  if not found or n.video_id is null or n.kind = 'marque_inconnue' then
    raise exception 'Alerte introuvable' using errcode = 'P0002';
  end if;
  if not private.can_manage_video(n.video_id) then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  select * into v from public.videos where id = n.video_id;
  select max(number) into derniere from public.video_versions where video_id = v.id;

  if n.kind = 'echec_sous_titres' then
    update public.video_versions set subtitle_state = 'pending'
     where video_id = v.id and number = derniere;
    update public.videos set status = 'to_subtitle', regen_state = null where id = v.id;
    action := 'sous_titres';
  elsif n.kind = 'echec_regeneration' and exists (
          select 1 from public.comments c
           where c.video_id = v.id and c.parent_id is null and not c.resolved) then
    update public.videos set status = 'changes', regen_state = 'pending' where id = v.id;
    action := 'regeneration';
  else
    update public.videos set status = 'requires_validation', regen_state = null where id = v.id;
    action := 'style';
  end if;

  update public.notifications set resolved_at = now(), read_at = coalesce(read_at, now())
   where video_id = v.id and resolved_at is null and kind <> 'marque_inconnue';
  return jsonb_build_object('action', action, 'video_id', v.id, 'brand_id', v.brand_id);
end;
$$;
revoke all on function public.relancer_alerte(uuid) from public, anon;
grant execute on function public.relancer_alerte(uuid) to authenticated;

-- Marque sans style : le moteur met la version en attente et prévient l'équipe ; la cloche propose
-- continuer (style par défaut), creer (nouveau style à partir du style par défaut) ou arreter.
create table if not exists public.decisions_marque (
  video_id uuid primary key references public.videos (id) on delete cascade,
  action text not null check (action in ('continuer', 'creer', 'arreter')),
  nom text,
  alias text[] not null default '{}',
  couleur text check (couleur is null or couleur ~ '^#[0-9a-fA-F]{6}$'),
  decided_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.decisions_marque enable row level security;
revoke all on public.decisions_marque from public, anon, authenticated;
grant select on public.decisions_marque to authenticated;
grant all privileges on public.decisions_marque to service_role;
drop policy if exists decisions_marque_team_read on public.decisions_marque;
create policy decisions_marque_team_read on public.decisions_marque
for select to authenticated using (private.can_manage_video(video_id));

create or replace function public.decider_marque(
  p_notification uuid, p_action text, p_nom text default null, p_alias text default null, p_couleur text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  n public.notifications%rowtype;
  choix text := lower(coalesce(p_action, ''));
begin
  select * into n from public.notifications
   where id = p_notification and user_id = (select auth.uid()) and kind = 'marque_inconnue';
  if not found then
    raise exception 'Alerte introuvable' using errcode = 'P0002';
  end if;
  if not private.can_manage_video(n.video_id) then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  if choix not in ('continuer', 'creer', 'arreter') then
    raise exception 'Choix invalide' using errcode = '22023';
  end if;
  -- Création demandée sans nom de marque : on continue avec le style par défaut plutôt que de bloquer.
  if choix = 'creer' and coalesce(trim(p_nom), '') = '' then
    choix := 'continuer';
  end if;

  insert into public.decisions_marque (video_id, action, nom, alias, couleur, decided_by)
  values (n.video_id, choix, nullif(trim(p_nom), ''),
          coalesce(array(select trim(x) from unnest(regexp_split_to_array(coalesce(p_alias, ''), '[,;]+')) x
                          where trim(x) <> ''), '{}'),
          case when p_couleur ~ '^#[0-9a-fA-F]{6}$' then p_couleur end,
          (select auth.uid()))
  on conflict (video_id) do update
    set action = excluded.action, nom = excluded.nom, alias = excluded.alias,
        couleur = excluded.couleur, decided_by = excluded.decided_by, created_at = now();

  update public.video_versions
     set subtitle_state = case when choix = 'arreter' then 'arrete' else 'pending' end
   where video_id = n.video_id and subtitle_state = 'attente_marque';
  update public.notifications set resolved_at = now(), read_at = coalesce(read_at, now())
   where video_id = n.video_id and kind = 'marque_inconnue' and resolved_at is null;
  return jsonb_build_object('action', case when choix = 'arreter' then 'aucune' else 'sous_titres' end,
                            'video_id', n.video_id);
end;
$$;
revoke all on function public.decider_marque(uuid, text, text, text, text) from public, anon;
grant execute on function public.decider_marque(uuid, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Mémoire des agents (page « Agents IA ») et contexte lu par le moteur
-- ---------------------------------------------------------------------------
create table if not exists public.agent_memories (
  id bigint generated by default as identity primary key,
  organization_id uuid not null references public.agencies (id) on delete cascade,
  brand_id uuid references public.brands (id) on delete cascade,
  lesson text not null check (length(trim(lesson)) between 3 and 300),
  source text not null default 'commentaire' check (source in ('commentaire', 'manuel')),
  comment_id uuid references public.comments (id) on delete set null,
  video_id uuid references public.videos (id) on delete set null,
  active boolean not null default true,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists agent_memories_scope_idx on public.agent_memories (organization_id, brand_id) where active;

alter table public.agent_memories enable row level security;
revoke all on public.agent_memories from public, anon, authenticated;
grant select, delete on public.agent_memories to authenticated;
grant insert (organization_id, brand_id, lesson, source, created_by) on public.agent_memories to authenticated;
grant update (lesson, active) on public.agent_memories to authenticated;
grant all privileges on public.agent_memories to service_role;

drop policy if exists agent_memories_team on public.agent_memories;
create policy agent_memories_team on public.agent_memories
for all to authenticated
using (
  private.can_access_agency(organization_id)
  and (brand_id is null or private.can_manage_brand(brand_id))
)
with check (
  private.can_access_agency(organization_id)
  and (brand_id is null or private.can_manage_brand(brand_id))
  and source = 'manuel'
  and (created_by is null or created_by = (select auth.uid()))
);

-- Leçons internes des agents (erreurs relevées par le contrôle qualité), lues avant chaque sous-titrage.
create table if not exists public.agent_lecons (
  id bigint generated by default as identity primary key,
  agent text not null,
  client text not null default '',
  lecon text not null,
  source text,
  created_at timestamptz not null default now()
);
create index if not exists agent_lecons_agent_idx on public.agent_lecons (agent, created_at desc);
alter table public.agent_lecons enable row level security;
revoke all on public.agent_lecons from public, anon, authenticated;
grant all privileges on public.agent_lecons to service_role;

grant usage, select on all sequences in schema public to service_role;

-- Glossaire actif + consignes (mémoire des agents et règles validées) d'une marque.
-- Retour : {organization_id, brand_id, glossaire: [{ecrire, note}], lecons: [texte]}.
create or replace function public.agent_context(p_video uuid default null, p_code text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare b public.brands%rowtype;
begin
  if p_video is not null then
    select br.* into b from public.videos v join public.brands br on br.id = v.brand_id where v.id = p_video;
  end if;
  if b.id is null and coalesce(p_code, '') <> '' then
    select * into b from public.brands
     where upper(name) = upper(p_code) or private.normaliser(name) = private.normaliser(p_code)
     order by created_at
     limit 1;
  end if;
  if b.id is null then
    return jsonb_build_object('organization_id', null, 'brand_id', null, 'glossaire', '[]'::jsonb, 'lecons', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'organization_id', b.agency_id,
    'brand_id', b.id,
    'glossaire', coalesce((
      select jsonb_agg(jsonb_build_object('ecrire', g.term, 'note', coalesce(g.note, '')) order by g.term)
        from public.glossary_terms g
       where g.brand_id = b.id and g.status = 'active'), '[]'::jsonb),
    'lecons', coalesce((
      select jsonb_agg(x.texte order by x.quand)
        from (select m.lesson as texte, m.created_at as quand
                from public.agent_memories m
               where m.active and m.organization_id = b.agency_id and (m.brand_id is null or m.brand_id = b.id)
              union all
              select r.text, r.created_at
                from public.prompt_rules r
               where r.brand_id = b.id and r.status = 'active') x), '[]'::jsonb));
end;
$$;
revoke all on function public.agent_context(uuid, text) from public, anon, authenticated;
grant execute on function public.agent_context(uuid, text) to service_role;

revoke all on function private.version_prise_en_charge(), private.style_du_pack(jsonb),
  private.client_robot_existe(text), private.brands_normaliser_style(), private.sync_brand_style(),
  private.reprendre_style_robot(), private.signaler_echec() from public, anon, authenticated;
