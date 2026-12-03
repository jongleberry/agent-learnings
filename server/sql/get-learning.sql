SELECT id, repository, paths, title, markdown, source, version, archived, note, machine,
  learning_links_json(learning.id) AS links
FROM learnings AS learning WHERE id = $1
