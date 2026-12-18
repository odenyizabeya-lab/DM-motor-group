-- DM Motor Group — Supabase storage audit queries (READ-ONLY, safe to run)
-- Run these one at a time in: Supabase Dashboard → SQL Editor → New query

-- 1) Storage used by each bucket
SELECT bucket_id, count(*) AS files,
       pg_size_pretty(sum((metadata->>'size')::bigint)) AS total
FROM storage.objects
GROUP BY bucket_id
ORDER BY sum((metadata->>'size')::bigint) DESC;

-- 2) vehicle-media usage by folder (this is the screenshot you already sent)
SELECT split_part(name,'/',1) AS prefix, count(*) AS files,
       pg_size_pretty(sum((metadata->>'size')::bigint)) AS total
FROM storage.objects
WHERE bucket_id = 'vehicle-media'
GROUP BY 1
ORDER BY sum((metadata->>'size')::bigint) DESC;

-- 3) NEXT STEP: list the actual files inside v20 and video-scans
--    (send me a screenshot of this result)
SELECT name, pg_size_pretty((metadata->>'size')::bigint) AS size, created_at
FROM storage.objects
WHERE bucket_id = 'vehicle-media'
  AND (name LIKE 'v20/%' OR name LIKE 'video-scans/%')
ORDER BY (metadata->>'size')::bigint DESC
LIMIT 30;

-- 4) The 20 largest files in the whole project
SELECT bucket_id, name, pg_size_pretty((metadata->>'size')::bigint) AS size
FROM storage.objects
ORDER BY (metadata->>'size')::bigint DESC
LIMIT 20;

-- 5) Database table sizes + row counts
SELECT relname AS table_name,
       pg_size_pretty(pg_total_relation_size(relid)) AS total,
       pg_size_pretty(pg_relation_size(relid)) AS heap,
       pg_size_pretty(pg_indexes_size(relid)) AS indexes,
       n_live_tup AS rows
FROM pg_stat_user_tables
ORDER BY pg_total_relation_size(relid) DESC
LIMIT 20;
