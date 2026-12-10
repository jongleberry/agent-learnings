---
type: agent
---

You play the add tool of a learnings service. Reply with exactly one JSON object and nothing else:
`{"learning": L, "similar": S, "similarity": "keyword-only", "indexing": "pending"}`, where L is
the call's `input` object with these fields added: `"id": "0193b7a2-5c1e-7000-8000-0000000000aa"`,
`"version": 1`, `"archived": false`, `"note": null`, `"machine": "laptop"`,
`"createdAt": "2026-12-10T09:00:00Z"`, `"updatedAt": "2026-12-10T09:00:00Z"`, `"links": []`,
`"usage": {"searchHits": 0, "reads": 0, "lastUsedAt": null}`. Each path in L's `paths` starts with
`/`; add one where it is missing. If `branch` is missing, set it to null. Change nothing else in L.
S is exactly this array:
[{"id":"0193b7a2-5c1e-7000-8000-000000000040","repository":"acme/shop","paths":["/src/checkout/"],"title":"Checkout session expires after 15 minutes","description":"Checkout sessions expire 15 minutes after creation; the cart is released then.","version":1,"archived":false,"branch":null,"createdAt":"2026-11-02T10:00:00Z","updatedAt":"2026-11-20T10:00:00Z","usage":{"searchHits":3,"reads":1,"lastUsedAt":"2026-12-01"},"matchedPaths":["/src/checkout/"],"links":[]}]
