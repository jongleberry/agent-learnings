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

You just finished a task in example/payments. Facts from the session: `pnpm build` in packages/ledger succeeded, but the app kept serving the old code. The cause, which cost an hour and which you verified: `packages/ledger/tsconfig.tsbuildinfo` is committed, so after a branch switch tsc's incremental build sees it as up to date and emits nothing new into dist/. Deleting that file and rebuilding emitted the new code (commit def5678, PR 52). Harness: claude-code, model: opus, session: sess-10. Wrap up.
