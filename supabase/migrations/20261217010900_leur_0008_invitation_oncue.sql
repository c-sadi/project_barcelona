-- 0008 : invitation d'un compte « Oncue » (équipe Oncue, accès à toutes les agences).
--
-- Jusqu'ici une invitation ne pouvait donner que founder, monteur ou client. Le rôle oncue s'ajoute,
-- mais seul un compte Oncue peut l'inviter : un founder reste limité à son agence et à ces 3 rôles.
-- Un compte oncue n'est rattaché à aucune agence (l'agence de l'invitation est ignorée à l'acceptation)
-- et ne compte pas dans les places d'une offre.
-- Rétrocompatible et idempotent : les invitations existantes ne changent pas.

alter table public.invitations drop constraint if exists invitations_role_check;
alter table public.invitations add constraint invitations_role_check
  check (role in ('founder', 'monteur', 'client', 'oncue'));

drop policy if exists "invitations write" on public.invitations;
create policy "invitations write" on public.invitations for insert to authenticated
  with check (
    (select private.my_role()) = 'oncue'
    or ((select private.my_role()) = 'founder' and organization_id = (select private.my_org()) and role <> 'oncue')
  );

create or replace function private.guard_invitation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'oncue' then
    if coalesce(private.my_role(), 'oncue') <> 'oncue' then
      raise exception 'Seule l''équipe Oncue peut inviter un compte Oncue.' using errcode = 'P0001';
    end if;
    new.brand_ids := '{}';
  end if;
  if new.role = 'client' and coalesce(array_length(new.brand_ids, 1), 0) <> 1 then
    raise exception 'Un accès client se donne pour un seul workspace client.' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(new.brand_ids) b where private.brand_org(b) is distinct from new.organization_id) then
    raise exception 'Workspace client inconnu dans cette agence.' using errcode = 'P0001';
  end if;
  if exists (select 1 from auth.users u join public.memberships m on m.user_id = u.id where lower(u.email) = new.email) then
    raise exception 'Cette adresse a déjà un compte Oncue.' using errcode = 'P0001';
  end if;
  if new.role <> 'oncue' then
    perform private.guard_seats(new.organization_id, new.role, null);
  end if;
  new.invited_by := coalesce(new.invited_by, auth.uid());
  return new;
end $$;

create or replace function private.accept_invitation() returns trigger
language plpgsql security definer set search_path = '' as $$
declare inv public.invitations;
begin
  select * into inv from public.invitations
   where email = lower(new.email) and accepted_at is null order by created_at desc limit 1;
  if inv.id is null then return new; end if;
  insert into public.memberships (user_id, role, organization_id, brand_id)
  values (new.id, inv.role,
          case when inv.role in ('client', 'oncue') then null else inv.organization_id end,
          case when inv.role = 'client' then inv.brand_ids[1] end)
  on conflict (user_id) do nothing;
  if inv.role = 'monteur' then
    insert into public.workspace_assignments (user_id, brand_id)
    select new.id, b from unnest(inv.brand_ids) b on conflict do nothing;
  end if;
  update public.invitations set accepted_at = now() where id = inv.id;
  return new;
end $$;
