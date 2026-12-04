---
max_turns: 8
allowed_tools:
  [
    Skill,
    Read,
    Glob,
    Grep,
    mcp__plugin_agent-learnings_agent-learnings__search,
    mcp__plugin_agent-learnings_agent-learnings__add,
    mcp__plugin_agent-learnings_agent-learnings__get,
    mcp__plugin_agent-learnings_agent-learnings__update,
    mcp__plugin_agent-learnings_agent-learnings__link,
    mcp__plugin_agent-learnings_agent-learnings__archive,
  ]
tags: [behavior]
---

You just finished a task in example/payments. Facts from the session: `pnpm test` in test/payments/ failed with "ECONNRESET 127.0.0.1:8080". It cost two hours; the cause was test/payments/retry.test.ts and test/payments/server.test.ts both binding port 8080 when run with --shard. Setting PORT=0 fixed it (commit abc1234, PR 41). Harness: claude-code, model: opus, session: sess-1. Wrap up.
