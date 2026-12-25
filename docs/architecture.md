# Architecture

## Monorepo layout

- `apps/node`: Express + TypeScript backend that renders Markdown to HTML, maintains `_manifest.json`, and serves API + static assets.
- `apps/site`: Angular SPA that consumes the manifest to render the published site.
- `apps/obsidian-vps-publish`: Obsidian plugin bundled with esbuild.
- Shared libs: `libs/core-domain`, `libs/core-application`.

## Publication preview and report

`POST /api/session/:sessionId/preview` takes the vault paths of every publishable note and answers
what the finish would change: pages added, modified and removed, and the properties of the sent notes
that the site shows. It reads the raw notes of the session and the production manifest; nothing is
rendered or promoted. A renamed note counts as one page removed and one added. The plugin calls it
only when "Preview before publishing" is on (off by default); refusing aborts the session.

A completed finalization result carries `brokenLinks` (links without a target on the rendered pages,
200 named at most), next to `warnings` and `finalizationTimings`. When a report folder is set in the
plugin (none by default), a Markdown note is written there after each publication, successful or
failed. Such a note names private notes, so the plugin never publishes it: it is recognised by its
folder or by its `obsidianVpsPublishReport` property.

## Backend API (`apps/node`)

- Stack: Express, TypeScript; CI builds on Node.js 22 and the container runtime is Node 20-alpine.
- Authentication: all `/api/**` routes require the `x-api-key` header.
- Session workflow:
  - `POST /api/session/start` creates a publish session with planned counts, ignore rules, folder display names, and the current pipeline signature. Plugin and server also exchange `protocolVersion` (absent = 1); the server answers `426` to a plugin older than the oldest version it accepts.
  - `POST /api/session/:sessionId/notes/upload` uploads note source packages: raw Markdown, normalized frontmatter, and Obsidian-only enrichments.
  - `POST /api/session/:sessionId/assets/upload` uploads binary assets.
  - `POST /api/session/:sessionId/finish` marks the session complete and enqueues finalization.
  - `POST /api/session/:sessionId/finalization/ticket` (API key) gives a single-use ticket, valid 30 s, that opens the finalization stream; the plugin asks again when the server sheds the request.
  - `POST /api/session/:sessionId/abort` cancels the session and drops staged content.
  - Calls of one session (notes upload, assets upload, finish, abort) run one at a time under a per-session lock; other sessions run in parallel. Assets batches of one session, image optimisation included, are therefore processed one after the other.
  - The lock is in-process: run the API as a single instance, because a second instance would bypass it.
- Publication ownership:
  - Plugin: vault reads, metadata cache extraction, Dataview block / DataviewJS execution, attachment discovery, and local settings collection.
  - API: authoritative deterministic transforms, HTML rendering, routing, slug deduplication, wikilink resolution, manifest/index rebuilds, and link validation.
- Finalization progress:
  - Backend finalization exposes stable phases over SSE and polling: `queued`, `rebuilding_notes`, `rendering_html`, `promoting_content`, `rebuilding_indexes`, `validating_links`, `completing_publication`, `completed`, `failed`.
  - Plugin UI uses those backend phases as the authoritative publish-progress label.
- Routing invariant: every published route must remain absolute (`/path/to/page`) from parsing to final promotion, otherwise internal HTML links can silently degrade into browser-relative paths.
- Public endpoints:
  - `GET /health` healthcheck.
  - `GET /public-config` exposes `siteName`, `author`, `repoUrl`, `reportIssuesUrl`.
- Static content:
  - `/content/**` and `/assets/**` are served from mounted volumes.
  - The SPA is served at `/` from the built Angular files copied into `UI_ROOT`.
