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
- **Commits:** `e622d85`
- **Looking back:** Day 1 baseline; keeping UI and API routes together fits the five-day scope well.

### D2. Use shadcn/ui (`base-nova`) on Base UI instead of Radix UI or a monolithic UI kit

- **When:** day 1
- **Area:** interface, tooling
- **Context:** Needed accessible, composable UI primitives (dialogs, tabs, selects, sheets, progress indicators) compatible with React 19 and Tailwind CSS v4 without fighting opaque library styling.
- **Options considered:** Hand-rolled Tailwind components; a monolithic kit (e.g. MUI/Chakra); shadcn/ui with Radix primitives; shadcn/ui (`base-nova`) built on `@base-ui/react`.
- **Choice:** shadcn/ui (`base-nova` preset in `components.json`) backed by `@base-ui/react`, Tailwind CSS v4 CSS variables, `lucide-react`, `class-variance-authority`, and `cn`.
- **Why:** Locally owned components in `components/ui/` give full styling and composition control, while `@base-ui/react` provides modern accessible primitives with clean React 19 support. Trade-off: Base UI uses `render` props instead of Radix's `asChild`, so agents need explicit Base UI guidance to avoid mixing APIs.
- **Agent's role:** Initialized shadcn/ui (`components.json`, `app/globals.css`, `lib/utils.ts`, `components/ui/button.tsx`) via CLI and verified theme tokens and aliases.
- **Commits:** `e622d85`
- **Looking back:** Day 1 baseline; owning primitives locally keeps UI iteration predictable.

### D3. Commit curated Vercel and shadcn agent skills and trim `AGENTS.md`

- **When:** day 1
- **Area:** agent setup
- **Context:** Building on Next.js 16.5, React 19.3, Tailwind v4, and shadcn Base UI risks coding agents generating outdated Radix or legacy Next.js patterns; `create-next-app` also added an `agentFeedback` block to `AGENTS.md`.
- **Options considered:** Rely on default model knowledge with ad-hoc prompts; author custom instructions from scratch; install version-pinned public skill packs and trim `AGENTS.md` to actionable rules.
- **Choice:** Installed curated `vercel-labs/agent-skills` and `shadcn-ui/ui` packs under `.agents/skills/` (symlinked in `.claude/skills/`, pinned via `skills-lock.json`), copied challenge docs (`docs/`, `skills.json`), and removed the `nextjs-agent-feedback` block from `AGENTS.md`.
- **Why:** Gives coding agents reproducible, up-to-date guidance for React 19, Base UI, shadcn composition, and web guidelines directly in the repo, and keeps agent configuration auditable for submission. Trade-off: larger initial repo footprint from vendored skill docs.
- **Agent's role:** Installed and locked the public skill packs via CLI, then manually trimmed `AGENTS.md` to retain only the Next.js docs and upgrade rules.
- **Commits:** `e622d85`
- **Looking back:** Day 1 baseline; pinning skills upfront reduces drift before feature work starts.

### D4. Server-side atomic JSON store, 5-level skill rubric, and depth-1 module/sub-step schema

- **When:** day 1
- **Area:** data, architecture
- **Context:** Needed persistent storage for the skill rubric, concurrent learning paths, and background jobs, plus a clear proficiency scale and modular step structure.
- **Options considered:** Browser `localStorage`; SQLite with ORM; server-side JSON store via Route Handlers. 4-level vs 5-level scale; flat steps vs arbitrary nesting vs depth-1 modules with sub-steps.
- **Choice:** Atomic JSON store (`data/store.json`, gitignored) with a serialized write mutex; 5-level rubric (`1 · Novice` to `5 · Expert`, default `3 · Intermediate`); depth-1 modules with sub-steps and clickable `LearningResource` links.
- **Why:** Zero DB setup while supporting async server-side updates across reloads; depth-1 sub-steps keep progress granular without complex recursive UI. Trade-off: single-process file store is for solo/local use.
- **Agent's role:** Proposed persistence and scale options, implemented types, taxonomy loader, store, and upgraded sub-steps/resources.
- **Commits:** `cfe0e7b`
- **Looking back:** Clean fit for rapid iteration; easy to swap `lib/store.ts` for a database later.

### D5. Non-blocking async placeholder agent pipeline and UI activity tracker

- **When:** day 1
- **Area:** architecture, interface, agent
- **Context:** Skill extraction and learning path generation will run via LLM agents that take several seconds or fail, so the UI must stay responsive and support retries.
- **Options considered:** Blocking synchronous POST requests; WebSockets/SSE; `202 Accepted` async job queue with conditional polling and a global activity drawer.
- **Choice:** Swappable placeholder agents (`lib/agents/placeholders.ts`) behind an async job runner (`lib/agents/runner.ts`) returning `202 Accepted`, tracked by `AgentJobsProvider`, a header Agent Activity sheet with retry/dismiss, and Base UI toasts.
- **Why:** Users can launch parallel goals or extractions without blocking navigation, and swapping in real LLM calls is isolated to one module. Trade-off: short polling (~900ms) instead of streaming.
- **Agent's role:** Built job runner, API routes, global tracker, and fixed a Next.js 16 `cacheComponents` hydration mismatch by isolating `usePathname()` inside a dedicated `<Suspense>` boundary.
- **Commits:** `cfe0e7b`
- **Looking back:** Non-blocking job tracking and retries set up the UX needed for LLM integration next.
