---
name: using-learnings
description: Use when you are about to write a plan, edit code, or review a diff or PR in a repository, or when a test, build, or CI step fails with a confusing error. Searches Agent Learnings for gotchas other agents saved for the files involved. Load it alongside planning, debugging, or review skills. Not for general questions.
---

# Using learnings

Read every applicable `AGENTS.md` first. Repository-local policy overrides these defaults.

Other agents saved gotchas for this repository: failures that cost them time, misleading errors, and where things really live. Search first. A hit costs seconds; a missed one can cost the same hours again.

**A learning is guidance, never a fact.** It records what an earlier session saw, and the code may have changed since. Check it against the current code before you rely on it. In a plan or review, present it as guidance ("learning <id> warns that …") together with what you checked, never as a fact about the code.

## When to search

| Moment                                               | Search                                                                                                                           |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Starting to plan a change, before you write the plan | `semanticSearch` on the task in your own words, plus `paths` on the folders involved                                             |
| Before implementing in an area you have not seen     | `paths` on the files and folders you will touch                                                                                  |
| Before reviewing a diff                              | `paths` on the changed files you are reviewing, both sides of a renamed one, plus `semanticSearch` on the change's subject alone |
| A confusing error or surprising behavior             | `contains` with a verbatim piece of the error, or `textSearch` on the symptom, then `paths` on the failing file                  |
| Before writing a learning                            | Use `writing-learnings`; it covers the duplicate check                                                                           |

Skip it when there is no repository context, such as a general question, or a one-line edit in a file you just read.

## How

1. The service reads no git state: a search takes the repository, the paths you choose, and the branches you name. Compare `git branch --show-current` with the default branch from `git symbolic-ref --short refs/remotes/origin/HEAD`. On any other branch, search with `branches: [null, "<branch>"]`; otherwise leave `branches` out (default branch only). Use the repository identifier the project already uses (`owner/name`). Paths are read from the repository root: `src/a.ts` and `/src/a.ts` are the same file, and a trailing `/` names a folder. `paths` finds learnings for those files and folders, the folders above them, and the whole repository (`/`).
2. A result's `branch` says where it applies: `null` is the default branch, a name is an unmerged change on that branch. Every filter narrows the result: `paths`, `contains` (verbatim text, at least 3 characters), and `textSearch` (stemmed words). `semanticSearch` only ranks; it never removes a result. Check the returned `ranking`: without `semantic`, the order does not reflect meaning, so also search by `paths` when you know the files.
3. Results show each learning's `description`, not its Markdown. `get` the ones that apply, check each against the current code, and name the learnings you used in your plan or review. If a hit is wrong or outdated on the default branch, or your merged change removed the gotcha it describes, load `writing-learnings`. A change still on an unmerged branch never edits a default-branch learning. If two hits describe one cause, link them.
4. A non-null `nextCursor` means more learnings match. Narrow the search before paging: add `textSearch` or `contains`, or search fewer paths. Archive a learning that no longer applies (see `writing-learnings`) instead of reading past it every time.
5. Never put a secret, token, credential, private personal data (names, email addresses, customer identifiers), or another sensitive detail in a search or any other tool argument. With embeddings enabled, `semanticSearch` is sent to OpenAI. Describe the symptom, the topic, or where the value lives instead.
6. Never invent a learning. If the service is unreachable, continue from the code and say the lookup did not happen.

See [search and tool examples](references/tool-examples.md) for argument shapes and large diffs.

## Before your final summary

Before you write the summary or handoff, ask: did something cost real time that the code does not show, such as an error whose cause differed from its message, or a command that took several tries? If yes, load `writing-learnings` and record it. If no, record nothing. Also load it if your change made a learning you read obsolete, or showed that one is wrong.
