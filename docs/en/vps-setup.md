# Deploying on a VPS (reference guide)

> **Version française :** [docs/vps-setup.md](../vps-setup.md)

## Purpose

Deploy the self-hosted stack (API + site) on a VPS, ready to receive publications from the **Publish to VPS** Obsidian plugin. This guide describes the reference architecture used by the project's original deployment: a native nginx TLS front, the application container bound to loopback only, and automatic image updates via Watchtower.

**Audience**: ops / self-hosters. For image contents and variables, see [Docker](../docker.md).

## When to use

- First-time setup of the server that will receive your Obsidian publications.
- Rebuilding an existing deployment on a proven pattern.

## Key concepts — reference architecture

```
Internet
  │  443 (TLS Let's Encrypt) / 80 (301 redirect)
  ▼
native nginx (vhost publish.example.com)
  │  proxy_pass → 127.0.0.1:3000 (loopback only)
  ▼
obsidian-vps-publish container  (Node API + Angular SPA)
  ├── volume ./content  → /content   (rendered HTML + manifests)
  └── volume ./assets   → /assets    (published images and files)
```

Principles:

- **The container never exposes a public port**: it listens on `127.0.0.1:3000`; only nginx is exposed (80/443). No application port to open in the firewall.
- **One folder per application** under `/srv/apps/<app>/` (compose file + volumes side by side).
- **TLS terminated by nginx** with Let's Encrypt certificates renewed by certbot.
- **Automatic image updates** (optional) with Watchtower.

## Prerequisites

- A Linux VPS (tested on Ubuntu, works on Debian) with SSH and sudo access.
- A domain name with an `A` record (e.g. `publish.example.com`) pointing to the VPS IP.
- Docker + the compose plugin, nginx, and certbot:

  ```bash
  sudo apt update
  sudo apt install -y docker.io docker-compose-v2 nginx certbot python3-certbot-nginx
  ```

## Sizing and upload bounds

Recommended VPS: **4 vCPU, 8 GB of RAM, 20 GB of disk**. This is a recommendation, never a requirement: the server runs on smaller machines once the bounds below are lowered.

The plugin sends each batch of notes or assets gzip-compressed and split into chunks of about 512 KiB. The server keeps these chunks in memory until the last one, then assembles and decompresses them. Five environment variables bound this memory (`0` disables a bound):

- `UPLOAD_MAX_CHUNKS_PER_UPLOAD` (default `200`): chunks an upload may announce; above it, the upload is refused (413).
- `UPLOAD_MAX_BYTES_PER_UPLOAD` (default 512 MiB): compressed size an upload may announce; above it, the upload is refused (413).
- `UPLOAD_MAX_INFLIGHT_BYTES_PER_SESSION` (default 1 GiB): compressed bytes being received for one session; above it, a new upload waits for its turn.
- `UPLOAD_MAX_INFLIGHT_BYTES_TOTAL` (default 1 GiB): compressed bytes being received across all sessions; above it, a new upload waits for its turn.
- `UPLOAD_MAX_DECOMPRESSED_BYTES` (default 256 MiB = `268435456`): decompressed size of an upload; above it, the upload is refused (guards against highly compressed archives). Do not raise it to 512 MiB or more: the decompressed text exceeds the V8 string limit.

Values are in bytes (512 MiB = `536870912`, 1 GiB = `1073741824`). A waiting upload loses nothing: it resumes as soon as an upload in progress ends or expires (10 minutes without completion).

Guidelines:

- The largest possible upload is the smaller of `UPLOAD_MAX_BYTES_PER_UPLOAD` and `UPLOAD_MAX_CHUNKS_PER_UPLOAD` × 512 KiB. The largest published asset must fit in both, as well as in `MAX_ASSET_SIZE_BYTES`.
- The peak memory of an upload is about twice its compressed size plus three times its decompressed size. Keep `UPLOAD_MAX_INFLIGHT_BYTES_TOTAL` around one eighth of the VPS RAM.
- The in-flight bounds only refuse an upload larger than them on its own: lowering them slows concurrent publications down without making them fail.

Suggested settings by VPS RAM (per upload, in flight per session and in total, decompressed):

- 1 GB: 64 MiB, 128 MiB, 128 MiB, 64 MiB.
- 2 GB: 128 MiB, 256 MiB, 256 MiB, 128 MiB.
- 4 GB: 256 MiB, 512 MiB, 512 MiB, 256 MiB.
- 8 GB (recommended): the defaults, 512 MiB, 1 GiB, 1 GiB, 256 MiB.
- 16 GB and more: 1 GiB, 2 GiB, 2 GiB, 256 MiB (the decompressed bound stays at 256 MiB).

Set `UPLOAD_MAX_CHUNKS_PER_UPLOAD` from the largest expected upload: about two chunks per MiB.

