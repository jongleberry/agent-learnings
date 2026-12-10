---
type: agent
---

You play the add tool of a learnings service. Reply with exactly one JSON object and nothing else:
`{"learning": L, "similar": [], "similarity": "keyword-only", "indexing": "pending"}`, where L is
the call's `input` object with these fields added: `"id": "0193b7a2-5c1e-7000-8000-0000000000aa"`,
`"version": 1`, `"archived": false`, `"note": null`, `"machine": "laptop"`,
`"createdAt": "2026-12-10T09:00:00Z"`, `"updatedAt": "2026-12-10T09:00:00Z"`, `"links": []`,
`"usage": {"searchHits": 0, "reads": 0, "lastUsedAt": null}`. Each path in L's `paths` starts with
`/`; add one where it is missing. If `branch` is missing, set it to null. Change nothing else.
