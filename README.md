<div align="center">
  <h1>Patterna</h1>
  <p><strong>🧩 Organise algorithm problems, compare saved solutions and plan your next practice session.</strong></p>
  <p>
    <a href="https://patterna.zuf.uk/">🌐 Open Patterna</a> ·
    <a href="#run">🚀 Local setup</a> ·
    <a href="#daily-practice-and-recovery">🗓️ Practice</a> ·
    <a href="#container-images">📦 Images</a> ·
    <a href="docs/architecture.md">📐 Architecture</a>
  </p>
  <p>
    <a href="backend/pyproject.toml"><img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-106C70?style=flat-square"></a>
    <a href="frontend/package.json"><img alt="React" src="https://img.shields.io/badge/React-245CA6?style=flat-square"></a>
  </p>
  <p>
    <a href="https://buymeacoffee.com/lucky_1uck">
      <img src="https://img.shields.io/badge/Support_the_project-FFDD00?style=for-the-badge&amp;logo=buymeacoffee&amp;logoColor=black" alt="Support the project" width="260" height="40">
    </a>
  </p>
</div>

## 🧠 Practise one problem

Patterna is self-hosted and designed for a single owner. The `development` branch contains the current application.

1. On a fresh local database, open **Concatenation of Array** to explore the problem workspace.
2. Save two approaches and attach Markdown notes to each solution. Compare their time and space costs side by side with the question.
3. Log the session. Mark the problem solved and flag it for review if you want to revisit it. The two controls are independent.

Use [Practise next](#daily-practice-and-recovery) to choose another problem from the filtered list. Patterna stores solutions for review. It does not execute submissions.

## Current implementation

Choose a list to see your progress, then narrow it by topic, status or review flag. Combine filters with search and sorting to plan a session. The browser remembers your theme and default list.

Task titles open a split workspace at `/problems/<leetcode-slug>`, with resizable desktop panes, a mobile Problem/Solutions switch, multiple saved code solutions and per-solution Markdown thoughts. The question pane loads descriptions, examples and constraints from the imported catalogue. A fresh local database has a Concatenation of Array demonstration until question details are imported.

A single owner password protects the catalogue and workspace. FastAPI stores statuses, review flags, dated practice and solutions in PostgreSQL. A new database starts with an empty practice history. In a browser that has previous Patterna saves, **Import previous browser data** imports saved solutions, manual practice entries and progress values that differ from the original demo. Existing server records take precedence.

## Layout

```text
frontend/  React + TypeScript + Vite
backend/   FastAPI + SQLAlchemy + PostgreSQL + Alembic
docs/      Requirements and implementation boundaries
```

<a name="container-images"></a>

## 📦 Linux AMD64 images

The [v2026.12.15 release](https://github.com/Sunagatov/Patterna/releases/tag/v2026.12.15) includes an `images.lock.json` file with the exact source revision and image digests.

```sh
docker pull ghcr.io/sunagatov/patterna-backend:2026.12.15
docker pull ghcr.io/sunagatov/patterna-frontend:2026.12.15
```

Run the migrations in the [backend guide](backend/README.md) and serve the API under `/api` on the same origin as the web client. The client listens on port `80` and the API on `8000` inside their containers.

**GitHub Packages** · [patterna-backend](https://github.com/users/Sunagatov/packages/container/package/patterna-backend) · [patterna-frontend](https://github.com/users/Sunagatov/packages/container/package/patterna-frontend)

## Run

Start the database and API using the [backend setup instructions](backend/README.md). In a separate terminal, use Node.js 22.12+ to start the frontend.

```sh
cd frontend
npm ci
npm run dev
```

Open `http://127.0.0.1:5173` and sign in with the owner password. For old browser saves, open the same address you used previously, such as `http://localhost:5173`. Both hosts resolve to the local app, but use separate browser storage.

```sh
npm run check
npm test
npm run build
```

Production frontend assets are written to `frontend/dist/`.

See the [requirements](docs/requirements.md) and [architecture](docs/architecture.md) for the current scope and API boundary.

For a new chat or contributor, start with [the handoff](docs/handoff.md).


## Daily practice and recovery

- **Practise next** suggests review or unsolved problems within your current list and filters.
- **Topic information** shows catalogue classification coverage, with an Unclassified filter.
- Task practice history includes future manual status changes and the first known solved date.
- Unfinished code and thoughts can be recovered from a device draft after reload. Explicit Save solution still controls saved work. Device storage can be unavailable or cleared by the browser; save important work to your account.
- **Your data** exports a personal JSON backup and previews restores. Restore adds missing records and preserves existing conflicts. Keep exports private; device drafts and credentials are excluded. A destination installation needs the corresponding problem identities in its catalogue.
- Solution contents load when you open a problem.
- New sign-ins last 30 days by default; `PATTERNA_SESSION_DAYS` accepts 1–90. Existing sessions keep their original expiry.

The automated checks test frontend behaviour/builds, PostgreSQL API behaviour,
migrations and the generated API contract. All CI credentials belong only to
its disposable local database. No production access is required.

Browser regression checks run with `cd frontend && npm run test:browser`.
They use an isolated local API/database and `PATTERNA_BROWSER_PASSWORD` for its
owner sign-in. CI prepares a disposable PostgreSQL database and browser fixture
automatically. Desktop and phone-sized Chromium checks cover closed-page draft
recovery, explicit saving with unavailable device storage, and backup preview/restore.
