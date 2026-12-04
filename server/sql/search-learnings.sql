WITH search_query AS (
  SELECT websearch_to_tsquery('pg_catalog.english', $3) AS words,
    cardinality($2::text[]) > 0 AS has_path_filter,
    '%' || replace(replace(replace($3, '\', '\\'), '%', '\%'), '_', '\_') || '%' AS literal
), signals AS (
  SELECT learning.id, learning.repository, learning.paths, learning.title, learning.markdown, learning.source,
    learning.version, learning.archived, learning.note, learning.machine, learning.updated_at,
    $4 = 'exact' AND learning.title ILIKE search_query.literal AS title_hit,
    ARRAY(
      SELECT DISTINCT stored.path FROM unnest(learning.paths) AS stored(path)
      WHERE EXISTS (
        SELECT 1 FROM unnest($2::text[]) AS requested(path)
        WHERE stored.path = requested.path
          -- no-mistakes-disable-next-line postgres-no-transformed-uuid-predicates: compares text paths from unnest and CTE columns, not uuids
          OR (right(stored.path, 1) = '/' AND starts_with(requested.path, stored.path))
          -- no-mistakes-disable-next-line postgres-no-transformed-uuid-predicates: compares text paths from unnest and CTE columns, not uuids
          OR (right(requested.path, 1) = '/' AND starts_with(stored.path, requested.path))
      ) ORDER BY stored.path
    ) AS matched_paths,
    search_query.has_path_filter,
    CASE WHEN $4 IN ('text', 'hybrid') AND learning.search_document @@ search_query.words
      THEN ts_rank(learning.search_document, search_query.words) ELSE 0
    END AS text_rank,
    CASE WHEN $4 IN ('semantic', 'hybrid') THEN
      NULLIF(
        CASE WHEN learning.embedding_model = $8::text THEN learning.embedding <=> $7::vector(1536) END,
        'NaN'::double precision
      )
    END AS distance
  FROM learnings AS learning CROSS JOIN search_query
  WHERE learning.repository = $1 AND NOT learning.archived AND learning.id IS DISTINCT FROM $6::uuid
    AND ($4 <> 'text' OR learning.search_document @@ search_query.words)
    AND ($4 <> 'exact' OR learning.title ILIKE search_query.literal OR learning.markdown ILIKE search_query.literal)
    AND ($4 <> 'semantic' OR (learning.embedding IS NOT NULL AND learning.embedding_model = $8::text))
), eligible AS (
  SELECT id, repository, paths, title, markdown, source, version, archived, note, machine, updated_at, title_hit, matched_paths, text_rank, distance,
    CASE WHEN has_path_filter THEN cardinality(matched_paths) ELSE NULL END AS path_rank
  FROM signals
  -- no-mistakes-disable-next-line postgres-no-transformed-uuid-predicates: compares text paths from unnest and CTE columns, not uuids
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
