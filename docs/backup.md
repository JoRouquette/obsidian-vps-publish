# Sauvegarde et restauration

`scripts/backup.mjs` sauvegarde les données d'un déploiement et les restaure. Il demande Node 22 ou plus, sans dépendance, et s'exécute sur l'hôte, sur les dossiers montés dans le conteneur.

## Ce qui est sauvegardé

| Option       | Contenu                                                                                   |
| ------------ | ----------------------------------------------------------------------------------------- |
| `--content`  | `CONTENT_ROOT` : pages, manifeste, index et historique de finalisation (`.admin/`)        |
| `--assets`   | `ASSETS_ROOT` : images et fichiers publiés                                                |
| `--sessions` | `SESSIONS_ROOT` : sessions de publication et jetons admin révoqués                        |
| `--config`   | Un fichier de configuration (`docker-compose.yml`, `.env`), à répéter pour chaque fichier |

> La sauvegarde contient les secrets des fichiers passés à `--config`. Gardez-la hors du dépôt et de tout dossier servi par le web, et chiffrez-la avant de la copier ailleurs. Sous Linux, le dossier créé n'est lisible que par son propriétaire.

Si `ADMIN_REVOKED_TOKENS_FILE` place les jetons révoqués hors de `SESSIONS_ROOT`, ajoutez ce fichier avec `--config`. Après une restauration, recopiez-le à son emplacement : sinon les jetons révoqués redeviennent valides jusqu'à leur expiration.

Avec `REVISIONS_ENABLED`, seule la révision servie au début de la sauvegarde est copiée, avec son pointeur. Les autres révisions, qui sont de l'historique, ne sont pas sauvegardées. Si la révision servie est supprimée pendant la copie, la sauvegarde échoue : relancez-la.

## Sauvegarder

Copiez `scripts/backup.mjs` sur l'hôte, dans le dossier du déploiement. Arrêtez le serveur pendant la copie : une publication en cours donnerait une sauvegarde incohérente.

```bash
cd /srv/apps/<app>
docker compose stop
node backup.mjs backup --content content --assets assets --sessions sessions \
  --config docker-compose.yml --out /srv/backups/<app>
docker compose start
```

La sauvegarde refuse un `--content` sans aucun fichier, le plus souvent un mauvais chemin ; pour un site réellement vide, ajoutez `--allow-empty yes`.

Chaque exécution crée un dossier daté avec un `backup-manifest.json` qui liste chaque fichier et son empreinte SHA-256. Un dossier qui finit par `.partial` vient d'une sauvegarde interrompue et ne sert à rien.

## Vérifier

```bash
node backup.mjs verify --from /srv/backups/<app>/<date>
```

## Restaurer

Les dossiers de destination doivent être vides ou absents : le script n'écrase rien. Il vérifie toute la sauvegarde avant d'écrire.

```bash
old=$(date +%Y%m%d-%H%M%S)
node backup.mjs verify --from /srv/backups/<app>/<date> &&
docker compose stop &&
mv content "content.old-$old" && mv assets "assets.old-$old" && mv sessions "sessions.old-$old" &&
node backup.mjs restore --from /srv/backups/<app>/<date> \
  --content content --assets assets --sessions sessions --config-out restored-config &&
docker compose start &&
curl -fsS --retry 30 --retry-delay 2 --retry-all-errors http://127.0.0.1:3000/health
```

La suite s'arrête à la première erreur et ne redémarre pas le service sur des données incomplètes. Pour revenir en arrière, supprimez les dossiers restaurés et renommez les dossiers `.old-*`.

Les fichiers restaurés appartiennent à l'utilisateur qui lance le script. L'image Docker corrige les droits des volumes au démarrage quand le conteneur démarre en root ; sinon, appliquez `chown` à l'utilisateur du conteneur avant de redémarrer.

Comparez `restored-config/` avec la configuration en place avant de la remplacer, puis supprimez ce dossier : il contient des secrets. Supprimez les dossiers `.old-*` une fois le site vérifié.
