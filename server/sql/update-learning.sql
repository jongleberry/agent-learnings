WITH changed AS (
  UPDATE learnings SET
    repository = $3, paths = $4, title = $5, description = $6, markdown = $7, source = $8,
    note = $9, machine = $10, branch = $11, version = version + 1, updated_at = now(),
    openai_embedding = NULL, openai_embedding_model = NULL, openai_embedding_input_hash = NULL,
    openai_embedded_at = NULL, gemini_embedding = NULL, gemini_embedding_model = NULL,
    gemini_embedding_input_hash = NULL, gemini_embedded_at = NULL
  WHERE id = $1 AND version = $2 AND NOT archived
  RETURNING id, repository, paths, title, description, markdown, source, branch, version, archived, note, machine,
    to_json(created_at) #>> '{}' AS "createdAt", to_json(updated_at) #>> '{}' AS "updatedAt"
), revision AS (
  INSERT INTO learning_revisions (id, version, snapshot)
  SELECT changed.id, changed.version, to_jsonb(changed) FROM changed
)
SELECT id, repository, paths, title, description, markdown, source, branch, version, archived, note, machine,
  "createdAt", "updatedAt",
  /* fragment:learning-links */ AS links, /* fragment:learning-usage */ AS usage
FROM changed AS learning
