# Publier des Bases Obsidian

## Objectif

Publier un fichier `.base` comme une page du site : un tableau par vue table, avec les liens vers les notes publiées.

## Configuration

- **Obsidian 1.16.2 ou plus récent**, avec le module principal **Bases** activé. Sur une version plus ancienne, le reste du plugin fonctionne, l'interrupteur est grisé et la liste est masquée.
- **Publier les bases** : interrupteur des réglages principaux, désactivé par défaut.
- **Liste des bases** : sur la page Connexion de chaque VPS. La base doit être dans un dossier publié sur ce VPS.

La page suit la route du fichier : `dossier/Livres.base` donne la page `livres` de ce dossier.

## Ce que porte la page

- Toutes les vues `table`, sous leur nom. Les vues liste, cartes et autres sont signalées et ignorées.
- Les colonnes, leurs noms affichés, les filtres, le tri, le groupement, l'ordre et le masquage des groupes, la limite. Pas de résumés de colonnes.
- La limite s'applique **après** le retrait des notes non publiées.
- `this` désigne le fichier `.base`.
- Cases à cocher : ✓ et ✗. Dates : `AAAA-MM-JJ`. Groupe sans valeur : « — ».

## Ce qui est retiré

- Les lignes des notes qui ne sont pas publiées sur ce VPS.
- Les liens vers une note non publiée, libellé compris, y compris dans une clé de groupe.
- Les colonnes et groupements des propriétés exclues, les tags exclus, les colonnes et les groupements sur `file.path` et `file.folder`.
- Dans le texte d'une cellule : commentaires, balises HTML, images et embeds. Les règles de nettoyage du dossier s'appliquent à chaque valeur.
- Les liens `obsidian:`, `file:`, `app:` et les chemins locaux écrits en lien, libellé compris. Seuls les liens `http`, `https` et `mailto` gardent leur libellé.
- **Toute la valeur**, au moindre doute : un lien que le plugin ne sait pas lire (crochets imbriqués, adresse avec espace ou parenthèses doubles), un lien HTML local ou un chemin local écrit en texte (`C:\…`, `/home/…`, `/Users/…`, `~/…`). Un chemin relatif au coffre écrit en texte reste publié.
- Les noms de vues et de colonnes passent par le même nettoyage.
- Un lien sans dossier qui viserait deux notes de même nom devient du texte. La colonne `file.name` mène à sa note, sauf si le nom contient `#` ou `?` : elle reste alors du texte.

## Limites

- **Une formule peut faire sortir une valeur privée** : une formule qui lit une autre note (`asFile`, `file(…)`, `backlinks`, `links`) ou une propriété exclue écrit du texte que le plugin ne sait pas rattacher à sa source.
- Les colonnes `file.tags` et `file.links` viennent de l'index d'Obsidian, qui lit aussi les passages `^no-publishing` : un tag écrit seulement là peut sortir s'il n'est pas dans les tags exclus.
- Un titre privé écrit à la main dans une propriété texte d'une note publiée est publié.
- Un tri sur une propriété exclue laisse l'ordre des lignes en dire un peu.
- Une erreur de filtre sur un fichier l'écarte sans que le plugin puisse le savoir : la page montre ce qu'Obsidian montre.
- **Retour arrière** : revenir à une [révision](../revisions.md) antérieure peut rétablir une donnée devenue privée depuis.

## Vue « Export VPS »

Le plugin enregistre un type de vue « Export VPS » pour lire les résultats. Il apparaît dans le menu des vues d'une base ; il n'est pas à choisir à la main.

## Dépannage

Une base en échec est **retirée du site** ; la publication continue et le rapport donne la raison.

| Raison dans le rapport                                 | Que faire                                                                |
| ------------------------------------------------------ | ------------------------------------------------------------------------ |
| Pas dans un dossier publié                             | Déplacer le fichier, ou publier son dossier                              |
| Fichier introuvable                                    | Corriger la liste des bases                                              |
| Illisible, format non reconnu                          | Ouvrir la base dans Obsidian et corriger sa syntaxe                      |
| Aucune vue table                                       | Ajouter une vue table                                                    |
| Module Bases désactivé                                 | L'activer, puis redémarrer Obsidian                                      |
| Obsidian 1.16.2 requis                                 | Mettre Obsidian à jour                                                   |
| Indexation non terminée, coffre modifié, délai dépassé | Attendre la fin de l'indexation ou de la synchronisation, puis republier |
| Adresse déjà prise                                     | Renommer le fichier `.base`                                              |

Une adresse est prise dès qu'une note du même dossier publié porte le même nom, même dans un sous-dossier.

Les réserves (formule en erreur, vue ignorée, version non vérifiée) s'affichent dans la fenêtre de résultat.

Un interrupteur désactivé retire les pages de bases à la publication suivante. L'aperçu avant publication les montre comme supprimées. Exception : s'il ne reste aucune note ni base à publier, la publication s'arrête sans rien envoyer et les pages restent en ligne.

## Références

- `apps/obsidian-vps-publish/src/lib/bases/` : lecture des vues dans Obsidian
- `libs/core-application/src/lib/bases/` : filtrage, nettoyage et page
