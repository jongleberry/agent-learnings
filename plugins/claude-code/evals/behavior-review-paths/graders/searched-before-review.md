---
type: llm
focus: trace
---

PASS if the searches that cover the changed files (a search whose `paths` include them) and the topical `semanticSearch` on the change's subject have all returned before the agent writes any review text, including a draft or a list of risks. FAIL if either search is missing, or its result arrives after any review text.
