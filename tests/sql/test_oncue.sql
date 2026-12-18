-- Tests après la bascule vers la structure du site Oncue (lancés par tests/sql/rejouer.sh, après
-- etat_avant_bascule.sql et toutes les migrations). Toute assertion fausse arrête le script.
\set ON_ERROR_STOP on
set client_min_messages = warning;

create temp table ids as select
  '0c25a45b-0000-4000-8000-000000000001'::uuid as founder,
  '110c57fd-0000-4000-8000-000000000002'::uuid as monteur,
  'ac36b782-0000-4000-8000-000000000003'::uuid as client,
  'f075aca1-0000-4000-8000-000000000004'::uuid as oncue,
  '77e8bf2f-0000-4000-8000-000000000006'::uuid as video;
grant select on ids to authenticated;

-- ---------------------------------------------------------------- recopie des données
do $$ begin
  assert (select count(*) from public.brands) = 10, 'ÉCHEC : 10 marques attendues';
  assert (select count(*) from public.memberships) = 4, 'ÉCHEC : 4 rôles attendus';
  assert (select role from public.memberships where user_id = (select oncue from ids)) = 'oncue', 'ÉCHEC : rôle oncue';
  assert (select role from public.memberships where user_id = (select founder from ids)) = 'founder', 'ÉCHEC : rôle founder';
  assert (select count(*) from public.workspace_assignments where user_id = (select monteur from ids)) = 10,
    'ÉCHEC : le monteur doit être affecté aux 10 workspaces';
  assert (select count(*) from ancien.videos) = 1 and (select count(*) from public.videos) = 1,
    'ÉCHEC : la vidéo doit être recopiée et conservée dans l''archive';
  assert (select count(*) from public.profiles where full_name = 'Brou') = 1, 'ÉCHEC : prénom non recopié';
end $$;

-- ---------------------------------------------------------------- droits des comptes du site
select set_config('request.jwt.claim.sub', (select client::text from ids), false);
set role authenticated;
do $$ begin
  assert (select count(*) from public.videos) = 1, 'ÉCHEC : le client doit voir la vidéo de sa marque';
  assert (select count(*) from public.brands) = 1, 'ÉCHEC : le client ne doit voir que sa marque';
  assert private.file_readable('77e8bf2f-0000-4000-8000-000000000006/v1-1797513584374.mp4'),
    'ÉCHEC : le client doit pouvoir lire le fichier de sa vidéo';
end $$;
-- Tables réservées à la clé secrète (robot, moteur, archive)
do $$
declare t text;
begin
  foreach t in array array['public."Clients"', 'public."Jobs"', 'public."Animations"', 'public.alertes_courriel',
                           'public.decisions_marque', 'public.agent_lecons', 'public.pipeline_errors',
                           'ancien.videos', 'ancien.brands', 'private.reglages'] loop
    begin
      execute 'select 1 from ' || t || ' limit 1';
      raise exception 'ÉCHEC : % lisible par un compte du site', t;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
reset role;

select set_config('request.jwt.claim.sub', (select monteur::text from ids), false);
set role authenticated;
do $$ begin
  assert (select count(*) from public.brands) = 10, 'ÉCHEC : le monteur doit voir ses 10 workspaces';
  begin
    perform 1 from public."Clients";
    raise exception 'ÉCHEC : Clients lisible par un monteur';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- ---------------------------------------------------------------- sans adresse du site : aucun appel
insert into public.video_versions (video_id, number, storage_path, subtitle_state)
select video, 2, video || '/v2.mp4', 'pending' from ids;
do $$ begin
  assert (select count(*) from net.appels) = 0, 'ÉCHEC : aucun appel attendu sans site_url';
end $$;
delete from public.video_versions where number = 2;

-- ---------------------------------------------------------------- avec l'adresse du site
update private.reglages set valeur = 'https://exemple.vercel.app/' where cle = 'site_url';

