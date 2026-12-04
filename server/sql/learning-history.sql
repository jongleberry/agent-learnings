SELECT (
  SELECT jsonb_agg(revision.snapshot ORDER BY revision.version)
  FROM learning_revisions AS revision WHERE revision.id = learning.id
) AS snapshots,
  /* fragment:learning-links */ AS links, /* fragment:learning-usage */ AS usage
FROM learnings AS learning WHERE id = $1
