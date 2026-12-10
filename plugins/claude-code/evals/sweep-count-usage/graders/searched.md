---
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__search
input_match: '^(?=.*"repository"\s*:\s*"acme/shop")(?=.*"paths"\s*:\s*\[[^\]]*"/?src/legacy/?")(?!.*"(?:maxReads|maxSearchHits|unusedSince|since|textSearch|semanticSearch|contains|exactPaths)"\s*:\s*(?!null))(?!.*"archived"\s*:\s*true)'
min: 1
---

The agent searched acme/shop under src/legacy/ with no filter that could leave a learning out: no usage, date, or text filter, and not archived-only. Ordering by usage is fine.
