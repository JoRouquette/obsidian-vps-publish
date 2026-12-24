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

Si `ADMIN_REVOKED_TOKENS_FILE` place les jetons révoqués hors de `SESSIONS_ROOT`, ajoutez ce fichier avec `--config`.

## Sauvegarder

Arrêtez le serveur pendant la copie : une publication en cours donnerait une sauvegarde incohérente.

```bash
cd /srv/apps/<app>
docker compose stop
node backup.mjs backup --content content --assets assets --sessions sessions \
  --config docker-compose.yml --out /srv/backups/<app>
docker compose start
```

Chaque exécution crée un dossier daté avec un `backup-manifest.json` qui liste chaque fichier et son empreinte SHA-256. Un dossier qui finit par `.partial` vient d'une sauvegarde interrompue et ne sert à rien.

## Vérifier

```bash
node backup.mjs verify --from /srv/backups/<app>/<date>
```

## Restaurer

Les dossiers de destination doivent être vides ou absents : le script n'écrase rien. Il vérifie toute la sauvegarde avant d'écrire.

```bash
docker compose stop
mv content content.old && mv assets assets.old && mv sessions sessions.old
node backup.mjs restore --from /srv/backups/<app>/<date> \
  --content content --assets assets --sessions sessions --config-out restored-config
docker compose start
curl -fsS http://127.0.0.1:3000/health
```

Comparez `restored-config/` avec la configuration en place avant de la remplacer. Supprimez les dossiers `.old` une fois le site vérifié.
