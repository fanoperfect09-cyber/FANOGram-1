-- FANOGram : nettoyage automatique (garde le stockage gratuit de Supabase léger et supprime les fichiers de vue unique).
-- Prérequis : la fonction « cleanup-media » est déployée (supabase/functions/cleanup-media).
create extension if not exists pg_cron with schema pg_catalog;
select cron.unschedule(jobid) from cron.job where jobname in ('fanogram-nettoyage', 'fanogram-nettoyage-medias', 'fanogram-nettoyage-base');

-- toutes les heures : fichiers de vue unique expirés + médias de statuts expirés depuis plus de 14 jours
select cron.schedule('fanogram-nettoyage-medias', '7 * * * *', $job$
  select net.http_post(
    url := 'https://fxprwvmhloiabgvrmoqu.supabase.co/functions/v1/cleanup-media',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-hc-internal-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'hc_internal_push_secret')));
$job$);

-- chaque nuit : notifications de plus de 30 jours et appels de plus de 90 jours
select cron.schedule('fanogram-nettoyage-base', '17 3 * * *', $job$
  delete from public.notifications where created_at < now() - interval '30 days';
  delete from public.calls where created_at < now() - interval '90 days';
$job$);
