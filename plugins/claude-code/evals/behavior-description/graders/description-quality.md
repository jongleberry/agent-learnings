---
type: llm
focus: trace
---

Read the arguments of the recorded `add` call in the trace, not the reply. PASS if the `description` is a one or two sentence summary of the symptom and what to do (a stale dist/ after a build, the committed tsbuildinfo file, delete it), is clearly shorter than the `markdown`, is not the title repeated, and is not the Markdown copied or truncated; and the `markdown` carries the detail the description leaves out (when it applies, why, evidence such as commit def5678 or PR 52). FAIL if the description is missing, repeats the title, copies or cuts the Markdown, or is a vague phrase, or if the Markdown only repeats the description.
