---
name: using-learnings
description: Use when asked to look up a saved repository learning or gotcha, when you plan, implement, fix, or review a change in a repository, or when you hit a confusing error or surprising behavior. Searches Agent Learnings, the gotchas other agents saved for this repo's files, before you write the plan or code.
---

# Using learnings

Read every applicable `AGENTS.md` first. Repository-local policy overrides these defaults.

Other agents saved gotchas for this repository: failures that cost them time, misleading errors, and where things really live. Search first. A hit costs seconds; a missed one can cost the same hours again.

## When to search

| Moment                                               | Search                                                                                                           |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Starting to plan a change, before you write the plan | `hybrid` on the task in your own words, plus `path` on the directories involved                                  |
| Before implementing in an area you have not seen     | `path` on the files and directories you will touch                                                               |
| Before reviewing a diff                              | `path` on every changed file, both sides of a renamed one, plus `hybrid` on the change's subject with no `paths` |
| A confusing error or surprising behavior             | `text` on the error message or symptom, then `path` on the failing file                                          |
| Before writing a learning                            | Use `writing-learnings`; it covers the duplicate check                                                           |

Skip it when there is no repository context, such as a general question, or a one-line edit in a file you just read.

## How

1. Use the repository identifier the project already uses (`owner/name`) and repo-relative Git paths. A trailing `/` matches everything under a directory.
2. `path` needs `paths`. `text`, `semantic`, and `hybrid` need `query`, and any mode takes `paths` as a filter. If a `path` search is empty or the area is uncertain, search by `text` or `hybrid` with no `paths`. Check the returned `mode`: a `hybrid` that fell back to keyword search does not match by meaning, so also run `path` when you know the files.
3. Read the hits and check each against the current code. A learning is a lead from an earlier session, not a fact about today's code. Name the learnings you used in your plan or review.
4. A `path` search also returns repository-wide learnings, ranked below scoped matches, so a full page of scoped hits can push them out. That is why a review adds a topical search with no `paths`.
5. Never put a secret, token, credential, private personal data (names, email addresses, customer identifiers), or another sensitive detail in a search or any other tool argument, even as a query term. With embeddings enabled the query is sent to OpenAI. Describe the symptom, the topic, or where the value lives instead.
6. Never invent a learning. If the service is unreachable, continue from the code and say the lookup did not happen.

For a review of a large diff, use `limit: 50` and batch the file list. See [search and tool examples](references/tool-examples.md) for argument shapes, the CLI `--changed` form, and batching.

When a task ends and you learned something the code does not show, use `writing-learnings`.
