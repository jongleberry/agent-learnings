SELECT id, repository, paths, title, markdown, source, version, archived, note, machine,
  /* fragment:learning-links */ AS links, /* fragment:learning-usage */ AS usage
FROM learnings AS learning WHERE id = $1
