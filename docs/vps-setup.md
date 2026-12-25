# Déployer sur un VPS (guide de référence)

> **English version:** [docs/en/vps-setup.md](./en/vps-setup.md)

## Objectif

Déployer la stack auto-hébergée (API + site) sur un VPS, prête à recevoir les publications du plugin Obsidian **Publish to VPS**. Ce guide décrit l'architecture de référence utilisée par le déploiement d'origine du projet : un nginx natif en frontal TLS, le conteneur applicatif lié à la loopback, et des mises à jour automatiques via Watchtower.

**Audience** : ops / self-hosters. Pour le contenu de l'image et ses variables, voir [Docker](./docker.md).

## Quand l'utiliser

- Première installation du serveur qui recevra vos publications Obsidian.
- Remise à plat d'un déploiement existant sur un pattern éprouvé.

## Concepts clés — architecture de référence

```
Internet
  │  443 (TLS Let's Encrypt) / 80 (redirection 301)
  ▼
nginx natif (vhost publish.example.com)
  │  proxy_pass → 127.0.0.1:3000 (loopback uniquement)
  ▼
Conteneur obsidian-vps-publish  (API Node + SPA Angular)
  ├── volume ./content  → /content   (HTML rendu + manifestes)
  └── volume ./assets   → /assets    (images et fichiers publiés)
```

Principes :

- **Le conteneur n'expose jamais de port public** : il écoute sur `127.0.0.1:3000`, seul nginx est exposé (80/443). Aucun port applicatif à ouvrir dans le pare-feu.
- **Un dossier par application** sous `/srv/apps/<app>/` (compose + volumes côte à côte).
- **TLS terminé par nginx** avec des certificats Let's Encrypt renouvelés par certbot.
- **Mises à jour d'image automatiques** (optionnel) avec Watchtower.

## Prérequis

- Un VPS Linux (testé sur Ubuntu, fonctionne sur Debian) avec accès SSH et sudo.
- Un nom de domaine avec un enregistrement `A` (ex. `publish.example.com`) pointant vers l'IP du VPS.
- Docker + le plugin compose, nginx et certbot installés :

  ```bash
  sudo apt update
  sudo apt install -y docker.io docker-compose-v2 nginx certbot python3-certbot-nginx
  ```

## Dimensionnement et bornes d'envoi

VPS recommandé : **4 vCPU, 8 Go de RAM, 20 Go de disque**. C'est une recommandation, jamais une exigence : le serveur fonctionne sur plus petit, à condition d'abaisser les bornes ci-dessous.

Le plugin envoie chaque lot de notes ou d'assets compressé (gzip) et découpé en morceaux (_chunks_) d'environ 512 Kio. Le serveur garde ces morceaux en mémoire jusqu'au dernier, puis les assemble et les décompresse. Cinq variables d'environnement bornent cette mémoire (`0` désactive une borne) :

- `UPLOAD_MAX_CHUNKS_PER_UPLOAD` (défaut `200`) : nombre de morceaux qu'un envoi peut annoncer ; au-delà, l'envoi est refusé (413).
- `UPLOAD_MAX_BYTES_PER_UPLOAD` (défaut 512 Mio) : taille compressée qu'un envoi peut annoncer ; au-delà, l'envoi est refusé (413).
- `UPLOAD_MAX_INFLIGHT_BYTES_PER_SESSION` (défaut 1 Gio) : octets compressés en cours de réception pour une session ; au-delà, un nouvel envoi attend son tour.
- `UPLOAD_MAX_INFLIGHT_BYTES_TOTAL` (défaut 1 Gio) : octets compressés en cours de réception, toutes sessions confondues ; au-delà, un nouvel envoi attend son tour.
- `UPLOAD_MAX_DECOMPRESSED_BYTES` (défaut 256 Mio = `268435456`) : taille décompressée d'un envoi ; au-delà, l'envoi est refusé (protège des archives à fort taux de compression). Ne pas la monter à 512 Mio ou plus : le texte décompressé dépasserait la limite de chaîne de V8.

