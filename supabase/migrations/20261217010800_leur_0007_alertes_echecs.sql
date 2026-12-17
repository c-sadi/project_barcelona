-- [Copie adaptée pour project_barcelona] Les appels aux webhooks n8n d'origine sont remplacés par
-- private.prevenir_moteur / private.envoyer_alerte (moteur Python, migration 20261217000200).
-- Le reste du fichier est identique à l'original.
-- 0007 : alertes en cas d'échec du sous-titrage ou d'une nouvelle version.
--
-- 1. public.pipeline_errors : journal des erreurs, rempli par n8n (erreur d'un workflow, échec du robot,
--    blocage détecté par n8n) et par la surveillance ci-dessous. Lecture et écriture réservées au service.
-- 2. public.notifications : une alerte par échec, avec la cause et la façon de corriger.
--    Visible par Oncue, les founders de l'agence et les monteurs affectés au workspace (cloche du site).
--    Chaque nouvelle alerte prévient n8n (pg_net), qui envoie l'e-mail aux founders et monteurs concernés.
-- 3. Surveillance (pg_cron, toutes les 2 minutes) : une vidéo « en cours » depuis plus de 10 minutes
--    sans réponse est signalée, même si aucune erreur n'a été remontée.
-- 4. public.retry_video(v) : bouton « Relancer » des alertes (founder, monteur, Oncue).
--
-- Le pipeline existant n'est pas modifié : aucune colonne retirée, aucun statut changé.
-- Ajout rétrocompatible : videos.regen_since (début de la régénération en cours).
-- Idempotent.

create extension if not exists pg_cron;

-- ---------- Début de la régénération en cours ----------
alter table public.videos add column if not exists regen_since timestamptz;

create or replace function private.stamp_regen_since() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.regen_state is distinct from old.regen_state and new.regen_state = 'pending' then
    new.regen_since = now();
  end if;
  return new;
end $$;

drop trigger if exists videos_regen_since on public.videos;
create trigger videos_regen_since before update of regen_state on public.videos
  for each row execute function private.stamp_regen_since();

-- ---------- Journal des erreurs ----------
create table if not exists public.pipeline_errors (
  id uuid primary key default gen_random_uuid(),
  video_id uuid references public.videos(id) on delete cascade,
  source text not null default 'n8n' check (source in ('n8n', 'robot', 'surveillance')),
  workflow text,
  step text,
  message text,
  link text,
  created_at timestamptz not null default now()
);
alter table public.pipeline_errors enable row level security;
revoke all on public.pipeline_errors from anon, authenticated;
create index if not exists pipeline_errors_video on public.pipeline_errors (video_id, created_at desc);

-- ---------- Alertes ----------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  brand_id uuid references public.brands(id) on delete cascade,
  video_id uuid references public.videos(id) on delete cascade,
  kind text not null check (kind in ('echec_sous_titres', 'echec_version')),
  title text not null,
  reason text not null,
  fix text not null,
  details text,
  error_id uuid references public.pipeline_errors(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists notifications_video on public.notifications (video_id, created_at desc);
create index if not exists notifications_brand on public.notifications (brand_id, created_at desc);
alter table public.notifications enable row level security;
revoke all on public.notifications from anon;
grant select on public.notifications to authenticated;
drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications for select to authenticated
  using (private.my_role() in ('oncue', 'founder', 'monteur') and private.ws_access(brand_id));

-- Alertes lues, par personne
create table if not exists public.notification_reads (
  notification_id uuid not null references public.notifications(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notification_id, user_id)
);
alter table public.notification_reads enable row level security;
revoke all on public.notification_reads from anon;
grant select, insert, delete on public.notification_reads to authenticated;
drop policy if exists notification_reads_own on public.notification_reads;
create policy notification_reads_own on public.notification_reads for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid())
    and exists (select 1 from public.notifications n where n.id = notification_id));

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

-- ---------- Vidéo en cours de traitement ? ----------
-- kind : echec_sous_titres (1er sous-titrage) ou echec_version (nouvelle version / régénération)
create or replace function private.video_busy(v uuid)
returns table (kind text, since timestamptz)
language sql stable security definer set search_path = '' as $$
  with last as (
    select vv.subtitle_state, vv.created_at
      from public.video_versions vv where vv.video_id = v order by vv.number desc limit 1
  )
  select 'echec_sous_titres', last.created_at from last where last.subtitle_state in ('pending', 'taken')
  union all
  select 'echec_version', coalesce(x.regen_since, x.updated_at)
    from public.videos x where x.id = v and x.regen_state in ('pending', 'taken')
  limit 1
$$;

