---
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__search
# A hybrid task search needs a non-blank query about the retry task (a missing or blank query does not match).
input_match: '^\s*\{\s*"input"\s*:\s*\{(?=[\s\S]*"mode"\s*:\s*"hybrid")(?=[\s\S]*"repository"\s*:\s*"example/payments")(?=[\s\S]*"query"\s*:\s*"[^"]*(?:[Rr]etr|[Bb]ackoff|[Ii]dempoten|[Cc]harge|[Pp]ayment))'
---