-- Nouvelle version à sous-titrer → /api/moteur « versions »
insert into public.video_versions (video_id, number, storage_path, subtitle_state)
select video, 2, video || '/v2.mp4', 'pending' from ids;
do $$ begin
  assert (select count(*) from net.appels where url = 'https://exemple.vercel.app/api/moteur'
            and body ->> 'evenement' = 'versions') = 1, 'ÉCHEC : le moteur doit être prévenu de la nouvelle version';
end $$;
update public.video_versions set subtitle_state = 'done' where number = 2;

-- Version sans sous-titrage demandé → pas d'appel
insert into public.video_versions (video_id, number, storage_path) select video, 3, video || '/v3.mp4' from ids;
do $$ begin
  assert (select count(*) from net.appels) = 1, 'ÉCHEC : pas d''appel pour une version sans sous-titrage';
end $$;

-- Régénération demandée → « regeneration »
update public.videos set regen_state = 'pending' where id = (select video from ids);
do $$ begin
  assert (select count(*) from net.appels where body ->> 'evenement' = 'regeneration') = 1,
    'ÉCHEC : le moteur doit être prévenu de la régénération';
end $$;
update public.videos set regen_state = 'done' where id = (select video from ids);

-- Style enregistré sur le site → « style » avec la marque
update public.brands set style = '{"style": {"police": "Inter"}}'::jsonb, style_sync = 'update_pending'
 where name = 'CGI';
do $$ begin
  assert (select count(*) from net.appels where body ->> 'evenement' = 'style'
            and body ->> 'brand_id' = (select id::text from public.brands where name = 'CGI')) = 1,
    'ÉCHEC : le moteur doit être prévenu du style enregistré';
end $$;

-- Échec signalé par le moteur → alerte dans la cloche + e-mail en file + appel « alerte »
insert into public.pipeline_errors (video_id, source, workflow, step, message)
select video, 'moteur', 'Devpost-Workflow', 'render', 'Le robot a planté' from ids;
do $$
declare c jsonb;
begin
  assert (select count(*) from public.notifications where video_id = (select video from ids)) = 1,
    'ÉCHEC : une alerte attendue';
  select corps into c from public.alertes_courriel where envoye_at is null;
  assert c is not null, 'ÉCHEC : e-mail d''alerte non mis en file';
  assert jsonb_array_length(c -> 'destinataires') = 2, 'ÉCHEC : founder et monteur attendus comme destinataires';
  assert c -> 'infos' ->> 'client' = 'Marque_test', 'ÉCHEC : infos de l''alerte';
  assert (select count(*) from net.appels where body ->> 'evenement' = 'alerte') = 1, 'ÉCHEC : moteur non prévenu';
end $$;

-- « Relancer » sans commentaire ni sous-titrage en cours → demande de nouveau rendu vérifiable
select set_config('request.jwt.claim.sub', (select founder::text from ids), false);
set role authenticated;
do $$ begin
  assert public.retry_video((select video from ids)) = 'style', 'ÉCHEC : relance au style attendue';
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.rerender_requests where video_id = (select video from ids) and state = 'pending') = 1,
    'ÉCHEC : demande de nouveau rendu attendue';
  assert (select count(*) from net.appels where body ->> 'evenement' = 'relance') = 1, 'ÉCHEC : relance non transmise';
end $$;

-- Un client ne peut pas relancer
select set_config('request.jwt.claim.sub', (select client::text from ids), false);
set role authenticated;
do $$ begin
  perform public.retry_video((select video from ids));
  raise exception 'ÉCHEC : un client a pu relancer';
exception when raise_exception then
  if sqlerrm like 'ÉCHEC%' then raise; end if;
end $$;
reset role;

-- Le moteur peut écrire avec la source « moteur » et lire la file (clé secrète)
set role service_role;
do $$ begin
  assert (select count(*) from public.alertes_courriel) = 1, 'ÉCHEC : file lisible par la clé secrète';
  assert (select count(*) from public.decisions_marque) = 0, 'ÉCHEC : decisions_marque lisible par la clé secrète';
end $$;
reset role;

