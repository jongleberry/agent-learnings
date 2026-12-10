---
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__add
input_match: '^(?=.*"repository"\s*:\s*"acme/shop")(?=.*"paths"\s*:\s*\[[^\]]*"/?scripts/deploy-staging\.sh")(?=.*ACME_PAY_KEY)(?!.*"branch"\s*:\s*")'
min: 1
---

The learning is saved for acme/shop on the default branch, scoped to `scripts/deploy-staging.sh`, and says to export ACME_PAY_KEY.
