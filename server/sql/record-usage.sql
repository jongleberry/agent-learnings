INSERT INTO learning_usage_daily (learning_id, day, search_hits, reads)
SELECT learning.id, (now() AT TIME ZONE 'UTC')::date,
  CASE WHEN $2 = 'search' THEN 1 ELSE 0 END, CASE WHEN $2 = 'read' THEN 1 ELSE 0 END
FROM learnings AS learning WHERE learning.id = ANY($1::uuid[])
-- Concurrent requests lock shared daily buckets in the same order, so they cannot deadlock.
ORDER BY learning.id, (now() AT TIME ZONE 'UTC')::date
ON CONFLICT (learning_id, day) DO UPDATE SET
  search_hits = learning_usage_daily.search_hits + EXCLUDED.search_hits,
  reads = learning_usage_daily.reads + EXCLUDED.reads
