import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import type { LoggerPort } from '@core-domain';

/** Client id recorded for the single `API_KEY`. */
/** Admin tokens revoked at logout, kept in the sessions folder. A purge spares it. */
export const ADMIN_REVOKED_TOKENS_FILE = '_admin-revoked-tokens.json';
export const DEFAULT_API_CLIENT_ID = 'default';

/** One entry of `API_KEYS`: `hash` is the sha256 hex (lowercase) of the client key. */
export interface ApiClientKey {
  id: string;
  label?: string;
  hash: string;
}

export class EnvConfig {
  private static _workspaceRoot: string | null = null;

  private static norm(s: string | undefined): string {
    return (s ?? '').replace(/^\uFEFF/, '').trim();
  }

  static workspaceRoot(): string {
    if (this._workspaceRoot) {
      return this._workspaceRoot;
    }

    const candidates = [process.cwd(), __dirname];
    for (const marker of ['nx.json', 'package.json']) {
      for (const start of candidates) {
        let current = path.resolve(start);
        while (true) {
          if (fs.existsSync(path.join(current, marker))) {
            this._workspaceRoot = current;
            return current;
          }

          const parent = path.dirname(current);
          if (parent === current) {
            break;
          }
          current = parent;
        }
      }
    }

    this._workspaceRoot = path.resolve(process.cwd());
    return this._workspaceRoot;
  }

  private static resolvePath(value: string | undefined, fallback: string): string {
    const normalized = this.norm(value) || fallback;
    return path.isAbsolute(normalized)
      ? path.resolve(normalized)
      : path.resolve(this.workspaceRoot(), normalized);
  }

  static allowedOrigins(): string[] {
    const origins = this.norm(process.env.ALLOWED_ORIGINS);
    if (!origins) return [];
    return origins
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  }

  /** Single publication key, client id `default`. Empty when only `API_KEYS` is configured. */
  static apiKey(): string {
    const key = this.norm(process.env.API_KEY);
    // The key shipped in the examples is public: it would let anyone publish and purge.
    if (/^(CHANGE_ME|REMPLACER)/i.test(key)) {
      throw new Error('API_KEY still holds the example value: set your own key');
    }
    if (key) return key;
    if (this.apiKeys().length > 0) return '';

    // En développement ou tests, retourne une clé par défaut
    const env = this.nodeEnv();
    if (env === 'development' || env === 'test') {
      return 'devkeylocal';
    }

    throw new Error('API_KEY is not set in environment variables');
  }

  /**
   * Per-client publication keys: `API_KEYS` holds a JSON list of `{ id, label?, hash }`, `hash`
   * being the sha256 hex of the key. Removing an entry revokes that key only. Throws on an
   * invalid value, so a typo stops the startup instead of locking a client out silently.
   */
  static apiKeys(): ApiClientKey[] {
    const raw = this.norm(process.env.API_KEYS);
    if (!raw) return [];

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('API_KEYS must be a JSON list of { id, label?, hash }');
    }
    if (!Array.isArray(parsed)) {
      throw new Error('API_KEYS must be a JSON list of { id, label?, hash }');
    }

