-- [Copie adaptée pour project_barcelona] Les appels aux webhooks n8n d'origine sont remplacés par
-- private.prevenir_moteur / private.envoyer_alerte (moteur Python, migration 20261217000200).
-- Le reste du fichier est identique à l'original.
-- 0006 : un style enregistré sur Oncue est appliqué tout de suite.
-- Dès que brands.style change (style_sync = update_pending), la base prévient le workflow n8n
-- « Oncue – Appliquer le style tout de suite » : il recopie le style chez le robot (Clients.style)
-- et relance le rendu des vidéos importées du client, sauf celles approuvées, en échec, en cours
-- ou avec des commentaires non résolus. Même mécanisme que public.notify_n8n (pg_net).
-- Le workflow « Oncue – Synchro des styles » (toutes les 2 minutes) reste en filet de sécurité.
-- Idempotent et rétrocompatible.

create or replace function private.notify_style_saved() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform private.prevenir_moteur('style', jsonb_build_object('brand_id', new.id));
  return new;
end $$;

drop trigger if exists brands_style_saved on public.brands;
create trigger brands_style_saved after update of style on public.brands
  for each row
  when (new.style_sync = 'update_pending' and new.style is distinct from old.style)
  execute function private.notify_style_saved();
