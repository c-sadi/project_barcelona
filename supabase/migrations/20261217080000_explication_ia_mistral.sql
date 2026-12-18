-- =====================================================================
-- Messages des alertes (cloche et e-mails) : l'IA est maintenant Mistral. Rejouable.
-- Reprise de private.explain_failure (leur 0007) avec trois changements :
--   1. « L'IA (Gemini) » devient « L'IA (Mistral) » ; on reconnaît « mistral » au lieu de « gemini ».
--   2. Clé d'IA absente ou refusée (401) : cause et solution claires (vérifier les secrets GitHub).
--   3. Les erreurs de transcription sont reconnues avant celles des agents (« model=whisper » les faisait
--      passer pour une erreur de l'IA de sous-titrage).
-- Le reste est inchangé, mot pour mot.
-- =====================================================================
create or replace function private.explain_failure(src text, step text, msg text)
returns table (reason text, fix text)
language plpgsql immutable set search_path = '' as $$
declare t text := lower(coalesce(step, '') || ' ' || coalesce(msg, ''));
begin
  if src = 'surveillance' then
    return query select
      'Aucune réponse du robot depuis plus de 10 minutes : le traitement s''est arrêté sans prévenir.'::text,
      'Cliquez sur « Relancer ». Si l''alerte revient, ouvrez l''onglet Actions du dépôt GitHub du moteur (workflow « Oncue – moteur ») pour voir l''étape bloquée.'::text;
  elsif t ~ '(api_key absente|error: 401|http 401|unauthorized)' then
    return query select
      'Une clé d''accès à un service d''IA est absente ou refusée, à l''étape « ' || coalesce(step, '?') || ' ».',
      'Vérifiez les secrets du dépôt GitHub (Settings › Secrets and variables › Actions) : MISTRAL_API_KEY et GROQ_API_KEY. Puis cliquez sur « Relancer ».'::text;
  elsif t ~ '(transcri|groq|audio|whisper)' then
    return query select
      'La transcription de l''audio a échoué (son absent, fichier illisible ou service de transcription indisponible).',
      'Vérifiez que la vidéo a du son, puis cliquez sur « Relancer ». Sinon, réimportez-la en MP4.'::text;
  elsif t ~ '(required format|output parser|contrôle qualité|controle qualite|agent|mistral|model)' then
    return query select
      'L''IA (Mistral) a renvoyé une réponse inutilisable à l''étape « ' || coalesce(step, '?') || ' ».',
      'Cliquez sur « Relancer » : ce problème est en général passager.'::text;
  elsif t ~ '(429|quota|rate limit|too many)' then
    return query select
      'Limite d''utilisation atteinte (IA ou stockage) à l''étape « ' || coalesce(step, '?') || ' ».',
      'Patientez 2 à 3 minutes, puis cliquez sur « Relancer ».'::text;
  elsif t ~ '(storage|télécharger|telecharger|404|500|502|503|504|544|timeout|timed out|econn)' then
    return query select
      'La vidéo sous-titrée n''a pas pu être transférée depuis le robot (stockage indisponible ou trop lent).',
      'Cliquez sur « Relancer » dans quelques minutes : le rendu sera refait.'::text;
  elsif t ~ '(github|runner|dispatch|lancer le rendu|workflow run)' then
    return query select
      'Le robot de rendu (GitHub) n''a pas pu démarrer ou a planté.',
      'Cliquez sur « Relancer ». Si ça recommence, vérifiez que le jeton GitHub (GITHUB_TOKEN, réglages Vercel) est valide.'::text;
  else
    return query select
      'Le traitement s''est arrêté à l''étape « ' || coalesce(nullif(step, ''), 'inconnue') || ' » : ' || left(coalesce(msg, 'aucun détail'), 200),
      'Cliquez sur « Relancer ». Si l''erreur revient, transmettez ce message à l''équipe Oncue.'::text;
  end if;
end $$;
