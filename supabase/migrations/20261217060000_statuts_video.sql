-- =====================================================================
-- Statuts des vidéos : uniquement ceux que le site connaît. Rejouable.
-- Les vidéos recopiées de l'ancienne base pouvaient garder « to_subtitle » ou « in_progress » :
-- le site plantait en les affichant. Elles passent à « needs_review », affiché « À sous-titrer ».
-- =====================================================================
update public.videos
   set status = 'needs_review'
 where status not in ('requires_validation', 'needs_review', 'changes', 'approved', 'failed');
