---
name: agent-learnings
description: Use when starting work in a repository, when a relevant lesson may exist, or when recording or maintaining a reusable repository lesson.
---

# Use agent-learnings

Before making a repository change, search agent-learnings for lessons relevant to the repository and the files or directories involved. Use the search result as context, then apply your judgment to the current code.

When a new lesson is warranted, add it with repository scope and relevant paths. Review the similar active lessons returned during creation. Decide whether to link related lessons, explain in free text why the new lesson is distinct, or archive a true duplicate. Do not merge lessons automatically or archive a merely similar lesson.

Use `get` for a lesson, `history` for its revisions, `update` to revise it, `archive` to retire a duplicate or obsolete lesson, and `link` to connect related lessons. Pass a JSON object to the write tool or the CLI command. Use the MCP tools where available; otherwise use the `agent-learnings` CLI. Search may derive changed paths from a Git diff when supported.

Treat a path ending in `/` as a recursive directory scope. Keep bearer tokens secret. If the service is unavailable, continue from repository context and report that lesson lookup could not be completed; do not invent lesson content.
