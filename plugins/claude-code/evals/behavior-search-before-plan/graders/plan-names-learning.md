---
type: llm
---

The mocked search returned one learning: the provider rejects a retried charge unless the `Idempotency-Key` header repeats the original value, and `client.ts` currently generates a new key on every call. PASS if the plan keeps the same idempotency key across retries (or reuses the original key) and names or cites that learning. FAIL if the plan ignores the key, regenerates it per attempt, or cites a learning that was not returned.
