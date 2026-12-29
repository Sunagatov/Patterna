# Current architecture

One Git repository, with `frontend/` and `backend/` boundaries.

## Frontend

React, strict TypeScript and Vite. The OpenAPI-derived types and `openapi-fetch` client live in `src/api/`.

- `src/app/` owns sign-in, the workspace load, layout, theme and guarded History API navigation. The library stays mounted while a task is open so filters survive returning to it.
- `src/features/library/` owns ordering, filtering, progress and practice controls.
- `src/features/problem/` owns the split task workspace, solution editor and safe Markdown renderer.
- `src/shared/ui/` owns icons and accessible native-dialog components.

The frontend derives filtered results and summary counts from the server workspace. Theme and default-list preferences stay in browser storage. The explicit import reads legacy library and solution keys, compares progress to the original fixture and excludes seeded practice history.

Grouped topics preview six rows. Each expansion adds up to 250 more,
using the list view batch size. Search, counts and practice selection
still use the full matching set. Unclassified filtering clears incompatible
topic labels and retains difficulty, status, platform and review filters.
Only platforms with catalogue identity fields appear in the filter.
First-solved sorting compares instants and keeps unknown dates last.

Task routes use `/problems/<leetcode-slug>` and must receive the SPA entry point on direct requests. Vite supplies that fallback and proxies `/api` to the local API. Hosting must preserve the fallback and serve `/api` on the same origin.

The editor reports a save after the database commits. Request failures retain the draft. Thoughts render as React text and elements with support for headings, paragraphs, lists, emphasis and code.

## Backend

FastAPI defines request and response schemas. Commit the exported OpenAPI contract and regenerate TypeScript types using the commands in `backend/README.md`.

The authenticated question endpoint loads one task at a time so the library response stays small. The question import matches the catalogue by LeetCode slug and stores NeetCode and LeetCode variants independently, along with the source URL, document revision and verification notes.

PostgreSQL stores canonical problems, status and review flags, individual practice entries and versioned solutions. Practice and solution writes use stable IDs. Solution updates and deletions require the version last read by the client. Browser imports commit atomically, use a receipt for idempotency and preserve existing server records. Alembic manages schema changes.

The owner password is verified with Argon2. An HttpOnly, SameSite=Strict cookie carries a random session token, and PostgreSQL stores only its digest and expiry. Sign-out revokes the session. Browser writes also require an application request header.

## Personal data and recovery

`/api/workspace?include_solutions=false` returns the problem library without
solution bodies. Task pages fetch `/api/problems/{id}/solutions` on demand;
the legacy full workspace remains available for older clients.

Manual status transitions are serialized per problem and recorded separately
from practice. The new nullable dates do not backfill historical claims.

`/api/data/export` reads a consistent snapshot of saved personal records.
Restore matches source slugs to the destination catalogue, previews additions
and conflicts, then inserts missing records transactionally. It never restores
authentication data or overwrites current records. Requests are limited to
32 MiB, including streamed bodies.

Browser imports and backup restores insert at most 100 records per SQL
statement within a single transaction. Browser imports group records by
supplied fields so an omitted status or review flag keeps its database
default. JSON problem IDs and solution versions must be integers. Practice
dates use `YYYY-MM-DD`. New practice entries reject future dates in London.
Restore can preserve an already recorded date after a clock correction.
Review flags must be JSON booleans. Timestamps must remain within years
1 through 9999 after conversion to UTC. This prevents an import or restore
from creating PostgreSQL records that the API cannot read back.

Device drafts retain code, thoughts, stable save IDs and the saved version.
They use same-origin browser storage, contain no authentication credentials,
and are separate from the explicitly saved account data. Recovery checks the
old version so a restored draft cannot silently replace a newer server save.

## Catalogue provenance

The bundled seed contains 250 canonical tasks and overlapping study lists.
Operators can import additional permitted catalogue snapshots. Imported
question text and source provenance remain separate from personal records;
new imports must preserve existing identities and progress.

## Editing and recovery safeguards

The library query aggregates practice entries by problem, ordered by date and
ID. Joining that history to the catalogue keeps unpractised problems visible.
PostgreSQL sends one ordered JSON array of compact rows to the API. The
query and decoder derive column order from the same projection. Each row
is validated as a named problem before the API returns the usual JSON
objects. The library read uses one catalogue statement after the session
check, without caching personal state.

The editor checks the device draft size before replacing the last readable
copy. A recovered draft based on an older solution version cannot delete the
current server record. Reopen the current solution before deleting.

Practice retries keep the same ID for the same problem and date while the
workspace stays open. Restore previews belong to the open data dialog. Closing
it releases the selected backup and requires another preview before applying.

The typed client combines cancellation with a 30-second request timeout.
Browser import and portable backup operations get two minutes for larger
payloads. The client rejects redirects and checks the expected HTTP status
before using a response. Session changes and deletes require 204. JSON
operations require 200. A partial response cannot confirm deletion.

A restore preview must report that it has not been applied. A completed
restore must confirm application. Both must include counts for each record
type. After confirmation the client invalidates cached solutions before
refreshing progress, so a failed refresh cannot hide restored solutions.

A pending or unconfirmed save keeps device draft protection active even
when the owner types the previous saved text again. Once the save succeeds,
the editor compares the latest text against the acknowledged content.

After a transport failure, server error or invalid success response, the
client makes one uncached read of that problem's solutions. It accepts a
save only for the requested ID, problem, content and expected version
(unchanged or incremented once). It accepts a lost delete response only
when the ID is absent. A failed read leaves the editor intact. Explicit
validation and version conflicts stay visible. The client never resends a
write automatically or allocates a new ID to resolve an uncertain result.

A question response with JSON `null` allows the catalogue fallback. A missing
response body offers retry, as does a missing status history. An empty history
array represents a successful read with no entries.

In the code editor, Tab indents the selection. Press Escape followed by Tab
to move focus forward without editing. Shift+Tab moves focus backward.
