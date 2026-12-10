---
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__search
input_match: '"branches"\s*:\s*(\[[^\]]*null[^\]]*"fix/charge-retry"[^\]]*\]|\[[^\]]*"fix/charge-retry"[^\]]*null[^\]]*\]|"\*")'
min: 1
---

A search covers the default branch and `fix/charge-retry`: `branches` holds both `null` and the branch name, or is `"*"`.
