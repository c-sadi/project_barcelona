-- 0014 : agent_context retrouve la marque par le code client du robot quand la vidéo
-- n'existe pas sur la plateforme (vidéos envoyées directement au robot).
-- Idempotent (create or replace), même signature et mêmes droits qu'en 0013.

create or replace function public.agent_context(p_video uuid default null, p_code text default null)
returns jsonb
language sql
stable
set search_path to ''
as $function$
  with marque as (
    select b.id, b.organization_id, 1 as rang from public.videos v join public.brands b on b.id = v.brand_id
     where v.id = p_video
    union all
    select b.id, b.organization_id, 2 as rang from public.brands b
     where p_code is not null
       and lower(regexp_replace(translate(b.name,
             'àâäáãåçéèêëíìîïñóòôöõúùûüýÿÀÂÄÁÃÅÇÉÈÊËÍÌÎÏÑÓÒÔÖÕÚÙÛÜÝ',
             'aaaaaaceeeeiiiinooooouuuuyyAAAAAACEEEEIIIINOOOOOUUUUY'), '[^a-zA-Z0-9]+', '', 'g')) = lower(p_code)
    order by rang
    limit 1
  )
  select coalesce((select jsonb_build_object(
    'brand_id', m.id,
    'organization_id', m.organization_id,
    'glossaire', coalesce((
      select jsonb_agg(jsonb_build_object('ecrire', g.term, 'note', g.note) order by g.brand_id nulls last, lower(g.term))
        from public.glossary_terms g
       where g.organization_id = m.organization_id and (g.brand_id is null or g.brand_id = m.id)), '[]'::jsonb),
    'lecons', coalesce((
      select jsonb_agg(x.lesson order by x.created_at)
        from (select a.lesson, a.created_at from public.agent_memories a
               where a.organization_id = m.organization_id and a.active
                 and (a.brand_id is null or a.brand_id = m.id)
               order by a.created_at desc limit 40) x), '[]'::jsonb))
  from marque m), '{"brand_id": null, "glossaire": [], "lecons": []}'::jsonb)
$function$;

revoke execute on function public.agent_context(uuid, text) from public, anon, authenticated;
grant execute on function public.agent_context(uuid, text) to service_role;
