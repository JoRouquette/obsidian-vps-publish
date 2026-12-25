# Architecture

## Monorepo layout

- `apps/node`: Express + TypeScript backend that renders Markdown to HTML, maintains `_manifest.json`, and serves API + static assets.
- `apps/site`: Angular SPA that consumes the manifest to render the published site.
- `apps/obsidian-vps-publish`: Obsidian plugin bundled with esbuild.
- Shared libraries: `libs/core-domain`, `libs/core-application`.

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
  - The plugin UI uses those backend phases as the authoritative progress label.
- `_manifest.json` remains the canonical source of internal routing and promotion state.

## Obsidian plugin (`apps/obsidian-vps-publish`)

- Responsibilities:
  - enumerate the vault and read raw note content
  - extract Obsidian-only metadata and execute Dataview block / DataviewJS logic
  - discover and upload attachments plus note source packages
  - surface publish progress from backend finalization phases
  - package and release the plugin assets

## Shared libraries

- `libs/core-domain`: entities, value objects, ports, errors, utilities.
- `libs/core-application`: services/use cases for sessions, publication, vault parsing, and deterministic transforms.
