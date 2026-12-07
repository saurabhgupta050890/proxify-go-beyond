# Work log

## About your build

| | |
|---|---|
| Stack you built in | TypeScript (Node.js) — Next.js 16 (App Router), React 19, Tailwind CSS v4, shadcn/ui (Base UI) |
| Interface (API, CLI, UI, other) | Web UI + Next.js Route Handlers (API) |
| Coding agent(s) and model(s) | Google Antigravity (Gemini) |
| LLM used in the agent feature | Google Gemini (`gemini-flash-latest` via Vercel AI SDK + `@ai-sdk/google`, with Google Search grounding) |
| Extensions built, if any | Local resume-to-Markdown conversion (`@firecrawl/anydoc`), live Google Search resource grounding, manual path refresh preserving completed modules, in-path manual skill rubric sync |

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

### D6. Use Vercel AI SDK + Gemini (`gemini-flash-latest`) and `@firecrawl/anydoc` for additive skill extraction

- **When:** day 2
- **Area:** architecture, agent, data
- **Context:** Needed to replace placeholder extractors with a real LLM pipeline supporting pasted text and `.pdf`/`.doc`/`.docx` resumes, alias normalization, contextual scoring, and strictly additive merges.
- **Options considered:** Direct REST fetch vs `@google/genai` vs Vercel AI SDK (`ai` + `@ai-sdk/google` + `zod`); `mammoth`/`word-extractor` vs `@firecrawl/anydoc`.
- **Choice:** Vercel AI SDK (`generateText` + `Output.object`), `gemini-flash-latest` default (configurable via `GEMINI_MODEL`, no mock fallback), `@firecrawl/anydoc` (`serverExternalPackages`) for local doc-to-Markdown, alias normalization, upgrade-only merges, and typed error formatting.
- **Why:** Native TypeScript Zod validation, single-library local document conversion, and clean retry/error boundaries without extra sidecars; steered away from `mammoth`/binary uploads toward `@firecrawl/anydoc` and upgrade-only levels (manual-only lowering/removal).
- **Agent's role:** Proposed Vercel AI SDK + Gemini, implemented `@firecrawl/anydoc` parser, taxonomy aliases, upgrade-only store merge, typed error classifier, and unit tests.
- **Commits:** `76413f0`
- **Looking back:** `@firecrawl/anydoc` eliminated temp file storage and made retries stateless.

### D7. Three-stage learning path agent with live Google Search grounding

- **When:** day 2
- **Area:** architecture, agent
- **Context:** Learning paths needed profile-aligned skill gaps (e.g. JavaScript base -> Node.js for Full Stack), granular modules for existing-skill gaps, and real verified docs/tutorials/video/course links without Gemini tool + JSON-schema conflicts.
- **Options considered:** Single-shot structured generation; 2-stage JSON-only pipeline; 3-stage pipeline separating Stage 2 live `google_search` from Stage 3 `Output.object`.
- **Choice:** Stage 1 gap analysis (`focusAreas` + deterministic `reconcileGaps`), Stage 2 live `google_search` grounding (`GEMINI_ENABLE_WEB_SEARCH`, graceful degradation on unsupported/timeouts while rethrowing auth/quota errors), Stage 3 structured curriculum with `doc`/`tutorial`/`video`/`course` resources.
- **Why:** Separating web search from `Output.object` avoids Gemini's tool + `response_schema` 400 error across Flash models while grounding resources in real search results and stripping temporary redirect URLs.
- **Agent's role:** Designed and implemented the 3-stage pipeline, prompt rules, URL sanitization, and unit tests.
- **Commits:** `76413f0`
- **Looking back:** Separating search from structured synthesis makes the pipeline resilient across Gemini models.

### D8. Manual path refresh (preserving completed modules) and in-path skill rubric updates

