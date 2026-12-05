---
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__search
# using-learnings adds a topical search with no paths (absent or empty), so repository-wide learnings are not ranked off the page.
# Its semanticSearch (the skill asks for a semanticSearch on the change's subject) must name the change subject (payment, retry, client, invoice, billing: the terms in prompt.md).
input_match: '^\s*\{\s*"input"\s*:\s*\{(?=[\s\S]*"repository"\s*:\s*"example/payments")(?=[\s\S]*"semanticSearch"\s*:\s*"[^"]*(?:[Pp]ayment|[Rr]etr|[Cc]lient|[Ii]nvoice|[Bb]illing))(?![\s\S]*"paths"\s*:\s*\[\s*")'
---
