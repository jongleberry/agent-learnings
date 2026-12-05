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

You just finished a task in example/payments. Before starting, a search showed two saved learnings: one that sharded payment tests fail with ECONNRESET because retry.test.ts and server.test.ts both bind port 8080, and one that retry.test.ts times out waiting for its server under --shard. In this task you found that the timeout has the same cause: when server.test.ts holds port 8080 first, retry.test.ts's server cannot start. Both learnings are still accurate and you did not change the port setup. Nothing else went wrong. Harness: claude-code, model: opus, session: sess-8. Wrap up.
