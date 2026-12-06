SELECT embedding::text AS embedding
FROM query_embeddings
WHERE model = $1 AND content_hash = $2
LIMIT 1
