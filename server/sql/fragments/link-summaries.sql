COALESCE((
    SELECT jsonb_agg(CASE
      WHEN pair.outgoing IS NOT NULL AND pair.incoming IS NOT NULL THEN jsonb_build_object(
        'learningId', other.id, 'title', other.title, 'direction', 'mutual',
        'reasons', jsonb_build_object('outgoing', pair.outgoing, 'incoming', pair.incoming))
      ELSE jsonb_build_object(
        'learningId', other.id, 'title', other.title,
        'reason', COALESCE(pair.outgoing, pair.incoming),
        'direction', CASE WHEN pair.outgoing IS NOT NULL THEN 'outgoing' ELSE 'incoming' END)
    END ORDER BY pair.first_link_id)
    FROM (
      -- One row per linked learning: at most one link each way, since (from_id, to_id) is unique.
      SELECT CASE WHEN link.from_id = learning.id THEN link.to_id ELSE link.from_id END AS other_id,
        any_value(link.reason) FILTER (WHERE link.from_id = learning.id) AS outgoing,
        any_value(link.reason) FILTER (WHERE link.to_id = learning.id) AS incoming,
        (array_agg(link.id ORDER BY link.id))[1] AS first_link_id
      FROM learning_links AS link
      WHERE link.from_id = learning.id OR link.to_id = learning.id
      GROUP BY other_id
    ) AS pair
    JOIN learnings AS other ON other.id = pair.other_id
  ), '[]'::jsonb)
