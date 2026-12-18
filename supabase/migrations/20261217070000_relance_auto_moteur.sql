-- =====================================================================
-- Le moteur ne doit plus attendre le passage de l'heure quand un appel au site s'est perdu. Rejouable.
--
-- 1. L'appel au site (/api/moteur) a plus de temps : 10 s au lieu de 3 s (démarrage à froid de Vercel,
--    lancement GitHub). L'appel reste asynchrone : il ne ralentit jamais le site.
-- 2. Toutes les 2 minutes, la base vérifie s'il reste du travail en attente depuis plus de 90 secondes
--    (et moins de 30 minutes, pour ne pas relancer sans fin un travail qui échoue). Si oui, elle reprévient
--    le site, qui relance le moteur. GitHub ne garde qu'un passage en attente : les doublons se regroupent.
-- =====================================================================

create or replace function private.prevenir_moteur(evenement text, details jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare base text;
begin
  select rtrim(trim(valeur), '/') into base from private.reglages where cle = 'site_url';
  if coalesce(base, '') = '' then
    return;
  end if;
  perform net.http_post(
    url := base || '/api/moteur',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := jsonb_build_object('evenement', evenement) || coalesce(details, '{}'::jsonb),
    timeout_milliseconds := 10000);
exception when others then
  raise warning 'Moteur non prévenu (%) : %', evenement, sqlerrm;
end $$;
revoke all on function private.prevenir_moteur(text, jsonb) from public, anon, authenticated;

create or replace function private.relancer_moteur_si_oublie()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  debut timestamptz := now() - interval '30 minutes';
  fin timestamptz := now() - interval '90 seconds';
begin
  if exists (select 1 from public.video_versions where subtitle_state = 'pending' and created_at between debut and fin)
     or exists (select 1 from public.videos where regen_state = 'pending' and regen_since between debut and fin)
     or exists (select 1 from public.rerender_requests where state = 'pending' and created_at between debut and fin)
     or exists (select 1 from public.alertes_courriel where envoye_at is null and created_at between debut and fin)
  then
    perform private.prevenir_moteur('relance_auto', '{}'::jsonb);
  end if;
end $$;
revoke all on function private.relancer_moteur_si_oublie() from public, anon, authenticated;
grant execute on function private.relancer_moteur_si_oublie() to service_role;

do $$ begin
  if exists (select 1 from cron.job where jobname = 'oncue-relance-moteur') then
    perform cron.unschedule('oncue-relance-moteur');
  end if;
  perform cron.schedule('oncue-relance-moteur', '*/2 * * * *', 'select private.relancer_moteur_si_oublie()');
end $$;
