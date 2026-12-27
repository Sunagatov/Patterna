# Patterna

Private, single-user algorithm practice tracker. Read `docs/requirements.md` for agreed product behaviour.

## Repository boundaries

- `frontend/`: React, TypeScript and Vite application, with a typed same-origin API client.
- `backend/`: Python/FastAPI, SQLAlchemy, PostgreSQL and Alembic.
- `docs/`: current project requirements and architecture.

## Working rules

- Keep code simple and feature-oriented. Prefer small components and explicit functions.
- Apply SOLID where it improves responsibilities; do not add interfaces, factories, services, stores or dependencies for hypothetical needs.
- Preserve manual status changes, manual practice logging, and independent review flags.
- No code execution, compiler, judge or submission feature.
- Task detail supports multiple saved code solutions with attached Markdown thoughts. Do not introduce general task or category notes.
- Imported source content is read-only in the UI.
- Never store credentials or authentication tokens in browser storage.
- Generate frontend API types from the FastAPI OpenAPI schema and use the typed client. Keep the historical frontend fixtures available for browser-data import.
- Mobile-first layouts must also work on desktop. Verify both themes, touch controls, keyboard use and overflow.
- All database schema changes need reviewed Alembic migrations. Run the PostgreSQL API tests for backend changes.
- Run `cd frontend && npm run check && npm test && npm run build` for application changes, and browser-check changed user flows.

## AI coding principles

Before implementing, refactoring or reviewing code, read and apply the
[AI coding principles](docs/coding-principles.md).
Keep changes focused, preserve concurrent edits and verify the result with
the relevant project checks.

## Public repository safety

- Never write secrets or real users' private data to this repository, even
  temporarily. This includes passwords, tokens, private keys, connection
  strings with credentials, chat IDs, messages, contact details and dumps.
  Keep them out of logs, screenshots, build artifacts and GitHub discussions.
- Use secret references and inject credentials at runtime. Keep server secrets
  out of client bundles. Use clearly fake placeholders and synthetic data in
  examples, tests, fixtures and migrations.
- Before committing, check staged changes and new files. Before pushing, check
  every outgoing commit. Run the project's secret scanner if available. If in
  doubt, stop the commit or push and report privately without quoting values.
  Flag exposed credentials for immediate revocation and rotation.
