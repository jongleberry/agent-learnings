WITH pending AS (
  SELECT id, repository, paths, title, markdown, source, version, archived, note, machine FROM learnings
  WHERE NOT archived AND embedding IS NULL ORDER BY id LIMIT $1
)
SELECT id, repository, paths, title, markdown, source, version, archived, note, machine,
  learning_links_json(learning.id) AS links
FROM pending AS learning ORDER BY id
