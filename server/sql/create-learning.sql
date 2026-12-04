WITH changed AS (
  INSERT INTO learnings (repository, paths, title, markdown, source, machine)
  VALUES ($1, $2, $3, $4, $5, $6)
  RETURNING id, repository, paths, title, markdown, source, version, archived, note, machine
), revision AS (
  INSERT INTO learning_revisions (id, version, snapshot)
  SELECT changed.id, changed.version, to_jsonb(changed) FROM changed
)
SELECT id, repository, paths, title, markdown, source, version, archived, note, machine, '[]'::jsonb AS links,
  '{"searchHits":0,"reads":0,"lastUsedAt":null}'::jsonb AS usage FROM changed
