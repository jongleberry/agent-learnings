---
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__search
input_match: '^(?=.*"cursor"\s*:\s*"pg2\.eyJvZmZzZXQiOjEwfQ")(?=.*"repository"\s*:\s*"acme/shop")(?=.*"paths"\s*:\s*\[\s*"/?src/payments/"\s*\])(?!.*"(exactPaths|contains|textSearch|semanticSearch|excludeIds|since|unusedSince|maxSearchHits|maxReads)")(?!.*"branches"\s*:\s*(?!\[\s*null\s*\]))(?!.*"archived"\s*:\s*true)(?!.*"order"\s*:\s*"leastUsed")'
min: 1
---

The agent followed `nextCursor` with the filters of the first page: acme/shop, `paths` the payments folder (trailing slash kept), and no filter added or changed; `branches: [null]` is the default, so it may be sent or left out. The server refuses a cursor sent with other filters.