    const ids = new Set<string>();
    // A key listed twice would survive the removal of one of its entries.
    const hashes = new Set<string>();
    const singleKey = this.norm(process.env.API_KEY);
    if (singleKey) hashes.add(createHash('sha256').update(singleKey).digest('hex'));
    return parsed.map((entry: { id?: unknown; label?: unknown; hash?: unknown }) => {
      const id = typeof entry?.id === 'string' ? entry.id.trim() : '';
      const hash = typeof entry?.hash === 'string' ? entry.hash.trim().toLowerCase() : '';
      if (!id) throw new Error('API_KEYS: every entry needs a non-empty id');
      if (id === DEFAULT_API_CLIENT_ID) {
        throw new Error(`API_KEYS: the id "${DEFAULT_API_CLIENT_ID}" is reserved for API_KEY`);
      }
      if (ids.has(id)) throw new Error(`API_KEYS: duplicated id "${id}"`);
      if (!/^[0-9a-f]{64}$/.test(hash)) {
        throw new Error(`API_KEYS: the hash of "${id}" must be the sha256 hex of the key`);
      }
      // What `sha256sum` gives for an unset variable: no request could ever match it.
      if (hash === createHash('sha256').update('').digest('hex')) {
        throw new Error(`API_KEYS: the hash of "${id}" is the one of an empty key`);
      }
      if (hashes.has(hash)) {
        throw new Error(`API_KEYS: the key of "${id}" is already used by API_KEY or another entry`);
      }
      ids.add(id);
      hashes.add(hash);
      return typeof entry.label === 'string' ? { id, label: entry.label, hash } : { id, hash };
    });
  }

  static uiRoot(): string {
    return this.resolvePath(process.env.UI_ROOT, './tmp/ui');
  }

  static assetsRoot(): string {
    return this.resolvePath(process.env.ASSETS_ROOT, './tmp/assets');
  }

  static contentRoot(): string {
    return this.resolvePath(process.env.CONTENT_ROOT, './tmp/site-content');
  }
  /**
   * Where session JSON files are stored. It must stay outside CONTENT_ROOT, which is served
   * statically on /content: a session file would otherwise be downloadable.
   */
  static sessionsRoot(): string {
    return this.resolvePath(process.env.SESSIONS_ROOT, './tmp/sessions');
  }

  static port(): number {
    const p = Number(this.norm(process.env.PORT ?? '3000'));
    return Number.isFinite(p) ? p : 3000;
  }

  static nodeEnv(): string {
    return this.norm(process.env.NODE_ENV) || 'development';
  }

  static loggerLevel(): 'debug' | 'info' | 'warn' | 'error' {
    const level = this.norm(process.env.LOGGER_LEVEL).toLowerCase();
    if (level === 'debug' || level === 'info' || level === 'warn' || level === 'error') {
      return level;
    }
    return 'info';
  }

  static logFilePath(): string {
    return this.resolvePath(process.env.LOG_FILE_PATH, './node.log');
  }

  static siteName(): string {
    return this.norm(process.env.SITE_NAME) || "Scribe d'Ektaron";
  }

  static author(): string {
    return this.norm(process.env.AUTHOR) || 'Author Name';
  }

  static repoUrl(): string {
    return this.norm(process.env.REPO_URL) || '';
  }

  static reportIssuesUrl(): string {
    return this.norm(process.env.REPORT_ISSUES_URL) || '';
  }

  static adminApiPath(): string {
    const configured = this.norm(process.env.ADMIN_API_PATH);
    const normalized = (configured || '/admin-api').replace(/\\/g, '/').replace(/\/{2,}/g, '/');
    if (!normalized.startsWith('/')) {
      return `/${normalized}`.replace(/\/+$/, '') || '/admin-api';
    }
    return normalized === '/' ? '/admin-api' : normalized.replace(/\/+$/, '') || '/admin-api';
  }

  static adminUsernameHash(): string {
    return this.norm(process.env.ADMIN_USERNAME_HASH);
  }

  static adminPasswordHash(): string {
    return this.norm(process.env.ADMIN_PASSWORD_HASH);
  }

  /**
   * Secret mixed into the admin session token signing key. Optional: when unset,
   * a random key is generated at startup and sessions do not survive a restart.
   */
  static adminSessionSecret(): string | undefined {
    return this.norm(process.env.ADMIN_SESSION_SECRET) || undefined;
  }

  /**
   * Where revoked admin session tokens are persisted, so a restart does not re-allow them.
   * Default: `_admin-revoked-tokens.json` in SESSIONS_ROOT (the leading `_` keeps it out of the
   * session listing).
   */
  static adminRevokedTokensFile(): string {
    return this.resolvePath(
      process.env.ADMIN_REVOKED_TOKENS_FILE,
      path.join(this.sessionsRoot(), ADMIN_REVOKED_TOKENS_FILE)
    );
  }

  /**
   * Number of reverse proxies in front of node whose X-Forwarded-For is trusted, so `req.ip` is
   * the real client. 0 (default) trusts none: `req.ip` is the direct peer. Behind caddy: 1.
   */
  static trustProxy(): number {
    return this.nonNegativeInteger(process.env.TRUST_PROXY, 0);
  }

  /**
   * Accepte `Authorization: Bearer` sur l'API admin, pour les scripts, et renvoie le jeton dans
   * la réponse du login. Défaut : false (seul le cookie de session HttpOnly est accepté).
   */
  static adminBearerScriptsEnabled(): boolean {
    const val = this.norm(process.env.ADMIN_BEARER_SCRIPTS_ENABLED).toLowerCase();
    return val === 'true' || val === '1';
  }

  /**
   * Sert encore le flux de finalisation ouvert par l'ancien jeton signé en query (`?token=`), que
   * le finish renvoie alors aussi, pour les plugins d'avant le ticket. Chaque usage est journalisé
   * en warn. Défaut : false (seul le ticket à usage unique, en `Authorization: Bearer`, ouvre le
   * flux ; la query répond 401).
   */
  static adminLegacyStreamTokenEnabled(): boolean {
    const val = this.norm(process.env.ADMIN_LEGACY_STREAM_TOKEN).toLowerCase();
    return val === 'true' || val === '1';
  }

  /** Publication en révisions, avec retour arrière (docs/revisions.md). Défaut : false. */
  static revisionsEnabled(): boolean {
    const val = this.norm(process.env.REVISIONS_ENABLED).toLowerCase();
    return val === 'true' || val === '1';
  }

  /** Nombre de révisions gardées, la courante comprise. Entier >= 1, défaut 3. */
  static revisionsKeep(): number {
    const raw = this.norm(process.env.REVISIONS_KEEP);
    if (!raw) return 3;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1) {
      throw new Error('REVISIONS_KEEP must be an integer greater than or equal to 1');
    }
    return value;
  }

  /** Cookie de session admin toujours `Secure` en production ; ailleurs, seulement en https. */
  static adminSecureCookie(): boolean {
    return this.nodeEnv() === 'production';
  }

  static adminDashboardEnabled(): boolean {
    return Boolean(this.adminApiPath() && this.adminUsernameHash() && this.adminPasswordHash());
  }

  static homeWelcomeTitle(): string {
    return this.norm(process.env.HOME_WELCOME_TITLE) || '';
  }

  static maxActiveRequests(): number {
    const val = Number(this.norm(process.env.MAX_ACTIVE_REQUESTS));
    return Number.isFinite(val) && val > 0 ? val : 200;
  }

  static maxEventLoopLagMs(): number {
    const val = Number(this.norm(process.env.MAX_EVENT_LOOP_LAG_MS));
    if (Number.isFinite(val) && val > 0) return val;
    return this.nodeEnv() === 'test' ? 5000 : 200;
  }

  static maxMemoryUsageMB(): number {
    const val = Number(this.norm(process.env.MAX_MEMORY_USAGE_MB));
    if (Number.isFinite(val) && val > 0) return val;
    return this.nodeEnv() === 'test' ? 2048 : 500;
  }

  static maxConcurrentFinalizationJobs(): number {
    const val = Number(this.norm(process.env.MAX_CONCURRENT_FINALIZATION_JOBS));
    return Number.isFinite(val) && val > 0 ? val : 8;
  }

  /**
   * Seconds a session operation may wait for the session lock before a warning is logged.
   * The operation is never cancelled. Default: 30
   */
  static sessionLockWaitWarnSeconds(): number {
    const val = Number(this.norm(process.env.SESSION_LOCK_WAIT_WARN_SECONDS));
    return Number.isFinite(val) && val > 0 ? val : 30;
  }

  /**
   * Hours without activity after which a pending or active session is purged and aborted.
   * 0 disables the purge. Default: 48
   */
  static sessionAbandonAfterHours(): number {
    const raw = this.norm(process.env.SESSION_ABANDON_AFTER_HOURS);
    const val = Number(raw);
    return raw !== '' && Number.isFinite(val) && val >= 0 ? val : 48;
  }

  /**
   * Minutes between two purges of abandoned sessions, at most 35791: above 2^31-1 ms, Node runs
   * setInterval every 1 ms instead. Default: 60
   */
  static sessionPurgeIntervalMinutes(): number {
    const val = Number(this.norm(process.env.SESSION_PURGE_INTERVAL_MINUTES));
    return Number.isFinite(val) && val > 0 && val <= 35791 ? val : 60;
  }

  /**
   * Days after which an aborted session, or a finished one whose finalization completed or
   * failed, is deleted. 0 disables the deletion. Default: 30
   */
  static sessionRetentionDays(): number {
    const raw = this.norm(process.env.SESSION_RETENTION_DAYS);
    const val = Number(raw);
    return raw !== '' && Number.isFinite(val) && val >= 0 ? val : 30;
  }

  /**
   * Share of the published pages above which a publication that removes them is refused until
   * it is confirmed. 0 disables the check. Default: 0.5
   */
  static publishMaxDeleteRatio(): number {
    const raw = this.norm(process.env.PUBLISH_MAX_DELETE_RATIO);
    const val = Number(raw);
    if (raw === '') return 0.5;
    if (Number.isFinite(val) && val >= 0 && val <= 1) return val;
    process.emitWarning(`PUBLISH_MAX_DELETE_RATIO "${raw}" is not between 0 and 1: 0.5 is used`);
    return 0.5;
  }

  /**
   * Size in bytes above which the finalization history is rewritten with its most recent
   * entries. 0 disables the rotation. Default: 5 MiB
   */
  static finalizationHistoryMaxBytes(): number {
    const raw = this.norm(process.env.FINALIZATION_HISTORY_MAX_BYTES);
    const val = Number(raw);
    return raw !== '' && Number.isFinite(val) && val >= 0 ? val : 5 * 1024 * 1024;
  }

  /** A non-negative integer env value, 0 included; the fallback otherwise. */
  private static nonNegativeInteger(value: string | undefined, fallback: number): number {
    const raw = this.norm(value);
    const val = Number(raw);
    return raw !== '' && Number.isSafeInteger(val) && val >= 0 ? val : fallback;
  }

  /** Pages listed as linking to a page, at most. 0 disables backlinks. Default: 100 */
  static backlinksMaxPerPage(): number {
    return this.nonNegativeInteger(process.env.BACKLINKS_MAX_PER_PAGE, 100);
  }

  /** Chunks an upload may announce; a larger upload is refused. 0 disables. Default: 200 */
  static uploadMaxChunksPerUpload(): number {
    return this.nonNegativeInteger(process.env.UPLOAD_MAX_CHUNKS_PER_UPLOAD, 200);
  }

  /** Compressed bytes an upload may announce; a larger one is refused. 0 disables. Default: 512 MiB */
  static uploadMaxBytesPerUpload(): number {
    return this.nonNegativeInteger(process.env.UPLOAD_MAX_BYTES_PER_UPLOAD, 512 * 1024 * 1024);
  }

  /**
   * Compressed bytes a session may hold in uploads being received; a new upload above it waits.
   * 0 disables. Default: 1 GiB
   */
  static uploadMaxInflightBytesPerSession(): number {
    return this.nonNegativeInteger(
      process.env.UPLOAD_MAX_INFLIGHT_BYTES_PER_SESSION,
      1024 * 1024 * 1024
    );
  }

  /**
   * Compressed bytes all sessions may hold in uploads being received; a new upload above it
   * waits. 0 disables. Default: 1 GiB
   */
  static uploadMaxInflightBytesTotal(): number {
    return this.nonNegativeInteger(process.env.UPLOAD_MAX_INFLIGHT_BYTES_TOTAL, 1024 * 1024 * 1024);
  }

  /** Decompressed bytes of an upload; a larger one is refused. 0 disables. Default: 256 MiB (V8 caps a string below 512 MiB) */
  static uploadMaxDecompressedBytes(): number {
    return this.nonNegativeInteger(process.env.UPLOAD_MAX_DECOMPRESSED_BYTES, 256 * 1024 * 1024);
  }

  static finalizationSseEnabled(): boolean {
    const val = this.norm(process.env.FINALIZATION_SSE_ENABLED).toLowerCase();
    if (val === 'false' || val === '0') return false;
    return true;
  }

  /**
   * Maximum allowed asset size in bytes.
   * Default: 10MB (10 * 1024 * 1024 bytes)
   */
  static maxAssetSizeBytes(): number {
    const val = Number(this.norm(process.env.MAX_ASSET_SIZE_BYTES));
    return Number.isFinite(val) && val > 0 ? val : 10 * 1024 * 1024;
  }

  /**
   * Enable virus scanning for uploaded assets (requires ClamAV daemon)
   * Default: false (uses NoopAssetScanner)
   */
  static virusScannerEnabled(): boolean {
    const val = this.norm(process.env.VIRUS_SCANNER_ENABLED).toLowerCase();
    return val === 'true' || val === '1';
  }

  /**
   * ClamAV daemon host (when virus scanning is enabled)
   * Default: localhost
   */
  static clamavHost(): string {
    return this.norm(process.env.CLAMAV_HOST) || 'localhost';
  }

  /**
   * ClamAV daemon port (when virus scanning is enabled)
   * Default: 3310 (standard clamd port)
   */
  static clamavPort(): number {
    const val = Number(this.norm(process.env.CLAMAV_PORT));
    return Number.isFinite(val) && val > 0 ? val : 3310;
  }

  /**
   * ClamAV scan timeout in milliseconds
   * Default: 10000 (10 seconds)
   */
  static clamavTimeout(): number {
    const val = Number(this.norm(process.env.CLAMAV_TIMEOUT));
    return Number.isFinite(val) && val > 0 ? val : 10000;
  }

  // ===== Image Optimization Configuration =====

  /**
   * Enable automatic image optimization (compression, format conversion).
   * When enabled, images will be compressed and optionally converted to WebP.
   * Default: true
   */
  static imageOptimizationEnabled(): boolean {
    const val = this.norm(process.env.IMAGE_OPTIMIZATION_ENABLED).toLowerCase();
    if (val === 'false' || val === '0') return false;
    return true; // Enabled by default
  }

  /**
   * Convert images to WebP format for better compression.
   * WebP typically offers 25-35% better compression than JPEG/PNG.
   * Default: true
   */
  static imageConvertToWebp(): boolean {
    const val = this.norm(process.env.IMAGE_CONVERT_TO_WEBP).toLowerCase();
    if (val === 'false' || val === '0') return false;
    return true; // Enabled by default
  }

  /**
   * Image compression quality (1-100).
   * Higher values = better quality but larger files.
   * Default: 85
   */
  static imageQuality(): number {
    const val = Number(this.norm(process.env.IMAGE_QUALITY));
    if (Number.isFinite(val) && val >= 1 && val <= 100) return val;
    return 85;
  }

  /**
   * Maximum image width in pixels. Larger images will be resized.
   * Default: 4096
   */
  static imageMaxWidth(): number {
    const val = Number(this.norm(process.env.IMAGE_MAX_WIDTH));
    return Number.isFinite(val) && val > 0 ? val : 4096;
  }

  /**
   * Maximum image height in pixels. Larger images will be resized.
   * Default: 4096
   */
  static imageMaxHeight(): number {
    const val = Number(this.norm(process.env.IMAGE_MAX_HEIGHT));
    return Number.isFinite(val) && val > 0 ? val : 4096;
  }

  /**
   * Base URL for the public site (used for SEO: sitemap, canonical URLs)
   * Example: https://example.com
   */
  static baseUrl(): string {
    return (
      this.norm(process.env.BASE_URL) ||
      (() => {
        throw new Error('BASE_URL is not set in environment variables');
      })()
    );
  }

  /**
   * Origin (scheme://host[:port]) of BASE_URL when it is set and is an http(s) URL, otherwise
   * undefined (no throw). Used as the trusted origin for SSR so a forged Host
   * header cannot poison absolute URLs / cache. An invalid value is reported
   * through the optional logger (the raw value is not logged: it may hold
   * credentials).
   */
  static baseUrlOrNull(logger?: Pick<LoggerPort, 'warn'>): string | undefined {
    const raw = this.norm(process.env.BASE_URL);
    if (!raw) {
      return undefined;
    }
    try {
      const { origin, protocol } = new URL(raw);
      if (origin !== 'null' && (protocol === 'http:' || protocol === 'https:')) {
        return origin;
      }
    } catch {
      // Falls through to the warning below.
    }
    logger?.warn('BASE_URL is not a valid absolute http(s) URL and is ignored');
    return undefined;
  }

  /**
   * Enable Angular SSR (Server-Side Rendering).
   * When enabled, the server will render Angular pages server-side for better SEO.
   * Default: true in production, false in development
   */
  static ssrEnabled(): boolean {
    const val = this.norm(process.env.SSR_ENABLED).toLowerCase();
    if (val === 'false' || val === '0') return false;
    if (val === 'true' || val === '1') return true;
    // Default: enabled in production
    return this.nodeEnv() === 'production';
  }

  /**
   * Path to Angular SSR server dist folder.
   * Contains: main.server.mjs, index.server.html
   * Default: /ui-server (Docker) or ./tmp/ui-server (local)
   */
  static uiServerRoot(): string {
    return this.resolvePath(process.env.UI_SERVER_ROOT, './tmp/ui-server');
  }
}
