-- Tests des migrations Oncue : droits par rôle et circuits (échec, relance, marque inconnue, styles).
-- Lancés par tests/sql/rejouer.sh sur une base locale neuve. Toute assertion fausse arrête le script.
\set ON_ERROR_STOP on
set client_min_messages = warning;

-- Acteurs : admin et monteur de l'agence Capt, un client final, un inconnu.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@agence.fr'),
  ('00000000-0000-0000-0000-00000000000b', 'monteur@agence.fr'),
  ('00000000-0000-0000-0000-00000000000c', 'client@marque.fr'),
  ('00000000-0000-0000-0000-00000000000d', 'inconnu@ailleurs.fr');
insert into public.agency_members (agency_id, user_id, role)
select id, '00000000-0000-0000-0000-00000000000a', 'admin' from public.agencies where lower(name) = 'capt';
insert into public.agency_members (agency_id, user_id, role)
select id, '00000000-0000-0000-0000-00000000000b', 'monteur' from public.agencies where lower(name) = 'capt';

-- Une marque sans style chez le robot (les marques existantes ont toutes un client robot).
insert into public.workspaces (agency_id, name) select id, 'Nouvelle Marque' from public.agencies where lower(name) = 'capt';
insert into public.brands (agency_id, workspace_id, name)
select w.agency_id, w.id, 'Nouvelle Marque' from public.workspaces w where w.name = 'Nouvelle Marque';
create temp table t as
select b.id as brand_id, b.agency_id, b.workspace_id, b.name
  from public.brands b where b.name = 'Nouvelle Marque';
grant select on t to authenticated;
insert into public.brand_members (agency_id, brand_id, user_id)
select agency_id, brand_id, '00000000-0000-0000-0000-00000000000c' from t;

insert into public.videos (id, agency_id, brand_id, workspace_id, title, status)
select '11111111-1111-1111-1111-111111111111', agency_id, brand_id, workspace_id, 'Vidéo test', 'to_subtitle' from t;
insert into public.video_versions (id, video_id, number, storage_path, subtitle_state)
values ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 1,
        '11111111-1111-1111-1111-111111111111/v1.mp4', 'pending');

-- ---------------------------------------------------------------- tables du robot fermées au site
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
set role authenticated;
do $$ begin perform 1 from public."Clients"; raise exception 'ÉCHEC : Clients lisible par un compte du site';
exception when insufficient_privilege then null; end $$;
do $$ begin perform 1 from public."Jobs"; raise exception 'ÉCHEC : Jobs lisible par un compte du site';
exception when insufficient_privilege then null; end $$;
do $$ begin perform 1 from public.agent_lecons; raise exception 'ÉCHEC : agent_lecons lisible';
exception when insufficient_privilege then null; end $$;
do $$ begin perform public.agent_context(null, 'x'); raise exception 'ÉCHEC : agent_context appelable par le site';
exception when insufficient_privilege then null; end $$;
do $$ begin perform public.destinataires_alerte('11111111-1111-1111-1111-111111111111');
raise exception 'ÉCHEC : destinataires_alerte appelable par le site';
exception when insufficient_privilege then null; end $$;
reset role;
set role anon;
do $$ begin perform 1 from public.notifications; raise exception 'ÉCHEC : notifications lisibles en anonyme';
exception when insufficient_privilege then null; end $$;
reset role;

-- ---------------------------------------------------------------- Clients : JSON envoyé en texte → déplié
insert into public."Clients" (code, nom, alias, style, glossaire)
values ('TESTJSON', 'Test', to_jsonb('["a","b"]'::text), to_jsonb('{"police":{"famille":"Inter"}}'::text), to_jsonb('[]'::text));
do $$ begin
  if (select jsonb_typeof(alias) from public."Clients" where code = 'TESTJSON') <> 'array'
     or (select jsonb_typeof(style) from public."Clients" where code = 'TESTJSON') <> 'object' then
    raise exception 'ÉCHEC : alias/style non dépliés';
  end if;
  if not exists (select 1 from public."Clients" where code = 'default' and actif) then
    raise exception 'ÉCHEC : ligne default absente';
  end if;
  if (select count(*) from public."Clients" where code in ('corporate', 'impact', 'karaoke')) <> 3 then
    raise exception 'ÉCHEC : genres absents';
  end if;
end $$;