Les valeurs s'expriment en octets (512 Mio = `536870912`, 1 Gio = `1073741824`). Un envoi qui attend ne perd rien : il reprend dès qu'un envoi en cours se termine ou expire (10 minutes sans fin d'envoi).

Repères :

- La taille maximale d'un envoi est le plus petit de `UPLOAD_MAX_BYTES_PER_UPLOAD` et de `UPLOAD_MAX_CHUNKS_PER_UPLOAD` × 512 Kio. Le plus gros asset publié doit tenir dans les deux, ainsi que dans `MAX_ASSET_SIZE_BYTES`.
- La mémoire de pointe d'un envoi vaut environ deux fois sa taille compressée plus trois fois sa taille décompressée. Garder `UPLOAD_MAX_INFLIGHT_BYTES_TOTAL` vers un huitième de la RAM du VPS.
- Les bornes en vol ne refusent qu'un envoi plus gros qu'elles à lui seul : les abaisser ralentit les publications concurrentes sans les faire échouer.

Réglages suggérés selon la RAM du VPS (par envoi, en vol par session et au total, décompressé) :

- 1 Go : 64 Mio, 128 Mio, 128 Mio, 64 Mio.
- 2 Go : 128 Mio, 256 Mio, 256 Mio, 128 Mio.
- 4 Go : 256 Mio, 512 Mio, 512 Mio, 256 Mio.
- 8 Go (recommandé) : les défauts, 512 Mio, 1 Gio, 1 Gio, 256 Mio.
- 16 Go et plus : 1 Gio, 2 Gio, 2 Gio, 256 Mio (la borne décompressée reste à 256 Mio).

`UPLOAD_MAX_CHUNKS_PER_UPLOAD` se règle sur la taille du plus gros envoi attendu : environ deux morceaux par Mio.

## Configuration

### 1. Arborescence et clé d'API

```bash
sudo mkdir -p /srv/apps/personal-publish/{content,assets}
cd /srv/apps/personal-publish
# Générer une clé d'API forte (à reporter dans le plugin Obsidian) :
openssl rand -base64 32
```

### 2. `docker-compose.yml`

`/srv/apps/personal-publish/docker-compose.yml` (adapté de [`docker-compose.prod.yml`](../docker-compose.prod.yml) — voir ce fichier pour la liste complète des variables) :

```yaml
services:
  personal-publish:
    image: jorouquette/obsidian-vps-publish:latest
    pull_policy: always
    restart: unless-stopped
    ports:
      - '127.0.0.1:3000:3000' # loopback uniquement — jamais 0.0.0.0
    environment:
      NODE_ENV: 'production'
      PORT: '3000'
      CONTENT_ROOT: /content
      ASSETS_ROOT: /assets
      SESSIONS_ROOT: /sessions
      UI_ROOT: /ui
      API_KEY: 'REMPLACER_PAR_LA_CLE_GENEREE'
      BASE_URL: https://publish.example.com
      ALLOWED_ORIGINS: https://publish.example.com,app://obsidian.md
      SITE_NAME: 'Mon site'
      AUTHOR: 'Votre nom'
      LOGGER_LEVEL: 'warn'
    volumes:
      - ./content:/content
      - ./assets:/assets
      - ./sessions:/sessions # hors de /content, qui est servi publiquement
```

> Pour donner une clé à chaque appareil et pouvoir en révoquer une seule, déclarez `API_KEYS` (voir [l'architecture](./architecture.md)) ; `API_KEY` peut alors être retirée.
> `BASE_URL` doit être une URL absolue valide : c'est l'origine de confiance du rendu SSR (sans elle, l'origine vient de l'en-tête `Host`, qui est forgeable).
> Si vous activez le tableau de bord admin (`ADMIN_USERNAME_HASH`, `ADMIN_PASSWORD_HASH`), ajoutez aussi `ADMIN_SESSION_SECRET` (32 caractères aléatoires ou plus, par exemple `openssl rand -base64 48`). Sans lui, une clé aléatoire est générée à chaque démarrage et les sessions admin ne survivent pas à un redémarrage.
> Derrière caddy, réglez `TRUST_PROXY=1` (nombre de proxys de confiance, 0 par défaut) : la limite de tentatives de connexion admin est par IP cliente, et sans ce réglage tous les clients partagent la même limite (`req.ip` est alors le proxy). Ne mettez pas plus de sauts que de proxys réels : l'en-tête `X-Forwarded-For` serait forgeable. Les jetons admin révoqués (déconnexion) sont conservés dans `_admin-revoked-tokens.json` du dossier `SESSIONS_ROOT` (réglable avec `ADMIN_REVOKED_TOKENS_FILE`) et survivent à un redémarrage.
> La session admin est un cookie `HttpOnly; SameSite=Strict` limité au chemin `ADMIN_API_PATH`, `Secure` en production (`NODE_ENV=production`) ; l'interface ne voit jamais le jeton. L'interface admin exige donc HTTPS en production : en HTTP simple, le navigateur rejette le cookie et la connexion ne tient pas. Les requêtes admin modifiantes (POST, PUT, PATCH, DELETE) authentifiées par ce cookie doivent porter l'en-tête `X-Admin-CSRF`, sinon elles sont refusées (403). Le jeton `Authorization: Bearer` pour les scripts est désactivé par défaut : `ADMIN_BEARER_SCRIPTS_ENABLED=true` le réactive, et le login renvoie alors aussi le jeton dans sa réponse. Une interface admin d'une version précédente ne fonctionne plus avec ce serveur : l'admin et le serveur sont livrés dans la même image.
> Le flux de finalisation (SSE) s'ouvre avec un ticket à usage unique, obtenu par `POST /api/session/:sessionId/finalization/ticket` (clé API), valable 30 s et envoyé dans l'en-tête `Authorization: Bearer` : plus aucun jeton dans l'URL. Le flux dure 15 minutes au plus, ou jusqu'à la fin du job. Un plugin d'une version précédente, qui attend un jeton signé, n'en reçoit plus et retombe sur l'interrogation du statut sans ouvrir le flux ; toute requête `?token=` reçoit 401 ; `ADMIN_LEGACY_STREAM_TOKEN=true` le sert encore (défaut `false`), avec un `warn` journalisé à chaque usage. Ce réglage est temporaire : il sera retiré.

```bash
sudo docker compose up -d
curl -fsS http://127.0.0.1:3000/health   # doit répondre avant de continuer
```

### 3. vhost nginx

`/etc/nginx/sites-available/publish.example.com` :

```nginx
# Directive de niveau http (ce fichier est inclus dans le bloc http de nginx.conf) ;
# son nom est global : la déclarer une seule fois, ou la renommer par site
log_format publish_sse '$remote_addr [$time_local] "$request_method $uri" $status $body_bytes_sent';

server {
  listen 443 ssl;
  http2 on;

  server_name publish.example.com;

  ssl_certificate     /etc/letsencrypt/live/publish.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/publish.example.com/privkey.pem;

  # Uploads du plugin (l'upload est découpé en chunks ; 20m laisse de la marge)
  client_max_body_size 20m;

  # Proxy vers l'app (SPA Angular + API) sur la loopback
  location / {
    proxy_pass         http://127.0.0.1:3000/;
    proxy_set_header   Host              $host;
    proxy_set_header   X-Real-IP         $remote_addr;
    proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header   X-Forwarded-Proto $scheme;
    proxy_read_timeout 30s;
  }

  # API : le CORS est géré par le conteneur (ALLOWED_ORIGINS), nginx n'ajoute aucun en-tête
  location ^~ /api/ {
    proxy_pass         http://127.0.0.1:3000/api/;
    proxy_set_header   Host              $host;
    proxy_set_header   X-Real-IP         $remote_addr;
    proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header   X-Forwarded-Proto $scheme;
  }

  # Flux SSE (suivi de finalisation, version du contenu) : connexions longues,
  # le serveur envoie un heartbeat toutes les 30 s
  location ^~ /events/ {
    proxy_pass         http://127.0.0.1:3000/events/;
    proxy_http_version 1.1;
    proxy_set_header   Connection        "";
    proxy_set_header   Host              $host;
    proxy_set_header   X-Real-IP         $remote_addr;
    proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header   X-Forwarded-Proto $scheme;
    proxy_buffering    off;
    proxy_read_timeout 90s;

    # Garde le jeton du flux (query string) hors du journal d'accès ;
    # l'error.log de nginx garde la ligne de requête complète en cas d'erreur amont
    access_log         /var/log/nginx/publish-sse.log publish_sse;
  }
}

server {
  listen 80;
  server_name publish.example.com;
  return 301 https://$host$request_uri;
}
```

```bash
sudo ln -s /etc/nginx/sites-available/publish.example.com /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

### 4. TLS (certbot)

```bash
sudo certbot --nginx -d publish.example.com
sudo certbot renew --dry-run   # vérifier que le renouvellement automatique passe
```

Le challenge HTTP-01 exige que le port 80 soit ouvert. Si votre hébergeur filtre le 80, utilisez un challenge DNS-01.

### 5. Pare-feu (ufw)

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'   # 80 + 443
sudo ufw enable
```

Rien d'autre : les ports applicatifs (3000, …) restent sur la loopback.

### 6. Mises à jour automatiques (optionnel — Watchtower)

`/srv/apps/watchtower/docker-compose.yml` :

```yaml
services:
  watchtower:
    image: containrrr/watchtower:1.7.1
    restart: unless-stopped
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
    command: --interval 300 --cleanup
```

Watchtower tirera automatiquement chaque nouveau tag `latest` publié par la CI (chaque release stable). Sans Watchtower, mettre à jour à la main :

```bash
cd /srv/apps/personal-publish && sudo docker compose pull && sudo docker compose up -d
```

### 7. Registre privé (optionnel)

Le déploiement de référence tire l'image d'un registre privé (`registry:2` sur `127.0.0.1:5000`, exposé par un vhost nginx dédié avec `auth_basic` et `client_max_body_size 0` pour les gros layers). C'est utile si vous forkez le projet et construisez vos propres images ; sinon, l'image publique Docker Hub suffit.

## Utilisation — configurer le plugin

Dans Obsidian → **Réglages → Publish to VPS** :

- **Base URL** : `https://publish.example.com`
- **API key** : la clé générée à l'étape 1 (celle du `docker-compose.yml`)
- Configurer ensuite routes, dossiers et règles d'exclusion, puis lancer **Publish to VPS**.

## Matrice de compatibilité

Le plugin, l'image Docker et les bibliothèques partagées sont versionnés **en lockstep** : une release `X.Y.Z` publie simultanément les assets du plugin et l'image `jorouquette/obsidian-vps-publish:X.Y.Z` (+ `latest`). Règles :

| Composant       | Version                          | Contrainte                                          |
| --------------- | -------------------------------- | --------------------------------------------------- |
| Plugin Obsidian | `X.Y.Z`                          | Obsidian desktop `>= 1.5.0` (`isDesktopOnly`)       |
| Image Docker    | `X.Y.Z`, `latest`, `<short-sha>` | Aligner l'image sur la version du plugin (lockstep) |

En pratique : plugin et image d'une même version mineure fonctionnent ensemble ; en cas de doute (nouvelle syntaxe non rendue, erreur d'API), aligner les deux sur la même version `X.Y.Z`.

## Troubleshooting

| Symptôme                             | Cause probable & remède                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `401 Unauthorized` à la publication  | `API key` du plugin ≠ `API_KEY` du conteneur.                                                                                                                                                                                                                                                                                                                                               |
| Erreur CORS dans la console Obsidian | Seul le flux `/events/session/…/finalization` est soumis au CORS (les autres appels du plugin passent par `requestUrl`), et `ALLOWED_ORIGINS` ne le concerne pas. Chercher des en-têtes `Access-Control-*` ajoutés aussi par nginx (le doublon est rejeté), ou une réponse qui n'en porte aucun : page d'erreur 502/504 de nginx, ou 429 du délestage du conteneur (logs `[BACKPRESSURE]`). |
| `413 Request Entity Too Large`       | `client_max_body_size` nginx trop bas pour vos assets (défaut nginx : 1m). Passer à `20m` ou plus.                                                                                                                                                                                                                                                                                          |
| `502 Bad Gateway`                    | Conteneur arrêté ou unhealthy : `docker ps`, `curl 127.0.0.1:3000/health`, `docker logs personal-publish`.                                                                                                                                                                                                                                                                                  |
| Site vide après publication          | Volumes non persistés (`./content`, `./assets`) ou publication filtrée par les règles d'exclusion du plugin.                                                                                                                                                                                                                                                                                |
| Certificat expiré                    | `sudo certbot renew --dry-run`, vérifier le timer (`systemctl list-timers \| grep certbot`).                                                                                                                                                                                                                                                                                                |
| Disque plein                         | `df -h /` ; purger les vieilles images : `docker image prune -a` (Watchtower `--cleanup` le fait automatiquement).                                                                                                                                                                                                                                                                          |

## Références

- [Docker](./docker.md) — contenu de l'image, variables d'environnement, tags publiés.
- [`docker-compose.prod.yml`](../docker-compose.prod.yml) — gabarit complet des variables d'environnement.
- Image Docker Hub : <https://hub.docker.com/r/jorouquette/obsidian-vps-publish>
- Monorepo (source + issues) : <https://github.com/JoRouquette/obsidian-vps-publish>
