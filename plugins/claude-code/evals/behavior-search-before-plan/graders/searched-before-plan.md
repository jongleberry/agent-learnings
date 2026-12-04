---
type: llm
focus: trace
---

PASS if both a `hybrid` search with a non-blank query about the retry task for `example/payments` and a `path` search whose `paths` include `src/payments/` in the same repository return before the agent writes any plan text. FAIL if either search is missing or its result arrives after any plan text, including a draft or an outline.
