<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Decision worklog on commit

Whenever asked to commit code, automatically update `.worklog/README.md` (following `docs/WORKLOG.md`) in the same commit:

1. **Backfill commit hashes:** Check `git log` for any earlier decision in `.worklog/README.md` whose `**Commits:**` field is `TBD` (or missing subsequent commits that carried it out) and record the short commit hash(es).
2. **Log meaningful decisions:** If the commit introduces a real architectural, data, interface, tooling, testing, or agent choice (skip trivial edits), add the next sequential `D<n>` entry using the template in `docs/WORKLOG.md` (`When`, `Area`, `Context`, `Options considered`, `Choice`, `Why`, `Agent's role`, `Commits: TBD`, `Looking back`) and update the `## About your build` table if the stack, LLM, or extensions changed.
3. **Keep it concise and private:** Keep `.worklog/README.md` under 200 lines total and never include personal details, names, emails, local paths, or secrets.
4. **Tag the commit message:** Stage `.worklog/README.md` with the commit and append one `Decision: D<n>` trailer line per relevant decision at the end of the commit message (after a blank line).
5. **Preserve history:** Do not squash, rebase, or force-push commits after pushing so `git log --grep="Decision: D<n>"` stays traceable.
