# Go Beyond

**Build and manage personalized learning paths for unfamiliar stacks, roles, skills, or projects.**

Go Beyond analyzes your current skill profile against an upskilling goal using a structured skill taxonomy (`skills.json`), identifies missing and level-up capability gaps, and generates modular, step-by-step learning paths tracked asynchronously in the background.

---

## Tech Stack

- **Runtime / Language:** TypeScript (Node.js 20+)
- **Framework:** Next.js 16.5 (App Router, Cache Components, Turbopack) + React 19
- **UI & Styling:** Tailwind CSS v4 + shadcn/ui (`base-nova` / `@base-ui/react`) + Lucide icons
- **AI / Agent Engine:** Vercel AI SDK (`ai`, `@ai-sdk/google`) + Google Gemini (`gemini-flash-latest` default, configurable via `GEMINI_MODEL`) + Zod structured outputs
- **Document Conversion:** `@firecrawl/anydoc` (Rust-powered local `.pdf`, `.doc`, `.docx` to GitHub-Flavored Markdown conversion)
- **Persistence:** Server-side atomic JSON store (`data/store.json`, gitignored)
- **Skill Taxonomy:** `skills.json` (100-skill graph with parent-child relationships)

---

## Running Locally

### Prerequisites

- **Node.js** 20+ and **npm**
- **Google AI Studio (Gemini) API Key** — create a free API key at [https://aistudio.google.com/apikey](https://aistudio.google.com/apikey)

### 1. Install Dependencies

```bash
npm install
```

### 2. Enable the Gemini AI Agents

Copy the environment template to `.env.local` (already gitignored via `.env*`) and add your Gemini API key:

```bash
cp .env.example .env.local
```

Edit `.env.local`:

```env
GOOGLE_GENERATIVE_AI_API_KEY=your_gemini_api_key_here

# Optional: override the default model (gemini-flash-latest)
# Use gemini-flash-lite-latest for an even lower-cost model
# GEMINI_MODEL=gemini-flash-latest
```

> **Note**: Check the rate limits of your plan for tools usage (web search). It can be disabled by setting `GEMINI_ENABLE_WEB_SEARCH` environment variable to `false`.

> **Security Note:** `.env.local` is gitignored. Never commit API keys, tokens, or secrets into git or `data/store.json`.

### 3. Start the Development Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

> **Sample Data:** If `data/store.json` is present, the app loads with pre-seeded skills and learning paths so you can test all views immediately. Delete `data/store.json` (or remove skills from the UI) at any time to start from an empty state.

### 4. Build & Production Run

```bash
npm run build
npm run start
```

### 5. Test, Typecheck & Lint

```bash
npm test
npx tsc --noEmit
npm run lint
```

---

## How the Agentic Backend Works

- **Additive Skill Extraction (`POST /api/skills/extract`):**
  - **Text & Resume Uploads:** Uploaded `.pdf`, `.doc`, and `.docx` resumes are converted locally to clean Markdown using `@firecrawl/anydoc` before being sent to Gemini (`@ai-sdk/google` + `generateText` with `Output.object`).
  - **Strictly Additive (Upgrade-Only Levels):** Multiple uploads or text pastes only add newly discovered skills or upgrade an existing skill's level when confident higher-level evidence is found. Existing skills are never removed or downgraded by extractions; lowering a level or removing a skill is always manual.
  - **Normalization & Taxonomy Enrichment:** Skills matching `skills.json` aliases (e.g., `React` / `ReactJS` -> `React.js`, `Postgres` -> `PostgreSQL`) normalize to the canonical taxonomy name. Relevant technical and non-technical skills outside `skills.json` are still extracted and optionally enriched with a related taxonomy parent.
  - **Contextual Proficiency & Grounding:** Only real-world skills explicitly evidenced in the source are extracted, with proficiency (`1`–`5`) inferred from years/project context and falling back to `3 · Intermediate` when ambiguous.
- **3-Stage Learning Path Builder (`POST /api/paths`, `POST /api/paths/[id]/refresh`):**
  - **Stage 1 (Profile-Aware Gap Analysis):** Evaluates your current rubric and `skills.json` against your goal (anchoring roles/projects to your existing base stack, e.g., JavaScript -> Node.js for Full Stack), identifies specific `focusAreas` for leveling up existing skills alongside missing skills, and deterministically computes exact `currentLevel`, `gapDelta`, and `missing` / `needs_level_up` / `met` statuses.
  - **Stage 2 (Live Web Search Resource Research):** Uses `@ai-sdk/google` Google Search grounding (`google_search`, enabled by default and toggleable via `GEMINI_ENABLE_WEB_SEARCH`) with your Gemini API key to discover current official docs, tutorials, structured courses (MIT OCW, Coursera), and educational YouTube channels; degrades gracefully if unsupported by a custom model.
  - **Stage 3 (Curriculum Architect):** Generates ordered modules with granular sub-steps (especially deep, targeted modules for filling gaps in existing skills), time estimates, and curated external resources (`doc`, `tutorial`, `video`, `course`, `article`, `repo`, `exercise`).
  - **Manual Path Refresh & In-Path Rubric Updates:** When skills change or a resume is re-uploaded, users can manually **Refresh Path** on active or paused paths (preserving already-completed modules while re-evaluating remaining gaps) and manually **Update Skills** directly from the path view as they progress.
- **Resilient Failure Handling:** If `GOOGLE_GENERATIVE_AI_API_KEY` is missing, rate-limited, or an LLM call fails, background jobs fail cleanly with an actionable message in the **Agent Activity** drawer and support 1-click **Retry** without altering your existing rubric.
