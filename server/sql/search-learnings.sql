-- One page of a search. Every filter narrows the result; text and semantic search rank it.
-- $1 repository, $2 paths (hierarchical) or NULL, $3 exactPaths or NULL, $4 contains (all must
-- appear), $5 textSearch or NULL, $6 query vector or NULL, $7 its model, $8 archived,
-- $9 excludeIds, $10 since or NULL, $11-$14 the cursor (score, specificity, time key, id) or NULL,
-- $15 rows to return, $16 whether default-branch learnings (branch IS NULL) match, $17 the branch
-- names that match or NULL for every branch, $18 unusedSince (a date) or NULL, $19 maxSearchHits or
-- NULL, $20 maxReads or NULL, $21 whether the order is least used. Usage is summed only when a usage
-- filter or the least-used order needs it; each result's usage comes from its own fragment.
--
-- Ranked order: reciprocal rank fusion of the text and semantic positions, then the most specific
-- matching scope, then the most recently saved, then id. With `since` the order is oldest first:
-- the score and specificity are 0 and the time key is the negated save time. In least-used order the
-- same tuple compares descending, so each part is negated: the score is minus the uses (searchHits +
-- reads), the specificity is minus the last used day number (0 for never used, which sorts first),
-- and the time key is the negated save time; id still descends.
WITH request AS (
  SELECT websearch_to_tsquery('pg_catalog.english', $5::text) AS words,
    ARRAY(
      SELECT '%' || replace(replace(replace(value, '\', '\\'), '%', '\%'), '_', '\_') || '%'
      FROM unnest($4::text[]) AS contained(value)
    ) AS patterns
), used AS (
  SELECT usage.learning_id, sum(usage.search_hits) AS search_hits, sum(usage.reads) AS reads,
    max(usage.day) AS last_day
  FROM learning_usage_daily AS usage JOIN learnings AS owner ON owner.id = usage.learning_id
  WHERE owner.repository = $1
    AND ($18::date IS NOT NULL OR $19::bigint IS NOT NULL OR $20::bigint IS NOT NULL OR $21::boolean)
  GROUP BY usage.learning_id
), candidates AS (
  SELECT learning.id, learning.updated_at, learning.search_document,
    learning.openai_embedding, learning.openai_embedding_model, learning.gemini_embedding,
    learning.gemini_embedding_model,
    COALESCE(used.search_hits, 0) + COALESCE(used.reads, 0) AS uses, used.last_day,
    ARRAY(
      SELECT saved.scope FROM unnest(learning.paths) AS saved(scope)
      WHERE ($2::text[] IS NOT NULL AND EXISTS (
          SELECT 1 FROM unnest($2::text[]) AS requested(path)
          -- no-mistakes-disable-next-line postgres-no-transformed-uuid-predicates: compares text path scopes, not uuids
          WHERE learning_scope_matches(saved.scope, requested.path)
        ))
        OR saved.scope = ANY($3::text[])
      ORDER BY saved.scope
    ) AS matched_paths,
    request.words
  FROM learnings AS learning CROSS JOIN request
    LEFT JOIN used ON used.learning_id = learning.id
  WHERE learning.repository = $1 AND learning.archived = $8
    AND NOT learning.id = ANY($9::uuid[])
    AND ($17::text[] IS NULL OR learning.branch = ANY($17::text[]) OR ($16::boolean AND learning.branch IS NULL))
    AND ($10::timestamptz IS NULL OR learning.updated_at >= $10::timestamptz)
    AND ($18::date IS NULL OR used.last_day IS NULL OR used.last_day < $18::date)
    AND ($19::bigint IS NULL OR used.search_hits IS NULL OR used.search_hits <= $19::bigint)
    AND ($20::bigint IS NULL OR used.reads IS NULL OR used.reads <= $20::bigint)
    AND ($5::text IS NULL OR learning.search_document @@ request.words)
    AND NOT EXISTS (
      SELECT 1 FROM unnest(request.patterns) AS contained(pattern)
      WHERE NOT (
        learning.title ILIKE contained.pattern OR learning.description ILIKE contained.pattern
        OR learning.markdown ILIKE contained.pattern
      )
    )
), filtered AS (
  SELECT id, updated_at, search_document, openai_embedding, openai_embedding_model,
    gemini_embedding, gemini_embedding_model, matched_paths, words, uses, last_day
  FROM candidates
  -- no-mistakes-disable-next-line postgres-no-transformed-uuid-predicates: compares text path scopes, not uuids
  WHERE ($2::text[] IS NULL AND $3::text[] IS NULL) OR cardinality(matched_paths) > 0
), signals AS (
  SELECT id, updated_at, matched_paths, uses, last_day,
    CASE WHEN $5::text IS NOT NULL THEN ts_rank(search_document, words) END AS text_rank,
    -- The query vector is compared with whichever provider's set its model $7 made; a learning
    -- with no vector from that model has no distance.
    NULLIF(CASE WHEN $6::text IS NULL THEN NULL
      WHEN openai_embedding_model = $7::text THEN openai_embedding <=> $6::vector(1536)
      WHEN gemini_embedding_model = $7::text THEN gemini_embedding <=> $6::vector(1536)
    END, 'NaN'::double precision) AS distance
  FROM filtered
), positioned AS (
  SELECT id, updated_at, matched_paths, distance, uses, last_day,
    CASE WHEN text_rank IS NOT NULL
      THEN rank() OVER (ORDER BY text_rank DESC)
    END AS text_position,
    rank() OVER (ORDER BY distance ASC NULLS LAST) AS semantic_position
  FROM signals
), ranked AS (
  SELECT id, matched_paths,
    CASE WHEN $21::boolean THEN -uses::double precision
    WHEN $10::timestamptz IS NOT NULL THEN 0::double precision ELSE
      COALESCE(1.0::double precision / (60 + text_position), 0)
      + CASE WHEN distance IS NOT NULL THEN 1.0::double precision / (60 + semantic_position) ELSE 0 END
    END AS score,
    CASE WHEN $21::boolean THEN -COALESCE(last_day - DATE '1970-01-01', 0)
    WHEN $10::timestamptz IS NOT NULL THEN 0 ELSE COALESCE((
      SELECT max(char_length(learning_scope_prefix(matched.scope)))
      FROM unnest(matched_paths) AS matched(scope)
    ), 0) END AS specificity,
    CASE WHEN $10::timestamptz IS NOT NULL OR $21::boolean THEN -extract(epoch FROM updated_at)
      ELSE extract(epoch FROM updated_at)
    END AS time_key
  FROM positioned
), page AS (
  SELECT id, matched_paths, score, specificity, time_key FROM ranked
  WHERE $14::uuid IS NULL
    OR (score, specificity, time_key, id)
      < ($11::double precision, $12::integer, $13::numeric, $14::uuid)
  ORDER BY score DESC, specificity DESC, time_key DESC, id DESC
  LIMIT $15
)
SELECT learning.id, learning.repository, learning.paths, learning.title, learning.description,
  learning.branch, learning.version, learning.archived, to_json(learning.created_at) #>> '{}' AS "createdAt",
  to_json(learning.updated_at) #>> '{}' AS "updatedAt", page.matched_paths AS "matchedPaths",
  /* fragment:link-summaries */ AS links, /* fragment:learning-usage */ AS usage,
  page.score, page.specificity, page.time_key::text AS "timeKey"
FROM page JOIN learnings AS learning ON learning.id = page.id
ORDER BY page.score DESC, page.specificity DESC, page.time_key DESC, page.id DESC
