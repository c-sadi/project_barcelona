-- =====================================================================
-- Droits des rôles sur les tables. Rejouable.
--
-- Les projets Supabase récents ne donnent plus automatiquement les droits SELECT / INSERT / UPDATE / DELETE
-- sur les nouvelles tables du schéma public (ni aux comptes du site, ni à la clé secrète).
-- Leur schéma (0000–0016) comptait sur l'ancien comportement : sans ces droits, le site ne pouvait pas
-- lire le rôle du compte connecté (« Accès en attente ») et le moteur ne pouvait pas lire les vidéos.
--
-- authenticated : uniquement les tables où leurs règles RLS le prévoient et qu'aucune de leurs migrations
--   n'a limitées exprès. La RLS décide ensuite des lignes visibles. anon : rien (aucune règle ne le vise).
-- service_role (clé secrète : moteur, routes serveur du site) : toutes les tables, comme avant.
-- Tables du robot, file d'alertes, décisions, leçons, journal des erreurs : toujours fermées aux comptes du site.
-- =====================================================================

-- Comptes du site : organisation, rôles, workspaces, invitations
grant select, insert, update, delete on public.organizations, public.memberships, public.workspace_assignments
  to authenticated;
grant select, insert, delete on public.invitations to authenticated;
grant select on public.style_edits to authenticated;

-- Clé secrète : toutes les tables du schéma public, et les fonctions internes appelées par les déclencheurs
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant usage on schema private to service_role;
grant execute on all functions in schema private to service_role;

-- Tables créées plus tard par les migrations : la clé secrète y aura accès d'office (jamais les comptes du site)
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
