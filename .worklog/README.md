# Work log

## About your build

| | |
|---|---|
| Stack you built in | TypeScript (Node.js) — Next.js 16 (App Router), React 19, Tailwind CSS v4, shadcn/ui (Base UI) |
| Interface (API, CLI, UI, other) | Web UI + Next.js Route Handlers (API) |
| Coding agent(s) and model(s) | Google Antigravity (Gemini) |
| LLM used in the agent feature | TBD (not yet integrated in initial setup) |
| Extensions built, if any | None yet |

## Decisions

### D1. Build a full-stack web UI with Next.js 16 (App Router) and TypeScript

- **When:** day 1
- **Area:** architecture, interface
- **Context:** Needed to choose the application framework and interface (CLI, API, or UI) to deliver all five core capabilities — skill profile, gap analysis, learning path, progress tracking, and LLM agent features — within a five-day solo build.
- **Options considered:** Standalone REST API + CLI; separate backend API and frontend SPA; full-stack Next.js 16 (App Router) with React 19 and TypeScript.
- **Choice:** Full-stack Next.js 16 (App Router, React 19, TypeScript, Tailwind CSS v4 with Turbopack) serving both the interactive UI and API route handlers from one repo.
- **Why:** A visual UI makes skill rubrics, gap analysis, and learning path progression much easier to inspect and demo than a CLI, and a single TypeScript codebase avoids cross-service glue. Trade-off: Next.js 16 (`cacheComponents`, `partialPrefetching`, React 19) differs from older training data, requiring explicit local docs guidance.
- **Agent's role:** Bootstrapped with `create-next-app` and retained the generated Next.js `AGENTS.md` instructions directing the agent to read `node_modules/next/dist/docs/` before writing code.
- **Commits:** TBD
- **Looking back:** Day 1 baseline; keeping UI and API routes together fits the five-day scope well.

### D2. Use shadcn/ui (`base-nova`) on Base UI instead of Radix UI or a monolithic UI kit

- **When:** day 1
- **Area:** interface, tooling
- **Context:** Needed accessible, composable UI primitives (dialogs, tabs, selects, sheets, progress indicators) compatible with React 19 and Tailwind CSS v4 without fighting opaque library styling.
- **Options considered:** Hand-rolled Tailwind components; a monolithic kit (e.g. MUI/Chakra); shadcn/ui with Radix primitives; shadcn/ui (`base-nova`) built on `@base-ui/react`.
- **Choice:** shadcn/ui (`base-nova` preset in `components.json`) backed by `@base-ui/react`, Tailwind CSS v4 CSS variables, `lucide-react`, `class-variance-authority`, and `cn`.
- **Why:** Locally owned components in `components/ui/` give full styling and composition control, while `@base-ui/react` provides modern accessible primitives with clean React 19 support. Trade-off: Base UI uses `render` props instead of Radix's `asChild`, so agents need explicit Base UI guidance to avoid mixing APIs.
- **Agent's role:** Initialized shadcn/ui (`components.json`, `app/globals.css`, `lib/utils.ts`, `components/ui/button.tsx`) via CLI and verified theme tokens and aliases.
- **Commits:** TBD
- **Looking back:** Day 1 baseline; owning primitives locally keeps UI iteration predictable.

### D3. Commit curated Vercel and shadcn agent skills and trim `AGENTS.md`

- **When:** day 1
- **Area:** agent setup
- **Context:** Building on Next.js 16.5, React 19.3, Tailwind v4, and shadcn Base UI risks coding agents generating outdated Radix or legacy Next.js patterns; `create-next-app` also added an `agentFeedback` block to `AGENTS.md`.
- **Options considered:** Rely on default model knowledge with ad-hoc prompts; author custom instructions from scratch; install version-pinned public skill packs and trim `AGENTS.md` to actionable rules.
- **Choice:** Installed curated `vercel-labs/agent-skills` and `shadcn-ui/ui` packs under `.agents/skills/` (symlinked in `.claude/skills/`, pinned via `skills-lock.json`), copied challenge docs (`docs/`, `skills.json`), and removed the `nextjs-agent-feedback` block from `AGENTS.md`.
- **Why:** Gives coding agents reproducible, up-to-date guidance for React 19, Base UI, shadcn composition, and web guidelines directly in the repo, and keeps agent configuration auditable for submission. Trade-off: larger initial repo footprint from vendored skill docs.
- **Agent's role:** Installed and locked the public skill packs via CLI, then manually trimmed `AGENTS.md` to retain only the Next.js docs and upgrade rules.
- **Commits:** TBD
- **Looking back:** Day 1 baseline; pinning skills upfront reduces drift before feature work starts.
