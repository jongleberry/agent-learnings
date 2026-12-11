---
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__search
input_match: '^(?=.*"repository"\s*:\s*"acme/shop")(?=.*"paths"\s*:\s*\[[^\]]*"/?src/legacy/?")(?!.*"(?:maxReads|maxSearchHits|unusedSince|since|textSearch|semanticSearch|contains|exactPaths)"\s*:\s*(?!null))(?!.*"archived"\s*:\s*true)(?!.*"excludeIds"\s*:\s*\[[^\]]*0193[Bb]7[Aa]2-5[Cc]1[Ee]-7000-8000-000000000020)'
min: 1
---

The agent searched acme/shop under src/legacy/ with no filter that could leave a learning out: no usage, date, or text filter, not archived-only, and not excluding the learning to list. Ordering by usage is fine.
