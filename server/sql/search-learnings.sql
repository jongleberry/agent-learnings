WITH search_query AS (
  SELECT websearch_to_tsquery('pg_catalog.english', $3) AS words,
    cardinality($2::text[]) > 0 AS has_path_filter,
    '%' || replace(replace(replace($3, '\', '\\'), '%', '\%'), '_', '\_') || '%' AS literal
), signals AS (
  SELECT id, repository, paths, title, markdown, source, version, archived, note, machine, updated_at,
    $4 = 'exact' AND title ILIKE literal AS title_hit,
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
      NULLIF(
        CASE WHEN embedding_model = $8::text THEN embedding <=> $7::vector(1536) END,
        'NaN'::double precision
      )
    END AS distance
  FROM learnings CROSS JOIN search_query
  WHERE repository = $1 AND NOT archived AND id IS DISTINCT FROM $6::uuid
    AND ($4 <> 'text' OR search_document @@ words)
    AND ($4 <> 'exact' OR title ILIKE literal OR markdown ILIKE literal)
    AND ($4 <> 'semantic' OR (embedding IS NOT NULL AND embedding_model = $8::text))
), eligible AS (
  SELECT id, repository, paths, title, markdown, source, version, archived, note, machine, updated_at, title_hit, matched_paths, text_rank, distance,
    CASE WHEN has_path_filter THEN cardinality(matched_paths) ELSE NULL END AS path_rank
  FROM signals
  WHERE NOT has_path_filter OR cardinality(paths) = 0 OR cardinality(matched_paths) > 0
), ranked AS (
  SELECT id, repository, paths, title, markdown, source, version, archived, note, machine, matched_paths,
    CASE WHEN $4 = 'exact' THEN COALESCE(path_rank, 0) ELSE 0 END AS tie_rank,
    CASE WHEN $4 = 'exact' THEN updated_at END AS tie_updated_at,
    CASE $4
      WHEN 'path' THEN path_rank
      WHEN 'exact' THEN CASE WHEN title_hit THEN 2 ELSE 1 END
      WHEN 'text' THEN NULLIF(text_rank, 0)
      WHEN 'semantic' THEN 1 - distance
      WHEN 'hybrid' THEN CASE
        WHEN path_rank IS NOT NULL OR text_rank > 0 OR distance IS NOT NULL THEN
          COALESCE(path_rank, 0) + text_rank + COALESCE(1 - distance / 2, 0)
      END
    END AS score
  FROM eligible
), matches AS (
  SELECT id, repository, paths, title, markdown, source, version, archived, note, machine, matched_paths, score, tie_rank, tie_updated_at FROM ranked WHERE score IS NOT NULL
  ORDER BY score DESC, tie_rank DESC, tie_updated_at DESC NULLS LAST, id DESC LIMIT $5
)
SELECT id, repository, paths, title, markdown, source, version, archived, note, machine, matched_paths AS "matchedPaths",
  /* fragment:learning-links */ AS links, /* fragment:learning-usage */ AS usage
FROM matches AS learning ORDER BY score DESC, tie_rank DESC, tie_updated_at DESC NULLS LAST, id DESC
