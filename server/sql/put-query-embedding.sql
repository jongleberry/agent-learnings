INSERT INTO query_embeddings (model, content_hash, embedding)
VALUES ($1, $2, $3::vector(1536))
ON CONFLICT ON CONSTRAINT query_embeddings_pkey DO NOTHING
