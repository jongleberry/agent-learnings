WITH search_query AS (
  SELECT websearch_to_tsquery('pg_catalog.english', $3) AS words,
    cardinality($2::text[]) > 0 AS has_path_filter
), signals AS (
  SELECT id, repository, paths, title, markdown, source, version, archived, note, machine,
    ARRAY(
      SELECT DISTINCT stored.path FROM unnest(paths) AS stored(path)
      WHERE EXISTS (
        SELECT 1 FROM unnest($2::text[]) AS requested(path)
        WHERE stored.path = requested.path
          OR (right(stored.path, 1) = '/' AND starts_with(requested.path, stored.path))
          OR (right(requested.path, 1) = '/' AND starts_with(stored.path, requested.path))
      ) ORDER BY stored.path
    ) AS matched_paths,
    has_path_filter,
    CASE WHEN $4 IN ('text', 'hybrid') AND search_document @@ words
      THEN ts_rank(search_document, words) ELSE 0
    END AS text_rank,
    CASE WHEN $4 IN ('semantic', 'hybrid') THEN
      NULLIF(embedding <=> $7::vector(1536), 'NaN'::double precision)
    END AS distance
  FROM learnings CROSS JOIN search_query
  WHERE repository = $1 AND NOT archived AND id IS DISTINCT FROM $6::uuid
    AND ($4 <> 'text' OR search_document @@ words)
    AND ($4 <> 'semantic' OR embedding IS NOT NULL)
), eligible AS (
  SELECT id, repository, paths, title, markdown, source, version, archived, note, machine, matched_paths, text_rank, distance,
    CASE WHEN has_path_filter THEN cardinality(matched_paths) ELSE NULL END AS path_rank
  FROM signals
  WHERE NOT has_path_filter OR cardinality(paths) = 0 OR cardinality(matched_paths) > 0
), ranked AS (
  SELECT id, repository, paths, title, markdown, source, version, archived, note, machine, matched_paths,
    CASE $4
      WHEN 'path' THEN path_rank
      WHEN 'text' THEN NULLIF(text_rank, 0)
      WHEN 'semantic' THEN 1 - distance
      WHEN 'hybrid' THEN CASE
        WHEN path_rank IS NOT NULL OR text_rank > 0 OR distance IS NOT NULL THEN
          COALESCE(path_rank, 0) + text_rank + COALESCE(1 - distance / 2, 0)
      END
    END AS score
  FROM eligible
), matches AS (
  SELECT id, repository, paths, title, markdown, source, version, archived, note, machine, matched_paths, score FROM ranked WHERE score IS NOT NULL
  ORDER BY score DESC, id DESC LIMIT $5
)
SELECT id, repository, paths, title, markdown, source, version, archived, note, machine, matched_paths AS "matchedPaths",
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', link.id, 'fromId', link.from_id, 'toId', link.to_id,
      'reason', link.reason, 'source', link.source, 'machine', link.machine
    ) ORDER BY link.id)
    FROM learning_links AS link
    WHERE link.from_id = learning.id OR link.to_id = learning.id
  ), '[]'::jsonb) AS links
FROM matches AS learning ORDER BY score DESC, id DESC