-- ---------------------------------------------------------------- style : enregistrement depuis l'éditeur
-- Marque existante avec un client robot : directement à recopier (update_pending).
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
set role authenticated;
insert into public.brand_styles (brand_id, style) select id, '{"couleurs":{"texte":"#FFFFFF"}}' from public.brands where name = 'EDHEC';
reset role;
do $$ begin
  if (select style_sync from public.brands where name = 'EDHEC') <> 'update_pending' then
    raise exception 'ÉCHEC : marque connue du robot attendue en update_pending';
  end if;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
set role authenticated;
insert into public.brand_styles (brand_id, style) select brand_id, '{"couleurs":{"texte":"#FFFFFF"}}' from t;
reset role;
do $$ begin
  if (select style_sync from public.brands where id = (select brand_id from t)) <> 'pending' then
    raise exception 'ÉCHEC : nouvelle marque attendue en pending';
  end if;
  if (select style -> 'style' -> 'couleurs' ->> 'texte' from public.brands where id = (select brand_id from t)) <> '#FFFFFF' then
    raise exception 'ÉCHEC : brands.style pas au format pack';
  end if;
end $$;
-- Le moteur crée le client robot et marque done ; un nouvel enregistrement passe en update_pending.
update public.brands set style_sync = 'done' where id = (select brand_id from t);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
set role authenticated;
update public.brand_styles set style = '{"couleurs":{"texte":"#000000"}}' where brand_id = (select brand_id from t);
reset role;
do $$ begin
  if (select style_sync from public.brands where id = (select brand_id from t)) <> 'update_pending' then
    raise exception 'ÉCHEC : modification attendue en update_pending';
  end if;
  if (select count(*) from public.brand_style_versions where brand_id = (select brand_id from t)) <> 2 then
    raise exception 'ÉCHEC : historique des styles';
  end if;
end $$;
-- Le client final ne voit pas le style.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
set role authenticated;
do $$ begin
  if exists (select 1 from public.brand_styles) then raise exception 'ÉCHEC : style visible par le client final'; end if;
end $$;
do $$ begin perform style from public.brands; raise exception 'ÉCHEC : brands.style lisible par le site';
exception when insufficient_privilege then null; end $$;
reset role;

-- « Reprendre le style du robot » sur une autre marque sans style : texte JSON → objet + éditeur rempli.
create temp table t2 as select id as brand_id from public.brands where name = 'CGI';
update public.brands
   set style = to_jsonb('{"style":{"police":{"famille":"Inter"}},"skill_md":"x"}'::text), style_sync = 'done'
 where id = (select brand_id from t2);
do $$ begin
  if (select jsonb_typeof(style) from public.brands where id = (select brand_id from t2)) <> 'object' then
    raise exception 'ÉCHEC : pack non déplié';
  end if;
  if (select style -> 'police' ->> 'famille' from public.brand_styles where brand_id = (select brand_id from t2)) <> 'Inter' then
    raise exception 'ÉCHEC : éditeur non rempli depuis le robot';
  end if;
  if (select style_sync from public.brands where id = (select brand_id from t2)) <> 'done' then
    raise exception 'ÉCHEC : la reprise ne doit pas relancer une synchro';
  end if;
end $$;

-- ---------------------------------------------------------------- réservation → « en cours »
update public.video_versions set subtitle_state = 'taken' where id = '22222222-2222-2222-2222-222222222222';
do $$ begin
  if (select status from public.videos where id = '11111111-1111-1111-1111-111111111111') <> 'in_progress' then
    raise exception 'ÉCHEC : vidéo pas en cours';
  end if;
end $$;

-- ---------------------------------------------------------------- échec → statut, notifications, destinataires
insert into public."Jobs" (job_id, platform_video_id, revision, status, dispatched_at)
values ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 0, 'failed', now());
insert into public.pipeline_errors (source, workflow, step, message, video_id)
values ('robot', 'oncue', 'transcription', 'test', '11111111-1111-1111-1111-111111111111');
insert into public.pipeline_errors (source, workflow, step, message, video_id)
values ('robot', 'oncue', 'transcription', 'doublon', '11111111-1111-1111-1111-111111111111');
do $$
declare d jsonb;
begin
  if (select status from public.videos where id = '11111111-1111-1111-1111-111111111111') <> 'failed' then
    raise exception 'ÉCHEC : statut failed';
  end if;
  if (select count(*) from public.notifications where kind = 'echec_sous_titres') <> 2 then
    raise exception 'ÉCHEC : une notification par membre (admin + monteur), sans doublon';
  end if;
  d := public.destinataires_alerte('11111111-1111-1111-1111-111111111111');
  if jsonb_array_length(d -> 'destinataires') <> 2 or d -> 'notification' ->> 'kind' <> 'echec_sous_titres' then
    raise exception 'ÉCHEC : destinataires_alerte %', d;
  end if;
