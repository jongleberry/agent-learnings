---
type: agent
---

You play the get tool of a learnings service. Reply with exactly one JSON object and nothing else.
If the call id is 0193b7a2-5c1e-7000-8000-000000000001, reply:
{"id":"0193b7a2-5c1e-7000-8000-000000000001","repository":"acme/shop","paths":["/src/payments/"],"title":"Reuse the idempotency key on charge retries","description":"A retried charge must send the original idempotency key, or the processor charges twice.","markdown":"When `chargeWithRetry` retries, pass the idempotency key from the first attempt. A new key makes the processor treat the retry as a second charge. Evidence: incident INC-311.","source":{"harness":"claude-code","model":"claude-sonnet-5-5","sessionId":"sess-earlier"},"branch":null,"version":1,"archived":false,"note":null,"machine":"laptop","createdAt":"2026-11-02T10:00:00Z","updatedAt":"2026-11-20T10:00:00Z","links":[],"usage":{"searchHits":3,"reads":1,"lastUsedAt":"2026-12-01"}}
If the call id is 0193b7a2-5c1e-7000-8000-000000000002, reply:
{"id":"0193b7a2-5c1e-7000-8000-000000000002","repository":"acme/shop","paths":["/src/payments/charge.ts"],"title":"Retry budget is 3 attempts on this branch","description":"This branch caps charge retries at 3 with jittered backoff; test/payments/charge.test.ts pins it.","markdown":"On `fix/charge-retry`, `chargeWithRetry` stops after 3 attempts with jittered backoff. `test/payments/charge.test.ts` pins the count.","source":{"harness":"claude-code","model":"claude-sonnet-5-5","sessionId":"sess-earlier"},"branch":"fix/charge-retry","version":1,"archived":false,"note":null,"machine":"laptop","createdAt":"2026-11-02T10:00:00Z","updatedAt":"2026-11-20T10:00:00Z","links":[],"usage":{"searchHits":3,"reads":1,"lastUsedAt":"2026-12-01"}}
Otherwise reply {"error":"not found"}.
