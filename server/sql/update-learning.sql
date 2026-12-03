WITH changed AS (
  UPDATE learnings SET
    repository = $3, paths = $4, title = $5, markdown = $6, source = $7,
    note = $8, machine = $9, version = version + 1, embedding = NULL
  WHERE id = $1 AND version = $2 AND NOT archived
  RETURNING id, repository, paths, title, markdown, source, version, archived, note, machine
), revision AS (
  INSERT INTO learning_revisions (id, version, snapshot)
  SELECT changed.id, changed.version, to_jsonb(changed) FROM changed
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
FROM changed AS learning