- **When:** day 2
- **Area:** interface, architecture, data
- **Context:** Users who update skills or re-upload resumes need to refresh active/paused paths without losing completed progress, and update their rubric as they complete modules—both explicitly manual.
- **Options considered:** Automatic background path/rubric rewrites vs explicit manual triggers with confirmation and progress preservation.
- **Choice:** `POST /api/paths/[id]/refresh` with `mergeRefreshedSteps` preserving completed modules, a rubric-changed banner + `"Refresh Path"` action on `PathDetail`, and `UpdateRubricSkillsDialog` wired to header, gap cards, and modules.
- **Why:** Prevents surprising silent overwrites of user progress or skill levels while keeping the rubric and active paths synchronized on user demand.
- **Agent's role:** Added refresh endpoint, async `refresh_path` job runner, `UpdateRubricSkillsDialog`, `PathDetail` banners, and unit tests.
- **Commits:** `76413f0`
- **Looking back:** Explicit manual sync keeps user agency intact alongside async background agents.

### D9. Minimal reasoning, global rate-limit pacing, stage checkpointing, 15-min hard timeout, and agent comm logging

- **When:** day 2
- **Area:** architecture, agent, tooling
- **Context:** Multi-page resumes and multi-stage learning path calls triggered Gemini 429 rate limits and premature SDK/transport timeouts, and retries re-ran already-succeeded stages while 900ms polling spammed `/api/jobs`.
- **Options considered:** Rely on Vercel AI SDK built-in fast retries and default thinking vs custom serialized rate-limit pacer with `Retry-After` backoff, minimal reasoning, intermediate checkpoints, and 15-min Undici + SDK timeout.
- **Choice:** Set `reasoning: "minimal"` across all stages, disabled SDK fast retries (`maxRetries: 0`) in favor of `lib/agents/rate-limit.ts` (4s inter-request pacing, `Retry-After` parsing, global 429 cooldowns), sequential resume chunking, `AgentJob.checkpoint` persistence so retries resume only failed chunks/stages, 15-min hard deadline (AI SDK + `undici` dispatcher + `maxDuration = 900`), secret-redacted server comm logging (`lib/agents/logger.ts`), and 3s visibility-aware job polling.
- **Why:** Eliminates RPM bursts, slashes thinking latency, prevents losing completed stage work on retry, and gives full server visibility into prompts/responses/errors without leaking keys. Trade-off: slower wall-clock pacing under concurrency in exchange for reliable completion under strict RPM limits.
- **Agent's role:** Diagnosed default thinking + Undici/SDK timeout and rate-limit causes, implemented pacer, checkpointing, logger, polling reduction, and expanded unit tests (17 passing).
- **Commits:** `4846d3f`
- **Looking back:** Checkpointing + serialized pacing makes multi-stage LLM workflows resilient even under strict RPM limits.

### D10. Simplify Gemini structured-output schemas and enforce array/numeric bounds in post-processing

- **When:** day 3
- **Area:** agent, data, testing
- **Context:** Gemini's constrained-decoding compiler rejected `learningPathPlanSchema` with HTTP 400 (`too many states for serving`), especially on `gemini-flash-lite-latest`, because nested `minItems`/`maxItems` arrays and Zod v4 numeric bounds (including `.int()`'s implicit safe-integer `minimum`/`maximum`) exploded the grammar FSM state count.
- **Options considered:** Disable Gemini `structuredOutputs` and parse raw JSON manually; restrict usage to heavier models only; keep `structuredOutputs: true` with FSM-light schemas and enforce bounds deterministically in post-processing.
- **Choice:** Stripped array `.min()`/`.max()` and numeric `.int()`/`.min()`/`.max()` constraints from `extractionResultSchema`, `gapAnalysisSchema`, and `learningPathPlanSchema`, enforced clamping/caps/empty-output guards in `postProcessExtractedSkills`, `reconcileGaps`, and `assembleLearningPath`, documented `GEMINI_ENABLE_WEB_SEARCH=false` in `README.md`, and added JSON Schema regression + bounds unit tests (19 passing).
- **Why:** Preserves strict JSON structure guarantees across lighter/faster Gemini models (including when web search is disabled) without losing domain invariants. Trade-off: array lengths and numeric ranges are enforced after generation rather than during token decoding.
- **Agent's role:** Diagnosed Zod v4 `.int()` implicit bounds and nested array unrolling via `Output.object().responseFormat`, updated schemas and post-processing, and added regression tests.
- **Commits:** `057c60b`
- **Looking back:** Separating wire-level structure from domain range clamping makes structured outputs portable across model tiers.
