WITH changed AS (
  UPDATE learnings SET
    archived = true, note = $3, source = $4, machine = $5,
    version = version + 1, updated_at = now(),
    embedding = NULL, embedding_model = NULL, embedding_input_hash = NULL, embedded_at = NULL
  WHERE id = $1 AND version = $2 AND NOT archived
    AND ($6::uuid IS NULL OR ($6 <> $1 AND EXISTS (SELECT 1 FROM learnings WHERE id = $6)))
  RETURNING id, repository, paths, title, description, markdown, source, branch, version, archived, note, machine,
    to_json(created_at) #>> '{}' AS "createdAt", to_json(updated_at) #>> '{}' AS "updatedAt"
)
INSERT INTO learning_revisions (id, version, snapshot)
SELECT changed.id, changed.version, to_jsonb(changed) FROM changed
