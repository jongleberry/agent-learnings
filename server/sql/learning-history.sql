SELECT (
  SELECT jsonb_agg(revision.snapshot ORDER BY revision.version)
  FROM learning_revisions AS revision WHERE revision.id = learning.id
) AS snapshots,
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', link.id, 'fromId', link.from_id, 'toId', link.to_id,
      'reason', link.reason, 'source', link.source, 'machine', link.machine
    ) ORDER BY link.id)
    FROM learning_links AS link
    WHERE link.from_id = learning.id OR link.to_id = learning.id
  ), '[]'::jsonb) AS links
FROM learnings AS learning WHERE id = $1
