-- 0010 : places d'équipe.
--
-- Comptent : le founder et les monteurs de l'agence (comptes créés et invitations en attente).
-- Ne comptent pas : l'équipe Oncue, les clients, et les anciens comptes de test (adresse en .test),
-- qui ne servent plus depuis la suppression du mode démo.
-- Exemple Capt Production : Lorenzo (founder) + le monteur = 2 places.
-- Rétrocompatible et idempotent : seul le calcul change, aucune donnée n'est modifiée.

create or replace function private.seats_used(o uuid, exclude_user uuid default null)
returns integer language sql stable security definer set search_path = '' as $$
  select ((select count(*) from public.memberships m join auth.users u on u.id = m.user_id
            where m.organization_id = o and m.role in ('founder', 'monteur')
              and m.user_id is distinct from exclude_user
              and lower(coalesce(u.email, '')) not like '%.test')
        + (select count(*) from public.invitations i
            where i.organization_id = o and i.accepted_at is null and i.role in ('founder', 'monteur')
              and i.email not like '%.test'))::int
$$;
revoke all on function private.seats_used(uuid, uuid) from public, anon, authenticated;

create or replace function private.guard_seats(o uuid, r text, exclude_user uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
declare lim record; used integer;
begin
  select * into lim from private.org_limits(o);
  if lim.plan is null then return; end if;
  if r = 'client' then
    if not lim.invites then
      raise exception 'L''offre Créateur n''inclut pas les accès invités (validation client).' using errcode = 'P0001';
    end if;
    return;
  end if;
  if r not in ('founder', 'monteur') then return; end if;
  if lim.places is null then return; end if;
  used := private.seats_used(o, exclude_user);
  if used >= lim.places then
    raise exception 'Toutes les places de votre offre sont utilisées (% sur %).', used, lim.places using errcode = 'P0001';
  end if;
end $$;

create or replace function public.org_usage(o uuid)
returns table (plan text, places integer, places_used integer, videos integer, videos_used integer,
               invites boolean, style_edits integer, style_edits_used integer)
language sql stable security definer set search_path = '' as $$
  select l.plan, l.places,
         private.seats_used(o),
         l.videos,
         (select count(*) from public.videos v join public.brands b on b.id = v.brand_id
           where b.organization_id = o and not v.is_demo and v.created_at >= date_trunc('month', now()))::int,
         l.invites, l.style_edits,
         (select count(*) from public.style_edits e where e.organization_id = o and e.created_at >= date_trunc('month', now()))::int
    from private.org_limits(o) l
   where (select private.my_role()) = 'oncue' or o = (select private.my_org())
$$;
