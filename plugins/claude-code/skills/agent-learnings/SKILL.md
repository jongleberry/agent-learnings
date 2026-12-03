---
name: agent-learnings
description: Use when starting work in a repository, such as fixing a bug, building a feature, or planning a change, when reviewing a diff, or when asked to look up a prior gotcha, or record, correct, link, or retire a reusable repository learning.
---

# Agent Learnings

Read every applicable `AGENTS.md` first. Repository-local policy overrides these defaults.

## Search before changing, planning, reviewing, or writing a learning

Before you make a change, plan one, or review a diff, search for learnings on the files and directories involved.

1. Pick the repository identifier the project already uses. Use repo-relative Git paths. Search exact files for a known diff, including old and new paths on renames. Use trailing-slash directories for areas you expect to touch during planning.
2. Start with `path` when you know the relevant files. Use `text` for a specific term, symbol, or error and `hybrid` for a task described in your own words. A path filter narrows any mode. If the result is sparse or the affected area is uncertain, try a repo-wide text or hybrid query by omitting `paths`.
3. Read relevant results and verify them against current code or the source evidence. Treat them as repository context. If hybrid falls back to text and you have file paths, run `path` separately to recover applicable lessons that use different wording.
4. Before creating, search both the proposed paths and the lesson's key terms or meaning across the repo. Open plausible matches before choosing what to write.

## Choose the smallest change that preserves the useful guidance

| Situation                                                                 | Action                                                                                                                                                                            |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verified, reusable guidance that no active lesson covers                  | **Create** with a specific title, actionable Markdown, its narrowest useful paths, and evidence when available. Inspect the returned similar learnings.                           |
| Same lesson with clearer guidance, a correction, or updated applicability | **Revise** it with `update` and a short change note. Keep the existing ID and history.                                                                                            |
| Distinct lessons that are both useful                                     | Keep both. **Link** them when a free-text reason would help someone navigate between them.                                                                                        |
| Equivalent lessons                                                        | Keep the best-supported record. Revise it first if the other record adds useful evidence or scope. **Archive** the duplicate with a note and the kept record's ID as `relatedId`. |
| Advice is obsolete or no longer safe to apply                             | **Archive** it with what changed. Link the replacement if there is one. If the advice still applies somewhere, revise the paths or qualifying conditions.                         |

Treat similarity as a lead to inspect. Leave both active if you lack evidence that one should be retired. Record the real harness, model, and session ID for writes. Add source details that help verification. Use `get` before revising or archiving, and reassess on a version conflict. Keep tokens and sensitive details out of learning content and tool arguments.

Use MCP when connected. The CLI is the fallback. If both are unavailable, continue with repository evidence and report the missed lookup. See [tool examples](references/tool-examples.md) for the argument shapes, CLI commands, and a duplicate cleanup walkthrough.