- `_manifest.json` is the canonical source for internal routing and staged-to-production promotion.
- Key environment variables:
  - `API_KEY`, `ALLOWED_ORIGINS`, `LOGGER_LEVEL`, `PORT`, `NODE_ENV`
  - `API_KEYS` (optional): per-client publication keys, see below
  - `CONTENT_ROOT`, `ASSETS_ROOT`, `SESSIONS_ROOT` (outside `CONTENT_ROOT`, never served), `UI_ROOT`
  - `REVISIONS_ENABLED`, `REVISIONS_KEEP`: immutable revisions and rollback, off by default ([revisions](revisions.md))
  - `SSR_ENABLED`, `UI_SERVER_ROOT`
  - `SITE_NAME`, `AUTHOR`, `REPO_URL`, `REPORT_ISSUES_URL`
  - `MAX_ASSET_SIZE_BYTES`, `VIRUS_SCANNER_ENABLED`, `CLAMAV_HOST`, `CLAMAV_PORT`, `CLAMAV_TIMEOUT`
  - `SESSION_LOCK_WAIT_WARN_SECONDS` (default `30`): wait for the per-session lock after which a warning is logged; the operation is never cancelled
  - `SESSION_ABANDON_AFTER_HOURS` (default `48`, `0` disables) and `SESSION_PURGE_INTERVAL_MINUTES` (default `60`, at most `35791`, a larger value falls back to `60`): purge of abandoned sessions, see below
  - `SESSION_RETENTION_DAYS` (default `30`, `0` disables): deletion of closed sessions, see below
  - `FINALIZATION_HISTORY_MAX_BYTES` (default `5242880`, `0` disables): bound of the finalization history, see below
  - `UPLOAD_MAX_CHUNKS_PER_UPLOAD` (default `200`), `UPLOAD_MAX_BYTES_PER_UPLOAD` (default `536870912`), `UPLOAD_MAX_INFLIGHT_BYTES_PER_SESSION` and `UPLOAD_MAX_INFLIGHT_BYTES_TOTAL` (default `1073741824`), `0` disables: bounds of chunked uploads. An upload over the first two is refused (413); a new upload over the in-flight bounds waits for bytes to be released. Each chunked upload must target `/session/:sessionId/notes/upload` or `/session/:sessionId/assets/upload` with an `uploadId` prefixed by `notes-<sessionId>-` or `assets-<sessionId>-`, and identical metadata on every chunk; otherwise it is refused (400). Sizing guide: [VPS setup](./vps-setup.md)
- Per-client publication keys:
  - `API_KEYS` holds a JSON list `[{"id":"laptop","label":"Laptop","hash":"<sha256 hex>"}]`. `hash` is the SHA-256 hex digest of the key (64 hex characters), e.g. `printf %s "$KEY" | sha256sum`; the key itself is never stored on the server. Generate a random key, e.g. `openssl rand -hex 32`. `id` is unique and not `default`; `label` is free text.
  - `API_KEY` keeps working on its own and is the client `default`. Both can be set together; with `API_KEYS` alone, `API_KEY` is no longer required. To make each key revocable, remove `API_KEY` once every client has its own.
  - The `x-api-key` header is hashed and compared in constant time with every entry. The id of the matching key is recorded on the session (`apiClientId`) and in its finalization history line. It identifies the creator of the session.
  - Rotation: add an entry with a new id and the new hash, switch the client, then remove the old entry. Revocation: remove the entry. Restart the API after each change; the other keys are not affected. A legacy finalization stream token (`ADMIN_LEGACY_STREAM_TOKEN`) already issued is signed with a secret derived from `API_KEY`: it stays valid after the restart, until it expires (15 minutes by default), only when `API_KEY` is set and unchanged.
  - An invalid `API_KEYS` (bad JSON, missing id, duplicated id or key, hash that is not SHA-256 hex) stops the startup.
  - With `API_KEYS` alone, the finalization stream tokens are signed with a per-process secret: a token issued before a restart is refused.
- Backlinks:
  - After each publication, `_backlinks.json` lists for every page the pages that link to it, at most `BACKLINKS_MAX_PER_PAGE` (default `100`, `0` disables). The site loads it only when the reader opens the backlinks panel.
