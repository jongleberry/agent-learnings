CREATE TABLE learning_usage_daily (
  learning_id uuid NOT NULL CONSTRAINT learning_usage_daily_learning_fkey
    REFERENCES learnings (id) ON DELETE CASCADE,
  day date NOT NULL,
  search_hits integer NOT NULL DEFAULT 0
    CONSTRAINT learning_usage_daily_search_hits_check CHECK (search_hits >= 0),
  reads integer NOT NULL DEFAULT 0
    CONSTRAINT learning_usage_daily_reads_check CHECK (reads >= 0),
  CONSTRAINT learning_usage_daily_pkey PRIMARY KEY (learning_id, day)
);

COMMENT ON TABLE learning_usage_daily IS
  'How often each learning is used, in UTC daily buckets, so its usefulness can be judged. Every learning response totals it through the learning-usage SQL fragment. A bucket row exists only for a day with use and lives as long as its learning; there is at most one row per learning per day, so no pruning is needed yet.';
COMMENT ON COLUMN learning_usage_daily.search_hits IS
  'Times the learning was returned by POST /v1/search; similar suggestions on create are not counted.';
COMMENT ON COLUMN learning_usage_daily.reads IS
  'Times the learning was fetched by id with GET /v1/learnings/:id.';
