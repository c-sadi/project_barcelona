-- =====================================================================
-- Recopie des données de l'ancienne structure (schéma « ancien ») dans les tables du site Oncue.
-- Placée juste après leurs migrations 0000 / 0000b : les migrations suivantes (organisations,
-- styles, projets…) traitent donc ces données exactement comme sur leur base d'origine.
--
-- Les identifiants sont conservés (marques, vidéos, versions, commentaires) : les chemins des
-- fichiers du stockage restent valables tels quels.
-- Les 9 marques d'exemple créées par 0000 sont retirées quand une marque du même nom existe déjà
-- chez nous (elle prend sa place, avec son identifiant d'origine).
-- Rejouable : ne fait rien sans schéma « ancien », et n'écrase rien.
-- =====================================================================
do $$
begin
  if to_regclass('ancien.brands') is null then
    raise notice 'Pas d''ancienne structure : rien à recopier.';
    return;
  end if;

  -- Profils (prénom affiché)
  insert into public.profiles (id, full_name, created_at)
  select p.id, nullif(left(trim(coalesce(p.full_name, '')), 60), ''), p.created_at
    from ancien.profiles p
   where exists (select 1 from auth.users u where u.id = p.id)
  on conflict (id) do update set full_name = coalesce(public.profiles.full_name, excluded.full_name);

  -- Marques : les marques d'exemple de 0000 laissent la place aux nôtres du même nom
  delete from public.brands b
   where b.created_by is null
     and exists (select 1 from ancien.brands a where lower(trim(a.name)) = lower(trim(b.name)) and a.id <> b.id)
     and not exists (select 1 from public.videos v where v.brand_id = b.id);
  insert into public.brands (id, name, created_by, created_at, style, style_sync)
  select a.id, left(trim(a.name), 80), a.created_by, a.created_at, a.style, a.style_sync
    from ancien.brands a
  on conflict (id) do nothing;

  -- Vidéos : statuts connus du site gardés ; anciens statuts (« to_subtitle », « in_progress »…) → needs_review,
  -- affiché « À sous-titrer » par le site (qui plante sur un statut qu'il ne connaît pas)
  insert into public.videos (id, brand_id, campaign, title, status, aspect, due_at, regen_state,
                             created_by, created_at, updated_at)
  select v.id, v.brand_id, v.campaign, v.title,
         case when v.status in ('requires_validation', 'needs_review', 'changes', 'approved', 'failed')
              then v.status else 'needs_review' end,
         v.aspect, v.due_at, v.regen_state, v.created_by, v.created_at, v.updated_at
    from ancien.videos v
  on conflict (id) do nothing;

  insert into public.video_versions (id, video_id, number, storage_path, thumb_path, duration, width, height,
                                     size_bytes, note, subtitle_state, uploaded_by, created_at)
  select id, video_id, number, storage_path, thumb_path, duration, width, height,
         size_bytes, note, subtitle_state, uploaded_by, created_at
    from ancien.video_versions
  on conflict (id) do nothing;

  insert into public.comments (id, video_id, version, parent_id, author_id, time_sec, x, y, body, resolved, created_at)
  select id, video_id, version, parent_id, author_id, time_sec, x, y, body, resolved, created_at
    from ancien.comments
  on conflict (id) do nothing;

  insert into public.approvals (video_id, version, user_id, created_at)
  select video_id, version, user_id, created_at
    from ancien.approvals
  on conflict do nothing;
end $$;
