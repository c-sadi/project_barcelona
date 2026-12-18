-- Invitation d'une personne qui a DÉJÀ un compte sans rôle (elle s'est inscrite avant d'être invitée et voit
-- « Accès en attente ») : jusqu'ici l'invitation ne s'appliquait qu'à la création d'un compte, donc jamais.
-- Désormais, si un compte sans rôle existe pour cette adresse, le rôle et les accès sont posés tout de suite
-- (mêmes règles que private.accept_invitation, à la création d'un compte).
create or replace function private.invitation_compte_existant() returns trigger
language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  select u.id into uid from auth.users u
   where lower(u.email) = lower(new.email)
     and not exists (select 1 from public.memberships m where m.user_id = u.id)
   order by u.created_at desc limit 1;
  if uid is null then return new; end if;
  insert into public.memberships (user_id, role, organization_id, brand_id)
  values (uid, new.role,
          case when new.role = 'client' then null else new.organization_id end,
          case when new.role = 'client' then new.brand_ids[1] end)
  on conflict (user_id) do nothing;
  if new.role = 'monteur' then
    insert into public.workspace_assignments (user_id, brand_id)
    select uid, b from unnest(new.brand_ids) b on conflict do nothing;
  end if;
  update public.invitations set accepted_at = now() where id = new.id;
  return new;
end $$;
revoke all on function private.invitation_compte_existant() from public, anon, authenticated;

drop trigger if exists invitations_compte_existant on public.invitations;
create trigger invitations_compte_existant after insert on public.invitations
  for each row execute function private.invitation_compte_existant();
