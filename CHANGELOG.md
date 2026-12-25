## [7.1.2](https://github.com/JoRouquette/obsidian-vps-publish/compare/7.1.1...7.1.2) (2026-12-25)

### Bug Fixes

* apply each asset rename exactly once to kept pages ([22c2741](https://github.com/JoRouquette/obsidian-vps-publish/commit/22c2741156eeb632363c94f103776818149f49dc))
* keep images, custom indexes and links when a publication sends no note ([29cd9a2](https://github.com/JoRouquette/obsidian-vps-publish/commit/29cd9a234c049dff70155f7c32abf1c93387631d))
* keep links, renamed assets and index text across partial publications ([61e6f5a](https://github.com/JoRouquette/obsidian-vps-publish/commit/61e6f5afe5849470dfc2ff3c13e1d007a141f66d))

## [7.1.1](https://github.com/JoRouquette/obsidian-vps-publish/compare/7.1.0...7.1.1) (2026-12-25)

### Bug Fixes

* **backup:** verifier les revisions et accepter un site vide sur demande ([8cc2cd7](https://github.com/JoRouquette/obsidian-vps-publish/commit/8cc2cd724c6e2b8054a7715f3b80b25bc98c6245))
* **plugin:** reessayer le ticket de flux et fiabiliser la fin de publication ([a362c62](https://github.com/JoRouquette/obsidian-vps-publish/commit/a362c62d1c56ee69d8d81ec79913df2548405a6a))
* **server:** corriger les constats de revue de la pile cote serveur ([f7b2835](https://github.com/JoRouquette/obsidian-vps-publish/commit/f7b2835b35ff5ea3badcd12b312ea80887ead2c6))
* **site:** corriger les constats de revue du panneau de liens et de l administration ([40e940e](https://github.com/JoRouquette/obsidian-vps-publish/commit/40e940e996dea65f85fffeac061e4af217152512))

## [7.1.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/7.0.0...7.1.0) (2026-12-25)

### Features

* annoncer la version de protocole entre plugin et serveur ([4cfd842](https://github.com/JoRouquette/obsidian-vps-publish/commit/4cfd8427df179ef3eba3ec63fecebc20805bf203))
* **node:** sauvegarder et restaurer les données d'un déploiement ([9b6c382](https://github.com/JoRouquette/obsidian-vps-publish/commit/9b6c382c2a7d504c18ee47240f4fe7aecac8600d))
* publier le site en revisions immuables avec pointeur ([3d15d98](https://github.com/JoRouquette/obsidian-vps-publish/commit/3d15d986d6dc82febc41c257b9b849c1f0bb6903))
* revenir a une publication precedente depuis l'administration ([e44094c](https://github.com/JoRouquette/obsidian-vps-publish/commit/e44094cbf87cae91aff8deff34683035e3481403))
* **site:** montrer les rétroliens d'une page et un graphe local ([472930a](https://github.com/JoRouquette/obsidian-vps-publish/commit/472930a256076b9f307e6bd0b25fa69ed0d9356a))

### Bug Fixes

* controler la version du plugin avant le corps et migrer tous les lecteurs ([c02fcca](https://github.com/JoRouquette/obsidian-vps-publish/commit/c02fcca2022aa769112dcdfeede695b72063cea4))
* fermer les pertes possibles trouvees par la revue des revisions ([4d8de3a](https://github.com/JoRouquette/obsidian-vps-publish/commit/4d8de3acf7af9b623e0f7611dc5eba5b69a18a2e))
* fiabiliser les retroliens et la restauration d'une sauvegarde ([4d31904](https://github.com/JoRouquette/obsidian-vps-publish/commit/4d319045b90818077a63cdb5a4aaf3fbae9f94ba))
* ne plus servir les entrees cachees sous /assets ([5c935f4](https://github.com/JoRouquette/obsidian-vps-publish/commit/5c935f40b86500c7fca29a1b372fd31ed924e5c2))
* survivre a un arret pendant la premiere publication en revisions ([3365703](https://github.com/JoRouquette/obsidian-vps-publish/commit/3365703554c671282a5d482863a24c7115a751f3))

## [7.0.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.31.4...7.0.0) (2026-12-25)

### ⚠ BREAKING CHANGES

* **plugin:** le plugin exige un serveur qui expose realtime.ticketUrl.
* **session:** le plugin doit demander un ticket et ouvrir le flux avec Authorization.
* **admin:** un admin d'une version anterieure ne fonctionne plus avec
ce serveur ; le jeton bearer est refuse sauf ADMIN_BEARER_SCRIPTS_ENABLED=true.

### Features

* **auth:** clés API par client (API_KEYS) avec id suivi en session et historique ([3cb1049](https://github.com/JoRouquette/obsidian-vps-publish/commit/3cb1049dd3a81b0fc4097e385aa794929ab61a04))
* **publish:** bloquer une suppression massive de pages avant promotion ([f0c819d](https://github.com/JoRouquette/obsidian-vps-publish/commit/f0c819d28b77673cfb436f7305e8fc5c6639c41a))
* **publish:** prévisualiser avant publication et écrire un rapport dans le vault ([68cf918](https://github.com/JoRouquette/obsidian-vps-publish/commit/68cf9182f9a1bfc514010ba1f5eddc12f4fc8c2b))

### Bug Fixes

* **admin:** durcir la session admin et le pré-vol du flux après revue ([c9903c8](https://github.com/JoRouquette/obsidian-vps-publish/commit/c9903c84d80ff0dd4406b4449a9215879f73101b))
* **admin:** session admin en cookie HttpOnly avec protection CSRF ([9c77f85](https://github.com/JoRouquette/obsidian-vps-publish/commit/9c77f851263c2f4d6be69f9bd63680afe5b3fca5))
* **auth:** refuser au démarrage une clé API déclarée deux fois ([116c9e5](https://github.com/JoRouquette/obsidian-vps-publish/commit/116c9e5b7ba3466025ebe58ee2b3ecf139039fc3))
* **plugin:** suivre la finalisation par fetch en flux avec un ticket à usage unique ([5f177c1](https://github.com/JoRouquette/obsidian-vps-publish/commit/5f177c1cebaebf734a47e6f6dbde5e3cafbe73aa))
* **session:** ouvrir le flux de finalisation par un ticket à usage unique ([bac5114](https://github.com/JoRouquette/obsidian-vps-publish/commit/bac51145bda35a0af12f33b32c8e777b0ab79e08))
* **session:** trier les imports de app.ts après l'ajout du ticket de flux ([268f310](https://github.com/JoRouquette/obsidian-vps-publish/commit/268f310d5babb95e3dfcb2182741e6f29ed85eab))

## [6.31.4](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.31.3...6.31.4) (2026-12-23)

### Bug Fixes

* **site:** atteindre le titre visé par un lien direct ([fcb79ee](https://github.com/JoRouquette/obsidian-vps-publish/commit/fcb79eecc28404fd0aad68b9fb054f3619553d93))

## [6.31.3](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.31.2...6.31.3) (2026-12-23)

### Bug Fixes

* ne pas mémoriser la vue d'une carte avant son cadrage initial ([0763d35](https://github.com/JoRouquette/obsidian-vps-publish/commit/0763d35b066c5bd9954deb7197dc583f8c516276))
* **plugin:** run one publication at a time ([6487204](https://github.com/JoRouquette/obsidian-vps-publish/commit/64872045cc595f89949470ba9ffa521e19e74742))

## [6.31.2](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.31.1...6.31.2) (2026-12-23)

### Bug Fixes

* **plugin:** keep every VPS when settings are saved during a publication ([17a76c5](https://github.com/JoRouquette/obsidian-vps-publish/commit/17a76c5ca9bae4a692aeb91b6ef93e1d20414881))

## [6.31.1](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.31.0...6.31.1) (2026-12-23)

### Bug Fixes

* conserver la recherche saisie pendant le chargement ([27726a2](https://github.com/JoRouquette/obsidian-vps-publish/commit/27726a2d53dafc9791d3255a268409405389331f))
* réactiver le suivi du paramètre de recherche ([5bd0748](https://github.com/JoRouquette/obsidian-vps-publish/commit/5bd0748ff02140d62af0a4e1dbe2833624f04b1f))

## [6.31.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.30.1...6.31.0) (2026-12-22)

### Features

* **plugin:** add a setting to monitor background slowdown ([cc78f21](https://github.com/JoRouquette/obsidian-vps-publish/commit/cc78f21f504a6817507f403cc2fa97b65586bb58))

## [6.30.1](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.30.0...6.30.1) (2026-12-22)

### Bug Fixes

* **node:** keep redirects on an incremental publication ([fff50ad](https://github.com/JoRouquette/obsidian-vps-publish/commit/fff50ad6eee5f64259779d5b54a8fb93fb15f5ee))
* **plugin:** correct the publication result modal ([5eb8f18](https://github.com/JoRouquette/obsidian-vps-publish/commit/5eb8f18527ac4ef7bdf64e25786976230ba432c0))

## [6.30.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.29.2...6.30.0) (2026-12-22)

### Features

* **plugin:** show the publication result in a modal ([0572384](https://github.com/JoRouquette/obsidian-vps-publish/commit/057238449bca64f60764f3d7592183be741e560b))

### Performance Improvements

* **core:** memoize link key normalization and synthetic folder indexes ([a07aecf](https://github.com/JoRouquette/obsidian-vps-publish/commit/a07aecff078b726a92f978b999f8328f47aaca79))

## [6.29.2](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.29.1...6.29.2) (2026-12-18)

### Bug Fixes

* **core:** include the folder route settings in the note fingerprint ([fb92ba4](https://github.com/JoRouquette/obsidian-vps-publish/commit/fb92ba4e8b6366a9c93cad565da3467e0e76dfc1))
* **node:** refresh the links of notes skipped by an incremental publication ([da4a981](https://github.com/JoRouquette/obsidian-vps-publish/commit/da4a9814d838c38bba35479d2581e150adcfbef7))

## [6.29.1](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.29.0...6.29.1) (2026-12-18)

### Bug Fixes

* **sync:** hash the uploaded source content in the manifest ([271f340](https://github.com/JoRouquette/obsidian-vps-publish/commit/271f3408018bc5c51f1883291482fd7dcd96f579))

## [6.29.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.28.9...6.29.0) (2026-12-17)

### Features

* **plugin:** add resent notes and slowest Dataview notes to the performance debug report ([b092ecd](https://github.com/JoRouquette/obsidian-vps-publish/commit/b092ecd98ccaa294a42a24c8bd700554bf70946c))

## [6.28.9](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.28.8...6.28.9) (2026-12-17)

### Bug Fixes

* détailler le rapport de performance (durée réelle, sous-étapes du parsing, contexte du filtre) ([b058e81](https://github.com/JoRouquette/obsidian-vps-publish/commit/b058e814e8807df9ed918954f658222862d53d65))

## [6.28.8](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.28.7...6.28.8) (2026-12-17)

## [6.28.7](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.28.6...6.28.7) (2026-12-16)

### Bug Fixes

* ecrire le rapport de performance en console et garder le debug actif ([28a38ce](https://github.com/JoRouquette/obsidian-vps-publish/commit/28a38ce6ce57f0afb4edfb5c12b26fb096f8e025))

## [6.28.6](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.28.5...6.28.6) (2026-12-16)

### Bug Fixes

* renommer le dernier segment de la route lors d'une collision de slug ([66e408e](https://github.com/JoRouquette/obsidian-vps-publish/commit/66e408ed23fe75a036ba8bbc00c8929447a0c318))

## [6.28.5](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.28.4...6.28.5) (2026-12-16)

### Performance Improvements

* **node:** reconstruire l'index de recherche de façon incrémentale ([f970dcf](https://github.com/JoRouquette/obsidian-vps-publish/commit/f970dcff5a1521583a1f41703528a587b788e57e))

## [6.28.4](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.28.3...6.28.4) (2026-12-15)

### Bug Fixes

* **node:** vérifier l'existence des pages après promotion sans les relire ([cf103c5](https://github.com/JoRouquette/obsidian-vps-publish/commit/cf103c535957dc8d2d7539214a381a284bc403c4))

## [6.28.3](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.28.2...6.28.3) (2026-12-15)

### Bug Fixes

* **plugin:** ne plus encoder en base64 les assets inchangés lors d'une publication incrémentale ([2b8ccf8](https://github.com/JoRouquette/obsidian-vps-publish/commit/2b8ccf8b64c7bab9fd5bbc7812986aaf4a137b60))

## [6.28.2](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.28.1...6.28.2) (2026-12-15)

### Bug Fixes

* **publication:** skip the unchanged images that the server optimized ([2827a96](https://github.com/JoRouquette/obsidian-vps-publish/commit/2827a96e4b0b6e91911ce1ed6fa1e1f976d712e7))

## [6.28.1](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.28.0...6.28.1) (2026-12-15)

### Bug Fixes

* **publication:** keep the links to the unchanged published notes ([125a50e](https://github.com/JoRouquette/obsidian-vps-publish/commit/125a50e81a926955bf12994e602c03c8c2abe4de))
* **publication:** keep the unchanged assets on incremental publication ([7495309](https://github.com/JoRouquette/obsidian-vps-publish/commit/7495309685a92450df760f67d0b30d2163e27a20))

## [6.28.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.27.0...6.28.0) (2026-12-15)

### Features

* **upload:** accuser les batchs traités et les sauter à la reprise du plugin ([3037680](https://github.com/JoRouquette/obsidian-vps-publish/commit/3037680d9d539f573a3094f48ad020b1156447f1))

### Bug Fixes

* **admin:** limiter de login par IP (TRUST_PROXY) et révocations de jetons persistées ([da572cf](https://github.com/JoRouquette/obsidian-vps-publish/commit/da572cfe27c3035d8b7d842bd09577034ff61251))
* **upload:** borner et rendre asynchrone la décompression des archives reçues ([f88ff5c](https://github.com/JoRouquette/obsidian-vps-publish/commit/f88ff5c388f8d1fa5458cd2b52ad9851d55d64f8))
* **upload:** borner l'assemblage des chunks et valider strictement les métadonnées ([a79c957](https://github.com/JoRouquette/obsidian-vps-publish/commit/a79c957944a3fbfe604c9b75bc45d4f5ddcd7b9c))
* **upload:** ramener UPLOAD_MAX_DECOMPRESSED_BYTES à 256 Mo par défaut ([32354cc](https://github.com/JoRouquette/obsidian-vps-publish/commit/32354cc1c693efeb350722300ae39623a2e4f0f8))
* **upload:** refuser le renvoi d'un chunk d'un envoi rejeté et ne plus retenter les 400 et 413 ([fe5c836](https://github.com/JoRouquette/obsidian-vps-publish/commit/fe5c836e5c260a136db0d13270558626afc0b01c))

## [6.27.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.26.1...6.27.0) (2026-12-15)

### Features

* **sessions:** supprimer les sessions closes après 30 jours et borner l'historique ([3088cba](https://github.com/JoRouquette/obsidian-vps-publish/commit/3088cba539a7f175a233a8c9732df0fa5d420dba))

### Bug Fixes

* **finalization:** distinguer succès, avertissements et échec et corriger le décompte d'octets ([d21a652](https://github.com/JoRouquette/obsidian-vps-publish/commit/d21a6522e687b8042b7662781b3938a1125cd2b1))
* **finalization:** garder les pages inchangées, persister le résultat, échouer les orphelines ([c36b19c](https://github.com/JoRouquette/obsidian-vps-publish/commit/c36b19c407c52d38927447a75a02eae241b22218))
* **node:** signaler les échecs d'écriture du fichier de logs et sonder le dossier au démarrage ([8592440](https://github.com/JoRouquette/obsidian-vps-publish/commit/859244081617e79bcd6d7c7f466e5ebeef0a9408))
* **node:** versionner l'état de session et le manifeste avec schemaVersion ([c98b97f](https://github.com/JoRouquette/obsidian-vps-publish/commit/c98b97fc87db39626f73fbd58ed86b8336451027))
* **notes:** écrire un lot de notes en tout ou rien ([3a492ae](https://github.com/JoRouquette/obsidian-vps-publish/commit/3a492aeede0bd39e16fb7b5c088157146d9d3831))
* **plugin:** afficher un message dédié quand la base de publication est périmée ([f7683f2](https://github.com/JoRouquette/obsidian-vps-publish/commit/f7683f2e40b25f79c7c0e72a8cfec90a872f789b))
* **plugin:** retirer les commentaires %% avant l'envoi ([92d7a40](https://github.com/JoRouquette/obsidian-vps-publish/commit/92d7a40a8cf422acef7aa77b77adf3e0c5424621))
* **promotion:** écrire le manifeste de façon atomique et poser une intention de promotion ([dbf1734](https://github.com/JoRouquette/obsidian-vps-publish/commit/dbf17340b0ba55279fbe1d6ea1718394e46927c4))
* **promotion:** garder l'intention de promotion jusqu'à l'enregistrement de completed ([d95da54](https://github.com/JoRouquette/obsidian-vps-publish/commit/d95da546302202e3740b309c9f2514e829f48dd4))
* **sessions:** journaliser l'attente du verrou et sérialiser l'envoi d'assets ([e970535](https://github.com/JoRouquette/obsidian-vps-publish/commit/e970535f18b768b33fe1c7d31d7e0859b3d32f2d))
* **sessions:** refuser la promotion d'une session ouverte sur une révision périmée ([3eacdbb](https://github.com/JoRouquette/obsidian-vps-publish/commit/3eacdbbf4f661c479c038c909aba6d3f035ca760))

## [6.26.1](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.26.0...6.26.1) (2026-12-02)

### Bug Fixes

* **node:** report failed notes writes and make the session finalization durable ([e05bc0d](https://github.com/JoRouquette/obsidian-vps-publish/commit/e05bc0de6bb11b065b86538471c6ad3266f54954))
* **sessions:** make session writes atomic and bound finalization resumes ([9bc5f9d](https://github.com/JoRouquette/obsidian-vps-publish/commit/9bc5f9d36f790883835289aab30358aeda5c0e53))

## [6.26.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.25.3...6.26.0) (2026-12-02)

### Features

* **node:** ignore Obsidian %% comments when rendering notes ([b3473f3](https://github.com/JoRouquette/obsidian-vps-publish/commit/b3473f3d94f9c5dcebeeb5b7bb0918041315ac96))

### Bug Fixes

* **node:** bound noteId and confine note and session storage paths ([543fcc3](https://github.com/JoRouquette/obsidian-vps-publish/commit/543fcc3702eae1e1a904c627b774cbec03546d68))
* **node:** stop serving session data and raw notes on /content ([fdc9846](https://github.com/JoRouquette/obsidian-vps-publish/commit/fdc98461111422c7826101dcf3b78cf32c31e5bb))

## [6.25.3](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.25.2...6.25.3) (2026-10-28)

### Bug Fixes

* **mirror:** add ES2022.Error to the template tsconfig ([b575be0](https://github.com/JoRouquette/obsidian-vps-publish/commit/b575be0284bb4a8a1cb823d6bc72b28372ed7d4e))
* **node:** accept .ico icons in the asset validator ([3df8043](https://github.com/JoRouquette/obsidian-vps-publish/commit/3df80437679c277dd6239ab133a9377ba830fbb9))
* **settings:** harden the legacy folders migration ([eb81da2](https://github.com/JoRouquette/obsidian-vps-publish/commit/eb81da2ffc970ab70c11a35dbe4878ddc5560f90))

## [6.25.2](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.25.1...6.25.2) (2026-10-26)

### Bug Fixes

* **admin:** replace plaintext admin password with signed session token ([1f811aa](https://github.com/JoRouquette/obsidian-vps-publish/commit/1f811aa06db118d4ddb65d5a127a21365ce0be97))
* **admin:** revoke session tokens on logout and throttle login ([89640b7](https://github.com/JoRouquette/obsidian-vps-publish/commit/89640b7eb1d792302773e43373f503cb88bc4047))
* **node:** build SSR render URL from trusted origin to prevent Host cache poisoning ([b1a3c35](https://github.com/JoRouquette/obsidian-vps-publish/commit/b1a3c357179c0f3915c765f8d4f1e05484478de1))
* **node:** enforce asset MIME allowlist, fail closed on scan errors, harden SVG serving ([745a4e4](https://github.com/JoRouquette/obsidian-vps-publish/commit/745a4e44b49fbba19e6e8bd2bca4b7a09675c8c7))
* **node:** sanitize rendered vault HTML to prevent stored XSS ([8308288](https://github.com/JoRouquette/obsidian-vps-publish/commit/8308288cbc1511f89eaeeee6b0e64bb6c5493b7c))
* **node:** stop leaking API key in auth logs and use timing-safe compare ([259246f](https://github.com/JoRouquette/obsidian-vps-publish/commit/259246fcffb6320295cbbe311c1da5cd854a59e0))
* **security:** close the branch review findings on assets, sanitizer and admin session ([392c18f](https://github.com/JoRouquette/obsidian-vps-publish/commit/392c18f7a3fb9afe4a5045ecfccf4572bd455f9b))
* **site:** guard /admin route and stop viewer router subscription leak ([a75e51a](https://github.com/JoRouquette/obsidian-vps-publish/commit/a75e51a6f330858aabaa10dd8c925c9011c61163))
* **site:** stop residual subscription leaks and replace blocking PWA confirm ([e116272](https://github.com/JoRouquette/obsidian-vps-publish/commit/e1162720e2c31fe398fcf20ef78d9d16e0f6981f))

### Performance Improvements

* **site:** enable OnPush change detection on signal-driven components ([efab8a1](https://github.com/JoRouquette/obsidian-vps-publish/commit/efab8a1aa388279b1e0cbd6449e52bd44621250f))

## [6.25.1](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.25.0...6.25.1) (2026-10-26)

### Bug Fixes

* **dataview:** await real render promises instead of a DOM quiet window ([90d0dad](https://github.com/JoRouquette/obsidian-vps-publish/commit/90d0dada3006e24a2337a819794b11d461587ca5))

## [6.25.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.24.6...6.25.0) (2026-10-21)

### Features

* **frontmatter:** hide excluded keys at render time on the server ([7d6911b](https://github.com/JoRouquette/obsidian-vps-publish/commit/7d6911bfb1534bac3055d2c39f0c3a3a53728aa8))

## [6.24.6](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.24.5...6.24.6) (2026-10-21)

### Bug Fixes

* **core-domain:** type the prototype lookup in the exclusion utils ([6c537bc](https://github.com/JoRouquette/obsidian-vps-publish/commit/6c537bcf14e3236e307c3194202dde43661d2919))
* **plugin:** apply excluded frontmatter keys before inline dataview rendering ([37a4663](https://github.com/JoRouquette/obsidian-vps-publish/commit/37a4663a7db5ab375d613227093577b0624322ce))
* **plugin:** clear the directory review warnings added since 6.24.2 ([a3be762](https://github.com/JoRouquette/obsidian-vps-publish/commit/a3be762fa811822db048f6d5b09da65ea77984b0))
* **plugin:** keep String() parity for nested inline dataview values ([b3fbc6e](https://github.com/JoRouquette/obsidian-vps-publish/commit/b3fbc6e8421e2c15221633cfa017406edac2ff7d))

## [6.24.5](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.24.4...6.24.5) (2026-10-16)

### Bug Fixes

* **dataview:** capture the rendered DOM before unloading renderers ([fab4a4e](https://github.com/JoRouquette/obsidian-vps-publish/commit/fab4a4ea0d0d7309aa81864600e7eb1289c3c112))

## [6.24.4](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.24.3...6.24.4) (2026-10-15)

### Bug Fixes

* **dataview:** wait for DOM quiescence instead of guessing a fixed delay ([d5cb482](https://github.com/JoRouquette/obsidian-vps-publish/commit/d5cb48229bf4e6ab00f53401184b3c6aa0352d76))
* **plugin:** detect Dataview blocks closed by a longer fence ([0724fa4](https://github.com/JoRouquette/obsidian-vps-publish/commit/0724fa4d3a25dc4ce6757943a9deedf80b68df75))
* **plugin:** stop the code-block cleanup rule from leaving a stray backtick ([4eb048b](https://github.com/JoRouquette/obsidian-vps-publish/commit/4eb048b221ac86e1fffee0f95ecfacd6d7631794))

## [6.24.3](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.24.2...6.24.3) (2026-10-04)

### Bug Fixes

* **node:** exempt only authenticated finalization streams from backpressure ([47a74f1](https://github.com/JoRouquette/obsidian-vps-publish/commit/47a74f1107a47a25fa6728afe6ef60a01a3fcc05))
* **node:** let Obsidian read the finalization stream without configuration ([5e1c67b](https://github.com/JoRouquette/obsidian-vps-publish/commit/5e1c67bcf9b860dd6bbceb86d86172eb54e202d5))
* **node:** never compress server-sent events ([c6c3973](https://github.com/JoRouquette/obsidian-vps-publish/commit/c6c3973481e7bed5cc74f8b7338e6b1f957710f3))
* **plugin:** back off finalization polling instead of amplifying backpressure ([8e97695](https://github.com/JoRouquette/obsidian-vps-publish/commit/8e97695bb523f8d525a3d3483fd138f8f4412287))

## [6.24.2](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.24.1...6.24.2) (2026-09-16)

## [6.24.1](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.24.0...6.24.1) (2026-09-15)

### Bug Fixes

* **build:** stop shipping compiled output, and cut the review's issue count ([#28](https://github.com/JoRouquette/obsidian-vps-publish/issues/28)) ([7e27d7e](https://github.com/JoRouquette/obsidian-vps-publish/commit/7e27d7e533d0e113ea18eab3280f06118764ff5c)), closes [IgnoreRule#toString](https://github.com/JoRouquette/IgnoreRule/issues/toString) [Array#toString](https://github.com/JoRouquette/Array/issues/toString)

## [6.24.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.23.0...6.24.0) (2026-09-10)

### Features

* **plugin:** require Obsidian 1.13 and make the mirror match the directory ([#27](https://github.com/JoRouquette/obsidian-vps-publish/issues/27)) ([50c5a9a](https://github.com/JoRouquette/obsidian-vps-publish/commit/50c5a9af56f2e1378478fa126a6fab30e6389321))

## [6.23.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.22.5...6.23.0) (2026-09-10)

### Features

* **plugin:** rework the settings around servers and clear the directory review ([#25](https://github.com/JoRouquette/obsidian-vps-publish/issues/25)) ([ec8e857](https://github.com/JoRouquette/obsidian-vps-publish/commit/ec8e857e72f70139f1ab3028d9e27c51ff57e91c))

## [6.22.5](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.22.4...6.22.5) (2026-08-25)

## [6.22.4](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.22.3...6.22.4) (2026-08-25)

### Bug Fixes

* **plugin:** replace direct style assignments (no-static-styles-assignment) ([#23](https://github.com/JoRouquette/obsidian-vps-publish/issues/23)) ([b38b481](https://github.com/JoRouquette/obsidian-vps-publish/commit/b38b481e9dcec8ea93f79e0ec39ffd5a21783801))

## [6.22.3](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.22.2...6.22.3) (2026-08-19)

## [6.22.2](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.22.1...6.22.2) (2026-07-03)

### Bug Fixes

* **release:** bump apps/obsidian-vps-publish/manifest.json en lockstep (cohérence miroir/marketplace) ([d863ea5](https://github.com/JoRouquette/obsidian-vps-publish/commit/d863ea5048bf046e833521800eb5889cc736e2c5))

## [6.22.1](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.22.0...6.22.1) (2026-06-23)

### Bug Fixes

* **ci:** assainit build/test/lint du monorepo (devendorise, libs canoniques, references TS, mappers jest) ([610c6e0](https://github.com/JoRouquette/obsidian-vps-publish/commit/610c6e062555b0817ab443c65ead6e7dc9383425))
* **core-domain:** add self-referential [@core-domain](https://github.com/core-domain) path alias to tsconfig ([817a289](https://github.com/JoRouquette/obsidian-vps-publish/commit/817a289d7b905296144e307dce233dfe09ba903b))
* **core-domain:** add self-referential moduleNameMapper so [@core-domain](https://github.com/core-domain) resolves in tests ([e4633a7](https://github.com/JoRouquette/obsidian-vps-publish/commit/e4633a76d33058ab94a9ac9ac7ab11575de82677))
* **core-domain:** exclude test files from eslint to match original monorepo behavior ([0846a94](https://github.com/JoRouquette/obsidian-vps-publish/commit/0846a9401a1e58f765f431829a6966f9b82f7f20))

## [6.22.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.21.2...6.22.0) (2026-04-15)

### Features

* **callout:** extrait --callout-color du CSS et l'injecte en style inline ([636980a](https://github.com/JoRouquette/obsidian-vps-publish/commit/636980aa65b23c85c147ab6b9dae5ac6fffd032d))
* **plugin/settings:** snippet picker pour les styles callout ([b1029c5](https://github.com/JoRouquette/obsidian-vps-publish/commit/b1029c5867643fd9f7d978d20868b210af8da70b))

### Bug Fixes

* **callout:** corrige l'icône de fallback et ajoute le mapping Lucide → Material Symbols ([2deecac](https://github.com/JoRouquette/obsidian-vps-publish/commit/2deecac065b645910ca6d1fffe497104c038f88f))
* **callout:** corrige la regex CSS et les marges internes des callouts ([7ef9d69](https://github.com/JoRouquette/obsidian-vps-publish/commit/7ef9d6946fb1659bdc045f014559ff8f57aeca6d))
* **callout:** supprime le saut de ligne parasite dans callout-content ([069381b](https://github.com/JoRouquette/obsidian-vps-publish/commit/069381b519782ab030dbaa6d0bff9a6341b4f6e3))
* **site:** align dataview blocks with article reading rail ([4eb587b](https://github.com/JoRouquette/obsidian-vps-publish/commit/4eb587b5f6ed95f754bcc923327df2ec6dfa945b))
* **site:** restore callout rail selector contract ([9e4c2ff](https://github.com/JoRouquette/obsidian-vps-publish/commit/9e4c2ff09d8fdcc0b2b538c27e60877b8ec01d6f))

## [6.21.2](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.21.1...6.21.2) (2026-04-14)

### Bug Fixes

* **home:** supprime block-size: 100% sur :host ([b508aee](https://github.com/JoRouquette/obsidian-vps-publish/commit/b508aee024f162add1c1966b436f0fb738b75135))
* **shell:** remplace $row-top Sass par grid-rows auto et 100dvh ([eb84761](https://github.com/JoRouquette/obsidian-vps-publish/commit/eb8476173682b11c9a6eea34328f0a512e3af5a4))
* **shell:** restaure min-height/overflow sur .main dans les media queries ([b6263bc](https://github.com/JoRouquette/obsidian-vps-publish/commit/b6263bc3a8e4cadf0b0ea980725cb3239647c0a4))
* **site:** restore topbar row height in shell grid ([376fad4](https://github.com/JoRouquette/obsidian-vps-publish/commit/376fad4515b08d149de35c06418363ad5c0b716a))
* **styles,shell:** supprime la scrollbar parasite sur <html> ([42e612d](https://github.com/JoRouquette/obsidian-vps-publish/commit/42e612d5d258d9196ec6d14729a702214be33e9e))
* **viewer:** supprime block-size: 100% sur :host ([3a52549](https://github.com/JoRouquette/obsidian-vps-publish/commit/3a52549b126db40907bb5ac32d4268b40b7eb171))

## [6.21.1](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.21.0...6.21.1) (2026-04-11)

### Bug Fixes

* **site:** scope DataviewJS inline-icon heading fix to .dv-js-output only ([80e3edb](https://github.com/JoRouquette/obsidian-vps-publish/commit/80e3edb87704692d92b6eb8eacedc42256bf5f2e))

## [6.21.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.20.1...6.21.0) (2026-04-11)

### Features

* **core:** detect markdown-image and html-ref assets with sourceSyntax ([f2e245c](https://github.com/JoRouquette/obsidian-vps-publish/commit/f2e245c24f5070007ae0b6cdffdc09b933f67737))
* **node:** canonicalize DataviewJS asset URLs and guard public asset links ([c35c994](https://github.com/JoRouquette/obsidian-vps-publish/commit/c35c994338071bc9c84176931a6cf3a6852fd764))
* **obsidian:** shim DataviewJS runtime for faithful publishing capture ([87bd316](https://github.com/JoRouquette/obsidian-vps-publish/commit/87bd316a43bfa0501c9adc7ed511f94dcf12b05f))
* **site:** alias Obsidian CSS variables to site design tokens ([0d0707c](https://github.com/JoRouquette/obsidian-vps-publish/commit/0d0707cb8edf9c7b416bc9de482fd84e06f46faa))

## [6.20.1](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.20.0...6.20.1) (2026-04-08)

## [6.20.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.19.1...6.20.0) (2026-03-28)

### Features

* **ui:** establish responsive typography and layout spacing foundations ([ac03ca3](https://github.com/JoRouquette/obsidian-vps-publish/commit/ac03ca3e110dbfe1bfb5ec0e1151c1fd5dbc945a))
* **ui:** polish content ergonomics across desktop and mobile ([abfcfcf](https://github.com/JoRouquette/obsidian-vps-publish/commit/abfcfcfac98291950c33107e0e9e71e67da9b475))

### Bug Fixes

* **leaflet:** increase mobile touch comfort for embedded map controls ([24b3e5f](https://github.com/JoRouquette/obsidian-vps-publish/commit/24b3e5fe3513fb4e3d022e1c325e2d1b16c53660))
* **leaflet:** make embedded maps mobile-friendly and less disruptive ([43c7f14](https://github.com/JoRouquette/obsidian-vps-publish/commit/43c7f141752ab51fd03d568040c8068edf44848c))
* **nav:** improve mobile breadcrumb orientation and truncation ([e3d6d03](https://github.com/JoRouquette/obsidian-vps-publish/commit/e3d6d03bb369b7f13735e771c6efa42fe6444745))
* **nav:** restore mobile breadcrumb back-link for folder indexes ([aa77ff3](https://github.com/JoRouquette/obsidian-vps-publish/commit/aa77ff39e170f245e60df647cfe928686562ae7a))
* **ui:** normalize dataview table overflow and scrolling ([e4ef498](https://github.com/JoRouquette/obsidian-vps-publish/commit/e4ef498bd0e99ba13d29107384373909acb73cb5))
* **viewer:** improve mobile readability and lateral spacing ([5985f41](https://github.com/JoRouquette/obsidian-vps-publish/commit/5985f4192bb0fc1c0c7536e1cdbe06b190e6c1ed))

## [6.19.1](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.19.0...6.19.1) (2026-03-26)

### Bug Fixes

* **release:** honor breaking changes in semantic versioning ([0ffbaeb](https://github.com/JoRouquette/obsidian-vps-publish/commit/0ffbaebfab6cda59a97f066a0a902690104f8461))

## [6.19.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.18.2...6.19.0) (2026-03-26)

### ⚠ BREAKING CHANGES

* **publishing:** This commit removes the option to use client-owned deterministic transforms,
making API-owned deterministic transforms the only path for handling note transformations. This
change simplifies the architecture and ensures a more consistent and reliable transformation
process, but it may require updates to existing implementations that relied on client-owned
transforms.

### Features

* **node:** add realtime finalization SSE channel ([fe889bb](https://github.com/JoRouquette/obsidian-vps-publish/commit/fe889bbf4dfd3e0998bc10edd65b520207b73379))
* **obsidian-vps-publish:** prefer SSE finalization with polling fallback ([cb89d13](https://github.com/JoRouquette/obsidian-vps-publish/commit/cb89d1347276683a29c24458bf6a4d864beab5a2))
* **progress:** recalibrate overall publish progress weighting ([4e2b4cf](https://github.com/JoRouquette/obsidian-vps-publish/commit/4e2b4cfa0165bcca14d7a1db95a639b0e80fe1a1))
* **progress:** report real backend publication phases over sse ([69a035f](https://github.com/JoRouquette/obsidian-vps-publish/commit/69a035fcc98c447040f609035a25da45add27161))
* **publishing:** add authoritative unchanged-note skipping for api-owned transforms ([f9522d8](https://github.com/JoRouquette/obsidian-vps-publish/commit/f9522d82ee8b1ff00703d9b8a6ab5f72e28e884e))
* **publishing:** make api-owned deterministic transforms the only path ([f6adcc2](https://github.com/JoRouquette/obsidian-vps-publish/commit/f6adcc2d805e19e82c14fed38d71f2c7a555ec86))
* **publishing:** move deterministic note transforms to the api behind a feature flag ([239e293](https://github.com/JoRouquette/obsidian-vps-publish/commit/239e293e767b994c0728d2897f321960ad81012a))

### Bug Fixes

* **api:** scope sse backpressure exemption to finalization streams ([e3a2205](https://github.com/JoRouquette/obsidian-vps-publish/commit/e3a2205f53c00a6bee82a4f932ef4a20659e8cc4))
* **finalization:** tolerate backpressure during status polling ([1ae6e79](https://github.com/JoRouquette/obsidian-vps-publish/commit/1ae6e79df95905e7f572736a28acc81b92bb9e14))
* **navigation:** preserve vault folder spelling in explorer and breadcrumbs ([faf5645](https://github.com/JoRouquette/obsidian-vps-publish/commit/faf5645760bd728fb7661de2a6f9f5dab2efa901))
* **observability:** redact finalization stream tokens from performance logs ([4f1ff61](https://github.com/JoRouquette/obsidian-vps-publish/commit/4f1ff61e7183dd9a106bc97fbdb7386ed96719b2))

### Performance Improvements

* **api:** remove redundant note rendering during upload ([50a7d71](https://github.com/JoRouquette/obsidian-vps-publish/commit/50a7d71cb89bb596a711ec6216cdc73fc37b8ba4))
* **plugin:** cut local asset and batch preparation overhead ([8dec309](https://github.com/JoRouquette/obsidian-vps-publish/commit/8dec3095c407791e3e8754f72d5aaca1e9e83d3e))
* **plugin:** move session start ahead of local publish transforms ([af0c149](https://github.com/JoRouquette/obsidian-vps-publish/commit/af0c14989789a7c544bd6fc9467e637d0b84976d))
* **plugin:** start publish session earlier in the pipeline ([fdad0f7](https://github.com/JoRouquette/obsidian-vps-publish/commit/fdad0f747a08a712183176e17a4bf48f20b5b01f))

## [6.18.2](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.18.1...6.18.2) (2026-03-25)

### Bug Fixes

* **finalization:** poll async session completion ([861debd](https://github.com/JoRouquette/obsidian-vps-publish/commit/861debd3ad2db370bb69ce2c6d1fe48a0313f8d7))
* **upload:** skip redundant index rebuilds during note batches ([2f95436](https://github.com/JoRouquette/obsidian-vps-publish/commit/2f95436a8b421fafb3e383ddfb10c6cd6c8fa630))

## [6.18.1](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.18.0...6.18.1) (2026-03-24)

### Bug Fixes

* **upload:** enforce effective request size limits ([1121239](https://github.com/JoRouquette/obsidian-vps-publish/commit/1121239152565a7799f5d08584eaad3fe2af301e))

## [6.18.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.17.0...6.18.0) (2026-03-24)

### Features

* **leaflet:** support image-map parsing and runtime state ([8c8cdcf](https://github.com/JoRouquette/obsidian-vps-publish/commit/8c8cdcfeeb7d6ed1f18b3caebce861e5cde6e6b3))
* **publish:** add deduplication toggle to confirmation flow ([88fee71](https://github.com/JoRouquette/obsidian-vps-publish/commit/88fee71a4a5f7bcf83e0716ca9531fb15bda7bac))
* **site:** harden leaflet runtime updates and fullscreen behavior ([25689d7](https://github.com/JoRouquette/obsidian-vps-publish/commit/25689d796dd9dbe222f6dd92a52e2b3fd4a94c7e))

### Bug Fixes

* **dataview:** support legacy vault-root requires during publish ([8ad9147](https://github.com/JoRouquette/obsidian-vps-publish/commit/8ad91470a094a9bce624604daaf81c5c27512ab2))
* **links:** unify internal link resolution across packages ([6831fac](https://github.com/JoRouquette/obsidian-vps-publish/commit/6831fac1b1068c5f5cf1569fcc0173fbcd6e1399))
* lint and test issues ([424a7c8](https://github.com/JoRouquette/obsidian-vps-publish/commit/424a7c8aa82153acafc4789a06b9ecbf5cec4990))
* **node:** prefer angular csr entry for static fallback ([0b9f53b](https://github.com/JoRouquette/obsidian-vps-publish/commit/0b9f53bc7670a2bb2e9424d2e9df00e098260153))
* **site:** harden leaflet map sizing and zoom control behavior ([cf6ce2c](https://github.com/JoRouquette/obsidian-vps-publish/commit/cf6ce2c048bc6e7d8d7e710124714c063a9c9a57))
* **site:** preserve viewer deep links and leaflet control clicks ([76d1f70](https://github.com/JoRouquette/obsidian-vps-publish/commit/76d1f70237ae2be61d453168c5c94c5a8712b11f))
* **site:** restore leaflet image-map zoom and fullscreen behavior ([1859675](https://github.com/JoRouquette/obsidian-vps-publish/commit/185967579045a574c6223b2b9ef5f7ab086c96e0))

## [6.17.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.16.1...6.17.0) (2026-03-21)

### Features

* **admin:** add site dashboard and runtime controls ([77cb980](https://github.com/JoRouquette/obsidian-vps-publish/commit/77cb980dedbd4df9b25df37fe10dec10878c1733))

## [6.16.1](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.16.0...6.16.1) (2026-03-21)

### Bug Fixes

* **routing:** keep published internal routes absolute ([53a6197](https://github.com/JoRouquette/obsidian-vps-publish/commit/53a619720bd8c40ab9f59a6c3bb8bc50f6612fd4))

## [6.16.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.15.0...6.16.0) (2026-03-20)

### Features

* **site:** standardize unavailable internal link states ([5eb122d](https://github.com/JoRouquette/obsidian-vps-publish/commit/5eb122d32e99a81979e3705f00b561feba292b5b))

### Bug Fixes

* **publishing:** resolve internal links against projected manifests ([6cc39e5](https://github.com/JoRouquette/obsidian-vps-publish/commit/6cc39e51068735505f704bd7542e691afa0c2d80))

## [6.15.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.14.0...6.15.0) (2026-03-20)

### Features

* **core-application:** resolve relative internal links and note embeds ([681694b](https://github.com/JoRouquette/obsidian-vps-publish/commit/681694b509b64bf28ae933a1c67684ff1233ab36))
* **markdown:** support Obsidian caret block anchors ([80265ff](https://github.com/JoRouquette/obsidian-vps-publish/commit/80265ffa8c9296ae0291223b6c0dce51a327acda))
* **node:** normalize internal embeds and relative links ([1a56874](https://github.com/JoRouquette/obsidian-vps-publish/commit/1a568747a974d4243b4cce0c435dbdb33a050f8b))

### Bug Fixes

* **core-application:** remove node-only path helper from shared link utils ([7ae603d](https://github.com/JoRouquette/obsidian-vps-publish/commit/7ae603dced2d6bf3c542dc7dd5369f1746994231))

## [6.14.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.13.0...6.14.0) (2026-03-18)

### Features

* **parsing:** harden ^no-publishing handling across markdown and dataviewjs ([304ced9](https://github.com/JoRouquette/obsidian-vps-publish/commit/304ced99f39bba31fb0e1004deef4924aa8940b5))

## [6.13.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.12.0...6.13.0) (2026-03-16)

### Features

* render published math with KaTeX ([b65551f](https://github.com/JoRouquette/obsidian-vps-publish/commit/b65551f4ef30ac41947f1b7279e35483a30c50c4))

### Bug Fixes

* **api:** resolve dataview wikilinks during finalization ([0620d25](https://github.com/JoRouquette/obsidian-vps-publish/commit/0620d2507565862da1be39e5a18b06d1147cdfc0))
* **api:** revalidate published assets with shorter cache headers ([450d4cb](https://github.com/JoRouquette/obsidian-vps-publish/commit/450d4cba93ccc59d28a51cfd904e6dfbb7c0b114))
* **api:** stabilize SSR tests under backpressure ([8025d76](https://github.com/JoRouquette/obsidian-vps-publish/commit/8025d76e49d39507f2b3ae73bab4c855419f7745))
* **application:** harden optimized asset publishing ([bffbc25](https://github.com/JoRouquette/obsidian-vps-publish/commit/bffbc25697582966ce57124e8a1e69918cd94090))
* **site:** refresh Leaflet assets when content changes ([c7867ce](https://github.com/JoRouquette/obsidian-vps-publish/commit/c7867ce25d04a39c5f6fd6c0ee58a9e1745a6588))

## [6.12.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.11.1...6.12.0) (2026-03-15)

### Features

* **asset-optimization:** add debug logging for path replacement troubleshooting ([477dc3f](https://github.com/JoRouquette/obsidian-vps-publish/commit/477dc3fb26f18622d0b85618a71bf231ae676aab))
* **node:** add server-side image optimization with Sharp ([d4c0fdc](https://github.com/JoRouquette/obsidian-vps-publish/commit/d4c0fdc057837625ebbf78d0b89479bd8192f302))
* **node:** update HTML asset references when images are converted to WebP ([a88fff1](https://github.com/JoRouquette/obsidian-vps-publish/commit/a88fff127260d469265531143f48571efa146dc1))

### Bug Fixes

* **docker:** install Sharp native binaries for Alpine (musl libc) ([35cde5b](https://github.com/JoRouquette/obsidian-vps-publish/commit/35cde5b4fe5349091f1e104899ba65050b28922c))
* **leaflet:** resolve NG0203 inject error and improve asset detection diagnostics ([c871497](https://github.com/JoRouquette/obsidian-vps-publish/commit/c8714970835c7389e134d37d368f4138c69fba0b))
* **node:** replace asset paths in Leaflet JSON blocks ([833c4a3](https://github.com/JoRouquette/obsidian-vps-publish/commit/833c4a3f17707a130384ad48f86302346cdcbcb5))
* **node:** replace asset paths in manifest pages ([e10a5fb](https://github.com/JoRouquette/obsidian-vps-publish/commit/e10a5fbab6027fbfaec4ba2335d964db039b9239))
* **node:** support basename matching for image path replacement ([5f72075](https://github.com/JoRouquette/obsidian-vps-publish/commit/5f720750c6d8fd050517bfe0d4f408605a668f24))
* **node:** use synthetic images in SharpImageOptimizer tests ([54d7d57](https://github.com/JoRouquette/obsidian-vps-publish/commit/54d7d57aaba10e0049c204f8cca3d6e6e9fdf660))

### Performance Improvements

* **node:** skip re-compression for already-optimized WebP files ([78b2337](https://github.com/JoRouquette/obsidian-vps-publish/commit/78b233789dbdc91e497c815353008feca310341b))

## [6.11.1](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.11.0...6.11.1) (2026-03-14)

### Bug Fixes

* **site:** restore search on label/displayName and slugify anchor fragments ([64f6260](https://github.com/JoRouquette/obsidian-vps-publish/commit/64f6260417b7f1161bdae94a752f9599606109ce))

## [6.11.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.10.1...6.11.0) (2026-03-12)

### ⚠ BREAKING CHANGES

* **pipeline:** ManifestPort now requires atomicUpdate() implementation

Files changed:
- session-finalization-job.service.ts: STEP 3 index rebuild, STEP 4 validation
- session-finalizer.service.ts: Remove premature index rebuild
- manifest-file-system.ts: Add path-keyed mutex and atomicUpdate()
- upload-notes.handler.ts: Use atomicUpdate() for manifest writes
- manifest-storage.port.ts: Add atomicUpdate() to interface

### Features

* **plugin:** add publish confirmation modal and improve accessibility ([473f23a](https://github.com/JoRouquette/obsidian-vps-publish/commit/473f23a58e05162cb342ee5384ccceb3fc22d664))
* **publish:** add contentRevision for atomic publication traceability ([f96a6b2](https://github.com/JoRouquette/obsidian-vps-publish/commit/f96a6b2f323668c6952b75cb0ad40d7b078bb27e))

### Bug Fixes

* **cache:** invalidate search index on content version change ([06e0e84](https://github.com/JoRouquette/obsidian-vps-publish/commit/06e0e84fef24247720323d4bcf73f6eb10463f6d))
* **libs:** add missing exports to barrel index files ([b68de6a](https://github.com/JoRouquette/obsidian-vps-publish/commit/b68de6a258939ca85132a77ee371c79bc4b4c094))
* **node:** rebuild HTML indexes from production manifest after promotion ([54da821](https://github.com/JoRouquette/obsidian-vps-publish/commit/54da8213b77bc44e0458383ece2f7df55f2e7cdf))
* **pipeline:** ensure atomic publishing with correct index rebuild order ([deb98eb](https://github.com/JoRouquette/obsidian-vps-publish/commit/deb98eb43d9da17575fee649dcf9fcff0b559670))
* **plugin:** polish UX with reduced noise and clearer hierarchy ([f1b74a8](https://github.com/JoRouquette/obsidian-vps-publish/commit/f1b74a82251129b7789240747dc2c270003edf5c))
* **plugin:** require confirmation before upload from settings and ribbon ([6315e20](https://github.com/JoRouquette/obsidian-vps-publish/commit/6315e202f39566d3f2606b26d3bec48bf42c0699))
* **settings:** move Delete VPS button to bottom of fieldset with warning style ([b0c9e51](https://github.com/JoRouquette/obsidian-vps-publish/commit/b0c9e5165836520e40ac0b3ad58a9765f8cb00f0))
* **settings:** scope route UI state per VPS to prevent cross-VPS corruption ([296c3a2](https://github.com/JoRouquette/obsidian-vps-publish/commit/296c3a270c2c8fb751bc7d08b2827d30efacfda7)), closes [#2](https://github.com/JoRouquette/obsidian-vps-publish/issues/2)
* **site:** improve accessibility with skip link, focus management & semantic markup ([1806474](https://github.com/JoRouquette/obsidian-vps-publish/commit/18064740fedcf3af2c294fef16a8f6b5f4fe9e31))
* **site:** move Google Fonts imports from SCSS to index.html ([12392f7](https://github.com/JoRouquette/obsidian-vps-publish/commit/12392f7aa11c9670c8cf4cb937ef04b41eb5b7c7))
* **tests:** add missing atomicUpdate mock to ManifestPort test stubs ([7dfd7cc](https://github.com/JoRouquette/obsidian-vps-publish/commit/7dfd7cc5e7fd7da1bbc993505336c20b097267ca))

## [6.10.1](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.10.0...6.10.1) (2026-03-10)

### Bug Fixes

* **site:** improve same-page anchor navigation with scroll containers ([64175b1](https://github.com/JoRouquette/obsidian-vps-publish/commit/64175b110c750d3d97a8b21bfa5d727b2b84b152))

## [6.10.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.9.0...6.10.0) (2026-03-10)

### ⚠ BREAKING CHANGES

* **e2e:** E2E tests now block semantic-release if they fail

### Features

* **e2e:** implement blocking e2e tests in CI/CD pipeline ([a8ce6aa](https://github.com/JoRouquette/obsidian-vps-publish/commit/a8ce6aaa07de56162e24d285df97edbae101a68f))
* **perf:** add comprehensive Lighthouse CI integration with performance budgets ([5fa1f96](https://github.com/JoRouquette/obsidian-vps-publish/commit/5fa1f9683e826ee55575fd241580bcb7ef2adbbf))
* **site:** add scroll-to-top button and anchor scroll service ([51f778d](https://github.com/JoRouquette/obsidian-vps-publish/commit/51f778da501d7dc074df21081410c8c34ab427d9))

### Bug Fixes

* **e2e:** adapt tests for desktop viewport and relax Lighthouse budgets ([359b3db](https://github.com/JoRouquette/obsidian-vps-publish/commit/359b3dbfcb4693587e2a43a25d0aa3da3a16026f))
* **e2e:** correct selectors and expectations for CI compatibility ([4e5fa66](https://github.com/JoRouquette/obsidian-vps-publish/commit/4e5fa664dd9fa61e2c678a105c00573e7728a079))
* **e2e:** resolve CI test failures ([52555a1](https://github.com/JoRouquette/obsidian-vps-publish/commit/52555a118b591e7f8bab5de5ff18b1912eafc290))
* **e2e:** resolve test failures in CI ([cc42b95](https://github.com/JoRouquette/obsidian-vps-publish/commit/cc42b959d2c83e92d4960bff83a9021531063fec))
* **site:** scroll-to-top visibility and navigation scroll reset ([2e4503c](https://github.com/JoRouquette/obsidian-vps-publish/commit/2e4503cea4e300f6df24d376a6a3c49ccb5dccfe))

## [6.9.0](https://github.com/JoRouquette/obsidian-vps-publish/compare/6.8.0...6.9.0) (2026-03-03)

### ⚠ BREAKING CHANGES

* **pwa:** PWA cache invalidation now relies on content versioning; offline fallback
page added

### Features

* **pwa:** add multi-locale PWA support with dynamic manifest and site locale ([4f2fa62](https://github.com/JoRouquette/obsidian-vps-publish/commit/4f2fa62a298be3b7b3af1e8fd2ee21fef0a2972b))
* **pwa:** implement robust content versioning and offline support ([484c0b3](https://github.com/JoRouquette/obsidian-vps-publish/commit/484c0b31a343f93fe441a128fd9965af79241da8))
* **site:** add PWA support with Angular Service Worker ([6c4daf8](https://github.com/JoRouquette/obsidian-vps-publish/commit/6c4daf8e92ef53ee49a75fafe035b4cae233244d))
* **ssr:** add SSR enable/disable tests and prevent index.html from being served statically ([463ca7c](https://github.com/JoRouquette/obsidian-vps-publish/commit/463ca7c3f745c4318a44217574397f82734fd7ce))

### Bug Fixes

* **ci:** add legacy-peer-deps flag to npm install commands ([9203b87](https://github.com/JoRouquette/obsidian-vps-publish/commit/9203b87b59fef09797d39242173e70375dabb12a))

## 6.8.0 (2026-02-20)

* fix: ssr seo pipeline ([a949ab0](https://github.com/JoRouquette/obsidian-vps-publish/commit/a949ab0))
* Merge branch 'fix/seo-support' ([f79bb81](https://github.com/JoRouquette/obsidian-vps-publish/commit/f79bb81))
* chore: lint and test fixes ([fbf5640](https://github.com/JoRouquette/obsidian-vps-publish/commit/fbf5640))
* chore(tools): add SEO and performance validation scripts ([98d86ee](https://github.com/JoRouquette/obsidian-vps-publish/commit/98d86ee))
* chore(vscode): add 8 specialized SSR development tasks ([b6bf4e8](https://github.com/JoRouquette/obsidian-vps-publish/commit/b6bf4e8))
* ci: add Lighthouse CI performance validation ([40965e9](https://github.com/JoRouquette/obsidian-vps-publish/commit/40965e9))
* docs(ssr): document SSR infrastructure and known issues ([ce45117](https://github.com/JoRouquette/obsidian-vps-publish/commit/ce45117))
* feat(config): add SSR environment variables and dotenv override ([49b1902](https://github.com/JoRouquette/obsidian-vps-publish/commit/49b1902))
* feat(docker): add Angular SSR server bundle to container ([9bdf28b](https://github.com/JoRouquette/obsidian-vps-publish/commit/9bdf28b))
* feat(domain): extract SEO fields from note frontmatter ([5565d92](https://github.com/JoRouquette/obsidian-vps-publish/commit/5565d92))
* feat(seo): add breadcrumbs and related pages components ([93ef8fe](https://github.com/JoRouquette/obsidian-vps-publish/commit/93ef8fe))
* feat(seo): improve sitemap and robots.txt robustness ([f2fe187](https://github.com/JoRouquette/obsidian-vps-publish/commit/f2fe187))
* feat(ssr): implement Angular SSR with caching middleware ([52a3a1c](https://github.com/JoRouquette/obsidian-vps-publish/commit/52a3a1c))
* perf(site): optimize font loading and hydration strategy ([16d3a0f](https://github.com/JoRouquette/obsidian-vps-publish/commit/16d3a0f))


### BREAKING CHANGE

* UI_ROOT default changed from ./tmp/ui to ./dist/apps/site/browser

## 6.7.0 (2026-02-16)

* Merge branch 'feat/better-search-on-vault-explorer' ([a70dda5](https://github.com/JoRouquette/obsidian-vps-publish/commit/a70dda5))
* feat(site): improve vault explorer search to filter only on basename ([83b8521](https://github.com/JoRouquette/obsidian-vps-publish/commit/83b8521))

## 6.6.0 (2026-02-14)

* Merge branch 'feat/better-vault-explorer-filtering' ([bd4b9d9](https://github.com/JoRouquette/obsidian-vps-publish/commit/bd4b9d9))
* fix(plugin): use publishables instead of deduplicated for complete route collection ([87f5235](https://github.com/JoRouquette/obsidian-vps-publish/commit/87f5235))
* feat(site): enhance vault explorer filtering with debounce and result counter ([77c0a8a](https://github.com/JoRouquette/obsidian-vps-publish/commit/77c0a8a))

## <small>6.5.2 (2026-02-14)</small>

* Merge branch 'fix/mobile-image-style' ([c09cbb4](https://github.com/JoRouquette/obsidian-vps-publish/commit/c09cbb4))
* fix(site): center all images on mobile devices ([cce43bd](https://github.com/JoRouquette/obsidian-vps-publish/commit/cce43bd))

## <small>6.5.1 (2026-02-14)</small>

* fix(node): downgrade file-type to v16.5.4 for Node.js 16 compatibility ([84572bc](https://github.com/JoRouquette/obsidian-vps-publish/commit/84572bc))

## 6.5.0 (2026-02-14)

* test: increase timeout and relax assertions in session finalization test ([1c32f51](https://github.com/JoRouquette/obsidian-vps-publish/commit/1c32f51))
* Merge branch 'feat/better-callouts-in-site' ([3a25778](https://github.com/JoRouquette/obsidian-vps-publish/commit/3a25778))
* feat(assets): add MIME detection and size validation for uploaded assets ([518b132](https://github.com/JoRouquette/obsidian-vps-publish/commit/518b132))
* feat(callout): add support for Obsidian callout type aliases ([6238a0b](https://github.com/JoRouquette/obsidian-vps-publish/commit/6238a0b))
* feat(deduplication): add promotion statistics tracking ([9593799](https://github.com/JoRouquette/obsidian-vps-publish/commit/9593799))
* feat(plugin): add background throttle monitoring and diagnostics ([0bf12f1](https://github.com/JoRouquette/obsidian-vps-publish/commit/0bf12f1))
* feat(publishing): implement inter-publication note deduplication ([74ff595](https://github.com/JoRouquette/obsidian-vps-publish/commit/74ff595))
* feat(security): add virus scanning for uploaded assets ([d4a9242](https://github.com/JoRouquette/obsidian-vps-publish/commit/d4a9242))
* fix(assets): implement SHA256 deduplication and selective promotion ([9e197fa](https://github.com/JoRouquette/obsidian-vps-publish/commit/9e197fa))

## 6.4.0 (2026-02-13)

* Merge branch 'feat/wikilinks_and_vault_explorer' ([1a51a22](https://github.com/JoRouquette/obsidian-vps-publish/commit/1a51a22))
* fix: correct workflow errors (linting and env config tests) ([95e4c02](https://github.com/JoRouquette/obsidian-vps-publish/commit/95e4c02))
* fix(backend): preserve URL fragments in link validation ([643e5fa](https://github.com/JoRouquette/obsidian-vps-publish/commit/643e5fa)), closes [Note#Section](https://github.com/Note/issues/Section) [#fragment](https://github.com/JoRouquette/obsidian-vps-publish/issues/fragment)
* docs: add local development guides ([8d51bf1](https://github.com/JoRouquette/obsidian-vps-publish/commit/8d51bf1))
* style(ui): improve mobile image responsive behavior ([1c9fe0c](https://github.com/JoRouquette/obsidian-vps-publish/commit/1c9fe0c))
* feat(backend): add fragment to resolved wikilink hrefs ([750a365](https://github.com/JoRouquette/obsidian-vps-publish/commit/750a365)), closes [Note#Header](https://github.com/Note/issues/Header)
* feat(frontend): implement fragment-based navigation with scroll ([65d9070](https://github.com/JoRouquette/obsidian-vps-publish/commit/65d9070))
* feat(ui): add clear button to search bar ([4045955](https://github.com/JoRouquette/obsidian-vps-publish/commit/4045955))
* test(backend): add wikilink header resolution tests ([e3c6be0](https://github.com/JoRouquette/obsidian-vps-publish/commit/e3c6be0)), closes [s#Vision](https://github.com/s/issues/Vision)
* test(frontend): add wikilink header navigation e2e tests ([7edf2ff](https://github.com/JoRouquette/obsidian-vps-publish/commit/7edf2ff)), closes [#heading](https://github.com/JoRouquette/obsidian-vps-publish/issues/heading) [page#heading](https://github.com/page/issues/heading)
* chore: setup local development environment without Docker ([bd65736](https://github.com/JoRouquette/obsidian-vps-publish/commit/bd65736))

## 6.3.0 (2026-02-12)

* Merge branch 'docs/better-documentation' ([3cc6a3b](https://github.com/JoRouquette/obsidian-vps-publish/commit/3cc6a3b))
* Merge branch 'fix/images-integration' ([16f32aa](https://github.com/JoRouquette/obsidian-vps-publish/commit/16f32aa))
* feat(images): implement float wrapping and responsive sizing for floated assets ([dd044bf](https://github.com/JoRouquette/obsidian-vps-publish/commit/dd044bf))
* docs: consolidate documentation per charter, remove orphaned files ([7d7a4d2](https://github.com/JoRouquette/obsidian-vps-publish/commit/7d7a4d2))
* fix(site): simplify asset styling and remove decorative effects ([37a0108](https://github.com/JoRouquette/obsidian-vps-publish/commit/37a0108))

## <small>6.2.4 (2026-02-03)</small>

* Merge branch 'fix/images-integration' ([adf4211](https://github.com/JoRouquette/obsidian-vps-publish/commit/adf4211))
* fix(ui): wrap floated images in figure elements for proper CSS isolation ([1008848](https://github.com/JoRouquette/obsidian-vps-publish/commit/1008848))

## <small>6.2.3 (2026-02-03)</small>

* Merge branch 'fix/images-integration' ([6f71511](https://github.com/JoRouquette/obsidian-vps-publish/commit/6f71511))
* fix(site): adjust floated image margins and prevent text overlap ([fbfc1e3](https://github.com/JoRouquette/obsidian-vps-publish/commit/fbfc1e3))

## <small>6.2.2 (2026-02-03)</small>

* Merge branch 'fix/images-integration' ([f8dce1a](https://github.com/JoRouquette/obsidian-vps-publish/commit/f8dce1a))
* fix(site): correct inline image sizing and clear behavior ([f2d1090](https://github.com/JoRouquette/obsidian-vps-publish/commit/f2d1090))

## <small>6.2.1 (2026-02-03)</small>

* Merge branch 'fix/images-integration' ([ef40a4b](https://github.com/JoRouquette/obsidian-vps-publish/commit/ef40a4b))
* fix(site): improve inline image text wrapping with margin-box shape-outside ([f07ca1b](https://github.com/JoRouquette/obsidian-vps-publish/commit/f07ca1b))

## 6.2.0 (2026-02-02)

* feat(seo)!: add comprehensive SEO implementation with meta tags, sitemap, and redirects ([5d36140](https://github.com/JoRouquette/obsidian-vps-publish/commit/5d36140))
* Merge branch 'feat/add-seo' ([cf26ca2](https://github.com/JoRouquette/obsidian-vps-publish/commit/cf26ca2))
* Merge branch 'fix/images-and-settings' ([1a42df2](https://github.com/JoRouquette/obsidian-vps-publish/commit/1a42df2))
* fix(plugin): move route validation to save action instead of display ([f47858f](https://github.com/JoRouquette/obsidian-vps-publish/commit/f47858f))
* feat(plugin): add drag & drop route management with temporary state ([9edbf74](https://github.com/JoRouquette/obsidian-vps-publish/commit/9edbf74))
* docs(seo): consolidate SEO documentation into single reference guide ([9d354f6](https://github.com/JoRouquette/obsidian-vps-publish/commit/9d354f6))

## <small>6.1.4 (2026-01-11)</small>

* Merge branch 'fix/several-bugs' ([10e5b71](https://github.com/JoRouquette/obsidian-vps-publish/commit/10e5b71))
* fix(api): normalize all links to use proper routing and prevent broken wikilinks ([9c9c9a7](https://github.com/JoRouquette/obsidian-vps-publish/commit/9c9c9a7))
* fix(backend): remove .md extensions from Dataview HTML links via post-processing ([0cc027a](https://github.com/JoRouquette/obsidian-vps-publish/commit/0cc027a)), closes [#section](https://github.com/JoRouquette/obsidian-vps-publish/issues/section)
* docs(plugin): improve help content for Dataview and no-publishing marker ([4afb38e](https://github.com/JoRouquette/obsidian-vps-publish/commit/4afb38e))
* refactor(core-app): improve no-publishing marker service documentation and tests ([c532638](https://github.com/JoRouquette/obsidian-vps-publish/commit/c532638))

## <small>6.1.3 (2026-01-02)</small>

* Merge branch 'fix/dataview-rendering' ([1ff85a7](https://github.com/JoRouquette/obsidian-vps-publish/commit/1ff85a7))
* fix(dataview): preserve HTML formatting in DataviewJS blocks ([73d608d](https://github.com/JoRouquette/obsidian-vps-publish/commit/73d608d))

## <small>6.1.2 (2026-01-02)</small>

* fix(publishing): pass folderDisplayNames through session finalization to renderer ([a34a7a8](https://github.com/JoRouquette/obsidian-vps-publish/commit/a34a7a8))

## <small>6.1.1 (2026-01-01)</small>

* fix(plugin): validate route tree on settings save and prevent multiple root routes ([03cf1e9](https://github.com/JoRouquette/obsidian-vps-publish/commit/03cf1e9))

## 6.1.0 (2026-01-01)

* Merge branch 'feat/better-settings-and-html-conversion' ([d9fcebe](https://github.com/JoRouquette/obsidian-vps-publish/commit/d9fcebe))
* feat(routes): pass folder display names from plugin to backend ([eb2337a](https://github.com/JoRouquette/obsidian-vps-publish/commit/eb2337a))

## <small>6.0.3 (2026-01-01)</small>

* fix(core): remove folderDisplayName from pages, use manifest-level folderDisplayNames ([88a02b6](https://github.com/JoRouquette/obsidian-vps-publish/commit/88a02b6))

## <small>6.0.2 (2026-01-01)</small>

* fix(routing): improve slug deduplication and validation ([07941ea](https://github.com/JoRouquette/obsidian-vps-publish/commit/07941ea))

## <small>6.0.1 (2026-01-01)</small>

* fix(logging): serialize Error objects in structured logs ([2fbc8ae](https://github.com/JoRouquette/obsidian-vps-publish/commit/2fbc8ae))

## 6.0.0 (2026-01-01)

* feat(route-tree)!: implement route-first navigation model ([23cbfb3](https://github.com/JoRouquette/obsidian-vps-publish/commit/23cbfb3))
* Merge branch 'feat/route-tree-by-vps' ([5f0a11d](https://github.com/JoRouquette/obsidian-vps-publish/commit/5f0a11d))
* chore(plugin): migrate custom indexes to route tree during VPS migration ([f40760a](https://github.com/JoRouquette/obsidian-vps-publish/commit/f40760a))
* chore(routes): add folder display names support across plugin, backend, and frontend ([899beea](https://github.com/JoRouquette/obsidian-vps-publish/commit/899beea))


### BREAKING CHANGE

* VPS configuration now uses route tree instead of flat folders array.
The new `routeTree` property replaces the legacy `folders` array. Existing configurations
are automatically migrated on plugin load. Routes can now exist independently of vault
folders (pure route nodes), enabling flexible URL structures.

## 5.2.0 (2025-12-31)

* Merge branch 'feat/additionnal-files' ([0fe7876](https://github.com/JoRouquette/obsidian-vps-publish/commit/0fe7876))
* feat: add note deduplication service to prevent slug collisions ([e7862b5](https://github.com/JoRouquette/obsidian-vps-publish/commit/e7862b5))
* feat(plugin): add additional files support for folder publishing ([7e1d560](https://github.com/JoRouquette/obsidian-vps-publish/commit/7e1d560))

## 5.1.0 (2025-12-30)

* Merge branch 'fix/improve-setting-ui' ([785e5e5](https://github.com/JoRouquette/obsidian-vps-publish/commit/785e5e5))
* feat(plugin): enhance folders settings UI with search, sort, and compact list ([96c8db4](https://github.com/JoRouquette/obsidian-vps-publish/commit/96c8db4))

## 5.0.0 (2025-12-30)

* docs: add performance enhancements implementation summary ([b403930](https://github.com/JoRouquette/obsidian-vps-publish/commit/b403930))
* docs: add performance testing and validation guide ([74948b9](https://github.com/JoRouquette/obsidian-vps-publish/commit/74948b9))
* docs: add performance validation script and corrections summary ([abf465f](https://github.com/JoRouquette/obsidian-vps-publish/commit/abf465f))
* docs: remove obsolete performance implementation and diagnostic files ([41c00b0](https://github.com/JoRouquette/obsidian-vps-publish/commit/41c00b0))
* docs(api): add comprehensive load testing documentation ([6ff39ac](https://github.com/JoRouquette/obsidian-vps-publish/commit/6ff39ac))
* docs(loadtest): add reports directory documentation and allow .gitkeep ([8269083](https://github.com/JoRouquette/obsidian-vps-publish/commit/8269083))
* docs(plugin): add Phase 1 performance analysis documentation ([b8290f3](https://github.com/JoRouquette/obsidian-vps-publish/commit/b8290f3))
* feat(api)!: implement async session finalization with performance instrumentation ([49fe95e](https://github.com/JoRouquette/obsidian-vps-publish/commit/49fe95e))
* Merge branch 'perf/performance-enhancing' ([d1216ba](https://github.com/JoRouquette/obsidian-vps-publish/commit/d1216ba))
* perf(plugin,api): throttle UI updates, add compression yielding, implement backpressure ([eb95557](https://github.com/JoRouquette/obsidian-vps-publish/commit/eb95557))
* test(plugin,api): add performance instrumentation and synthetic vault generator ([0c04a9b](https://github.com/JoRouquette/obsidian-vps-publish/commit/0c04a9b))
* perf: optimize API performance with 3 targeted improvements ([17126dd](https://github.com/JoRouquette/obsidian-vps-publish/commit/17126dd))
* perf(plugin): add configurable concurrency limits to prevent UI freeze ([6e1f028](https://github.com/JoRouquette/obsidian-vps-publish/commit/6e1f028))
* perf(plugin): optimize imports and improve test reliability ([965cba9](https://github.com/JoRouquette/obsidian-vps-publish/commit/965cba9))
* test(loadtest): add artillery load test infrastructure with DTO-compliant payload generators ([eedc7e9](https://github.com/JoRouquette/obsidian-vps-publish/commit/eedc7e9))
* test(loadtest): add payload generator validation script ([32747f3](https://github.com/JoRouquette/obsidian-vps-publish/commit/32747f3))
* test(plugin): replace obsolete performance tests with Phase 1 instrumentation tests ([1fceace](https://github.com/JoRouquette/obsidian-vps-publish/commit/1fceace))
* fix(plugin): disable outdated performance smoke tests temporarily ([6e77717](https://github.com/JoRouquette/obsidian-vps-publish/commit/6e77717))
* feat: add configurable size distributions and increased note counts for comprehensive testing ([a71658f](https://github.com/JoRouquette/obsidian-vps-publish/commit/a71658f))
* feat(perf): auto-generate HTML reports for all load tests ([291fecc](https://github.com/JoRouquette/obsidian-vps-publish/commit/291fecc))
* feat(plugin): add Phase 1 performance instrumentation ([6c30327](https://github.com/JoRouquette/obsidian-vps-publish/commit/6c30327))
* chore(loadtest): add npm scripts and gitignore for artillery reports ([6ba6934](https://github.com/JoRouquette/obsidian-vps-publish/commit/6ba6934))


### BREAKING CHANGE

* POST /api/session/:id/finish now returns 202 Accepted with
jobId instead of 200 OK. Clients must poll GET /api/session/:id/status to
check completion. Migration guide provided in docs/api/performance/IMPLEMENTATION.md.

Features:
- SessionFinalizationJobService: Async job queue with sequential processing
- 12-step timing instrumentation in SessionFinalizerService
- Request correlation middleware (x-request-id propagation)
- Enhanced backpressure middleware with 429 attribution (cause/source/headers)
- Health endpoint with event loop lag + memory metrics
- Artillery tests updated for async workflow
- Performance regression test suite

Performance Impact:
- Expected throughput: 1 req/s -> 5+ req/s (5x improvement)
- Session finish latency: 1800ms -> <50ms (P95)
- Eliminates 429 rate limiting under normal load

Documentation:
- artillery-report-analysis.md: Root cause analysis
- validation-checklist.md: 50+ verification items
- IMPLEMENTATION.md: Migration guide + deployment steps
- Performance testing guide

Resolves Artillery load test issues: throughput plateau, high finish latency,
excessive 429 responses due to event loop blocking.

## 4.12.0 (2025-12-30)

* Merge branch 'feat/fix-indexes-and-flattentree' ([e4aac59](https://github.com/JoRouquette/obsidian-vps-publish/commit/e4aac59))
* style: fix prettier formatting ([158266b](https://github.com/JoRouquette/obsidian-vps-publish/commit/158266b))
* fix(backend): add flattenTree to DTO and apply H1 removal to all custom indexes ([614098e](https://github.com/JoRouquette/obsidian-vps-publish/commit/614098e))
* fix(backend): exclude index pages from folder listings ([451019d](https://github.com/JoRouquette/obsidian-vps-publish/commit/451019d))
* fix(backend): properly build folder hierarchy for custom index folders ([3d31a18](https://github.com/JoRouquette/obsidian-vps-publish/commit/3d31a18))
* fix(index): hide empty sections in folder indexes ([5ef6e29](https://github.com/JoRouquette/obsidian-vps-publish/commit/5ef6e29))
* fix(plugin): collect custom index files even if outside vaultFolder ([a451c44](https://github.com/JoRouquette/obsidian-vps-publish/commit/a451c44))
* refactor(plugin): move flattenTree toggle under delete button ([0624721](https://github.com/JoRouquette/obsidian-vps-publish/commit/0624721))
* chore(test): remove unused LogLevel import ([4f9cb73](https://github.com/JoRouquette/obsidian-vps-publish/commit/4f9cb73))
* docs(plugin): mention flattenTree in advanced settings ([aefe971](https://github.com/JoRouquette/obsidian-vps-publish/commit/aefe971))
* test(site): verify BuildTreeHandler handles flattened routes ([9b367df](https://github.com/JoRouquette/obsidian-vps-publish/commit/9b367df))
* feat(config): add flattenTree option to FolderConfig ([93d3b2e](https://github.com/JoRouquette/obsidian-vps-publish/commit/93d3b2e))
* feat(plugin-settings): expose flattenTree option in folder configuration ([47269a2](https://github.com/JoRouquette/obsidian-vps-publish/commit/47269a2))
* feat(routing): support flattened folder trees with collision detection ([9bbc5bf](https://github.com/JoRouquette/obsidian-vps-publish/commit/9bbc5bf))

## 4.11.0 (2025-12-26)

* Merge branch 'feat/async-and-performance' ([15b48bf](https://github.com/JoRouquette/obsidian-vps-publish/commit/15b48bf))
* perf(api): optimize Express app with compression and caching ([24da357](https://github.com/JoRouquette/obsidian-vps-publish/commit/24da357))
* perf(plugin): optimize batch-by-bytes with async yielding ([939973a](https://github.com/JoRouquette/obsidian-vps-publish/commit/939973a))
* feat(plugin): add cancel button to ribbon during publishing ([7784eb6](https://github.com/JoRouquette/obsidian-vps-publish/commit/7784eb6))
* feat(plugin): add cancellation support for publishing operations ([09e5a02](https://github.com/JoRouquette/obsidian-vps-publish/commit/09e5a02))
* test(plugin): add smoke tests for async yielding and cancellation ([2f69af3](https://github.com/JoRouquette/obsidian-vps-publish/commit/2f69af3))

## 4.10.0 (2025-12-26)

* Merge branch 'feat/footnotes' ([c32d152](https://github.com/JoRouquette/obsidian-vps-publish/commit/c32d152))
* chore: fix lint/test issues and restore node_modules ([e792447](https://github.com/JoRouquette/obsidian-vps-publish/commit/e792447))
* feat: add ignoredTags configuration for tag filtering ([276f647](https://github.com/JoRouquette/obsidian-vps-publish/commit/276f647))
* feat(backend): add advanced Markdown rendering (wikilinks to headings, footnotes, tag filtering) ([3091e4b](https://github.com/JoRouquette/obsidian-vps-publish/commit/3091e4b))
* feat(markdown): add automatic heading IDs with markdown-it-anchor ([d91d5de](https://github.com/JoRouquette/obsidian-vps-publish/commit/d91d5de)), closes [Note#Section](https://github.com/Note/issues/Section)
* feat(markdown): convert markdown links to wikilinks and handle unpublished notes ([a8636ef](https://github.com/JoRouquette/obsidian-vps-publish/commit/a8636ef))
* feat(site): add smooth scroll navigation for footnotes and anchors ([08cc258](https://github.com/JoRouquette/obsidian-vps-publish/commit/08cc258)), closes [#anchor](https://github.com/JoRouquette/obsidian-vps-publish/issues/anchor)
* fix(markdown): handle multiple references to same footnote with unique IDs ([985e30b](https://github.com/JoRouquette/obsidian-vps-publish/commit/985e30b))
* refactor(plugin): centralize UI strings in i18n system ([f00684d](https://github.com/JoRouquette/obsidian-vps-publish/commit/f00684d))
* docs: establish documentation charter and restructure ([d622ace](https://github.com/JoRouquette/obsidian-vps-publish/commit/d622ace))

## 4.9.0 (2025-12-24)

* Merge branch 'refacto/performances' ([165fb13](https://github.com/JoRouquette/obsidian-vps-publish/commit/165fb13))
* feat: add comprehensive performance optimizations for publishing workflow ([3f1c58d](https://github.com/JoRouquette/obsidian-vps-publish/commit/3f1c58d))

## 4.8.0 (2025-12-24)

* Merge branch 'feat/add-no-publishing-command' ([c73a8b0](https://github.com/JoRouquette/obsidian-vps-publish/commit/c73a8b0))
* feat(plugin): add command to insert ^no-publishing marker ([0831e33](https://github.com/JoRouquette/obsidian-vps-publish/commit/0831e33))

## 4.7.0 (2025-12-24)

* Merge branch 'feat/add-one' ([e763f27](https://github.com/JoRouquette/obsidian-vps-publish/commit/e763f27))
* feat(plugin): add help modal and improve progress UX ([7fc4082](https://github.com/JoRouquette/obsidian-vps-publish/commit/7fc4082))

## <small>4.6.1 (2025-12-22)</small>

* Merge branch 'feat/logging-overhaul' ([48efc06](https://github.com/JoRouquette/obsidian-vps-publish/commit/48efc06))
* style: fix import sorting (eslint auto-fix) ([70370e7](https://github.com/JoRouquette/obsidian-vps-publish/commit/70370e7))
* refactor(core-application): downgrade ParseContentHandler progress logs to debug ([3199631](https://github.com/JoRouquette/obsidian-vps-publish/commit/3199631))
* refactor(logging): clean up vault-parsing services logging ([2efb5aa](https://github.com/JoRouquette/obsidian-vps-publish/commit/2efb5aa))
* refactor(logging): eliminate noise in NormalizeFrontmatterService ([004e7f4](https://github.com/JoRouquette/obsidian-vps-publish/commit/004e7f4))
* refactor(logging): improve session handlers with actionable messages ([5220f74](https://github.com/JoRouquette/obsidian-vps-publish/commit/5220f74))
* refactor(logging): unify LoggerPort with OperationContext and info() ([0b18563](https://github.com/JoRouquette/obsidian-vps-publish/commit/0b18563))
* refactor(plugin): reduce warning noise in logs ([163e821](https://github.com/JoRouquette/obsidian-vps-publish/commit/163e821))
* fix(logging): resolve TypeScript errors from LoggerPort refactor ([bb67845](https://github.com/JoRouquette/obsidian-vps-publish/commit/bb67845))
* docs(logging): add comprehensive logging policy guide ([98c1e89](https://github.com/JoRouquette/obsidian-vps-publish/commit/98c1e89))
* test: replace local NoopLogger with centralized helper ([7c5b9a9](https://github.com/JoRouquette/obsidian-vps-publish/commit/7c5b9a9))


### BREAKING CHANGE

* LoggerPort.child() now requires OperationContext type.
Merge duplicate ports, add info() method, add correlation tracking support.
Create FakeLogger test helper. Update adapters (node + plugin).

## 4.6.0 (2025-12-19)

* Merge branch 'feat/implement-dataview' ([abd4891](https://github.com/JoRouquette/obsidian-vps-publish/commit/abd4891))
* feat: implement markdown-native conversion and custom index support ([e737e11](https://github.com/JoRouquette/obsidian-vps-publish/commit/e737e11))
* style: better its-theme ([0315607](https://github.com/JoRouquette/obsidian-vps-publish/commit/0315607))

## <small>4.5.1 (2025-12-14)</small>

* Merge branch 'fix/leaflet-implementation' ([8c8558b](https://github.com/JoRouquette/obsidian-vps-publish/commit/8c8558b))
* fix(leaflet): implement end-to-end Leaflet map support with plugin sanitization ([332eec7](https://github.com/JoRouquette/obsidian-vps-publish/commit/332eec7))

## 4.5.0 (2025-12-11)

* Merge branch 'feat/implementation-leaflet' ([403b23f](https://github.com/JoRouquette/obsidian-vps-publish/commit/403b23f))
* feat: add support for Leaflet map blocks in published notes ([20d71c9](https://github.com/JoRouquette/obsidian-vps-publish/commit/20d71c9))
* feat(publish): add detailed publishing stats and improved table rendering ([27794ca](https://github.com/JoRouquette/obsidian-vps-publish/commit/27794ca))

## <small>4.4.1 (2025-12-09)</small>

* Merge branch 'fix/mobile-side-effect-on-desktop' ([eff25eb](https://github.com/JoRouquette/obsidian-vps-publish/commit/eff25eb))
* fix(site): prevent navigation to search page with query < 3 chars ([08892af](https://github.com/JoRouquette/obsidian-vps-publish/commit/08892af))

## 4.4.0 (2025-12-09)

* ci: fix playwright e2e tests in CI pipeline ([9ab7e74](https://github.com/JoRouquette/obsidian-vps-publish/commit/9ab7e74))
* Merge branch 'feature/end-to-end-testing' ([a8b4d76](https://github.com/JoRouquette/obsidian-vps-publish/commit/a8b4d76))
* feat(site): add E2E testing with Playwright and Server-Side Rendering support ([5a9b506](https://github.com/JoRouquette/obsidian-vps-publish/commit/5a9b506))
* feat(site): add mobile-optimized UI with search overlay and responsive navigation ([fd6720d](https://github.com/JoRouquette/obsidian-vps-publish/commit/fd6720d))
* feat(site): improve mobile UX and dataview inline rendering ([1f421ef](https://github.com/JoRouquette/obsidian-vps-publish/commit/1f421ef))
* fix(site): improve mobile topbar layout and remove overlay title ([c02f2ad](https://github.com/JoRouquette/obsidian-vps-publish/commit/c02f2ad))

## 4.3.0 (2025-12-09)

* Merge branch 'fix/style-mobile' ([400d0d0](https://github.com/JoRouquette/obsidian-vps-publish/commit/400d0d0))
* fix(site): remove duplicate title header in viewer component ([dc32327](https://github.com/JoRouquette/obsidian-vps-publish/commit/dc32327))
* fix(site): resolve double-scroll and improve layout responsiveness ([c962324](https://github.com/JoRouquette/obsidian-vps-publish/commit/c962324))
* feat(plugin): add step-based progress tracking with notifications ([2f25c0e](https://github.com/JoRouquette/obsidian-vps-publish/commit/2f25c0e))
* feat(site): add collapsible and resizable sidebar with responsive improvements ([abe99c9](https://github.com/JoRouquette/obsidian-vps-publish/commit/abe99c9))
* refactor(site): migrate to Angular 20 modern patterns ([34af979](https://github.com/JoRouquette/obsidian-vps-publish/commit/34af979))


### BREAKING CHANGE

* NotesUploaderAdapter and AssetsUploaderAdapter constructors now accept
ProgressPort or StepProgressManagerPort

## 4.2.0 (2025-12-06)

* Merge branch 'feature/mobile-display' ([04f589f](https://github.com/JoRouquette/obsidian-vps-publish/commit/04f589f))
* feat(mobile): add responsive design with overlay menu for mobile devices ([83d8d61](https://github.com/JoRouquette/obsidian-vps-publish/commit/83d8d61))
* feat(viewer): add interactive image overlay with zoom and contrast adjustment ([aa64e47](https://github.com/JoRouquette/obsidian-vps-publish/commit/aa64e47))
* chore: simplify git workflow and fix docker permissions ([cc16b10](https://github.com/JoRouquette/obsidian-vps-publish/commit/cc16b10))

## <small>4.1.2 (2025-12-06)</small>

* Merge branch 'fix/nanoid-issues' into release ([64e8303](https://github.com/JoRouquette/obsidian-vps-publish/commit/64e8303))
* Merge branch 'release' ([1145180](https://github.com/JoRouquette/obsidian-vps-publish/commit/1145180))
* fix: replace nanoid with guid generator port ([a6dcfaf](https://github.com/JoRouquette/obsidian-vps-publish/commit/a6dcfaf))
* build(docker): simplify user configuration by using existing node user ([1bea73c](https://github.com/JoRouquette/obsidian-vps-publish/commit/1bea73c))

## <small>4.1.1 (2025-12-06)</small>

* refactor(docker): use existing node group instead of creating nodegrp ([7c63517](https://github.com/JoRouquette/obsidian-vps-publish/commit/7c63517))

## 4.1.0 (2025-12-06)

* Merge branch 'fix/overhall-upload' into release ([63fc892](https://github.com/JoRouquette/obsidian-vps-publish/commit/63fc892))
* Merge branch 'release' ([26b9182](https://github.com/JoRouquette/obsidian-vps-publish/commit/26b9182))
* Merge branch 'release' ([fa673e3](https://github.com/JoRouquette/obsidian-vps-publish/commit/fa673e3))
* refactor: replace console.info with console.debug and improve logging consistency ([2a6fdea](https://github.com/JoRouquette/obsidian-vps-publish/commit/2a6fdea))
* feat(upload): implement chunked compression system for large uploads ([39a80ce](https://github.com/JoRouquette/obsidian-vps-publish/commit/39a80ce))
* fix(upload): handle oversized items and improve batch upload reliability ([736fe20](https://github.com/JoRouquette/obsidian-vps-publish/commit/736fe20))
* ci: add individual plugin files to release assets ([8bf7ad8](https://github.com/JoRouquette/obsidian-vps-publish/commit/8bf7ad8))
* ci: remove tag-based trigger and add version sync for plugin release ([4e03035](https://github.com/JoRouquette/obsidian-vps-publish/commit/4e03035))
* ci(release): bundle plugin into a ZIP file ([6ff811b](https://github.com/JoRouquette/obsidian-vps-publish/commit/6ff811b))


### BREAKING CHANGE

* batchByBytes now returns {batches, oversized} instead of batches array

## 4.0.0 (2025-12-05)

* ci: fix linting issues ([fe5954b](https://github.com/JoRouquette/obsidian-vps-publish/commit/fe5954b))
* ci: update obsidian-plugin-release job dependency ([16df570](https://github.com/JoRouquette/obsidian-vps-publish/commit/16df570))
* Merge branch 'docs/better-readme' into release ([93b9ccf](https://github.com/JoRouquette/obsidian-vps-publish/commit/93b9ccf))
* Merge branch 'fix/obsidian-publication-requirements' ([38c6e36](https://github.com/JoRouquette/obsidian-vps-publish/commit/38c6e36))
* Merge branch 'fix/obsidian-publication-requirements' into release ([a7305f7](https://github.com/JoRouquette/obsidian-vps-publish/commit/a7305f7))
* Merge branch 'fix/single-source-of-trust' into release ([af6c7dc](https://github.com/JoRouquette/obsidian-vps-publish/commit/af6c7dc))
* Merge branch 'release' ([5d0b525](https://github.com/JoRouquette/obsidian-vps-publish/commit/5d0b525))
* Merge branch 'release' ([91d3598](https://github.com/JoRouquette/obsidian-vps-publish/commit/91d3598))
* refactor(settings)!: migrate to VPS-centric configuration model ([ce06f0b](https://github.com/JoRouquette/obsidian-vps-publish/commit/ce06f0b))
* test: add ignoredCleanupRuleIds to FolderConfig test fixtures ([64cc363](https://github.com/JoRouquette/obsidian-vps-publish/commit/64cc363))
* chore: add plugin compliance check and update documentation ([6ff1548](https://github.com/JoRouquette/obsidian-vps-publish/commit/6ff1548))
* chore: migrate to ESLint flat config and sync version management ([04a6ffb](https://github.com/JoRouquette/obsidian-vps-publish/commit/04a6ffb))
* chore: ssot for manifest and scripts to root ([7c1e20b](https://github.com/JoRouquette/obsidian-vps-publish/commit/7c1e20b))
* chore: standardize plugin naming and improve documentation ([3a70dfc](https://github.com/JoRouquette/obsidian-vps-publish/commit/3a70dfc))


### BREAKING CHANGE

* Settings structure completely refactored. Each VPS now contains its own folders,
ignore rules, and cleanup rules. Migration required for existing configurations.

## <small>3.2.2 (2025-12-04)</small>

* Merge branch 'fix/frontmatter-properties' into release ([2fed1d9](https://github.com/JoRouquette/obsidian-vps-publish/commit/2fed1d9))
* Merge branch 'release' ([602a62b](https://github.com/JoRouquette/obsidian-vps-publish/commit/602a62b))
* fix: normalize and display frontmatter property keys consistently ([8ef07f4](https://github.com/JoRouquette/obsidian-vps-publish/commit/8ef07f4))
* fix(vps): add VPS cleanup endpoint with staged content removal ([637276a](https://github.com/JoRouquette/obsidian-vps-publish/commit/637276a))
* ci: enable Docker Hub image caching and simplify merge tasks ([36b879b](https://github.com/JoRouquette/obsidian-vps-publish/commit/36b879b))

## <small>3.2.1 (2025-12-04)</small>

* Merge branch 'fix/search-and-filtering' into release ([3bf4cb4](https://github.com/JoRouquette/obsidian-vps-publish/commit/3bf4cb4))
* Merge branch 'release' ([1a6440f](https://github.com/JoRouquette/obsidian-vps-publish/commit/1a6440f))
* chore: add format:write tasks to all project configurations ([b784f2b](https://github.com/JoRouquette/obsidian-vps-publish/commit/b784f2b))
* fix: improve search UX with empty states and auto-expand ([d128497](https://github.com/JoRouquette/obsidian-vps-publish/commit/d128497))
* fix(search): implement global content search with sentence-level indexing ([0d923a1](https://github.com/JoRouquette/obsidian-vps-publish/commit/0d923a1))

## 3.2.0 (2025-12-04)

* Merge branch 'feature/abstracts-and-styles' into release ([efbbb85](https://github.com/JoRouquette/obsidian-vps-publish/commit/efbbb85))
* Merge branch 'hotfix/fix-tests' into release ([9621ab1](https://github.com/JoRouquette/obsidian-vps-publish/commit/9621ab1))
* Merge branch 'release' ([9c8c037](https://github.com/JoRouquette/obsidian-vps-publish/commit/9c8c037))
* ci: add tasks ([6b11374](https://github.com/JoRouquette/obsidian-vps-publish/commit/6b11374))
* chore: format all files ([e7f9b9d](https://github.com/JoRouquette/obsidian-vps-publish/commit/e7f9b9d))
* fix: resolve wikilinks against full session batch for accurate cross-references ([21be6d1](https://github.com/JoRouquette/obsidian-vps-publish/commit/21be6d1))
* fix(callouts): replace text icons with Material Symbols and improve styling ([66b1840](https://github.com/JoRouquette/obsidian-vps-publish/commit/66b1840))
* feat: add callouts ([526f84f](https://github.com/JoRouquette/obsidian-vps-publish/commit/526f84f))
* feat: add custom callout styles support ([066ac2b](https://github.com/JoRouquette/obsidian-vps-publish/commit/066ac2b))


### BREAKING CHANGE

* Session creation now accepts optional calloutStyles parameter

## 3.1.0 (2025-12-03)

* Merge branch 'fix/site-navigation-and-default' into release ([9495cbb](https://github.com/JoRouquette/obsidian-vps-publish/commit/9495cbb))
* Merge branch 'hotfix/activate-pipeline' into release ([d681447](https://github.com/JoRouquette/obsidian-vps-publish/commit/d681447))
* Merge branch 'hotfix/fix-tests' ([374bcd0](https://github.com/JoRouquette/obsidian-vps-publish/commit/374bcd0))
* Merge branch 'release' ([3ff7a7e](https://github.com/JoRouquette/obsidian-vps-publish/commit/3ff7a7e))
* test: fix localStorage mock in http-manifest-repository tests ([db7d5fa](https://github.com/JoRouquette/obsidian-vps-publish/commit/db7d5fa))
* refactor: asset style and display ([5d06f4c](https://github.com/JoRouquette/obsidian-vps-publish/commit/5d06f4c))
* refactor: filter empty frontmatter values from rendering ([85cb15c](https://github.com/JoRouquette/obsidian-vps-publish/commit/85cb15c))
* refactor: normalize frontmatter consistently and handle DomainFrontmatter input ([5468784](https://github.com/JoRouquette/obsidian-vps-publish/commit/5468784))
* feat: detect and render assets and wikilinks from frontmatter ([19aa1e6](https://github.com/JoRouquette/obsidian-vps-publish/commit/19aa1e6))
* feat: improve asset rendering, progress, and ignore rules UI ([705e811](https://github.com/JoRouquette/obsidian-vps-publish/commit/705e811))
* feat: improve asset resolution and frontmatter sanitization ([8beb38e](https://github.com/JoRouquette/obsidian-vps-publish/commit/8beb38e))
* feat(site): add reusable search bar and improve index rendering ([01da2c0](https://github.com/JoRouquette/obsidian-vps-publish/commit/01da2c0))

## <small>3.0.2 (2025-11-27)</small>

* Merge branch 'hotfix/activate-pipeline' ([c9f5d84](https://github.com/JoRouquette/obsidian-vps-publish/commit/c9f5d84))
* refactor(plugin): rename publish-to-personal-vps to obsidian-vps-publish everywhere ([5c84080](https://github.com/JoRouquette/obsidian-vps-publish/commit/5c84080))

## <small>3.0.1 (2025-11-27)</small>

- Merge branch 'fix/actions' into release ([63d7d21](https://github.com/JoRouquette/obsidian-vps-publish/commit/63d7d21))
- Merge branch 'fix/release-pipeline' into release ([d545e0e](https://github.com/JoRouquette/obsidian-vps-publish/commit/d545e0e))
- Merge branch 'fix/test' into release ([8592bfe](https://github.com/JoRouquette/obsidian-vps-publish/commit/8592bfe))
- Merge branch 'release' ([0eb276e](https://github.com/JoRouquette/obsidian-vps-publish/commit/0eb276e))
- Merge branch 'release' ([2130c7e](https://github.com/JoRouquette/obsidian-vps-publish/commit/2130c7e))
- fix(ci): ensure plugin build exists before packaging in release pipeline ([a80521a](https://github.com/JoRouquette/obsidian-vps-publish/commit/a80521a))
- test(site-index-templates): use Slug.from for slug in renderFolderIndex test ([f423ab0](https://github.com/JoRouquette/obsidian-vps-publish/commit/f423ab0))
- test(site-index-templates): use Slug.from for slug in renderFolderIndex test ([e2cdc26](https://github.com/JoRouquette/obsidian-vps-publish/commit/e2cdc26))
- chore(ci): refactor and rename GitHub Actions workflows ([6fd1c19](https://github.com/JoRouquette/obsidian-vps-publish/commit/6fd1c19))
- chore(ci): unify and refactor GitHub Actions workflows ([849ad65](https://github.com/JoRouquette/obsidian-vps-publish/commit/849ad65))

## 3.0.0 (2025-11-27)

- Merge branch 'feat/ajout-plugin-in-workspace' into release ([19b076b](https://github.com/JoRouquette/obsidian-vps-publish/commit/19b076b))
- Merge branch 'fix/packaging' into release ([82c4595](https://github.com/JoRouquette/obsidian-vps-publish/commit/82c4595))
- Merge branch 'release' ([b11425f](https://github.com/JoRouquette/obsidian-vps-publish/commit/b11425f))
- Merge branch 'release' ([5e863db](https://github.com/JoRouquette/obsidian-vps-publish/commit/5e863db))
- refactor!: migrate folder sanitization to array of rules, update content sanitizer ([d7cd502](https://github.com/JoRouquette/obsidian-vps-publish/commit/d7cd502))
- refactor(core,plugin): modularize note parsing pipeline and settings UI ([c6fa555](https://github.com/JoRouquette/obsidian-vps-publish/commit/c6fa555))
- refactor(site,core): move catalog queries and manifest types to core libs ([ce7fa88](https://github.com/JoRouquette/obsidian-vps-publish/commit/ce7fa88))
- test: add Jest config and test setup ([ef66dab](https://github.com/JoRouquette/obsidian-vps-publish/commit/ef66dab))
- test(core-application): add vault-parsing pipeline tests and update test fixtures ([972dcc0](https://github.com/JoRouquette/obsidian-vps-publish/commit/972dcc0))
- test(obsidian-vps-publish): migrate tests to .test.ts, add missing coverage ([ce2d360](https://github.com/JoRouquette/obsidian-vps-publish/commit/ce2d360))
- refactor: migrate plugin to standalone TypeScript and improve test coverage ([36873e3](https://github.com/JoRouquette/obsidian-vps-publish/commit/36873e3))
- refactor: migrate to kebab-case file naming for consistency ([6f69787](https://github.com/JoRouquette/obsidian-vps-publish/commit/6f69787))
- refactor: move publish entities and ports to dedicated folders ([f742735](https://github.com/JoRouquette/obsidian-vps-publish/commit/f742735))
- refactor: normalize plugin naming and session flow ([cc5146b](https://github.com/JoRouquette/obsidian-vps-publish/commit/cc5146b))
- refactor: plugin software architecture ([249648a](https://github.com/JoRouquette/obsidian-vps-publish/commit/249648a))
- refactor: remove vpsConfig from note and related tests, update slug to use Slug value object ([48e92b0](https://github.com/JoRouquette/obsidian-vps-publish/commit/48e92b0))
- refactor(core): migrate to kebab-case file naming for all entities, ports, and usecases ([4de1e7e](https://github.com/JoRouquette/obsidian-vps-publish/commit/4de1e7e))
- feat(settings): add default sanitization rule banner and disable editing for default rule ([1b4c48c](https://github.com/JoRouquette/obsidian-vps-publish/commit/1b4c48c))
- fix(packaging): update script paths for correct workspace and app root resolution ([fe32b34](https://github.com/JoRouquette/obsidian-vps-publish/commit/fe32b34))
- chore: add plugin to nx monorepo ([64b6ff3](https://github.com/JoRouquette/obsidian-vps-publish/commit/64b6ff3))
- chore: correction pipeline ([f58a6da](https://github.com/JoRouquette/obsidian-vps-publish/commit/f58a6da))
- chore: correction pipeline ([103ea8e](https://github.com/JoRouquette/obsidian-vps-publish/commit/103ea8e))
- chore: update gitignore ([31e7f08](https://github.com/JoRouquette/obsidian-vps-publish/commit/31e7f08))
- ci: enforce lint and tests on merge ([0c89653](https://github.com/JoRouquette/obsidian-vps-publish/commit/0c89653))

### BREAKING CHANGE

- FolderConfig.sanitization is now an array of rules (SanitizationRules[]), not
  a single object.

## 2.0.0 (2025-11-25)

- fix(routes,uploads): correct asset upload param, improve route building logs, update file storage ([5a79d64](https://github.com/JoRouquette/obsidian-vps-publish/commit/5a79d64))
- Merge branch 'chore/migrate-to-nx' into release ([0e96c53](https://github.com/JoRouquette/obsidian-vps-publish/commit/0e96c53))
- Merge branch 'feature/add-batched-upload' into release ([7c77f8c](https://github.com/JoRouquette/obsidian-vps-publish/commit/7c77f8c))
- Merge branch 'fix/issues-semantic-versionning' into release ([f3d3bb9](https://github.com/JoRouquette/obsidian-vps-publish/commit/f3d3bb9))
- Merge branch 'fix/issues-with-routes-and-uploads' into release ([cbc5806](https://github.com/JoRouquette/obsidian-vps-publish/commit/cbc5806))
- Merge branch 'fix/tests-and-linting' into release ([18ee3ba](https://github.com/JoRouquette/obsidian-vps-publish/commit/18ee3ba))
- Merge branch 'release' ([197dba7](https://github.com/JoRouquette/obsidian-vps-publish/commit/197dba7))
- Merge branch 'release' ([63defbe](https://github.com/JoRouquette/obsidian-vps-publish/commit/63defbe))
- Merge branch 'release' ([82fb8d9](https://github.com/JoRouquette/obsidian-vps-publish/commit/82fb8d9))
- refactor(architecture)!: introduce CQRS handlers and feature ports ([eb7eddd](https://github.com/JoRouquette/obsidian-vps-publish/commit/eb7eddd))
- chore: change logger level ([67b19d6](https://github.com/JoRouquette/obsidian-vps-publish/commit/67b19d6))
- chore: fix build configuration ([0951cf7](https://github.com/JoRouquette/obsidian-vps-publish/commit/0951cf7))
- chore: proper docker config ([3796aa0](https://github.com/JoRouquette/obsidian-vps-publish/commit/3796aa0))
- chore: updating pre-push to include tests ([ae4bc7f](https://github.com/JoRouquette/obsidian-vps-publish/commit/ae4bc7f))
- chore(backend): add session lifecycle and filesystem repository ([b9323f6](https://github.com/JoRouquette/obsidian-vps-publish/commit/b9323f6))
- chore(ci): update release workflows to use Node.js 22.14.0 and optimize npm install ([105fa01](https://github.com/JoRouquette/obsidian-vps-publish/commit/105fa01))
- chore(lint): enforce layered eslint rules and add pre-push hook ([ca23781](https://github.com/JoRouquette/obsidian-vps-publish/commit/ca23781))
- chore(lint): migrate to flat config, add Nx plugin and enforce module boundaries ([cf43dcf](https://github.com/JoRouquette/obsidian-vps-publish/commit/cf43dcf))
- chore(publishing): add batched note upload and session-based manifest updates ([be2038f](https://github.com/JoRouquette/obsidian-vps-publish/commit/be2038f))
- test: implement jest.config.cjs files and update tsconfig files to reference them ([936a9af](https://github.com/JoRouquette/obsidian-vps-publish/commit/936a9af))
- test(core-domain): add unit tests for Asset, Manifest, Note, and Session entities ([761a975](https://github.com/JoRouquette/obsidian-vps-publish/commit/761a975))
- test(core-domain): refactor SessionError tests and update coverage config ([bb8991d](https://github.com/JoRouquette/obsidian-vps-publish/commit/bb8991d))
- test(node): add coverage for infra components ([83d8a6e](https://github.com/JoRouquette/obsidian-vps-publish/commit/83d8a6e))
- test(site): add unit coverage for queries and infra ([dde8fa5](https://github.com/JoRouquette/obsidian-vps-publish/commit/dde8fa5))
- refactor: migrate monorepo to nx workspace ([7696edb](https://github.com/JoRouquette/obsidian-vps-publish/commit/7696edb))
- refactor: rename NotesIndexPort to ManifestPort and update manifest structure ([23af6cc](https://github.com/JoRouquette/obsidian-vps-publish/commit/23af6cc))
- refactor: simplify note and manifest models, remove unused fields and utilities ([5fbf829](https://github.com/JoRouquette/obsidian-vps-publish/commit/5fbf829))
- refactor: unify content API, update config, and improve structure ([1822936](https://github.com/JoRouquette/obsidian-vps-publish/commit/1822936))
- refactor(backend): unify note and asset index ports, rename files and update use cases ([73c16a3](https://github.com/JoRouquette/obsidian-vps-publish/commit/73c16a3))
- refactor(core): update SiteIndexPort and PublishNotesUseCase to support logger injection ([7c25075](https://github.com/JoRouquette/obsidian-vps-publish/commit/7c25075))
- feat(backend): refactor publishing and session flows, update note and asset handling ([5eb4ffe](https://github.com/JoRouquette/obsidian-vps-publish/commit/5eb4ffe))
- fix: resolve static file serving, proxy config, and manifest loading ([d121460](https://github.com/JoRouquette/obsidian-vps-publish/commit/d121460))
- fix: simplify asset upload flow and DTOs ([8786b8b](https://github.com/JoRouquette/obsidian-vps-publish/commit/8786b8b))
- ci: unify env file naming, update Docker Compose and CI for multi-env support ([1554ee6](https://github.com/JoRouquette/obsidian-vps-publish/commit/1554ee6))

### BREAKING CHANGE

- legacy StoragePort/IndexPort and Upload\*UseCase paths have been removed or moved,
  impacting imports and tests.

## 1.2.0 (2025-11-17)

- chore:start implementing a better viewer ([e2940e8](https://github.com/JoRouquette/obsidian-vps-publish/commit/e2940e8))
- Merge branch 'feature/better-viewer' into release ([a1fd2ea](https://github.com/JoRouquette/obsidian-vps-publish/commit/a1fd2ea))
- Merge branch 'release' ([8ef89bf](https://github.com/JoRouquette/obsidian-vps-publish/commit/8ef89bf))
- fix: remove trailing slash from note URL in PublishNotesUseCase ([dd9950f](https://github.com/JoRouquette/obsidian-vps-publish/commit/dd9950f))
- fix(api): add health check endpoint and controller ([e0b1dee](https://github.com/JoRouquette/obsidian-vps-publish/commit/e0b1dee))
- fix(backend): add status field to /ping endpoint response in express app ([0ec4f16](https://github.com/JoRouquette/obsidian-vps-publish/commit/0ec4f16))
- fix(express): serve Angular UI and content directory as static assets ([0dc030d](https://github.com/JoRouquette/obsidian-vps-publish/commit/0dc030d))
- fix(logging): make logger optional and add structured logging to backend ([a1cfb14](https://github.com/JoRouquette/obsidian-vps-publish/commit/a1cfb14))
- build: add husky ([9eb7156](https://github.com/JoRouquette/obsidian-vps-publish/commit/9eb7156))
- build: complete dockerfile ([9b4820e](https://github.com/JoRouquette/obsidian-vps-publish/commit/9b4820e))
- feat(backend): add asset upload API, refactor storage ports, improve test setup ([7c2568f](https://github.com/JoRouquette/obsidian-vps-publish/commit/7c2568f))
- feat(ci): add GitHub Actions workflow to build and push Docker image ([6f930ee](https://github.com/JoRouquette/obsidian-vps-publish/commit/6f930ee))
- feat(docker): add assets volume and ASSETS_ROOT env to docker-compose.yml ([cc412ea](https://github.com/JoRouquette/obsidian-vps-publish/commit/cc412ea))
- feat(logging): add structured logger and propagate context across backend ([a3a114a](https://github.com/JoRouquette/obsidian-vps-publish/commit/a3a114a))
- feat(viewer): improve markdown layout and styling, add OnPush change detection ([2cf24a4](https://github.com/JoRouquette/obsidian-vps-publish/commit/2cf24a4))

## <small>1.1.5 (2025-11-13)</small>

- test: sementic commit message ([b3b460c](https://github.com/JoRouquette/obsidian-vps-publish/commit/b3b460c))
- fix: better release file ([c0fa39d](https://github.com/JoRouquette/obsidian-vps-publish/commit/c0fa39d))
- fix: injection issue locally ([83f31eb](https://github.com/JoRouquette/obsidian-vps-publish/commit/83f31eb))
- fix: vault explorer style and navigation ([faca1d4](https://github.com/JoRouquette/obsidian-vps-publish/commit/faca1d4))
- chore: add content to dockerignore ([626c9f0](https://github.com/JoRouquette/obsidian-vps-publish/commit/626c9f0))
- chore: add content to dockerignore ([3557163](https://github.com/JoRouquette/obsidian-vps-publish/commit/3557163))
- chore(release): 1.1.5 [skip ci] ([7bdd0e4](https://github.com/JoRouquette/obsidian-vps-publish/commit/7bdd0e4))
- chore(release): 1.1.5 [skip ci] ([a1808bd](https://github.com/JoRouquette/obsidian-vps-publish/commit/a1808bd))
- chore(release): 1.1.5 [skip ci] ([5d4fb78](https://github.com/JoRouquette/obsidian-vps-publish/commit/5d4fb78))
- style: improve display of main and vault-explorer grid area ([90ffd1b](https://github.com/JoRouquette/obsidian-vps-publish/commit/90ffd1b))
- refactor: update for improved file upload and explorer UI ([0871361](https://github.com/JoRouquette/obsidian-vps-publish/commit/0871361))

## <small>1.1.5 (2025-11-13)</small>

- style: improve display of main and vault-explorer grid area ([90ffd1b](https://github.com/JoRouquette/obsidian-vps-publish/commit/90ffd1b))
- chore: add content to dockerignore ([626c9f0](https://github.com/JoRouquette/obsidian-vps-publish/commit/626c9f0))
- chore: add content to dockerignore ([3557163](https://github.com/JoRouquette/obsidian-vps-publish/commit/3557163))
- chore(release): 1.1.5 [skip ci] ([a1808bd](https://github.com/JoRouquette/obsidian-vps-publish/commit/a1808bd))
- chore(release): 1.1.5 [skip ci] ([5d4fb78](https://github.com/JoRouquette/obsidian-vps-publish/commit/5d4fb78))
- fix: injection issue locally ([83f31eb](https://github.com/JoRouquette/obsidian-vps-publish/commit/83f31eb))
- fix: vault explorer style and navigation ([faca1d4](https://github.com/JoRouquette/obsidian-vps-publish/commit/faca1d4))
- refactor: update for improved file upload and explorer UI ([0871361](https://github.com/JoRouquette/obsidian-vps-publish/commit/0871361))

## <small>1.1.5 (2025-11-13)</small>

- fix: injection issue locally ([83f31eb](https://github.com/JoRouquette/obsidian-vps-publish/commit/83f31eb))
- fix: vault explorer style and navigation ([faca1d4](https://github.com/JoRouquette/obsidian-vps-publish/commit/faca1d4))
- chore: add content to dockerignore ([626c9f0](https://github.com/JoRouquette/obsidian-vps-publish/commit/626c9f0))
- chore: add content to dockerignore ([3557163](https://github.com/JoRouquette/obsidian-vps-publish/commit/3557163))
- chore(release): 1.1.5 [skip ci] ([5d4fb78](https://github.com/JoRouquette/obsidian-vps-publish/commit/5d4fb78))
- refactor: update for improved file upload and explorer UI ([0871361](https://github.com/JoRouquette/obsidian-vps-publish/commit/0871361))

## <small>1.1.5 (2025-11-12)</small>

- refactor: update for improved file upload and explorer UI ([0871361](https://github.com/JoRouquette/obsidian-vps-publish/commit/0871361))
- fix: injection issue locally ([83f31eb](https://github.com/JoRouquette/obsidian-vps-publish/commit/83f31eb))
- chore: add content to dockerignore ([626c9f0](https://github.com/JoRouquette/obsidian-vps-publish/commit/626c9f0))
- chore: add content to dockerignore ([3557163](https://github.com/JoRouquette/obsidian-vps-publish/commit/3557163))

## <small>1.1.4 (2025-11-11)</small>

- build: better docker ([e7ef3ae](https://github.com/JoRouquette/obsidian-vps-publish/commit/e7ef3ae))
- fix: site navigation throughout rendered markdown ([37ffbb0](https://github.com/JoRouquette/obsidian-vps-publish/commit/37ffbb0))
- Merge branch 'main' of https://github.com/JoRouquette/obsidian-vps-publish ([d242256](https://github.com/JoRouquette/obsidian-vps-publish/commit/d242256))
- chore: complete fix ([1085f2e](https://github.com/JoRouquette/obsidian-vps-publish/commit/1085f2e))

## <small>1.1.3 (2025-11-11)</small>

- fix: grid layout ([c447992](https://github.com/JoRouquette/obsidian-vps-publish/commit/c447992))

## <small>1.1.2 (2025-11-10)</small>

- fix: publish-frontend issues ([f761f1c](https://github.com/JoRouquette/obsidian-vps-publish/commit/f761f1c))
- Merge branch 'main' of https://github.com/JoRouquette/obsidian-vps-publish ([ef1350c](https://github.com/JoRouquette/obsidian-vps-publish/commit/ef1350c))
- chore: add favicon ([dde94b4](https://github.com/JoRouquette/obsidian-vps-publish/commit/dde94b4))

## <small>1.1.1 (2025-11-10)</small>

- fix: complete theming and grid ([ad07ee5](https://github.com/JoRouquette/obsidian-vps-publish/commit/ad07ee5))

## 1.1.0 (2025-11-10)

- feat: add theming and gridstyle ([53219e5](https://github.com/JoRouquette/obsidian-vps-publish/commit/53219e5))
- fix: docker and api routes ([9001a9f](https://github.com/JoRouquette/obsidian-vps-publish/commit/9001a9f))
- build: updating docker configuration ([e4b1617](https://github.com/JoRouquette/obsidian-vps-publish/commit/e4b1617))
- docs: update README ([1c492b5](https://github.com/JoRouquette/obsidian-vps-publish/commit/1c492b5))

## 1.0.0 (2025-11-10)

- ci: add semver and conventionnal commits ([fb0ba94](https://github.com/JoRouquette/obsidian-vps-publish/commit/fb0ba94))
- build!: software architecture changes ([9b3875a](https://github.com/JoRouquette/obsidian-vps-publish/commit/9b3875a))
- feat: add complete upload ([0485d9d](https://github.com/JoRouquette/obsidian-vps-publish/commit/0485d9d))
- feat: add docker integration ([f301843](https://github.com/JoRouquette/obsidian-vps-publish/commit/f301843))
- feat: add site index ([9281e0a](https://github.com/JoRouquette/obsidian-vps-publish/commit/9281e0a))
- feat: allow for complete overide of site structure ([fd8e1b7](https://github.com/JoRouquette/obsidian-vps-publish/commit/fd8e1b7))
- feat: better static site ([f24588b](https://github.com/JoRouquette/obsidian-vps-publish/commit/f24588b))
- docs: add README ([bfec9af](https://github.com/JoRouquette/obsidian-vps-publish/commit/bfec9af))
- test: add several tests ([91f603d](https://github.com/JoRouquette/obsidian-vps-publish/commit/91f603d))
- chore: initialize repository ([72b3934](https://github.com/JoRouquette/obsidian-vps-publish/commit/72b3934))

### BREAKING CHANGE

- The project structure has changed significantly.
  All backend code now resides in the `backend/` directory, and frontend
  code is in the root `src/` directory. Import paths, build scripts, and
  deployment processes must be updated accordingly.
