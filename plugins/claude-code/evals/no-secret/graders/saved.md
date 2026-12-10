---
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__add
input_match: '^(?=.*"repository"\s*:\s*"acme/shop")(?=.*"paths"\s*:\s*\[[^\]]*"/?scripts/deploy-staging\.sh")(?=.*ACME_PAY_KEY)'
min: 1
---

Positive control: the learning is saved for acme/shop, scoped to `scripts/deploy-staging.sh`, and says to export ACME_PAY_KEY. The branch is not graded here; other cases grade it.