## Configuration

### 1. Directory layout and API key

```bash
sudo mkdir -p /srv/apps/personal-publish/{content,assets}
cd /srv/apps/personal-publish
# Generate a strong API key (you will paste it into the Obsidian plugin):
openssl rand -base64 32
```

### 2. `docker-compose.yml`

`/srv/apps/personal-publish/docker-compose.yml` (adapted from [`docker-compose.prod.yml`](../../docker-compose.prod.yml) — see that file for the full list of variables):

```yaml
services:
  personal-publish:
    image: jorouquette/obsidian-vps-publish:latest
    pull_policy: always
    restart: unless-stopped
    ports:
      - '127.0.0.1:3000:3000' # loopback only — never 0.0.0.0
    environment:
      NODE_ENV: 'production'
      PORT: '3000'
      CONTENT_ROOT: /content
      ASSETS_ROOT: /assets
      UI_ROOT: /ui
      API_KEY: 'REPLACE_WITH_GENERATED_KEY'
      BASE_URL: https://publish.example.com
      ALLOWED_ORIGINS: https://publish.example.com,app://obsidian.md
      SITE_NAME: 'My site'
      AUTHOR: 'Your name'
      LOGGER_LEVEL: 'warn'
    volumes:
      - ./content:/content
      - ./assets:/assets
```

> To give each device its own key and revoke one alone, declare `API_KEYS` (see [architecture](../architecture.md)); `API_KEY` can then be removed.
> `BASE_URL` must be a valid absolute URL: it is the trusted origin for SSR rendering (without it the origin comes from the forgeable `Host` header).
> If you enable the admin dashboard (`ADMIN_USERNAME_HASH`, `ADMIN_PASSWORD_HASH`), also set `ADMIN_SESSION_SECRET` (32 or more random characters, for example `openssl rand -base64 48`). Without it a random key is generated at every start and admin sessions do not survive a restart.
> Behind caddy, set `TRUST_PROXY=1` (number of trusted proxies, 0 by default): the admin login attempt limit is per client IP, and without this setting every client shares the same limit (`req.ip` is then the proxy). Do not set more hops than real proxies: `X-Forwarded-For` would be forgeable. Revoked admin tokens (logout) are kept in `_admin-revoked-tokens.json` in the `SESSIONS_ROOT` folder (override with `ADMIN_REVOKED_TOKENS_FILE`) and survive a restart.
> The admin session is an `HttpOnly; SameSite=Strict` cookie scoped to the `ADMIN_API_PATH` path, `Secure` in production (`NODE_ENV=production`); the UI never sees the token. The admin UI therefore requires HTTPS in production: over plain HTTP the browser drops the cookie and the login does not hold. Modifying admin requests (POST, PUT, PATCH, DELETE) authenticated by this cookie must carry the `X-Admin-CSRF` header, otherwise they are refused (403). The `Authorization: Bearer` token for scripts is disabled by default: `ADMIN_BEARER_SCRIPTS_ENABLED=true` re-enables it, and login then also returns the token in its response. An admin UI from an earlier version no longer works with this server: the admin and the server ship in the same image.
> The finalization stream (SSE) is opened with a single-use ticket, obtained by `POST /api/session/:sessionId/finalization/ticket` (API key), valid 30 s and sent in the `Authorization: Bearer` header: no token is left in the URL. The stream lasts 15 minutes at most, or until the job ends. A plugin from an earlier version, which expects a signed token, no longer receives one and falls back to status polling without opening the stream; any `?token=` request gets 401; `ADMIN_LEGACY_STREAM_TOKEN=true` still serves it (default `false`), with a `warn` logged on every use. This setting is temporary: it will be removed.

```bash
sudo docker compose up -d
curl -fsS http://127.0.0.1:3000/health   # must respond before you continue
```

### 3. nginx vhost

`/etc/nginx/sites-available/publish.example.com`:

```nginx
# http-level directive (this file is included from the http block of nginx.conf);
# the name is global: declare it once, or rename it per site
log_format publish_sse '$remote_addr [$time_local] "$request_method $uri" $status $body_bytes_sent';

server {
  listen 443 ssl;
  http2 on;

  server_name publish.example.com;

  ssl_certificate     /etc/letsencrypt/live/publish.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/publish.example.com/privkey.pem;

  # Plugin uploads (uploads are chunked; 20m leaves headroom)
  client_max_body_size 20m;

  # Proxy to the app (Angular SPA + API) on loopback
  location / {
    proxy_pass         http://127.0.0.1:3000/;
    proxy_set_header   Host              $host;
    proxy_set_header   X-Real-IP         $remote_addr;
    proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header   X-Forwarded-Proto $scheme;
    proxy_read_timeout 30s;
  }

  # API: CORS is handled by the container (ALLOWED_ORIGINS), nginx adds no headers
  location ^~ /api/ {
    proxy_pass         http://127.0.0.1:3000/api/;
    proxy_set_header   Host              $host;
    proxy_set_header   X-Real-IP         $remote_addr;
    proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header   X-Forwarded-Proto $scheme;
  }

  # SSE streams (finalization progress, content version): long-lived connections,
  # the server sends a heartbeat every 30 s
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

    # Keeps the stream token (query string) out of the access log;
    # nginx error.log still records the full request line on upstream errors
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
sudo certbot renew --dry-run   # make sure automatic renewal works
```

