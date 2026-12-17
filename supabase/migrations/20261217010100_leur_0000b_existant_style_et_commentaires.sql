-- Ajouts du 19/11 (déjà appliqués sur le projet Supabase de la plateforme ; à rejouer seulement sur une nouvelle base).

-- 1. Style de sous-titres d'un nouveau client, choisi à l'import (copié par n8n dans la table Clients du robot)
alter table public.brands add column if not exists style jsonb, add column if not exists style_sync text;
comment on column public.brands.style is 'Style de sous-titres choisi à la création du client (copié par n8n dans Clients.style)';
comment on column public.brands.style_sync is 'null = pas de style ; pending = à copier dans Clients ; done = copié';

-- 2. Un commentaire humain passe la vidéo en « Modifications requises » (changes)
create or replace function public.set_status_on_comment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.parent_id is null and new.author_id is not null then
    update public.videos
       set status = 'changes', updated_at = now()
     where id = new.video_id and status not in ('changes', 'approved');
  end if;
  return new;
end;
$$;
revoke execute on function public.set_status_on_comment() from public, anon, authenticated;
drop trigger if exists comments_set_status on public.comments;
create trigger comments_set_status after insert on public.comments
  for each row execute function public.set_status_on_comment();
