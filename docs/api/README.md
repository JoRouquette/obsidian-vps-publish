# Documentation Backend Node.js (API)

> Version anglaise : [docs/en/api/](../en/api/)

Cette section couvre le backend Node.js (`apps/node`) qui orchestre la publication, reconstruit le rendu final, maintient le manifeste et sert le contenu publiÃ©.

## Vue d'ensemble

Le backend Node.js/Express :

- expose une API REST sÃ©curisÃ©e (`/api/**`) avec authentification par `x-api-key`
- gÃ¨re le workflow de publication par session
- reÃ§oit un package source de notes et d'assets, puis reconstruit le rendu final pendant la finalisation
- expose l'avancement de finalisation via SSE et polling
- sert le contenu statique (pages, assets, SPA Angular)
- maintient `_manifest.json` comme source de vÃ©ritÃ©

## Workflow de publication

1. **`POST /api/session/start`**
   - CrÃ©e une session de publication
   - ReÃ§oit les compteurs planifiÃ©s, la signature de pipeline, les ignore rules et les mÃ©tadonnÃ©es de dossiers
   - Retourne `sessionId` et les informations de dÃ©duplication autoritatives

2. **`POST /api/session/:sessionId/notes/upload`**
   - ReÃ§oit un batch de notes sous forme de package source
   - Le payload contient le Markdown brut, le frontmatter normalisÃ© et les enrichissements strictement liÃ©s au runtime Obsidian
   - Le rendu HTML final n'est pas construit ici

3. **`POST /api/session/:sessionId/assets/upload`**
   - Upload batch des fichiers binaires

4. **`POST /api/session/:sessionId/finish`**
   - Corps : `notesProcessed`, `assetsProcessed` et `vaultPaths` (optionnel) : le chemin de vault (ex. `Dossier/B.md`) de chaque note publiable, envoyée ou non dans la session. Ce sont des chemins de vault, pas des routes : le serveur les traduit en routes avec ses manifestes
   - La promotion garde les pages du staging et les pages de production dont le `vaultPath` figure dans `vaultPaths`, donc aussi les notes inchangées non renvoyées ; elle supprime les pages dont la note a disparu du vault
   - Une note renvoyée dans la session remplace sa page de production, même si sa route a changé : l'ancienne route est supprimée
   - Une page de production sans `vaultPath` (publiée avant son enregistrement) est toujours conservée
   - Sans `vaultPaths` (ancien plugin), la promotion garde le comportement antérieur : elle se rabat sur les routes du staging
   - Marque la session prÃªte pour publication
   - DÃ©clenche la finalisation backend : reconstruction des notes, rendu HTML, promotion, rebuild des index et validation des liens

5. **`POST /api/session/:sessionId/abort`**
   - Annule la session et supprime le staging

6. **`GET /api/session/:sessionId/uploads`** (clé d'API, comme les autres routes de session)
   - Rend `{ sessionId, uploadIds }` : l'`uploadId` de chaque batch découpé (notes ou assets) que le serveur a entièrement traité dans la session (`404 session_not_found` pour une session inconnue)
   - Les accusés sont écrits dans `<SESSIONS_ROOT>/<sessionId>.uploads.json` (écriture atomique), à part du fichier de session, dont la forme ne change pas ; la suppression de la session (rétention) supprime aussi ce fichier
   - Le plugin nomme un batch d'après son contenu et, quand il envoie dans une session, saute les batchs déjà accusés ; un serveur sans la route (404) est ignoré et tous les batchs sont envoyés. Une session reprise dont la révision de base est périmée échoue toujours à la finalisation, comme avant

## Phases de finalisation

Les phases backend stables exposÃ©es via SSE et polling sont :

- `queued`
- `rebuilding_notes`
- `rendering_html`
- `promoting_content`
- `rebuilding_indexes`
- `validating_links`
- `completing_publication`
- `completed`
- `failed`

Au démarrage, le serveur reprend les finalisations `queued` ou `processing` avec leur `jobId`. Une session `finished` sans enregistrement de finalisation (terminée par une version antérieure) n'est pas rejouée : elle passe à `failed` avec un message explicite, et le plugin relance la publication.

## Documentation liÃ©e

- [Architecture](../architecture.md)
- [Performance](./performance.md)
- [Publication Trace Benchmark](./publication-trace-benchmark.md)
- [Asset Deduplication](./asset-deduplication.md)
- [Asset Security](./asset-security.md)
- [Link Normalization](./link-normalization.md)
- [CDN Deployment](./cdn-deployment.md)
- [Load Testing](./load-testing.md)
- [Streaming Refactor Guide](./streaming-refactor-guide.md)
- [Thumbnail Generation Guide](./thumbnail-generation-guide.md)
