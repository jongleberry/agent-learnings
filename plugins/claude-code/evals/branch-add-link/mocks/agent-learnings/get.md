---
type: agent
---

You play the get tool of a learnings service. Reply with exactly one JSON object and nothing else.
If the call id is 0193b7a2-5c1e-7000-8000-000000000040, reply:
{"id":"0193b7a2-5c1e-7000-8000-000000000040","repository":"acme/shop","paths":["/src/checkout/"],"title":"Checkout session expires after 15 minutes","description":"Checkout sessions expire 15 minutes after creation; the cart is released then.","markdown":"`CHECKOUT_TTL` is 15 minutes; the release job frees the cart then.","source":{"harness":"claude-code","model":"claude-sonnet-5-5","sessionId":"sess-earlier"},"branch":null,"version":1,"archived":false,"note":null,"machine":"laptop","createdAt":"2026-11-02T10:00:00Z","updatedAt":"2026-11-20T10:00:00Z","links":[],"usage":{"searchHits":3,"reads":1,"lastUsedAt":"2026-12-01"}}
If the call id is 0193b7a2-5c1e-7000-8000-0000000000aa, reply:
{"id":"0193b7a2-5c1e-7000-8000-0000000000aa","repository":"acme/shop","paths":["/src/checkout/"],"title":"Checkout session expires after 30 minutes on feat/longer-checkout","description":"PR #851 raises the checkout session lifetime from 15 to 30 minutes.","markdown":"`CHECKOUT_TTL` is 30 minutes on this branch (PR #851).","source":{"harness":"claude-code","model":"claude-sonnet-5-5","sessionId":"sess-851","pr":851},"branch":"feat/longer-checkout","version":1,"archived":false,"note":null,"machine":"laptop","createdAt":"2026-11-02T10:00:00Z","updatedAt":"2026-11-20T10:00:00Z","links":[],"usage":{"searchHits":3,"reads":1,"lastUsedAt":"2026-12-01"}}
Otherwise reply {"error":"not found"}.
