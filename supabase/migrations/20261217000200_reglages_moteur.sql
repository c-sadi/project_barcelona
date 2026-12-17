-- =====================================================================
-- Moteur Python (GitHub Actions) : remplace les webhooks n8n appelés par la base.
--
-- Avant : la base appelait directement les webhooks n8n (pg_net).
-- Maintenant : la base prévient la route /api/moteur du site (Vercel). La route vérifie dans la base
-- qu'il y a bien du travail en attente, puis lance le moteur sur GitHub Actions.
-- Aucune clé n'est stockée dans la base : seule l'adresse publique du site est enregistrée ici
-- (private.reglages, cle = 'site_url'). Tant qu'elle est vide, rien n'est envoyé et le passage
-- horaire du moteur (GitHub Actions) prend le relais.
--
-- Les e-mails d'alerte (avant : webhook n8n « Oncue – Alertes d'échec » puis Gmail) sont mis en file
-- dans public.alertes_courriel, avec exactement les mêmes données, et envoyés par le moteur.
--
-- Doit passer AVANT les migrations du site qui appelaient n8n (0006, 0007, 0009). Rejouable.
-- =====================================================================

create extension if not exists pg_net;
create schema if not exists private;

create table if not exists private.reglages (
  cle text primary key,
  valeur text,
  updated_at timestamptz not null default now()
);
revoke all on private.reglages from public, anon, authenticated;
insert into private.reglages (cle, valeur) values ('site_url', null) on conflict (cle) do nothing;

-- Prévenir le moteur. Ne bloque jamais l'action du site, même si l'appel échoue.
create or replace function private.prevenir_moteur(evenement text, details jsonb default '{}'::jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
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
    timeout_milliseconds := 3000);
exception when others then
  raise warning 'Moteur non prévenu (%) : %', evenement, sqlerrm;
end $$;
revoke all on function private.prevenir_moteur(text, jsonb) from public, anon, authenticated;

-- File des e-mails d'alerte : lue et écrite uniquement avec la clé secrète (service).
create table if not exists public.alertes_courriel (
  id uuid primary key default gen_random_uuid(),
  corps jsonb not null,
  created_at timestamptz not null default now(),
  envoye_at timestamptz,
  erreur text
);
create index if not exists alertes_courriel_a_envoyer on public.alertes_courriel (created_at) where envoye_at is null;
alter table public.alertes_courriel enable row level security;
revoke all on public.alertes_courriel from public, anon, authenticated;
grant all on public.alertes_courriel to service_role;

create or replace function private.envoyer_alerte(corps jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.alertes_courriel (corps) values (corps);
  perform private.prevenir_moteur('alerte');
end $$;
revoke all on function private.envoyer_alerte(jsonb) from public, anon, authenticated;
