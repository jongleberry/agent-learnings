WITH pending AS (
  SELECT id, repository, paths, title, markdown, source, version, archived, note, machine FROM learnings
  WHERE NOT archived AND embedding IS NULL ORDER BY id LIMIT $1
)
SELECT id, repository, paths, title, markdown, source, version, archived, note, machine,
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', link.id, 'fromId', link.from_id, 'toId', link.to_id,
      'reason', link.reason, 'source', link.source, 'machine', link.machine
    ) ORDER BY link.id)
    FROM learning_links AS link
    WHERE link.from_id = learning.id OR link.to_id = learning.id
  ), '[]'::jsonb) AS links
FROM pending AS learning ORDER BY id
