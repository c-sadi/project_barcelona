-- 0005 : le nombre de clients ne fait pas partie des quotas des offres.
-- On retire la limite « 1 client » de l'offre Créateur (déclencheur brands_guard_count de 0004).
-- Les autres limites (vidéos / mois, places, modifications de style, invités) restent.
-- Idempotent et rétrocompatible.
drop trigger if exists brands_guard_count on public.brands;
drop function if exists private.guard_brand_count();