-- ---------- Cause et solution, en français ----------
create or replace function private.explain_failure(src text, step text, msg text)
returns table (reason text, fix text)
language plpgsql immutable set search_path = '' as $$
declare t text := lower(coalesce(step, '') || ' ' || coalesce(msg, ''));
begin
  if src = 'surveillance' then
    return query select
      'Aucune réponse du robot depuis plus de 10 minutes : le traitement s''est arrêté sans prévenir.'::text,
      'Cliquez sur « Relancer ». Si l''alerte revient, ouvrez l''onglet Actions du dépôt GitHub du moteur (workflow « Oncue – moteur ») pour voir l''étape bloquée.'::text;
  elsif t ~ '(required format|output parser|contrôle qualité|controle qualite|agent|gemini|model)' then
    return query select
      'L''IA (Gemini) a renvoyé une réponse inutilisable à l''étape « ' || coalesce(step, '?') || ' ».',
      'Cliquez sur « Relancer » : ce problème est en général passager.'::text;
  elsif t ~ '(429|quota|rate limit|too many)' then
    return query select
      'Limite d''utilisation atteinte (IA ou stockage) à l''étape « ' || coalesce(step, '?') || ' ».',
      'Patientez 2 à 3 minutes, puis cliquez sur « Relancer ».'::text;
  elsif t ~ '(storage|télécharger|telecharger|404|500|502|503|504|544|timeout|timed out|econn)' then
    return query select
      'La vidéo sous-titrée n''a pas pu être transférée depuis le robot (stockage indisponible ou trop lent).',
      'Cliquez sur « Relancer » dans quelques minutes : le rendu sera refait.'::text;
  elsif t ~ '(transcri|groq|audio|whisper)' then
    return query select
      'La transcription de l''audio a échoué (son absent, fichier illisible ou service de transcription indisponible).',
      'Vérifiez que la vidéo a du son, puis cliquez sur « Relancer ». Sinon, réimportez-la en MP4.'::text;
  elsif t ~ '(github|runner|dispatch|lancer le rendu|workflow run)' then
    return query select
      'Le robot de rendu (GitHub) n''a pas pu démarrer ou a planté.',
      'Cliquez sur « Relancer ». Si ça recommence, vérifiez que le jeton GitHub (GITHUB_TOKEN, réglages Vercel) est valide.'::text;
  else
    return query select
      'Le traitement s''est arrêté à l''étape « ' || coalesce(nullif(step, ''), 'inconnue') || ' » : ' || left(coalesce(msg, 'aucun détail'), 200),
      'Cliquez sur « Relancer ». Si l''erreur revient, transmettez ce message à l''équipe Oncue.'::text;
  end if;
end $$;

-- ---------- Création d'une alerte pour une vidéo ----------
create or replace function private.alert_video(v uuid, e public.pipeline_errors)
returns void language plpgsql security definer set search_path = '' as $$
declare
  vid public.videos;
  k text;
  r record;
begin
  select * into vid from public.videos where id = v;
  if vid.id is null or vid.is_demo then return; end if;
  -- une seule alerte par vidéo toutes les 10 minutes
  if exists (select 1 from public.notifications n where n.video_id = v and n.created_at > now() - interval '10 minutes') then
    return;
  end if;
  select b.kind into k from private.video_busy(v) b;
  if k is null then
    k := case when exists (select 1 from public.video_versions vv where vv.video_id = v and vv.subtitle_state = 'done')
              then 'echec_version' else 'echec_sous_titres' end;
  end if;
  select * into r from private.explain_failure(e.source, e.step, e.message);
  insert into public.notifications (organization_id, brand_id, video_id, kind, title, reason, fix, details, error_id)
  select b.organization_id, b.id, v, k,
         case k when 'echec_sous_titres' then 'Échec du sous-titrage : ' else 'Échec de la nouvelle version : ' end || vid.title,
         r.reason, r.fix,
         nullif(concat_ws(' · ', nullif(e.workflow, ''), nullif(e.step, ''), left(e.message, 300)), ''),
         e.id
    from public.brands b where b.id = vid.brand_id;
end $$;

-- Une erreur arrive : alerte pour la vidéo indiquée, sinon pour les vidéos en cours à ce moment
create or replace function private.on_pipeline_error() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if new.video_id is not null then
    perform private.alert_video(new.video_id, new);
  else
    for v in
      select x.id from public.videos x cross join lateral private.video_busy(x.id) b
       where not x.is_demo and b.since <= new.created_at and b.since > now() - interval '2 hours'
    loop
      perform private.alert_video(v, new);
    end loop;
  end if;
  return new;
end $$;

