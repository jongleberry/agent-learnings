INSERT INTO embedding_rejections (learning_id, version, model)
SELECT learning.id, learning.version, $3
FROM unnest($1::uuid[], $2::integer[]) AS input(id, version)
JOIN learnings AS learning ON learning.id = input.id AND learning.version = input.version
-- Concurrent sweeps lock overlapping rejection rows in the same order, so they cannot deadlock.
ORDER BY learning.id
ON CONFLICT (learning_id) DO UPDATE SET
  version = EXCLUDED.version, model = EXCLUDED.model, rejected_at = now()