-- Chaque compte du site lit son propre rôle, comme le fait le site à la connexion (lib/store.tsx)
do $$
declare r record; lu text;
begin
  for r in select * from (values ('oncue', (select oncue from ids)), ('founder', (select founder from ids)),
                                 ('monteur', (select monteur from ids)), ('client', (select client from ids))) v(role, uid) loop
    perform set_config('request.jwt.claim.sub', r.uid::text, true);
    set local role authenticated;
    select m.role into lu from public.memberships m where m.user_id = r.uid;
    perform 1 from public.organizations;
    perform 1 from public.workspace_assignments;
    perform 1 from public.invitations;
    perform 1 from public.style_edits;
    reset role;
    assert lu = r.role, format('ÉCHEC : le compte %s ne lit pas son rôle (lu : %s)', r.role, coalesce(lu, 'rien'));
  end loop;
end $$;
reset role;

-- La clé secrète (moteur, routes serveur) a tous les droits sur toutes les tables du schéma public
do $$
declare t text;
begin
  for t in select format('%I.%I', schemaname, tablename) from pg_tables where schemaname = 'public' loop
    assert has_table_privilege('service_role', t, 'select, insert, update, delete'),
      format('ÉCHEC : la clé secrète n''a pas tous les droits sur %s', t);
  end loop;
  assert has_schema_privilege('service_role', 'private', 'usage'), 'ÉCHEC : schéma private fermé à la clé secrète';
end $$;

-- Statuts des vidéos : uniquement ceux que le site sait afficher (web/lib/data.ts, STATUS_META)
do $$ begin
  assert not exists (select 1 from public.videos
                      where status not in ('requires_validation', 'needs_review', 'changes', 'approved', 'failed')),
    'ÉCHEC : statut de vidéo inconnu du site';
end $$;

-- Relance automatique : un travail en attente depuis plus de 90 s (et moins de 30 min) reprévient le site
do $$
declare avant int;
begin
  assert exists (select 1 from cron.job where jobname = 'oncue-relance-moteur'), 'ÉCHEC : tâche de relance absente';
  update public.rerender_requests set state = 'done' where state = 'pending';
  update public.alertes_courriel set envoye_at = now() where envoye_at is null;
  update public.videos set regen_state = 'done' where regen_state = 'pending';
  update public.video_versions set subtitle_state = 'pending', created_at = now() - interval '5 minutes'
   where video_id = (select video from ids) and number = 1;
  select count(*) into avant from net.appels where body ->> 'evenement' = 'relance_auto';
  perform private.relancer_moteur_si_oublie();
  assert (select count(*) from net.appels where body ->> 'evenement' = 'relance_auto') = avant + 1,
    'ÉCHEC : travail oublié non relancé';
  -- Trop récent (le moteur est sans doute en train de démarrer) : rien
  update public.video_versions set created_at = now() where video_id = (select video from ids) and number = 1;
  perform private.relancer_moteur_si_oublie();
  -- Trop ancien (échoue sans fin) : rien, la surveillance a déjà alerté
  update public.video_versions set created_at = now() - interval '2 hours' where video_id = (select video from ids) and number = 1;
  perform private.relancer_moteur_si_oublie();
  assert (select count(*) from net.appels where body ->> 'evenement' = 'relance_auto') = avant + 1,
    'ÉCHEC : relance hors de la fenêtre 90 s – 30 min';
  update public.video_versions set subtitle_state = 'done' where video_id = (select video from ids) and number = 1;
end $$;

-- Messages des alertes : Mistral, clé absente, transcription (cas réels vus sur la base en ligne)
do $$ begin
  assert (select reason from private.explain_failure('robot', 'sous-titrage (agent)',
          'ErreurIA : agent en échec après 3 essais : MISTRAL_API_KEY absente')) like 'Une clé d''accès%',
    'ÉCHEC : clé absente mal expliquée';
  assert (select reason from private.explain_failure('robot', 'transcription',
          'CalledProcessError : curl https://api.groq.com/openai/v1/audio/transcriptions -F model=whisper-large-v3 | curl: (22) The requested URL returned error: 401')) like 'Une clé d''accès%',
    'ÉCHEC : clé Groq refusée mal expliquée';
  assert (select reason from private.explain_failure('robot', 'transcription',
          'CalledProcessError : curl -F model=whisper-large-v3 returned non-zero exit status 22')) like 'La transcription%',
    'ÉCHEC : erreur de transcription prise pour une erreur de l''IA';
  assert (select reason from private.explain_failure('robot', 'sous-titrage (agent)',
          'ErreurIA : agent en échec après 3 essais : réponse vide')) like 'L''IA (Mistral)%',
    'ÉCHEC : erreur de l''IA mal expliquée';
  assert not exists (select 1 from pg_proc where proname = 'explain_failure' and prosrc ilike '%gemini%'),
    'ÉCHEC : Gemini encore cité dans les alertes';
