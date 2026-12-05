---
name: promoting-learnings
description: Use when a pull request has merged or closed and its branch may have saved learnings, or when asked to promote or clean up branch learnings.
---

# Promoting learnings

Read every applicable `AGENTS.md` first. Repository-local policy overrides these defaults. Whoever merges or closes a pull request (an orchestrator or a supervisor agent) runs this. Learnings describe the default branch; a branch learning describes a change that was not yet merged, so after the outcome it is promoted, merged into another learning, or archived. Never create a duplicate.

**A learning is guidance, never a fact.** Check each one against the code before you act.

## Steps

1. Get the branch name, PR number, and outcome: `gh pr view <N> --json mergeCommit,headRefName,state`. A merged PR has a `mergeCommit` SHA on the default branch; a closed one does not.
2. `search` the repository with `branches: ["<branch>"]`. Follow `nextCursor` with the same filters until it is `null`.
3. For each result, `get` it. For a merged PR, check it against the default branch's code after the merge.
4. Decide, then act:

| Situation                                               | Action                                                                                                                                                                         |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Merged, still true, no linked default-branch learning   | **Promote in place**: `update` with `branch: null`, `source.commit` = the merge commit, `source.pr` = the PR number, and a `note` such as "Promoted after #N merged as <sha>". |
| Merged, and it amends a linked default-branch learning  | `update` the default-branch learning with the corrected content and a note, then **archive** the branch learning with `relatedId` set to it.                                   |
| Merged but no longer applies, or the PR closed unmerged | **Archive** it with a `note` naming the PR and why.                                                                                                                            |
| Unsure                                                  | Change nothing and say so in the report.                                                                                                                                       |

## Report

List what was promoted, merged into another learning, or archived (IDs and titles), and what you left alone.

Never put a secret, token, credential, or private personal data in any tool argument. See [tool examples](references/tool-examples.md) for argument shapes.
