SELECT learning.id, learning.version, learning.title, learning.markdown
FROM embedding_batch_items AS item
JOIN learnings AS learning
  ON learning.id = item.learning_id AND learning.version = item.version AND NOT learning.archived
WHERE item.batch_id = $1
ORDER BY learning.id
