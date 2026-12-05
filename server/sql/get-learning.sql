SELECT id, repository, paths, title, description, markdown, source, branch, version, archived, note, machine,
  to_json(created_at) #>> '{}' AS "createdAt", to_json(updated_at) #>> '{}' AS "updatedAt",
  /* fragment:learning-links */ AS links, /* fragment:learning-usage */ AS usage
FROM learnings AS learning WHERE id = $1
