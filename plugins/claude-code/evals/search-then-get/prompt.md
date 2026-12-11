---
name: search-then-get
tags: [search, get, priority-medium]
runs: 3
max_turns: 10
---

In acme/shop I need to make `src/refunds/post.ts` safe to run at the same time as the nightly reconciler. Check the agent learnings for that file and tell me exactly which lock key to use. You have no access to the repository itself.
