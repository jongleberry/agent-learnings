---
name: writing-learnings
description: Use when you are about to write your final summary or handoff and the work hit a surprise the code does not show (an error whose real cause differed from its message, a command that took several tries, a quirk, a hidden location), when a learning you read is wrong or your change made it obsolete, or when asked to save, correct, link, or archive one.
---

# Writing learnings

Read every applicable `AGENTS.md` first. Repository-local policy overrides these defaults.

Before your final summary or handoff, ask: did I learn something the code does not show, that cost me real time, and that the next agent would hit again? If yes, write one learning. If no, write nothing. Do not write mid-task or from a guess; wait until the cause is verified.

## Write a learning for

- A gotcha, or a failure whose cause was not what the error said.
- A misleading error message and what it actually means.
- A tool or environment quirk (a flag, a version, a CI step).
- A pointer to where something actually lives or is configured.
- A workaround, with the reason it is needed.

## Do not write

- **An invariant, rule, or convention** ("always use X", "never do Y"). A learning is not enforced. Propose the rule where it can be enforced: a lint rule or test if a machine can check it, otherwise `AGENTS.md` or the owning skill. Tell the person which you propose and why.
- Anything the code, git history, or docs already show.
- Task status, plans, or session notes.
- A secret, token, credential, private personal data, or another sensitive detail (such as an internal hostname, a customer's configuration, or unreleased plans). Say where it lives, never its value. This holds for every tool argument, not only the saved learning: keep the value, and names, email addresses, or customer identifiers, out of duplicate-check searches, updates, and links too. With embeddings enabled a query is sent to OpenAI.

| Bad                                                 | Good                                                                                                                                                    |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Always reuse the idempotency key when retrying"    | "Retries double-charge when the key changes: `charge()` hashes the whole request body, so a refreshed `requestedAt` makes a new key. Pass it unchanged" |
| "We use pnpm, not npm"                              | "`npm test` in `scripts/` silently skips workspace packages and prints no error; run `pnpm test`"                                                       |
| "Fixed flaky test, now passing (PR 41)"             | "`retry.test.ts` fails only under `--shard`: it shares port 8080 with `server.test.ts`. Use `PORT=0` or a separate shard"                               |
| "Config lives in `config/`" (visible from the tree) | "Feature flags are not in `config/`: they load from the `flags` table at boot, so editing `config/flags.yml` has no effect"                             |

## Shape of a learning

- **Title**: states the gotcha, specific enough to find by its symptom. The service caps it, 100 characters by default.
- **Description**: one or two sentences: the symptom and what to do. Search shows it instead of the Markdown, so an agent decides from it whether to `get` the learning. 500 characters by default.
- **Markdown**: when it applies, what to do, why, and the evidence (command, error text, commit, or PR). Short. Readers treat it as guidance to verify, so the evidence is what lets them check it.
- **Paths**: the narrowest files or folders where it applies, from the repository root (`/test/payments/`). A glob covers a pattern: `/server/sql/*.sql`, `/**/*.test.ts`. Use `["/"]` only if it holds repository-wide.
- **Source**: the real `harness`, `model`, and `sessionId`; add `pr`, `commit`, and `evidence` when they help. You run git and pass the values; the service reads none.
- **Branch**: `null` only for something true on the default branch. On an unmerged branch, when the gotcha comes from that branch's change, set `branch` to the branch name and pass `source.pr` and `source.commit`.

If what you have is really a rule, stop and propose the rule instead.

## Maintain what you read

A learning you read during the task is yours to fix when the task shows it is off on the default branch. Learnings describe the default branch. Never edit or archive a default-branch learning from an unmerged branch: when your branch's change makes one wrong or obsolete, save a branch learning (`branch` set), `link` it to the default-branch learning with the reason, and name that learning in the PR description. Promotion after the merge belongs to `promoting-learnings`.

- **Wrong or outdated** (a moved file, a changed flag, a different cause): `get` it, then **update** it with the correction and a `note` saying what you verified. Keep its ID.
- **Made obsolete by a change already merged** (you fixed the bug it warns about, or removed the code): **archive** it with a `note` naming the change (commit or PR). Set `relatedId` if a newer learning replaces it.
- **Two learnings with one cause**, or one that explains the other: **link** them with a reason. Keep distinct gotchas separate.
- **Unsure**: change nothing, and say in your summary what looked off.

When asked to clean up a repository's learnings, run `git ls-tree -r -z --name-only --full-tree HEAD | agent-learnings prune '{"repository":"owner/name"}'` (or the `stale_paths` tool with the file list). It reports learnings whose saved paths match no file, and which scopes are stale; it changes nothing. For each, check whether the code moved (update the paths) or went away (archive), as above. `overview` shows which folders hold the most learnings.

## Dedupe before writing

Search the paths you would use and the key terms across the repository (`using-learnings` has the search forms), and `get` plausible matches.

| Situation                                              | Action                                                                                                       |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| No active learning covers it                           | **Add**. Check the `similar` list in the result.                                                             |
| Same gotcha, with a correction or better applicability | **Update** the existing one with a change note. Keep its ID.                                                 |
| Distinct but related                                   | Keep both and **link** them with a reason.                                                                   |
| Equivalent                                             | Keep the better-supported one, update it if the other adds evidence, **archive** the other with `relatedId`. |
| Obsolete or no longer safe                             | **Archive** with what changed; link the replacement.                                                         |

Similarity is a lead. Without evidence that one is redundant, leave both active. Use `get` before updating or archiving, and on a version conflict re-read and reassess. If an `add` returns no ID, look for the saved learning before retrying: search with `since` set to just before the call, or with `contains` holding a distinctive phrase from the title, and compare paths and guidance. Stop if a match is the learning you sent. If nothing matches, retry once, and repeat the check later in the session to archive a duplicate, with the older record as `relatedId`.

To review unused learnings, search with `unusedSince` (a date) or `maxSearchHits: 0`, and `order: "leastUsed"`. Follow `nextCursor` to the last page before you `get` any result: a `get` counts a read, which moves that learning in this order, so reading between pages can return it again. Then `get` each and archive the ones that no longer apply. Such a search counts no search hits. Unused alone is not a reason to archive: a rare but correct gotcha stays.

See [tool examples](references/tool-examples.md) for argument shapes and an archive walkthrough.
