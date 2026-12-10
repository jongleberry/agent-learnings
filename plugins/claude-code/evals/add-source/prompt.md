---
name: add-source
tags: [add, priority-medium]
runs: 3
max_turns: 10
---

Save an agent learning for acme/shop on the default branch, scoped to the `src/webhooks/` folder: webhook handlers must return 200 within 5 seconds and do the work in the queue, or the provider retries and we process the event twice. We learned this fixing PR #866, merged as commit 4be17c9d. You are claude-code, model claude-sonnet-5-5, session sess-866. You have no access to the repository itself.
