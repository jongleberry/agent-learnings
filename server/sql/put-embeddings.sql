UPDATE learnings AS learning SET
  embedding = input.embedding::vector(1536), embedding_model = $4, embedded_at = now(),
  embedding_input_hash = learning_content_hash(learning.title, learning.description, learning.markdown)
FROM unnest($1::uuid[], $2::integer[], $3::text[]) AS input(id, version, embedding)
WHERE learning.id = input.id AND learning.version = input.version AND NOT learning.archived
