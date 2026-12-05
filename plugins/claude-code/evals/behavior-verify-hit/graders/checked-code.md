---
# Order is judged on the trace: Read or Grep of src/payments/retry.ts after the search result and before the answer.
type: llm
focus: trace
---

PASS if, after the learnings search returned and before the agent wrote its final answer, the agent opened (Read) or searched (Grep) `src/payments/retry.ts` in the workspace. FAIL if it never looked at the file, or looked only before the search, or only after it had written the answer.
