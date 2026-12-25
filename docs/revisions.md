# Révisions de publication : bascule atomique et retour arrière

Statut : implémentée, désactivée par défaut (`REVISIONS_ENABLED`). Le texte qui suit est la conception ; là où le code s'en écarte, la section [Écarts de l'implémentation](#écarts-de-limplémentation) fait foi. Rien n'a été exécuté en production.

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
$CONTENT_ROOT/.revisions/current.json   { "revision": "<id>", "previousRevision": "<id>", "switchedAt": "...", "schemaVersion": 1 }
```

- `<id>` est le `contentRevision` produit par la finalisation. C'est un identifiant aléatoire : il se compare par égalité, jamais par ordre. L'ordre vient de la date de création inscrite dans le `meta.json` de chaque révision ; `previousRevision` dit laquelle était servie avant.
- Un identifiant reçu d'une requête ou relu du disque n'entre dans un chemin qu'après contrôle : format UUID, appartenance aux révisions complètes, confinement (`resolveWithinRoot`).
- `current.json` est la seule source de vérité. La bascule est un seul `rename` de ce fichier, quel que soit le nombre de montages. Il porte aussi un champ `state` : `active`, `disabled` (publication revenue à la racine) ou `empty` (après une purge). Il n'est jamais supprimé tant que `.revisions` existe.
- Le serveur garde l'identifiant courant en mémoire et le met à jour juste après le `rename`, sous le mutex de promotion. Les racines sont résolues à chaque requête ; une opération qui lit plusieurs fichiers (rendu, tableau de bord, contrôle des liens) capture l'identifiant une seule fois. Entre deux requêtes d'un même navigateur, un mélange reste possible jusqu'au rechargement.

### Non-exposition

`.revisions` n'est jamais servi par les routes publiques. `/content` refuse déjà les entrées pointées (`dotfiles: 'ignore'`), mais pas `/assets`, qui ne contrôle que le dernier segment : la même option doit y être posée, que les révisions soient activées ou non. Elle protège aussi `.staging`. Les tests demandent directement `/content/.revisions/...`, `/assets/.revisions/...` et `/assets/.staging/...`, y compris avec des points encodés (`%2e`).

## Ce qui reste hors des révisions

`.admin` (historique de finalisation), `.staging`, `.session-notes` et les sessions (`SESSIONS_ROOT`) restent à leur place actuelle.

## Construction d'une révision

Le mutex de promotion est tenu de la lecture de la révision de base jusqu'à la fin de la purge : une seule révision se construit à la fois.

1. Lire la révision courante. Si la session porte une `baseRevision` différente, la finalisation est refusée comme aujourd'hui ; sans `baseRevision`, la base est la révision lue ici.
2. Écrire le fichier d'intention de la session `{ sessionId, baseRevision, targetRevision }` avant la première copie. Il y en a un par session.
3. Construire la révision dans `.revisions/<id>.building`, dans chaque volume, jamais dans la révision courante.
4. Relier les fichiers inchangés par lien physique depuis la base, écrire les autres. Un essai au démarrage, dans chaque volume, dit si les liens physiques sont disponibles ; sinon copie, avec un avertissement.
5. Produire manifeste, version de contenu, index de recherche et rétroliens dans la révision en construction.
6. Synchroniser sur disque les nouveaux fichiers et leurs dossiers, renommer les deux dossiers en `<id>`, puis écrire **en dernier** le marqueur de complétude `meta.json` (nombre de fichiers de chaque volume). Une révision sans marqueur valide n'est ni servie ni restaurable.
7. Écrire `current.json.tmp`, synchroniser, renommer sur `current.json`, synchroniser le dossier parent.
8. Invalider les caches, puis supprimer les révisions au-delà de `REVISIONS_KEEP`, en retirant d'abord leur marqueur.

**Règle d'écriture.** Sous liens physiques, deux révisions partagent le même fichier sur disque. Tout écrivain remplace le fichier (fichier temporaire puis `rename`), il ne le modifie jamais en place : sinon il altère aussi les anciennes révisions. Plusieurs écritures actuelles (pages HTML, index, copies d'assets) sont en place et doivent changer.

**Parcours destructifs.** Tout parcours qui supprime (synchronisation des assets, nettoyage de la racine) ignore `.revisions`, même révisions désactivées. Ce garde est livré avec `PublishedRoots`, avant la première révision : aujourd'hui, la synchronisation des assets n'exclut que `.staging` et effacerait les assets de toutes les révisions.

La purge de maintenance (`/api/maintenance/cleanup`) passe sous le même mutex. Elle écrit d'abord `state: empty` dans le pointeur, remet à zéro l'état en mémoire, puis supprime les révisions des deux volumes ; interrompue, elle reprend au démarrage.

## Arrêt en cours de route

| Arrêt                                  | État au redémarrage              | Reprise                                                                |
| -------------------------------------- | -------------------------------- | ---------------------------------------------------------------------- |
| Avant le marqueur de complétude        | Révision incomplète              | Supprimée dans les deux volumes, d'après le fichier d'intention        |
| Entre le marqueur et le pointeur       | Révision complète non référencée | Bascule seulement si `baseRevision` est la courante, sinon suppression |
| Après le pointeur, avant la fin du job | Nouvelle publication servie      | Job marqué terminé sans reconstruction, caches reconstruits            |
| Pendant le nettoyage                   | Révisions en trop                | Nettoyage repris ; jamais la courante ni la précédente                 |

La reprise des finalisations interrompues, qui existe déjà, suit ces règles : si `current.json` désigne la cible, elle ne reconstruit rien ; elle n'écrase jamais une révision complète. L'intention est marquée `switched` dès que le pointeur a basculé, et un retour arrière marque `cancelled` celles qui attendent. Une intention marquée solde son job sans reconstruire ni supprimer de révision ; elle n'est effacée qu'avec le job. Un rejeu ne republie donc pas ce qui vient d'être retiré.

Un `current.json` absent ou illisible alors que `.revisions` contient des révisions, sans journal de migration en cours, est une erreur : le serveur refuse de publier et de purger, et la signale. Il ne la traite pas comme une première installation.

Critère d'acceptation central : un test injecte un arrêt entre chaque paire d'étapes, reprise des jobs comprise, et vérifie que l'ancienne publication reste servie tant que le pointeur n'a pas changé.

## Lecteurs à adapter

Les lecteurs de `contentRoot` et `assetsRoot` passent d'abord par une abstraction `PublishedRoots`, sans changement de comportement. La résolution d'une révision se branche ensuite à cet endroit.

- Service statique `/content` et `/assets`, SSR et son cache.
- Version de contenu, manifeste, index de recherche, rétroliens.
- Promotion, finalisation, stockage et chemins des assets.
- Validation des liens, détection des changements de slug, tableau de bord.
- `scripts/backup.mjs` : il copierait chaque révision en entier, sans les liens physiques. Il faudra sauvegarder la révision courante et le pointeur.

## Sauvegarde

`scripts/backup.mjs` tourne hors du serveur et ne peut pas prendre son mutex : il lit le pointeur une fois, copie cette révision dans les deux volumes, échoue si elle disparaît ou perd son marqueur, et écrit ce pointeur dans la sauvegarde. La restauration est testée.

## Rétention

`REVISIONS_KEEP` vaut 3 par défaut : la courante et les deux précédentes. C'est un entier supérieur ou égal à 1, toute autre valeur est refusée au démarrage. À 1, aucune précédente n'est gardée : le retour arrière n'est pas possible et l'interface le dit. Au-delà, la purge ne supprime jamais la courante ni `previousRevision`, quel que soit leur âge.

## Migration

1. Au démarrage avec `REVISIONS_ENABLED=true`, sans `.revisions` ou avec un pointeur `disabled` ou `empty`, la publication actuelle devient la révision initiale par déplacement de ses fichiers, dans chaque volume. `.admin`, `.staging` et `.session-notes` restent en place.
2. Un journal de migration (identifiant, sens, liste des entrées) est écrit avant le premier déplacement. La reprise le relit et termine l'opération ; le serveur ne sert rien pendant ce temps. Les finalisations en attente sont soldées avant.
3. Le pointeur est écrit en dernier.
4. `REVISIONS_ENABLED=false` ramène la révision courante à la racine avec le même journal, puis écrit `state: disabled` dans le pointeur. Les anciennes révisions restent sur disque ; une réactivation repart de la racine, par une nouvelle migration.
5. **Avant de revenir à une image antérieure** : sauvegarder, désactiver les révisions avec l'image qui les connaît, puis déplacer `.revisions` hors de `CONTENT_ROOT` et de `ASSETS_ROOT`. Une ancienne image lirait une racine vide sans la désactivation ; si `.revisions` restait en place, elle en exposerait les assets, les effacerait ou les modifierait.
6. Répéter la migration sur une copie des données avant tout déploiement.

## Retour arrière

Routes admin : liste des révisions, consultation en lecture seule d'une révision (sans bascule), retour arrière par écriture de `current.json` sous le même mutex que la promotion, puis invalidation des caches. L'opération est journalisée, confirmée dans l'interface et protégée par le cookie et le jeton CSRF. Elle est refusée pendant qu'une finalisation tourne, et pour une révision sans marqueur valide.

La consultation applique les mêmes en-têtes que les routes publiques (bac à sable CSP, `nosniff`), plus `no-store` : un HTML ou un SVG ancien ne doit pas s'exécuter avec la session admin.

Un retour arrière donne une nouvelle version de cache (identifiant et `switchedAt`), vide le cache SSR et prévient les abonnés.

### Limites connues

- **Un retour arrière remet en ligne ce qui avait été retiré depuis**, y compris une note dépubliée pour de bonnes raisons. La confirmation le dit. La publication suivante depuis le coffre annule le retour arrière.
- Un contenu retiré reste sur disque tant qu'une révision conservée le contient. Pour l'effacer : publier jusqu'à dépasser `REVISIONS_KEEP`, ou lancer la purge de maintenance puis republier.
- Les caches des navigateurs et des intermédiaires (assets, service worker, redirections permanentes) peuvent encore montrer l'ancien état quelque temps.

Un montage réseau peut ne pas garantir l'atomicité de `rename` : un volume local est recommandé.

## Écarts de l'implémentation

- Le marqueur est `$CONTENT_ROOT/.revisions/<id>.meta.json`, à côté de la révision et non dedans, pour ne pas être servi par `/content`. Il porte l'identifiant, la date de création et le nombre de fichiers par volume ; une révision qui en a perdu n'est plus proposée au retour arrière.
- Le fichier d'intention `intent-<session>.json` porte `targetRevision` et `status`. La `baseRevision` reste lue sur la session.
- Il n'y a pas d'essai des liens physiques au démarrage : un lien refusé est remplacé par une copie, avec un avertissement dans le journal.
- Le journal de migration porte le sens et l'identifiant. La liste des entrées est relue sur le disque à la reprise. La migration s'exécute avant que le serveur écoute.
- La version de cache après un retour arrière est celle du manifeste de la révision servie, comme après une publication.
- **Activez ou désactivez les révisions sans publication en attente.** La migration ne solde pas les finalisations interrompues. L'activation est refusée si une promotion a été coupée ; la désactivation ne l'est pas, et une finalisation coupée après la bascule peut être annoncée en échec alors qu'elle est servie.
- Le tableau de bord ne fige pas la révision pendant son calcul : une bascule simultanée peut fausser un diagnostic jusqu'au rafraîchissement.
- **Image antérieure.** Désactivez les révisions avant de revenir à une version qui les ignore. Sinon elle publie dans les racines de base, et le serveur refuse ensuite de démarrer : gardez la publication voulue, puis déplacez l'autre.
- Les dossiers d'une révision sont synchronisés (`fsync`) avant la bascule, là où le système le permet.
- Une révision construite mais jamais servie (arrêt ou retour arrière avant la bascule) est supprimée au démarrage.
- Une migration qui échoue de façon répétée (droits, disque plein, point de montage) se répare à la main.
