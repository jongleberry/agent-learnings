WITH changed AS (
  UPDATE learnings SET
    repository = $3, paths = $4, title = $5, markdown = $6, source = $7,
    note = $8, machine = $9, version = version + 1, updated_at = now(),
    embedding = NULL, embedding_model = NULL, embedding_input_hash = NULL, embedded_at = NULL
  WHERE id = $1 AND version = $2 AND NOT archived
  RETURNING id, repository, paths, title, markdown, source, version, archived, note, machine
), revision AS (
  INSERT INTO learning_revisions (id, version, snapshot)
  SELECT changed.id, changed.version, to_jsonb(changed) FROM changed
)
SELECT id, repository, paths, title, markdown, source, version, archived, note, machine,
  /* fragment:learning-links */ AS links, /* fragment:learning-usage */ AS usage
FROM changed AS learning
