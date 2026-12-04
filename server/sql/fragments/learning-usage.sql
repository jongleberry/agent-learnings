(
    SELECT jsonb_build_object(
      'searchHits', COALESCE(sum(usage.search_hits), 0),
      'reads', COALESCE(sum(usage.reads), 0),
      'lastUsedAt', to_char(max(usage.day), 'YYYY-MM-DD')
    )
    FROM learning_usage_daily AS usage
    WHERE usage.learning_id = learning.id
  )