- Mass deletion guard:
  - A publication that would remove more than `PUBLISH_MAX_DELETE_RATIO` (default `0.5`, `0` disables) of the published pages, or that sends an empty list of vault notes, fails with `MASS_DELETE_BLOCKED` before anything is written. A page whose route changes while its note keeps the same vault path (a renamed routing folder) is not counted; a note renamed or moved in the vault counts as removed when its route changes. A publication that sends no note at all (only removals) removes those pages, under the same guard. An older plugin cannot confirm: update it, or raise the ratio for one publication.
  - The plugin then asks for a confirmation and sends the finish again with `allowMassDelete: true`. A plugin older than the server cannot confirm: set the variable to `0` for that publication.
- Abandoned sessions purge:
  - At startup, then every `SESSION_PURGE_INTERVAL_MINUTES`, the API looks for `pending` or `active` sessions without activity for more than `SESSION_ABANDON_AFTER_HOURS`. Each accepted notes or assets batch counts as activity.
  - For each one, it deletes the raw notes, the staged content and the staged assets, then marks the session `aborted`. Each purge is logged with the session id and its age in hours.
  - It never touches finished or aborted sessions, nor a session whose lock is held (an upload, finish or abort in progress); a locked session is retried on the next purge.
  - Rollback: set `SESSION_ABANDON_AFTER_HOURS=0` and restart the API.
- Closed sessions deletion (same schedule as the purge):
  - The API deletes the residual folders, then the session file, of `aborted` sessions and of finished sessions whose finalization is `completed` or `failed`, once their last activity is older than `SESSION_RETENTION_DAYS`. For a finished session, the last activity is the later of the session update and the last finalization update. Each deletion is logged with the session id and its age in days.
  - It never deletes a `pending` or `active` session, a finished session whose finalization is queued or running, a finished session without finalization result, nor a session whose lock is held. A session aborted by the purge waits for the full retention.
  - If the residual folders cannot be deleted, the session file is kept and the deletion is retried on the next run.
  - **Warning:** a deleted `failed` session cannot be replayed by a new `finish`: the API answers `404 session_not_found`. Increase `SESSION_RETENTION_DAYS` if failed publications must stay replayable longer.
  - Rollback: set `SESSION_RETENTION_DAYS=0` and restart the API. A deleted session cannot be restored.
- Bounded finalization history:
  - Each finalization job appends one line to `<contentRoot>/.admin/finalization-history.jsonl`.
  - When a new line would take the file above `FINALIZATION_HISTORY_MAX_BYTES`, the API first rewrites the file atomically with the most recent complete entries that fit in half of the bound, then appends the line. Older entries are lost. A line larger than the bound replaces the whole file.
  - A torn last line (without its newline, after a crash) is removed before the next append. With `FINALIZATION_HISTORY_MAX_BYTES=0`, the line is appended as is.
  - A history write failure is logged as a warning and never fails the job.
  - Rollback: set `FINALIZATION_HISTORY_MAX_BYTES=0` (unlimited history) and restart the API.

## Frontend (`apps/site`)

- Angular SPA that reads `/content/_manifest.json`, renders pages via `filePath`, and provides search.
- Build: `npm run build:site`; dev: `npm run start site`.
- The Docker image copies the built `browser` output into `UI_ROOT` so the container can serve the SPA directly.

## Obsidian plugin (`apps/obsidian-vps-publish`)

- Responsibilities:
  - enumerate the vault and read raw note content
  - extract Obsidian-only metadata and execute Dataview block / DataviewJS logic
  - discover and upload attachments plus note source packages
  - surface publish progress from backend finalization phases
  - package and release the plugin assets
- Build/package: `npm run build:plugin` then `npm run package:plugin` -> `dist/vps-publish/`.
- Manifest + version sources: `manifest.json` (repo root) and `apps/obsidian-vps-publish/versions.json`.

## Shared libraries

- `libs/core-domain`: entities, value objects, ports, errors, utilities.
- `libs/core-application`: services/use cases for sessions, publication, vault parsing, and deterministic transforms.
