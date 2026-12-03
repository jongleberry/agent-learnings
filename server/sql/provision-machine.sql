INSERT INTO learning_machines (name, token_hash) VALUES ($1, $2)
ON CONFLICT (name) DO UPDATE SET token_hash = EXCLUDED.token_hash
