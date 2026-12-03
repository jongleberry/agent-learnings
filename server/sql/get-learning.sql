SELECT id, repository, paths, title, markdown, source, version, archived, note, machine,
  /* fragment:learning-links */ AS links
FROM learnings AS learning WHERE id = $1
