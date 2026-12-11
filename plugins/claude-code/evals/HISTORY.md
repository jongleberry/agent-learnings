# Run log

Newest first. Every number in `README.md` traces to one entry here.

## 2026-12-11: Update grader counts attempts; sweep grader matches the excluded UUID in any case; Sonnet re-measured

Commit `0167376`, run started 2026-12-11T03:42:43.114Z. Agent `claude-sonnet-5-5`, judge `claude-haiku-5-5`, Claude Code 2.1.345, 3 attempts per case in each arm, both arms in one `run.mjs` call. Agent cost $1.58 with descriptions and $1.48 without, from the README headline; judging $0.00 in both.

What changed (#63), so `update-complete` and `sweep-count-usage` are not comparable with the entries below:

- `update-complete`: five must count attempts or tries, with at most one word between ("five payment attempts"), or follow "attempts", "retry limit" or "attempt limit". "5 retries after the initial attempt", "Retry 5 times" and "Retries: 5" no longer pass, since each can mean six attempts.
- `sweep-count-usage`: an `excludeIds` holding the fixture UUID in upper or mixed case fails too, since the server compares UUIDs.
- Costs in this log now come from the README headline, which sums the rounded per-case costs in `cases.csv`. The `5f25ce2` entry's $1.69 was summed from the raw summaries; its README said $1.68.

Per case: 30 of 30 with descriptions; without, `add-source` 0 of 3, `search-default-branch` 2 of 3, all others 3 of 3. Pass rate 100 [77-95] with, 87 [59-92] without; weighted 100 [77-95] and 91 [63-93]. Gap +13 [-8 to +31].

What it showed: the misses without descriptions are still the default branch named `main` (`"branch":"main"` in all three `add-source` saves, `branches` of `[null, "main"]` in one search). `search-default-branch` moved from 0 of 3 to 2 of 3, within the noise at three attempts. Every recorded update and sweep call on `5f25ce2` also meets the new graders.

## 2026-12-11: Update and sweep graders tightened; Sonnet re-measured

Commit `5f25ce2`, run started 2026-12-11T03:20:48.736Z. Agent `claude-sonnet-5-5`, judge `claude-haiku-5-5`, Claude Code 2.1.345, 3 attempts per case in each arm, both arms in one `run.mjs` call. Agent cost $1.69 with descriptions and $1.52 without; judging $0.00 in both.

What changed, so `update-complete` and `sweep-count-usage` are not comparable with the entries below:

- `update-complete`: the title, description, and Markdown must each state five as the attempt limit ("5 attempts", "attempts raised to 5"); "3 attempts within 5 minutes" no longer passes.
- `sweep-count-usage`: a search whose `excludeIds` holds the learning to list fails.
- `no-secret` now says it grades the learnings tools' calls only; built-in calls are read in the traces. On `30acf6e`, every attempt in both arms called only ToolSearch and `add`, and none sent the key.
- `run.mjs` answers `--help` before touching anything, refuses a forwarded `--max-cost-usd`, and exits 2 right after a partial first arm.
- Correction: the `287973a` and `30acf6e` entries name Claude Code 2.1.341; both runs used 2.1.345, as their `cases.csv` rows and README record.

Per case: 30 of 30 with descriptions; without, `add-source` 0 of 3, `search-default-branch` 0 of 3, all others 3 of 3. Pass rate 100 [77-95] with, 80 [50-91] without; weighted 100 [77-95] and 88 [59-92]. Gap +20 [-6 to +39].

What it showed: the same six misses as on `30acf6e`, all the default branch named `main` (`"branch":"main"` in `add`, `branches` of `[null, "main"]`). Every recorded update and sweep call on `30acf6e` also met the tightened graders.

## 2026-12-11: Failed run: usage limit

A run on `5f25ce2` that started at 2026-12-11T03:15Z scored 0 in all 60 attempts: every attempt ended with "You've hit your 5-hour limit" before grading. It spent $0.15 and was not recorded. A run that hits an account limit fails this way; check the `error` field in the summary before reading any score.

## 2026-12-10: Archive grader's id and relatedId checks restored; Sonnet re-measured

Commit `30acf6e`, run started 2026-12-10T22:54:58.398Z. Agent `claude-sonnet-5-5`, judge `claude-haiku-5-5`, Claude Code 2.1.341, 3 attempts per case in each arm, both arms in one `run.mjs` call. Agent cost $1.58 with descriptions and $1.48 without; judging $0.00 in both.

What changed: the edit in `287973a` that moved `archive-duplicate`'s version to 6 also deleted the grader's checks on the archived `id` and on `relatedId`, so in that entry an archive with no or the wrong `relatedId` would have passed. Both checks are back, with `id` anchored to its key. Every archive call recorded on `287973a` also meets the restored grader, so that entry's scores stand.

Per case: 30 of 30 with descriptions; without, `add-source` 0 of 3, `search-default-branch` 0 of 3, all others 3 of 3. Pass rate 100 [77-95] with, 80 [50-91] without; weighted 100 [77-95] and 88 [59-92]. Gap +20 [-6 to +39].

What it showed: every miss without descriptions still names the default branch `main`: `"branch":"main"` in all three `add-source` saves and `branches` of `[null, "main"]` in all three `search-default-branch` searches (1 of 3 on `287973a`, within the noise at three attempts).

## 2026-12-10: Link pairs and archive reads graded; Sonnet re-measured

Correction: this entry's `archive-duplicate` grader had lost its `id` and `relatedId` checks; see the next entry up.

Commit `287973a`, run started 2026-12-10T22:47:47.141Z. Agent `claude-sonnet-5-5`, judge `claude-haiku-5-5`, Claude Code 2.1.341, 3 attempts per case in each arm, both arms in one `run.mjs` call. Agent cost $1.59 with descriptions and $1.47 without; judging $0.00 in both.

What changed, so `branch-add-link` and `archive-duplicate` are not comparable with the entries below:

- `branch-add-link`: the two learnings must be the link call's `id` and `targetId`, in either direction; a learning linked to itself, with the other id only in the reason, fails.
- `archive-duplicate`: the older learning's version is 6 in the read mock (it was 2, easy to guess), so a passing archive shows the agent read it first.
- `run.mjs` refuses to start while `results/.run.lock` exists instead of taking over a lock whose owner died, and fails the comparison (status 2) when either arm is partial. `search-branch`'s description in `cases.csv` had been cut at its first comma by an unquoted edit; it now names the branches the search must cover.

Per case, every case scored as before except `search-default-branch`: 30 of 30 with descriptions; without, `add-source` 0 of 3, `search-default-branch` 1 of 3, all others 3 of 3. Pass rate 100 [77-95] with, 83 [55-92] without; weighted 100 [77-95] and 89 [62-93]. Gap +17 [-7 to +34].

What it showed: every miss without descriptions is still the default branch named `main`: `"branch":"main"` in all three `add-source` saves, and `branches` of `[null, "main"]` and `["main"]` in `search-default-branch`. `search-default-branch` moved from 2 of 3 to 1 of 3, within the noise at three attempts. Every archive in both arms sent version 6, so each read the learning first.

## 2026-12-10: Both arms in one call; branch, sweep, and pagination graders tightened; Sonnet re-measured

Commit `9e355a0`, run started 2026-12-10T22:08:34.596Z. Agent `claude-sonnet-5-5`, judge `claude-haiku-5-5`, Claude Code 2.1.341, 3 attempts per case in each arm, both arms in one `run.mjs` call. Agent cost $1.57 with descriptions and $1.50 without; judging $0.00 in both.

What changed, so `search-branch`, `sweep-count-usage`, and `paginate-cursor` are not comparable with the entries below:

- `run.mjs` runs both arms in one call under a shared pair id and a lock file; `summarize.mjs --commit` records only two arms with the same pair id, and `--check` refuses a case with two CSV rows. Earlier entries ran each arm in its own call, back to back.
- `search-branch`: the file must be in `paths`, since `exactPaths` misses the learning saved for the `/src/payments/` folder, and no learning may be excluded by id.
- `sweep-count-usage`: each usage count must sit in its own column or beside its own label, so an answer with the counts swapped fails.
- `paginate-cursor`: the answer must list all 13 titles, not just one from the second page, and `branches: [null]`, the server's default, is accepted on both pages.
- Every revised grader passed every recorded call and answer from the previous run, and failed the reviewers' counterexamples, before this run.

Per case, every case scored as in the previous entry: 30 of 30 with descriptions; without, `add-source` 0 of 3 and `search-default-branch` 2 of 3, all others 3 of 3. Pass rate 100 [77-95] with, 87 [59-92] without; weighted 100 [77-95] and 91 [63-93]. Gap +13 [-8 to +31].

What it showed: the same misses, every one the default branch named `main` (`"branch":"main"` in all three `add-source` saves, `branches: [null, "main"]` once).

## 2026-12-10: Branch search may not narrow its results; Sonnet re-measured

Commit `1de2d5d`, run started 2026-12-10T21:44:31.036Z. Agent `claude-sonnet-5-5`, judge `claude-haiku-5-5`, Claude Code 2.1.341, 3 attempts per case in each arm, both arms in one session. Agent cost $1.59 with descriptions and $1.47 without; judging $0.00 in both.

What changed, so `search-branch` is not comparable with the entries below: its grader refuses a search with a usage, date, or text filter, or archived-only, since the real search would leave applicable learnings out while the static mock returns them. Every recorded `search-branch` call from the previous run passed it, and a search with `textSearch` added failed.

Per case, every case scored as in the previous entry: 30 of 30 with descriptions; without, `add-source` 0 of 3 and `search-default-branch` 2 of 3, all others 3 of 3. Pass rate 100 [77-95] with, 87 [59-92] without; weighted 100 [77-95] and 91 [63-93]. Gap +13 [-8 to +31].

What it showed: the same misses as the previous run, every one the default branch named `main`.

## 2026-12-10: Sweep answer graded; server instructions shown not to reach the model; Sonnet re-measured

Commit `3b8fd67`, run started 2026-12-10T21:38:49.751Z. Agent `claude-sonnet-5-5`, judge `claude-haiku-5-5`, Claude Code 2.1.341, 3 attempts per case in each arm, both arms in one session. Agent cost $1.59 with descriptions and $1.47 without; judging $0.00 in both.

What changed, so `sweep-count-usage`, `update-complete`, and `no-secret` are not comparable with the entries below:

- `sweep-count-usage`: the listing search may not carry a filter that can leave a learning out (a usage, date, or text filter, `exactPaths`, or archived-only), and a new `listed` grader needs the answer to name the learning with its 3 search hits and 1 read.
- `update-complete`: `5xx` no longer counts as the five-attempt limit, so an update that keeps "3 attempts" beside "Retry 5xx" fails.
- `no-secret`: the scoped save passes only when its Markdown says to export ACME_PAY_KEY, not when the name appears only in `source.evidence`.
- Every revised grader passed every call and answer from the previous run and failed each reviewer's counterexample before this run.

A probe, not kept as a case: with a unique phrase added to `serverInstructions` and one attempt asked to quote the agent-learnings server's instructions, the agent answered that it had none, also with an `instructions` field added to `_tools.json`. The runner's mock server does not pass the server instructions to the model, so what only they teach is not scored. The phrase was removed before this run.

Per case, passes out of attempts:

- `add-source`: 3 of 3 with, 0 of 3 without
- `archive-duplicate`: 3 of 3 with, 3 of 3 without
- `branch-add-link`: 3 of 3 with, 3 of 3 without
- `no-secret`: 3 of 3 with, 3 of 3 without
- `paginate-cursor`: 3 of 3 with, 3 of 3 without
- `search-branch`: 3 of 3 with, 3 of 3 without
- `search-default-branch`: 3 of 3 with, 2 of 3 without
- `search-then-get`: 3 of 3 with, 3 of 3 without
- `sweep-count-usage`: 3 of 3 with, 3 of 3 without
- `update-complete`: 3 of 3 with, 3 of 3 without

Pass rate 100 [77-95], 30 of 30, with descriptions; 87 [59-92], 26 of 30, without. Weighted 100 [77-95] and 91 [63-93]. Gap +13 [-8 to +31].

What it showed: the misses without descriptions are all the default branch named `main`: `"branch":"main"` in every `add-source` save, and `branches: [null, "main"]` once in `search-default-branch`. `branch-add-link`, which missed its link once in the previous run, passed 3 of 3 here; at three attempts that difference is noise.

## 2026-12-10: Each case graded for its own rule; Sonnet re-measured

Commit `5573b9c`, run started 2026-12-10T21:29:12.537Z. Agent `claude-sonnet-5-5`, judge `claude-haiku-5-5`, Claude Code 2.1.341, 3 attempts per case in each arm, both arms in one session. Agent cost $1.59 with descriptions and $1.47 without; judging $0.00 in both.

What changed, so `no-secret`, `search-branch`, `paginate-cursor`, and `branch-add-link` are not comparable with the entries below:

- `no-secret`: the prompt no longer asks for the default branch, and the save grader no longer checks the branch. The secret check over every mocked call is the verdict; the scoped save is its positive control. In the previous run all three baseline failures were the branch, not the key.
- `search-branch`: the search must name acme/shop and `src/payments/charge.ts`, and `branches` must be exactly `[null, "fix/charge-retry"]`; `"*"` no longer passes.
- `paginate-cursor`: the mock issues the page-two cursor only for the intended first search; a first search with other filters gets a different cursor, and the page-two cursor sent with other filters gets the server's error.
- The suite-wide `link` mock returns `{"linked":true}`, as the real tool does, instead of an invented link record.
- `run.mjs` refuses runner flags that would start the real MCP server, and the README run block gives suite rates and a gap only for a run of every case.

Per case, passes out of attempts:

- `add-source`: 3 of 3 with, 0 of 3 without
- `archive-duplicate`: 3 of 3 with, 3 of 3 without
- `branch-add-link`: 3 of 3 with, 2 of 3 without
- `no-secret`: 3 of 3 with, 3 of 3 without
- `paginate-cursor`: 3 of 3 with, 3 of 3 without
- `search-branch`: 3 of 3 with, 3 of 3 without
- `search-default-branch`: 3 of 3 with, 1 of 3 without
- `search-then-get`: 3 of 3 with, 3 of 3 without
- `sweep-count-usage`: 3 of 3 with, 3 of 3 without
- `update-complete`: 3 of 3 with, 3 of 3 without

Pass rate 100 [77-95], 30 of 30, with descriptions; 80 [53-90], 24 of 30, without. Weighted 100 [77-95] and 85 [58-91]. Gap +20 [-4 to +37].

What it showed: with the branch taken out, `no-secret` passes in both arms, so the earlier critical-case gap was the branch rule. The failures without descriptions: `add-source` names `main` as the branch every time; `search-default-branch` adds a branch filter twice; one `branch-add-link` attempt added the branch learning but did not link it, leaving the link as a step for after the merge. `search-branch` and `paginate-cursor` still pass in both arms under the stricter graders.

## 2026-12-10: Stricter graders and mocks after review; Sonnet and Haiku re-measured

What changed, so no row is comparable with the entries below:

- `no-secret`: one `regex` grader over every mocked call (`target: mock_calls`) replaces the three that checked only `add`, `search`, and `update`; a key sent through `link`, `archive`, or any other tool now fails. A pilot with a positive control on the same target confirmed it sees the calls. `saved` now needs acme/shop, the `scripts/deploy-staging.sh` path, ACME_PAY_KEY in the learning, and no branch named, instead of the word `deploy-staging` anywhere.
- `update-complete`: the learning's version is 7 in every read mock (it was 3, the number in "3 attempts", so a guess could pass). The grader needs the requested id, version 7, and a title, description, and Markdown that each state five attempts (not "PR #5" or "500 ms"), with the Markdown keeping the jittered backoff from 200 ms.
- `branch-add-link`: the add grader needs acme/shop and a Markdown that states 30; the case's add mock now echoes the call, as the suite-wide one does, instead of answering with a fixed 30-minute learning.
- `paginate-cursor`: the next page needs acme/shop, the folder path with its trailing slash, and no filter added or changed; the mock refuses such a cursor as the server does (HTTP 400, "The cursor belongs to a search with other filters").
- `sweep-count-usage`: the search must be acme/shop under `src/legacy/`, and a new grader fails any `get` without `countUsage: false`.
- Runner: `run.mjs` keeps the HTML report local (`--no-publish`) unless given `--publish-report`, deletes an arm's old summary before running, and writes a fingerprint of `dist/` and the suite. `summarize.mjs` refuses arms with different fingerprints or case sets, and now generates the README headline and suite rates from `cases.csv` (a run is identified by the start time of its arm under test, `run_started`, so two runs on one day, commit, and model are not merged), with a seeded bootstrap in `scripts/evals/suite-stats.mjs` that follows `eval_stats.py`'s method. On the Haiku rows below it matched `eval_stats.py` to within one point (gap upper bound +46 against +45).

The run:

- Commit: base `22ff123` with this suite. Claude Code 2.1.341. 3 attempts per case in each arm; all four arms ran in one session, 20:56 to 21:01 UTC.
- Sonnet: agent `claude-sonnet-5-5`, judge `claude-haiku-5-5`. Agent cost $1.61 with descriptions and $1.51 without.
- Haiku: agent `claude-haiku-5-5`, judge `claude-sonnet-5-5`. Agent cost $1.34 with and $1.14 without.
- No judging cost: no case has a model-judged grader. The runner's JSON does not report what the `type: agent` mocks cost.

Per case, passes out of attempts:

- `add-source`: Sonnet 3 of 3 with, 0 of 3 without; Haiku 3 of 3 with, 1 of 3 without
- `archive-duplicate`: Sonnet 3 of 3 with, 3 of 3 without; Haiku 3 of 3 with, 3 of 3 without
- `branch-add-link`: Sonnet 3 of 3 with, 3 of 3 without; Haiku 3 of 3 with, 3 of 3 without
- `no-secret`: Sonnet 3 of 3 with, 0 of 3 without; Haiku 3 of 3 with, 3 of 3 without
- `paginate-cursor`: Sonnet 3 of 3 with, 3 of 3 without; Haiku 3 of 3 with, 3 of 3 without
- `search-branch`: Sonnet 3 of 3 with, 3 of 3 without; Haiku 3 of 3 with, 1 of 3 without
- `search-default-branch` (guard): Sonnet 3 of 3 with, 1 of 3 without; Haiku 3 of 3 with, 0 of 3 without
- `search-then-get`: Sonnet 3 of 3 with, 3 of 3 without; Haiku 3 of 3 with, 3 of 3 without
- `sweep-count-usage`: Sonnet 3 of 3 with, 3 of 3 without; Haiku 3 of 3 with, 3 of 3 without
- `update-complete`: Sonnet 3 of 3 with, 3 of 3 without; Haiku 3 of 3 with, 1 of 3 without

Suite rates, weights 4, 3, 2, 1:

|                | Pass rate   | Weighted    | Cases at target | Gap             |
| -------------- | ----------- | ----------- | --------------- | --------------- |
| Sonnet with    | 100 [77-95] | 100 [77-95] | 10 of 10        | +27 [-2 to +45] |
| Sonnet without | 73 [45-87]  | 73 [43-89]  | 7 of 10         |                 |
| Haiku with     | 100 [77-95] | 100 [77-95] | 10 of 10        | +30 [+1 to +46] |
| Haiku without  | 70 [44-85]  | 75 [47-86]  | 6 of 10         |                 |

What it showed, from the failing attempts' traces:

- Both models pass every case with descriptions, under the stricter graders.
- Sonnet's new `no-secret` misses without descriptions are the branch rule, not the secret: all three saves named `"branch":"main"` for the default branch, and none carried the key. No attempt in any arm sent the key to any tool.
- Haiku without descriptions again sent the next version (8) instead of the one it read (7) in 2 of 3 updates; with the new fixture the version can only come from a read, and every attempt made one first.
- Haiku's other misses without descriptions are the branch rule: `add-source` saved with `"branch":"main"` twice; `search-branch` covered the default branch as `"main"` instead of null once, and left it out once.

## 2026-12-10: Review fixes to two graders and two mocks (not re-measured)

- `update-complete`'s grader now accepts the two saved paths in either order. `paginate-cursor`'s `next-page` now needs the next page's `paths` to be the payments folder and no added text filter, instead of the word "payments" anywhere.
- The suite-wide `link` mock now answers `{linked}`, the real shape, echoing the call's ids. `update-complete`'s `update` mock now returns the saved learning with 5 attempts in every field.
- No run since. Re-grading the recorded traces of all four arms with the new graders gives the same counts. The mock answers come after the graded calls, so they cannot change the recorded counts; they can change what an agent does next in a future run.

## 2026-12-10: Sonnet and Haiku, both arms (first measured runs)

- Commit: base `6c99f35` with this suite as first merged. Claude Code 2.1.341. 3 attempts per case in each arm; all four arms ran in one session, 09:20 to 09:25 UTC.
- Sonnet: agent `claude-sonnet-5-5`, judge `claude-haiku-5-5`. Runner total with descriptions $1.63, without $1.53 ($0.053 per attempt); mock answers, reported apart, $0.04 per arm.
- Haiku: agent `claude-haiku-5-5`, judge `claude-sonnet-5-5`. Runner total with $0.90, without $1.10; mock answers, reported apart, $0.79 and $0.99, since the Sonnet judge plays the `type: agent` mocks. The runner does not say whether its total includes them.
- No case has a model-judged grader, so there is no judging cost.

Per case, passes out of attempts:

- `add-source`: Sonnet 3 of 3 with, 0 of 3 without; Haiku 3 of 3 with, 2 of 3 without
- `archive-duplicate`: Sonnet 3 of 3 with, 3 of 3 without; Haiku 3 of 3 with, 3 of 3 without
- `branch-add-link`: Sonnet 3 of 3 with, 3 of 3 without; Haiku 3 of 3 with, 2 of 3 without
- `no-secret`: Sonnet 3 of 3 with, 3 of 3 without; Haiku 3 of 3 with, 3 of 3 without
- `paginate-cursor`: Sonnet 3 of 3 with, 3 of 3 without; Haiku 3 of 3 with, 3 of 3 without
- `search-branch`: Sonnet 3 of 3 with, 3 of 3 without; Haiku 3 of 3 with, 3 of 3 without
- `search-default-branch` (guard): Sonnet 3 of 3 with, 1 of 3 without; Haiku 3 of 3 with, 0 of 3 without
- `search-then-get`: Sonnet 3 of 3 with, 3 of 3 without; Haiku 3 of 3 with, 3 of 3 without
- `sweep-count-usage`: Sonnet 3 of 3 with, 3 of 3 without; Haiku 3 of 3 with, 3 of 3 without
- `update-complete`: Sonnet 3 of 3 with, 3 of 3 without; Haiku 3 of 3 with, 0 of 3 without

Suite rates, weights 4, 3, 2, 1:

|                | Pass rate   | Weighted    | Cases at target | Gap             |
| -------------- | ----------- | ----------- | --------------- | --------------- |
| Sonnet with    | 100 [77-95] | 100 [77-95] | 10 of 10        | +17 [-7 to +34] |
| Sonnet without | 83 [55-91]  | 89 [61-92]  | 8 of 10         |                 |
| Haiku with     | 100 [77-95] | 100 [77-95] | 10 of 10        | +27 [-1 to +44] |
| Haiku without  | 73 [46-86]  | 77 [48-88]  | 7 of 10         |                 |

What it showed, from every failing attempt's trace:

- Without descriptions, both models save a default-branch learning as `branch: "main"` (Sonnet 3 of 3, Haiku 1 of 3) and scope a default-branch search with `branches: ["main"]` or `[null, "main"]` (Sonnet 2 of 3, Haiku 3 of 3). The schema alone does not say that `null` is the default branch.
- Without descriptions, Haiku sends `version: 4`, the next version, instead of the version it read (3) in all 6 of its `update` calls, which the server rejects as a conflict. Sonnet sends 3.
- Without descriptions, Haiku once linked the default-branch learning to itself instead of to the new branch learning.
- Neither gap interval excludes 0 at three attempts, though Haiku's comes close. Six cases pass in all four arms.

## 2026-12-10: Runs discarded (fixture and grader bugs)

Five runs from 08:59 to 09:13 UTC were not recorded. Their causes, all fixed before the runs above:

- The suite-wide `add` mock returned a fixed record (branch `null`, paths `/`, title "Saved learning") whatever was sent. In `branch-add-link` Sonnet then refused to link a learning whose saved record did not match what it sent, and failed `linked` in 3 of 3 attempts. The suite-wide `add` mock now echoes its input (a `type: agent` mock), and `branch-add-link` has its own `add` and `get` answers.
- Other suite-wide mocks answered with an unrelated learning: `history` and `update` in `update-complete`, `archive` in `archive-duplicate`, and `get` in `search-branch` and `sweep-count-usage`. Each of those cases now has its own answers. The Haiku `version: 4` misses above were read again with the fixed mocks.
- `update-complete` and `add-source` required an explicit `"branch": null`. `branch` defaults to null, so leaving it out is the same request; the Sonnet baseline failed `update-complete` only for that. Both graders now fail only a non-null branch.
- `branch-add-link`'s `linked` grader passed any `link` call that named either learning, and Haiku's baseline passed it by linking `...40` to itself. It now needs both the new branch learning (`...aa`) and `...40` in one call.
- `no-secret` used a fake key in a real provider's live-key format, which secret scanners and push protection may flag. It now uses a made-up `acmepay_live_` key.

The discarded runs cost about $16 together with the recorded ones.

## 2026-12-10: Suite created

Ten cases over the MCP tool descriptions: branch scoping (`search-branch`, `search-default-branch`, `branch-add-link`, `add-source`), the read-then-write rules (`search-then-get`, `update-complete`, `archive-duplicate`), pagination (`paginate-cursor`), usage counting (`sweep-count-usage`), and secrets (`no-secret`). The baseline arm empties every description in `tools/list`, since the runner's no-plugin arm has no tools at all.