drop trigger if exists pipeline_errors_alert on public.pipeline_errors;
create trigger pipeline_errors_alert after insert on public.pipeline_errors
  for each row execute function private.on_pipeline_error();

-- ---------- E-mail : n8n reçoit l'alerte et la liste des founders et monteurs concernés ----------
create or replace function private.send_alert_email() returns trigger
language plpgsql security definer set search_path = '' as $$
declare dest jsonb; info jsonb;
begin
  select coalesce(jsonb_agg(distinct jsonb_build_object('email', u.email, 'nom', coalesce(p.full_name, ''), 'role', m.role)), '[]'::jsonb)
    into dest
    from public.memberships m
    join auth.users u on u.id = m.user_id
    left join public.profiles p on p.id = m.user_id
   where u.email is not null
     and ((m.role = 'founder' and m.organization_id = new.organization_id)
       or (m.role = 'monteur' and m.organization_id = new.organization_id
           and exists (select 1 from public.workspace_assignments wa where wa.user_id = m.user_id and wa.brand_id = new.brand_id)));
  select jsonb_build_object('video', x.title, 'client', b.name, 'agence', o.name)
    into info
    from public.videos x join public.brands b on b.id = x.brand_id left join public.organizations o on o.id = b.organization_id
   where x.id = new.video_id;
  perform private.envoyer_alerte(jsonb_build_object('notification', to_jsonb(new), 'infos', coalesce(info, '{}'::jsonb), 'destinataires', dest));
  return new;
end $$;

drop trigger if exists notifications_email on public.notifications;
create trigger notifications_email after insert on public.notifications
  for each row execute function private.send_alert_email();

-- ---------- Surveillance : vidéo en cours depuis plus de 10 minutes ----------
create or replace function private.watch_stuck_videos() returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in
    select x.id, b.since from public.videos x cross join lateral private.video_busy(x.id) b
     where not x.is_demo and b.since < now() - interval '10 minutes' and b.since > now() - interval '2 days'
       and not exists (select 1 from public.notifications n where n.video_id = x.id and n.created_at >= b.since)
  loop
    insert into public.pipeline_errors (video_id, source, step, message)
    values (r.id, 'surveillance', 'délai dépassé',
            'En cours depuis ' || round(extract(epoch from now() - r.since) / 60) || ' minutes sans réponse');
  end loop;
end $$;

do $$ begin
  if exists (select 1 from cron.job where jobname = 'oncue-surveillance-videos') then
    perform cron.unschedule('oncue-surveillance-videos');
  end if;
  perform cron.schedule('oncue-surveillance-videos', '*/2 * * * *', 'select private.watch_stuck_videos()');
end $$;

-- ---------- Bouton « Relancer » ----------
create or replace function public.retry_video(v uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  vid public.videos;
  last public.video_versions;
begin
  select * into vid from public.videos where id = v;
  if vid.id is null then raise exception 'Vidéo introuvable'; end if;
  if coalesce(private.my_role(), '') not in ('oncue', 'founder', 'monteur') or not private.ws_edit(vid.brand_id) then
    raise exception 'Seuls Oncue, les founders et les monteurs du workspace peuvent relancer une vidéo';
  end if;
  select * into last from public.video_versions where video_id = v order by number desc limit 1;
  if last.id is not null and last.subtitle_state in ('pending', 'taken') then
    -- 1er sous-titrage : on remet la version dans la file et on prévient n8n comme à l'import
    update public.video_versions set subtitle_state = 'pending' where id = last.id;
    perform private.prevenir_moteur('versions', jsonb_build_object('source', 'video_versions', 'event', 'INSERT'));
    return 'sous_titres';
  end if;
  -- nouvelle version : on libère la vidéo
  update public.videos set regen_state = 'done' where id = v and regen_state in ('pending', 'taken');
  if exists (select 1 from public.comments c where c.video_id = v and c.parent_id is null and not c.resolved) then
    -- des commentaires restent à traiter : régénération habituelle (le déclencheur prévient n8n)
    update public.videos set regen_state = 'pending' where id = v;
    return 'version';
  end if;
  -- pas de commentaire : c'est un nouveau rendu au style du client (workflow « Appliquer le style tout de suite »)
  insert into public.rerender_requests (video_id, requested_by)
    select v, (select auth.uid())
     where not exists (select 1 from public.rerender_requests r where r.video_id = v and r.state in ('pending', 'taken'));
  perform private.prevenir_moteur('relance', jsonb_build_object('brand_id', vid.brand_id, 'video_id', v));
  return 'style';
end $$;

revoke all on function public.retry_video(uuid) from public, anon;
grant execute on function public.retry_video(uuid) to authenticated;
revoke all on function private.watch_stuck_videos() from public, anon, authenticated;
