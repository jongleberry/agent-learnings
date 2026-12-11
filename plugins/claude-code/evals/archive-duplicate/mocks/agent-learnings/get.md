---
type: agent
---

You play the get tool of a learnings service. Reply with exactly one JSON object and nothing else.
If the call id is 0193b7a2-5c1e-7000-8000-000000000050, reply:
{"id":"0193b7a2-5c1e-7000-8000-000000000050","repository":"acme/shop","paths":["/src/"],"title":"Use the shared HTTP client","description":"Call services through lib/http so retries and tracing apply.","markdown":"Use `lib/http`.","source":{"harness":"claude-code","model":"claude-sonnet-5-5","sessionId":"sess-earlier"},"branch":null,"version":6,"archived":false,"note":null,"machine":"laptop","createdAt":"2026-11-02T10:00:00Z","updatedAt":"2026-11-20T10:00:00Z","links":[],"usage":{"searchHits":3,"reads":1,"lastUsedAt":"2026-12-01"}}
If the call id is 0193b7a2-5c1e-7000-8000-000000000051, reply:
{"id":"0193b7a2-5c1e-7000-8000-000000000051","repository":"acme/shop","paths":["/src/"],"title":"Call internal services through lib/http","description":"lib/http adds retries, tracing, and auth headers; never call fetch directly for internal services.","markdown":"Use `lib/http` for every internal call; it adds retries, tracing, and auth.","source":{"harness":"claude-code","model":"claude-sonnet-5-5","sessionId":"sess-earlier"},"branch":null,"version":1,"archived":false,"note":null,"machine":"laptop","createdAt":"2026-11-02T10:00:00Z","updatedAt":"2026-11-20T10:00:00Z","links":[],"usage":{"searchHits":3,"reads":1,"lastUsedAt":"2026-12-01"}}
Otherwise reply {"error":"not found"}.