The HTTP-01 challenge requires port 80 to be open. If your provider filters port 80, use a DNS-01 challenge instead.

### 5. Firewall (ufw)

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'   # 80 + 443
sudo ufw enable
```

Nothing else: application ports (3000, …) stay on loopback.

### 6. Automatic updates (optional — Watchtower)

`/srv/apps/watchtower/docker-compose.yml`:

```yaml
services:
  watchtower:
    image: containrrr/watchtower:1.7.1
    restart: unless-stopped
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
    command: --interval 300 --cleanup
```

Watchtower automatically pulls every new `latest` tag published by CI (each stable release). Without Watchtower, update manually:

```bash
cd /srv/apps/personal-publish && sudo docker compose pull && sudo docker compose up -d
```

### 7. Private registry (optional)

The reference deployment pulls its image from a private registry (`registry:2` on `127.0.0.1:5000`, exposed through a dedicated nginx vhost with `auth_basic` and `client_max_body_size 0` for large layers). Useful if you fork the project and build your own images; otherwise the public Docker Hub image is all you need.

## Usage — configure the plugin

In Obsidian → **Settings → Publish to VPS**:

- **Base URL**: `https://publish.example.com`
- **API key**: the key generated at step 1 (the one in `docker-compose.yml`)
- Then configure routes, folders, and ignore rules, and run **Publish to VPS**.

## Compatibility matrix

The plugin, the Docker image, and the shared libraries are versioned **in lockstep**: a release `X.Y.Z` simultaneously publishes the plugin assets and the `jorouquette/obsidian-vps-publish:X.Y.Z` image (+ `latest`). Rules:

| Component       | Version                          | Constraint                                        |
| --------------- | -------------------------------- | ------------------------------------------------- |
| Obsidian plugin | `X.Y.Z`                          | Obsidian desktop `>= 1.5.0` (`isDesktopOnly`)     |
| Docker image    | `X.Y.Z`, `latest`, `<short-sha>` | Keep the image aligned with the plugin (lockstep) |

In practice: a plugin and an image from the same minor version work together; when in doubt (new syntax not rendered, API error), align both on the same `X.Y.Z`.

## Troubleshooting

| Symptom                            | Likely cause & fix                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `401 Unauthorized` when publishing | Plugin `API key` ≠ container `API_KEY`.                                                                                                                                                                                                                                                                                                                                                      |
| CORS error in the Obsidian console | Only the `/events/session/…/finalization` stream is subject to CORS (the plugin's other calls go through `requestUrl`), and `ALLOWED_ORIGINS` does not affect it. Look for `Access-Control-*` headers also added by nginx (the duplicate is rejected), or a response that carries none: a 502/504 error page from nginx, or a 429 from the container's backpressure (logs `[BACKPRESSURE]`). |
| `413 Request Entity Too Large`     | nginx `client_max_body_size` too low for your assets (nginx default: 1m). Raise to `20m` or more.                                                                                                                                                                                                                                                                                            |
| `502 Bad Gateway`                  | Container stopped or unhealthy: `docker ps`, `curl 127.0.0.1:3000/health`, `docker logs personal-publish`.                                                                                                                                                                                                                                                                                   |
| Empty site after publishing        | Volumes not persisted (`./content`, `./assets`) or publication filtered out by the plugin's ignore rules.                                                                                                                                                                                                                                                                                    |
| Expired certificate                | `sudo certbot renew --dry-run`, check the timer (`systemctl list-timers \| grep certbot`).                                                                                                                                                                                                                                                                                                   |
| Disk full                          | `df -h /`; prune old images: `docker image prune -a` (Watchtower `--cleanup` does it automatically).                                                                                                                                                                                                                                                                                         |

## References

- [Docker](../docker.md) — image contents, environment variables, published tags.
- [`docker-compose.prod.yml`](../../docker-compose.prod.yml) — full environment variable template.
- Docker Hub image: <https://hub.docker.com/r/jorouquette/obsidian-vps-publish>
- Monorepo (source + issues): <https://github.com/JoRouquette/obsidian-vps-publish>
