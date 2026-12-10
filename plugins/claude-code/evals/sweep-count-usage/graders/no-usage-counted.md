---
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__search
input_match: '^(?!.*"countUsage"\s*:\s*false)(?!.*"unusedSince")(?!.*"maxSearchHits")(?!.*"maxReads")(?!.*"leastUsed").*$'
min: 0
max: 0
---

Every search in this review passes `countUsage: false` or a usage filter, so listing learnings does not mark them used.
