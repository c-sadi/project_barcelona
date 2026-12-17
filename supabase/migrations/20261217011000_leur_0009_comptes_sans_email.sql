-- [Copie adaptée pour project_barcelona] Les appels aux webhooks n8n d'origine sont remplacés par
-- private.prevenir_moteur / private.envoyer_alerte (moteur Python, migration 20261217000200).
-- Le reste du fichier est identique à l'original.
-- 0009 : comptes créés sans boîte mail réelle (identifiants internes, ex. accès de démonstration).
--
-- Une invitation marquée « sans_email » (réservé à l'équipe Oncue) permet de créer le compte
-- directement depuis la page de connexion (« Créer mon compte ») : la personne choisit son mot de passe,
-- l'adresse est confirmée d'office et AUCUN e-mail n'est envoyé (ni confirmation, ni alerte).
-- Les invitations classiques ne changent pas : elles passent toujours par l'e-mail de confirmation.
-- Rétrocompatible et idempotent.

alter table public.invitations add column if not exists sans_email boolean not null default false;

-- Seule l'équipe Oncue peut créer une invitation sans e-mail
create or replace function private.guard_invitation_sans_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.sans_email and coalesce(private.my_role(), 'oncue') <> 'oncue' then
    raise exception 'Seule l''équipe Oncue peut créer un accès sans e-mail.' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists invitations_guard_sans_email on public.invitations;
create trigger invitations_guard_sans_email before insert or update of sans_email on public.invitations
  for each row execute function private.guard_invitation_sans_email();

-- Création du compte par la personne invitée (mot de passe choisi par elle, jamais stocké en clair)
create or replace function public.claim_invited_account(p_email text, p_password text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  e text := lower(trim(coalesce(p_email, '')));
  uid uuid := gen_random_uuid();
begin
  if not exists (select 1 from public.invitations i where i.email = e and i.sans_email and i.accepted_at is null) then
    return 'pas_concerne';
  end if;
  if length(coalesce(p_password, '')) < 8 then
    raise exception 'Mot de passe trop court (8 caractères minimum).' using errcode = 'P0001';
  end if;
  if exists (select 1 from auth.users u where lower(u.email) = e) then
    raise exception 'Ce compte existe déjà : connectez-vous.' using errcode = 'P0001';
  end if;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', e,
          extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
          '{"provider":"email","providers":["email"],"sans_email":true}'::jsonb, '{}'::jsonb, now(), now(),
          '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), uid, uid::text, 'email',
          jsonb_build_object('sub', uid::text, 'email', e, 'email_verified', true), now(), now(), now());
  return 'cree';
end $$;

revoke all on function public.claim_invited_account(text, text) from public;
grant execute on function public.claim_invited_account(text, text) to anon, authenticated;

-- Alertes par e-mail : jamais vers une adresse sans boîte mail (l'alerte part à l'adresse de secours n8n)
create or replace function private.send_alert_email() returns trigger
language plpgsql security definer set search_path = '' as $$
declare dest jsonb; info jsonb;
begin
  select coalesce(jsonb_agg(distinct jsonb_build_object('email', u.email, 'nom', coalesce(p.full_name, ''), 'role', m.role)), '[]'::jsonb)
    into dest
    from public.memberships m
    join auth.users u on u.id = m.user_id
    left join public.profiles p on p.id = m.user_id
   where u.email is not null
     and not coalesce((u.raw_app_meta_data ->> 'sans_email')::boolean, false)
     and ((m.role = 'founder' and m.organization_id = new.organization_id)
       or (m.role = 'monteur' and m.organization_id = new.organization_id
           and exists (select 1 from public.workspace_assignments wa where wa.user_id = m.user_id and wa.brand_id = new.brand_id)));
  select jsonb_build_object('video', x.title, 'client', b.name, 'agence', o.name)
    into info
    from public.videos x join public.brands b on b.id = x.brand_id left join public.organizations o on o.id = b.organization_id
   where x.id = new.video_id;
  perform private.envoyer_alerte(jsonb_build_object('notification', to_jsonb(new), 'infos', coalesce(info, '{}'::jsonb), 'destinataires', dest));
  return new;
end $$;
