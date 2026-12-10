# Agreed requirements

Patterna is a private, single-user algorithm problem library and practice tracker.

## Main page

- Home-linked Patterna brand, header and footer.
- The Patterna logo is the library/home link. Omit the redundant Problems link in the main header, the Problem library back link and previous/next problem arrows in the task header.
- Task badges show difficulty, category and study-list memberships together beneath the title (e.g. Easy · Arrays & Hashing · NeetCode 250). Do not repeat Topics & patterns or Study lists as lower sections.
- Header light/dark theme button; no header Needs review button.
- Footer Support this project button uses `https://buymeacoffee.com/lucky_1uck`.
- Reuse the site footer on task pages below the full-height workspace. Back to top scrolls without discarding an unsaved solution. Do not show the “Patterna demonstration description and examples.” caption in the question pane.
- No Sample data label or sample-progress explanatory footer text in the product interface.
- Study-list dropdown and star selecting the list to open by default.
- Compact solved/total, difficulty and Needs review summary for the selected collection. Filtering does not alter collection progress.
- Search, combined filters, sorting, active filter chips and reset.
- OR within a selected field; AND across fields. Multiple labels support match-any or match-all.
- Topic groups can expand/collapse. Phone task rows remain usable without page-wide horizontal scrolling; desktop uses a table.

## Practice and status

- Manually selected task statuses: Not started, In progress, Unsolved, Solved.
- Needs review is independent of task status and stays set until manually changed.
- Manual practice logging increments a counter and creates a dated "practised" entry. Entries can be backdated or deleted.
- Changing a status, marking review or saving a solution never logs practice automatically.
- Progress is shared across platform versions and overlapping lists of the same canonical task.
- Apple Notes were used to understand the workflow only; do not import that historical progress.

## Task-detail scope

- Multiple saved solutions per task. Each solution pairs code with its own formatted thoughts.
- Code only, thoughts only, or both are allowed. An empty code-and-thoughts pair is not a solution.
- Title, language, approach labels and manually entered time/space complexity are optional.
- Editing a solution replaces its code/thoughts. No edit history for this release.
- No general task notes, category notes or separate reference notebook.
- Platform descriptions, requirements, examples, hints and other source metadata are read-only in the UI. The task page will switch between platform versions.
- No execution, judge, tests of the user's algorithm code, or submission integration.

## Current milestone

The library and task-detail frontend use an authenticated FastAPI workspace backed by PostgreSQL. Task titles open `/problems/<leetcode-slug>`. The split workspace has read-only question information on the left, solution tabs and a code editor on the right, and per-solution thoughts below. Desktop panes resize with pointer or keyboard. Mobile switches between Problem and Solutions. Both themes retain the blue palette.

Solutions accept code, Markdown thoughts or both. Optional title, language, approach and complexity fields are available under Details. Saving is explicit, and navigation warns about unsaved edits. Editing replaces the selected solution while retaining its creation date. Deleting a solution requires confirmation. Failed requests keep the current draft. Version checks reject stale edits and deletes.

The NeetCode 250 Google Docs catalogue supplies original Patterna restatements, examples, constraints, follow-ups and selected hints. Store each platform version separately with its source URL and verification status. Show NeetCode by default and use LeetCode as a fallback when verified details are available. A blocked platform record carries its verification note without invented details. The Concatenation of Array demonstration remains a fallback for an unseeded local question table.

The question pane follows the NeetCode-style reading layout: title and badges, description, examples, requirements and constraints. The later user instruction supersedes the earlier Platforms-row design: remove the entire Source details table, including platform controls, source slug, duplicate difficulty and unavailable-content rows. Do not show separate platform tabs or a large “Read the original problem” section. The editor save bar shows actions and save/error feedback, without static explanatory or keyboard-helper text.

The single owner signs in with a password. The API persists catalogue metadata, question details, statuses, review flags, practice history and saved solutions. Theme and default list stay browser-local. Previous browser saves can be explicitly imported, with illustrative practice excluded and existing server records taking precedence.


## Daily practice and data protection

- Recover code and thoughts drafts on the same device after reload or browser closure. Recovery is explicit and does not replace a saved solution. Preserve the original solution ID and saved version for retries and conflict checks. Report unavailable/full storage and protect another tab's draft.
- Practise next suggests Needs review or Unsolved problems from the selected list and current filters, with oldest practice first and unpractised entries clearly identified. Skipping and opening never change progress.
- Topic coverage shows classified and unclassified counts. Known source categories participate in topic filtering without assigning invented classifications. Unknown topics remain searchable as an explicit filter.
- Record future manual status transitions and the first known solved timestamp. Keep historical dates unknown. Status dates and practice dates remain separate.
- Export saved personal work as a versioned JSON backup, excluding credentials and device drafts. Preview restore additions, conflicts and unavailable source identities before applying. Restore adds missing records and keeps existing records; it never overwrites conflicts.
- Load solution contents per problem on demand. The lightweight library response excludes all solution bodies. Keep legacy API response support during rolling upgrades.
- Owner sessions default to 30 days; the duration is configurable from 1 to 90 days. Logout revokes the server session. Existing sessions retain their original expiry.
- The default development branch contains this application and runs frontend and PostgreSQL API checks on changes.

On phones, open the Solutions pane when a device draft needs recovery so its
recovery dialog is visible. Unavailable device storage must warn without
blocking editing or explicit account saves. Desktop and phone browser checks
exercise these behaviours in CI against disposable test data.
## Concurrent progress updates

Status and review updates are independent. A delayed review response must
preserve the newer status-change and first-solved dates already shown on the
page. Only a status response updates those dates.

Formatting code must preserve thoughts and optional details edited while the
formatter is running. Changing code or language cancels an outstanding format.
After importing or restoring data, ignore older pending solution-list responses
and fetch the current saved solutions when reopening a task.

Device draft recovery uses the same 200,000 Unicode character limit per code or
thoughts field as account saves. Discarding a damaged draft must preserve a valid
replacement written by another tab before the discard action.

Backup solution versions must be positive 32-bit integers. Reject invalid
versions before preview or restore writes. At the maximum version, an unchanged
save remains safe to retry; a changed save reports a conflict and keeps the draft
available to copy into a new solution.
