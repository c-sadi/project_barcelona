-- =====================================================================
-- Recopie des agences et des rôles de l'ancienne structure (après leur migration 0001).
--   agence « Capt »                 → organisation « Capt Production » (créée par 0001)
--   autre agence                    → organisation du même nom (même identifiant)
--   administrateur de la plateforme → rôle oncue
--   admin d'agence                  → founder de l'organisation
--   monteur d'agence                → monteur, affecté à tous les workspaces de l'organisation
--                                     (dans l'ancienne structure, il voyait toute l'agence)
--   membre d'une marque             → client de ce workspace
-- Un compte n'a qu'un rôle : oncue, puis founder, puis monteur, puis client.
-- Rejouable : n'écrase aucun rôle existant.
-- =====================================================================
do $$
begin
  if to_regclass('ancien.agencies') is null then
    raise notice 'Pas d''ancienne structure : rien à recopier.';
    return;
  end if;

  create temp table carte_agences on commit drop as
  select a.id as agency_id,
         coalesce((select o.id from public.organizations o
                    where lower(o.name) = lower(trim(a.name))
                       or (lower(trim(a.name)) = 'capt' and o.name = 'Capt Production')
                    order by (o.name = 'Capt Production') desc limit 1), a.id) as organization_id,
         a.name, a.created_at
    from ancien.agencies a;

  insert into public.organizations (id, name, created_at)
  select c.agency_id, left(trim(c.name), 80), c.created_at
    from carte_agences c where c.organization_id = c.agency_id
  on conflict do nothing;

  update public.brands b set organization_id = c.organization_id
    from ancien.brands a join carte_agences c on c.agency_id = a.agency_id
   where a.id = b.id and b.organization_id is distinct from c.organization_id;

  insert into public.memberships (user_id, role)
  select p.user_id, 'oncue' from ancien.platform_admins p
   where exists (select 1 from auth.users u where u.id = p.user_id)
  on conflict (user_id) do nothing;

  insert into public.memberships (user_id, role, organization_id)
  select distinct on (m.user_id) m.user_id, 'founder', c.organization_id
    from ancien.agency_members m join carte_agences c on c.agency_id = m.agency_id
   where m.role = 'admin' and exists (select 1 from auth.users u where u.id = m.user_id)
   order by m.user_id, m.created_at
  on conflict (user_id) do nothing;

  insert into public.memberships (user_id, role, organization_id)
  select distinct on (m.user_id) m.user_id, 'monteur', c.organization_id
    from ancien.agency_members m join carte_agences c on c.agency_id = m.agency_id
   where m.role = 'monteur' and exists (select 1 from auth.users u where u.id = m.user_id)
   order by m.user_id, m.created_at
  on conflict (user_id) do nothing;

  insert into public.workspace_assignments (user_id, brand_id)
  select m.user_id, b.id
    from public.memberships m join public.brands b on b.organization_id = m.organization_id
   where m.role = 'monteur'
     and exists (select 1 from ancien.agency_members a where a.user_id = m.user_id and a.role = 'monteur')
  on conflict do nothing;

  insert into public.memberships (user_id, role, brand_id)
  select distinct on (bm.user_id) bm.user_id, 'client', bm.brand_id
    from ancien.brand_members bm
   where exists (select 1 from auth.users u where u.id = bm.user_id)
     and exists (select 1 from public.brands b where b.id = bm.brand_id)
   order by bm.user_id, bm.created_at
  on conflict (user_id) do nothing;
end $$;
