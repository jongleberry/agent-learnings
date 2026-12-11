# Review scope

Agent Learnings is currently in development and deployed only locally. Do not need to consider production or other deployments.

Agent Learnings is a local development tool. One owner runs it on their own machines, against its local services, for their own coding agents. It has not launched and has no other users. Review it for that deployment.

## Flag

- Bugs: wrong results, crashes, data loss or corruption, and races that a single local deployment can hit.
- Secrets or private data written to a learning, a log, a tool argument, or anything sent to the embedding provider (OpenAI or Gemini).
- Spend: calls to the embedding provider (OpenAI or Gemini) that repeat, cannot be stopped, or bill twice.
- Tests that cannot fail, and gaps in the per-file coverage gate (threshold in `vitest.config.mts`).
- Docs and skills that tell an agent or the owner to do the wrong thing.

## Do not flag

- Zero-downtime upgrades, staged migrations, rollback windows, or old and new versions running side by side. Breaking changes need no compatibility path: stop the server, migrate, start it.
- Multi-tenant isolation, per-user access control, or one machine seeing another machine's data. Every machine belongs to the same owner.
- Horizontal scaling, high availability, load, or very large data sets beyond what one person's repositories produce.
- Compliance and data-retention programs (such as Zero Data Retention) beyond documenting what is sent to the embedding provider.
- Hardening for exposure to the internet. The service binds to loopback by default; remote access is the owner's choice and the README covers TLS.

A finding outside this scope can still be raised when it causes a bug locally. Say how it fails on one machine.

## Irreversible actions

Agent Learnings is an internal tool run by one owner. A change that permanently deletes or archives the tool's own data (archiving entries, dropping a table, deleting state) is acceptable when the pull request description states it as a trade-off: what is lost, why that is acceptable, and how an operator stops or limits it. Do not raise an `irreversible` hold for such a change. When the description does not state the trade-off, raise it as a question to the author.