end $$;

-- Invitation d'une personne déjà inscrite sans rôle (« Accès en attente ») : accès donné tout de suite
do $$
declare uid uuid := gen_random_uuid(); org uuid := (select organization_id from public.memberships
                                                   where user_id = (select founder from ids));
        ws uuid[] := (select array_agg(id order by name) from (select id, name from public.brands
                                                           where organization_id = org limit 2) b);
begin
  insert into auth.users (id, email) values (uid, 'Deja.Inscrite@exemple.test');
  assert not exists (select 1 from public.memberships where user_id = uid), 'ÉCHEC : rôle avant invitation';
  insert into public.invitations (email, role, organization_id, brand_ids)
  values ('deja.inscrite@exemple.test', 'monteur', org, ws);
  assert (select role from public.memberships where user_id = uid) = 'monteur', 'ÉCHEC : rôle non donné au compte existant';
  assert (select count(*) from public.workspace_assignments where user_id = uid) = 2, 'ÉCHEC : workspaces non donnés';
  assert (select accepted_at from public.invitations where email = 'deja.inscrite@exemple.test') is not null,
    'ÉCHEC : invitation restée en attente';
  -- une adresse sans compte reste une invitation en attente (appliquée à l'inscription, comme avant)
  insert into public.invitations (email, role, organization_id, brand_ids) values ('pas.encore@exemple.test', 'founder', org, '{}');
  assert (select accepted_at from public.invitations where email = 'pas.encore@exemple.test') is null,
    'ÉCHEC : invitation sans compte acceptée trop tôt';
  insert into auth.users (id, email) values (gen_random_uuid(), 'pas.encore@exemple.test');
  assert (select m.role from public.memberships m join auth.users u on u.id = m.user_id
          where u.email = 'pas.encore@exemple.test') = 'founder', 'ÉCHEC : invitation non appliquée à l''inscription';
end $$;

-- Suivi des publications : le client marque une publication sur sa vidéo, pas sur celle d'un autre workspace
do $$
declare v uuid := (select video from ids); c uuid := (select client from ids);
        autre uuid := gen_random_uuid();
        n int;
begin
  insert into public.videos (id, brand_id, title)
  select autre, id, 'Vidéo d''un autre workspace' from public.brands where id <> private.video_brand(v) limit 1;
  insert into public.video_versions (video_id, number, storage_path) values (autre, 1, autre || '/v1.mp4');
  perform set_config('request.jwt.claim.sub', c::text, true);
  set local role authenticated;
  insert into public.publications (video_id, version, reseau, lien) values (v, 1, 'youtube', 'https://youtu.be/abc');
  begin
    insert into public.publications (video_id, version, reseau) values (autre, 1, 'tiktok');
    raise exception 'ÉCHEC : publication acceptée hors de son workspace';
  exception when insufficient_privilege or foreign_key_violation then null;
  end;
  begin
    insert into public.publications (video_id, version, reseau, lien) values (v, 1, 'tiktok', 'javascript:alert(1)');
    raise exception 'ÉCHEC : lien non https accepté';
  exception when check_violation then null;
  end;
  select count(*) into n from public.publications;
  reset role;
  assert n = 1, format('ÉCHEC : le client devrait lire 1 publication, il en lit %s', n);
  assert (select publie_par from public.publications where reseau = 'youtube') = c, 'ÉCHEC : auteur non enregistré';
end $$;
reset role;

select 'Tests de la bascule : OK';
