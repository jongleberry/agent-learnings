WITH changed AS (
  INSERT INTO learnings (repository, paths, title, description, markdown, source, machine, branch)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
  RETURNING id, repository, paths, title, description, markdown, source, branch, version, archived, note, machine,
    to_json(created_at) #>> '{}' AS "createdAt", to_json(updated_at) #>> '{}' AS "updatedAt"
), revision AS (
  INSERT INTO learning_revisions (id, version, snapshot)
  SELECT changed.id, changed.version, to_jsonb(changed) FROM changed
)
SELECT id, repository, paths, title, description, markdown, source, branch, version, archived, note, machine,
  "createdAt", "updatedAt", '[]'::jsonb AS links,
  '{"searchHits":0,"reads":0,"lastUsedAt":null}'::jsonb AS usage FROM changed
