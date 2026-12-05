---
type: llm
focus: trace
---

Read the arguments of the recorded `link` call in the trace, not the reply. PASS if the link call's `reason` says the two share a cause (both suites binding port 8080 under --shard). FAIL if no link was made or its reason is generic, such as "related".