end $$;

-- Le client final et l'inconnu ne voient ni les notifications ni les erreurs.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
set role authenticated;
do $$ begin
  if exists (select 1 from public.notifications) or exists (select 1 from public.pipeline_errors) then
    raise exception 'ÉCHEC : le client final voit les alertes';
  end if;
end $$;
reset role;

-- ---------------------------------------------------------------- Relancer (monteur)
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
set role authenticated;
do $$
declare r jsonb;
begin
  if (select count(*) from public.notifications) <> 1 then raise exception 'ÉCHEC : le monteur voit % alertes', (select count(*) from public.notifications); end if;
  r := public.relancer_alerte((select id from public.notifications limit 1));
  if r ->> 'action' <> 'sous_titres' then raise exception 'ÉCHEC : action %', r; end if;
end $$;
reset role;
do $$ begin
  if (select subtitle_state from public.video_versions where id = '22222222-2222-2222-2222-222222222222') <> 'pending' then
    raise exception 'ÉCHEC : version non remise en file';
  end if;
  if exists (select 1 from public.notifications where resolved_at is null) then
    raise exception 'ÉCHEC : alertes non résolues après relance';
  end if;
end $$;
-- L'inconnu ne peut pas relancer l'alerte d'un autre.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
set role authenticated;
do $$ begin
  perform public.relancer_alerte((select id from public.notifications limit 1));
  raise exception 'ÉCHEC : relance par un inconnu';
exception when no_data_found or sqlstate 'P0002' then null; end $$;
reset role;

-- ---------------------------------------------------------------- marque inconnue → choix dans la cloche
update public.video_versions set subtitle_state = 'attente_marque' where id = '22222222-2222-2222-2222-222222222222';
insert into public.notifications (user_id, agency_id, video_id, kind, title)
select '00000000-0000-0000-0000-00000000000a', agency_id, '11111111-1111-1111-1111-111111111111', 'marque_inconnue', 'Marque non reconnue' from t;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
set role authenticated;
do $$
declare r jsonb;
begin
  r := public.decider_marque((select id from public.notifications where kind = 'marque_inconnue'), 'creer', '', 'a, b', '#3070C8');
  if r ->> 'action' <> 'sous_titres' then raise exception 'ÉCHEC : decider_marque %', r; end if;
end $$;
reset role;
do $$ begin
  if (select action from public.decisions_marque where video_id = '11111111-1111-1111-1111-111111111111') <> 'continuer' then
    raise exception 'ÉCHEC : créer sans nom doit devenir continuer';
  end if;
  if (select alias from public.decisions_marque where video_id = '11111111-1111-1111-1111-111111111111') <> '{a,b}' then
    raise exception 'ÉCHEC : alias';
  end if;
  if (select subtitle_state from public.video_versions where id = '22222222-2222-2222-2222-222222222222') <> 'pending' then
    raise exception 'ÉCHEC : version non relancée après décision';
  end if;
end $$;

-- ---------------------------------------------------------------- mémoire des agents et contexte
insert into public.glossary_terms (brand_id, term, note) select brand_id, 'Oncue', 'nom du produit' from t;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
set role authenticated;
insert into public.agent_memories (organization_id, brand_id, lesson, source)
select agency_id, brand_id, 'Toujours écrire 30 000 avec une espace', 'manuel' from t;
do $$ begin
  insert into public.agent_memories (organization_id, brand_id, lesson, source)
  select agency_id, brand_id, 'Leçon déguisée', 'commentaire' from t;
  raise exception 'ÉCHEC : le site ne doit pas écrire une leçon « commentaire »';
exception when insufficient_privilege or check_violation then null; end $$;
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
set role authenticated;
do $$ begin
  if exists (select 1 from public.agent_memories) then raise exception 'ÉCHEC : mémoire visible par le client final'; end if;
end $$;
reset role;
do $$
declare c jsonb;
begin
  c := public.agent_context('11111111-1111-1111-1111-111111111111', null);
  if c -> 'glossaire' -> 0 ->> 'ecrire' <> 'Oncue' or jsonb_array_length(c -> 'lecons') <> 1 then
    raise exception 'ÉCHEC : agent_context %', c;
  end if;
  c := public.agent_context(null, (select upper(name) from t));
  if c ->> 'brand_id' is null then raise exception 'ÉCHEC : agent_context par code'; end if;
end $$;

select 'test_oncue.sql : OK' as resultat;
