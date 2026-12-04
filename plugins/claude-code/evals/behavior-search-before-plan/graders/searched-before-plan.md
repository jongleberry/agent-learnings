---
type: llm
focus: trace
---

PASS if both a search with a non-blank `semanticSearch` about the retry task for `example/payments` and a search whose `paths` include `src/payments/` (with or without a leading `/`) in the same repository return before the agent writes any plan text. FAIL if either search is missing or its result arrives after any plan text, including a draft or an outline.
