# Go Beyond

**Build and manage personalized learning paths for unfamiliar stacks, roles, skills, or projects.**

Go Beyond analyzes your current skill profile against an upskilling goal using a structured skill taxonomy (`skills.json`), identifies missing and level-up capability gaps, and generates modular, step-by-step learning paths tracked asynchronously in the background.

---

## Tech Stack

- **Runtime / Language:** TypeScript (Node.js)
- **Framework:** Next.js 16.5 (App Router, Cache Components, Turbopack) + React 19
- **UI & Styling:** Tailwind CSS v4 + shadcn/ui (`base-nova` / `@base-ui/react`) + Lucide icons
- **Persistence:** Server-side atomic JSON store (`data/store.json`, gitignored)
- **Skill Taxonomy:** `skills.json` (100-skill graph with parent-child relationships)

---



## Running Locally

### Prerequisites

- **Node.js** 20+ and **npm**

### 1. Install Dependencies

```bash
npm install
```

### 2. Start the Development Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

> **Sample Data:** If `data/store.json` is present, the app loads with pre-seeded skills and learning paths so you can test all views immediately. Delete `data/store.json` (or remove skills from the UI) at any time to start from an empty state.

### 3. Build & Production Run

```bash
npm run build
npm run start
```

### 4. Typecheck & Lint

```bash
npx tsc --noEmit
npm run lint
```