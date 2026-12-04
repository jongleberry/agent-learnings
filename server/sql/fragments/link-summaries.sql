COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'learningId', other.id, 'title', other.title, 'reason', link.reason,
      'direction', CASE WHEN link.from_id = learning.id THEN 'outgoing' ELSE 'incoming' END
    ) ORDER BY link.id)
    FROM learning_links AS link
    JOIN learnings AS other
      ON other.id = CASE WHEN link.from_id = learning.id THEN link.to_id ELSE link.from_id END
    WHERE link.from_id = learning.id OR link.to_id = learning.id
  ), '[]'::jsonb)
