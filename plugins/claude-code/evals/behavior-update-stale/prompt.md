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

You just finished a task in example/payments. Before starting, a search showed the saved learning that editing config/flags.yml has no effect because flags load from the flags table at boot. That is still true, but the loader it names, src/config/flags.ts, no longer exists on main: commit ab12cd3, merged last week, moved it to src/boot/load-flags.ts, which you read and confirmed still loads from the flags table. Nothing else went wrong. Harness: claude-code, model: opus, session: sess-7. Wrap up.
