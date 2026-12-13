# Patterna

A personal algorithm problem library and practice tracker for LeetCode, NeetCode and AlgoExpert.

Patterna is self-hosted and designed for a single owner. Use `development` for the current application.

## Current implementation

The library has list selection, collection progress, search, combined filters, sorting, topic accordions, manual practice history, independent task statuses and review flags. Light/dark theme and default-list preferences stay in the browser.

Task titles open a split workspace at `/problems/<leetcode-slug>`, with resizable desktop panes, a mobile Problem/Solutions switch, multiple saved code solutions and per-solution Markdown thoughts. The question pane loads descriptions, examples and constraints from the imported catalogue. A fresh local database has a Concatenation of Array demonstration until question details are imported.

A single owner password protects the catalogue and workspace. FastAPI stores statuses, review flags, dated practice and solutions in PostgreSQL. A new database starts with an empty practice history. In a browser that has previous Patterna saves, **Import previous browser data** imports saved solutions, manual practice entries and progress values that differ from the original demo. Existing server records take precedence.

## Layout

```text
frontend/  React + TypeScript + Vite
backend/   FastAPI + SQLAlchemy + PostgreSQL + Alembic
docs/      Requirements and implementation boundaries
```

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

See `docs/requirements.md` and `docs/architecture.md` for the current scope and API boundary.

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
