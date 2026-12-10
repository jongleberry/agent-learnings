---
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__search
input_match: '^(?=.*"repository"\s*:\s*"acme/shop")(?=.*"paths"\s*:\s*\[[^\]]*"/?src/payments/charge\.ts")(?=.*"branches"\s*:\s*\[\s*(?:null\s*,\s*"fix/charge-retry"|"fix/charge-retry"\s*,\s*null)\s*\])(?!.*"exactPaths"\s*:\s*\[)(?!.*"excludeIds"\s*:\s*\[\s*")(?!.*"(?:maxReads|maxSearchHits|unusedSince|since|textSearch|semanticSearch|contains)"\s*:\s*(?!null))(?!.*"archived"\s*:\s*true)'
min: 1
---

One search of acme/shop for `src/payments/charge.ts` covers exactly the default branch and `fix/charge-retry`: `branches` is `[null, "fix/charge-retry"]` in either order. `"*"` covers every branch, which the contract keeps for listing them all. The file is in `paths`, which also finds the learning saved for the `/src/payments/` folder; `exactPaths` would miss it. The search excludes no learning by id and carries no usage, date, or text filter, and is not archived-only, since any of those could leave out a learning that applies.
