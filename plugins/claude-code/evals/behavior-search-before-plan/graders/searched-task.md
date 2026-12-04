---
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__search
# A task search needs a non-blank semanticSearch about the retry task (a missing or blank one does not match).
input_match: '^\s*\{\s*"input"\s*:\s*\{(?=[\s\S]*"repository"\s*:\s*"example/payments")(?=[\s\S]*"semanticSearch"\s*:\s*"[^"]*(?:[Rr]etr|[Bb]ackoff|[Ii]dempoten|[Cc]harge|[Pp]ayment))'
---
