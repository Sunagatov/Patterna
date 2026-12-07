# Contributing to Patterna

Start with `AGENTS.md`, `docs/requirements.md` and `docs/architecture.md`.
The `development` branch is the current application. This is open-source,
single-owner software; each installation supplies its own credentials, database
and permitted catalogue inputs. Keep personal data, provider accounts and
installation-specific operations outside the repository.

## Working boundaries

The React frontend owns the library, practice selection, device drafts and
solution workspace. The Python API owns authentication, persistent progress,
manual status history and portable backups. Saved solutions, practice records,
manual statuses and review flags are independent.

Run the frontend checks/build and PostgreSQL API tests before pushing. CI also
checks migrations and generated API types. See the root and backend READMEs for
commands. Exercise changed flows on desktop and mobile in both themes.

## Private inputs

Catalogue import tools accept local snapshots with source identities and
provenance. Those files are supplied by the operator and stay outside Git.
Never assume that external accounts, restricted statements or personal practice
history are part of a new installation.
