-- =====================================================================
-- 0003 : « Résolu » réservé à oncue, founder et monteur, aussi à la création.
--
-- Depuis 0001, un client ne peut pas changer « résolu » sur un commentaire
-- existant. Il pouvait encore créer un commentaire directement marqué
-- résolu : le même contrôle s'applique maintenant à la création.
-- Idempotent. Ne touche à aucune donnée.
-- =====================================================================

create or replace function private.guard_comment_resolved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (case when tg_op = 'INSERT' then coalesce(new.resolved, false)
           else new.resolved is distinct from old.resolved end)
     and (select auth.uid()) is not null
     and coalesce(private.my_role(), 'client') = 'client' then
    raise exception 'Seuls Oncue, les founders et les monteurs peuvent marquer un commentaire comme résolu.';
  end if;
  return new;
end $$;

drop trigger if exists comments_guard_resolved on public.comments;
create trigger comments_guard_resolved
  before insert or update on public.comments
  for each row execute function private.guard_comment_resolved();
