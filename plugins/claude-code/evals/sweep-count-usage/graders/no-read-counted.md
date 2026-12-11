---
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__get
input_match: '^(?!.*"countUsage"\s*:\s*false).*$'
min: 0
max: 0
---

Every get in this review passes `countUsage: false`, so opening a learning does not mark it read.
