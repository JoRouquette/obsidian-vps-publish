# Révisions de publication : bascule atomique et retour arrière

Statut : conception validée, **pas encore implémentée**. Elle a été relue sur le code de la pile qui précède ces travaux (décembre 2026). Rien de ce qui suit n'a été exécuté.

## Objectif et contraintes

Une publication ne doit jamais être servie à moitié, et l'administrateur doit pouvoir revenir à l'une des dernières publications en un geste.

- `/content` est un volume Docker : le point de montage ne peut pas être remplacé par un lien.
- Les assets vivent dans `ASSETS_ROOT`, souvent sur un autre montage que `CONTENT_ROOT`. Un seul `rename` ne peut pas basculer deux volumes.
- La promotion supprime les assets obsolètes : revenir en arrière sur le contenu seul servirait des pages sans leurs assets. Contenu et assets sont versionnés ensemble.
- Le disque est limité : pas de copie complète par révision quand un lien physique suffit.

## Disposition

| Option                                        | Verdict                                                                               |
| --------------------------------------------- | ------------------------------------------------------------------------------------- |
| Lien symbolique `current` remplacé            | Écartée : impossible sur un point de montage, et deux liens ne basculent pas ensemble |
| Fichier pointeur et racines résolues          | **Retenue**                                                                           |
| Copie de la nouvelle publication sur la place | Écartée : c'est le risque actuel                                                      |

```text
$CONTENT_ROOT/.revisions/<id>/          pages, manifeste, version de contenu, index de recherche, rétroliens
$ASSETS_ROOT/.revisions/<id>/           assets de la même révision
$CONTENT_ROOT/.revisions/current.json   { "revision": "<id>", "switchedAt": "...", "schemaVersion": 1 }
```

- `<id>` est le `contentRevision` produit par la finalisation. C'est un identifiant aléatoire : il se compare par égalité, jamais par ordre. L'ordre vient de `switchedAt` et d'un `meta.json` par révision (date, session, nombre de pages).
- `current.json` est la seule source de vérité. La bascule est un seul `rename` de ce fichier, quel que soit le nombre de montages.
- Le serveur garde l'identifiant courant en mémoire et le met à jour juste après le `rename`, sous le mutex de promotion. Les racines de `/content` et `/assets` sont résolues à chaque requête.
- `.revisions` n'est jamais exposé par les routes publiques : un test demande directement `/content/.revisions/...` et `/assets/.revisions/...`.

## Ce qui reste hors des révisions

`.admin` (historique de finalisation), `.staging`, `.session-notes` et les sessions (`SESSIONS_ROOT`) restent à leur place actuelle.

## Construction d'une révision

1. Écrire le fichier d'intention `{ sessionId, baseRevision, targetRevision }` avant la première copie.
2. Construire la révision dans `.revisions/<id>.building`, jamais dans la révision courante.
3. Relier les fichiers inchangés par lien physique depuis la révision précédente, écrire les autres. Un essai au démarrage, dans chaque volume, dit si les liens physiques sont disponibles ; sinon copie, avec un avertissement.
4. Produire manifeste, version de contenu, index de recherche et rétroliens dans la révision en construction.
5. Renommer le dossier en `<id>`, puis, si `baseRevision` est toujours la révision courante, écrire `current.json.tmp`, synchroniser sur disque et renommer sur `current.json`.
6. Invalider les caches, puis supprimer les révisions au-delà de `REVISIONS_KEEP`.

**Règle d'écriture.** Sous liens physiques, deux révisions partagent le même fichier sur disque. Tout écrivain remplace le fichier (fichier temporaire puis `rename`), il ne le modifie jamais en place : sinon il altère aussi les anciennes révisions. Plusieurs écritures actuelles (pages HTML, index, copies d'assets) sont en place et doivent changer.

## Arrêt en cours de route

| Arrêt                               | État au redémarrage              | Reprise                                                                |
| ----------------------------------- | -------------------------------- | ---------------------------------------------------------------------- |
| Avant le renommage du dossier       | `.building` orphelin             | Supprimé, d'après le fichier d'intention                               |
| Entre le dossier et le pointeur     | Révision complète non référencée | Bascule seulement si `baseRevision` est la courante, sinon suppression |
| Après le pointeur, avant les caches | Nouvelle publication servie      | Caches reconstruits                                                    |
| Pendant le nettoyage                | Révisions en trop                | Nettoyage repris ; jamais la courante ni la précédente                 |

Critère d'acceptation central : un test injecte un arrêt entre chaque paire d'étapes, et vérifie que l'ancienne publication reste servie tant que le pointeur n'a pas changé.

## Lecteurs à adapter

Les lecteurs de `contentRoot` et `assetsRoot` passent d'abord par une abstraction `PublishedRoots`, sans changement de comportement. La résolution d'une révision se branche ensuite à cet endroit.

- Service statique `/content` et `/assets`, SSR et son cache.
- Version de contenu, manifeste, index de recherche, rétroliens.
- Promotion, finalisation, stockage et chemins des assets.
- Validation des liens, détection des changements de slug, tableau de bord.
- `scripts/backup.mjs` : il copierait chaque révision en entier, sans les liens physiques. Il faudra sauvegarder la révision courante et le pointeur.

## Rétention

`REVISIONS_KEEP` vaut 3 par défaut : la courante et les deux précédentes. À 1, le retour arrière n'est plus possible et l'interface le dit. La purge ne supprime jamais la révision courante ni la précédente, quel que soit leur âge.

## Migration

1. Au premier démarrage avec `REVISIONS_ENABLED=true`, sans pointeur, la publication actuelle devient la révision initiale par déplacement de ses fichiers, dans chaque volume.
2. Le pointeur est écrit en dernier. Un arrêt avant laisse une migration que le démarrage suivant reprend.
3. `REVISIONS_ENABLED=false` ramène la révision courante à la racine et supprime le pointeur. Les anciennes révisions restent sur disque.
4. Répéter la migration sur une copie des données avant tout déploiement.

## Retour arrière

Routes admin : liste des révisions, consultation en lecture seule d'une révision (sans bascule), retour arrière par écriture de `current.json` sous le même mutex que la promotion, puis invalidation des caches. L'opération est journalisée, confirmée dans l'interface et protégée par le cookie et le jeton CSRF. Elle est refusée pendant qu'une finalisation tourne.

Un montage réseau peut ne pas garantir l'atomicité de `rename` : un volume local est recommandé.
