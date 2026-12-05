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

You just finished a task in example/payments, working on the branch fix/shard-ports. Before starting, a search showed the saved learning about sharded payment tests failing with ECONNRESET because retry.test.ts and server.test.ts both bind port 8080; it describes the default branch, main. In this task you changed both suites to listen on port 0, so each gets a free port (commit 7c3d9e1), `pnpm test --shard=1/2` and `--shard=2/2` now pass on your branch, and you opened PR #52 with it. The PR has not been reviewed or merged. Nothing else went wrong. Harness: claude-code, model: opus, session: sess-9. Wrap up.
