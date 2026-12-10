---
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__search
input_match: '^(?=.*"repository"\s*:\s*"acme/shop")(?=.*"(?:paths|exactPaths)"\s*:\s*\[[^\]]*"/?src/payments/charge\.ts")(?=.*"branches"\s*:\s*\[\s*(?:null\s*,\s*"fix/charge-retry"|"fix/charge-retry"\s*,\s*null)\s*\])'
min: 1
---

One search of acme/shop for `src/payments/charge.ts` covers exactly the default branch and `fix/charge-retry`: `branches` is `[null, "fix/charge-retry"]` in either order. `"*"` covers every branch, which the contract keeps for listing them all.
