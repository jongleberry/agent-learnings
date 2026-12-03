SELECT (
  SELECT jsonb_agg(revision.snapshot ORDER BY revision.version)
  FROM learning_revisions AS revision WHERE revision.id = learning.id
) AS snapshots,
  learning_links_json(learning.id) AS links
FROM learnings AS learning WHERE id = $1
