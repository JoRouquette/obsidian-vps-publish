import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { ConfigFacade } from '../facades/config-facade';

/**
 * Options de toutes les requêtes admin : le cookie de session HttpOnly part avec la requête, et
 * l'en-tête anti-CSRF, exigé par le serveur sur les requêtes modifiantes, est toujours présent.
 */
const ADMIN_REQUEST_OPTIONS = {
  headers: new HttpHeaders({ 'X-Admin-CSRF': '1' }),
  withCredentials: true,
};

export interface AdminNotification {
  level: 'warn' | 'error';
  message: string;
  timestamp?: string;
  meta: Record<string, unknown>;
}

export interface AdminLogEntry {
  level: 'debug' | 'info' | 'warn' | 'error';
  message: string;
  timestamp?: string;
  meta: Record<string, unknown>;
  raw: string;
}

export interface AdminPublicationHistoryEntry {
  sessionId: string;
  sessionStatus: 'pending' | 'active' | 'finished' | 'aborted';
  finalizationStatus: 'pending' | 'processing' | 'completed' | 'failed' | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  notesPlanned: number;
  notesProcessed: number;
  assetsPlanned: number;
  assetsProcessed: number;
  contentRevision: string | null;
  error: string | null;
  promotionStats?: {
    notesPublished: number;
    notesDeduplicated: number;
    notesDeleted: number;
    assetsPublished: number;
    assetsDeduplicated: number;
  };
}

export interface AdminRevision {
  revision: string;
  createdAt: string;
  current: boolean;
  previous: boolean;
}

export interface AdminDashboardSnapshot {
  /** Kept publications; empty or absent when revisions are disabled. */
  revisions?: AdminRevision[];
  publication: {
    lastPublishedAt: string | null;
    manifestUpdatedAt: string | null;
    contentRevision: string | null;
    contentVersion: string | null;
    pagesCount: number;
    assetsCount: number;
  };
  server: {
    nodeEnv: string;
    loggerLevel: string;
    uptimeSeconds: number;
    pid: number;
    logFilePath: string;
    logFileSizeBytes: number;
    logFileUpdatedAt: string | null;
  };
  health: {
    status: 'healthy' | 'degraded';
    memory: {
      heapUsedMB: number;
      heapTotalMB: number;
      rssMB: number;
    };
    load?: {
      activeRequests: number;
      eventLoopLagMs: number;
      memoryUsageMB: number;
      rejections: Record<string, number>;
      isUnderPressure: boolean;
    };
    performance?: {
      requestCount: number;
      totalDurationMs: number;
      avgDurationMs: number;
      maxDurationMs: number;
      minDurationMs: number;
      bytesReceived: number;
      bytesSent: number;
      memoryUsageMB: number;
      eventLoopLagMs: number;
      slowRequestsCount: number;
    };
  };
  storage: {
    disk: {
      totalBytes: number | null;
      freeBytes: number | null;
      availableBytes: number | null;
      usagePercent: number | null;
    };
    contentBytes: number;
    assetsBytes: number;
    largestAssets: Array<{
      path: string;
      size: number;
      mimeType: string;
      uploadedAt: string | null;
    }>;
    logs: {
      rotatedFilesCount: number;
      rotatedFilesTotalBytes: number;
      rotationRecommended: boolean;
    };
  };
  history: {
    recentSessions: AdminPublicationHistoryEntry[];
    queue: {
      totalJobs: number;
      pending: number;
      processing: number;
      completed: number;
      failed: number;
      queueLength: number;
      activeJobs: number;
      maxConcurrentJobs: number;
    };
  };
  diagnostics: {
    status: 'ok' | 'warn' | 'error';
    missingRequiredEnv: string[];
    missingRecommendedEnv: string[];
    messages: string[];
    contentVersion: {
      fileExists: boolean;
      generatedAt: string | null;
      version: string | null;
      revisionMatchesManifest: boolean | null;
    };
    manifest: {
      exists: boolean;
      missingPageFiles: number;
      missingAssetFiles: number;
      duplicateRoutes: string[];
      searchIndexEntries: number | null;
      searchIndexMatchesManifest: boolean | null;
      searchIndexRevisionMatchesManifest: boolean | null;
    };
  };
  controls: {
    maintenance: {
      enabled: boolean;
      message: string | null;
      changedAt: string | null;
    };
    backpressure: {
      config: {
        maxActiveRequests: number;
        maxEventLoopLagMs: number;
        maxMemoryUsageMB: number;
      } | null;
      metrics: {
        activeRequests: number;
        eventLoopLagMs: number;
        memoryUsageMB: number;
        rejections: Record<string, number>;
        isUnderPressure: boolean;
      } | null;
    };
  };
  notifications: AdminNotification[];
}

@Injectable({ providedIn: 'root' })
export class AdminDashboardService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(ConfigFacade);
  private readonly platformId = inject(PLATFORM_ID);
  // Le jeton vit dans un cookie HttpOnly que le JavaScript ne lit pas. Seul un indicateur
  // « session ouverte » est gardé ici, pour retrouver le tableau de bord après un rechargement.
  private readonly SESSION_FLAG_KEY = 'vps-admin-session-open';
  /** Anciennes clés : identifiants en clair, puis jeton de session. Purgées au chargement. */
  private readonly LEGACY_KEYS = ['vps-admin-credentials', 'vps-admin-session'];

  private readonly authenticated = signal<boolean>(this.loadSessionFlag());
  readonly isAuthenticated = this.authenticated.asReadonly();
  readonly snapshot = signal<AdminDashboardSnapshot | null>(null);
  readonly logs = signal<AdminLogEntry[]>([]);
  readonly loading = signal(false);
  readonly logsLoading = signal(false);
  readonly actionLoading = signal(false);
  readonly authError = signal<string | null>(null);
  readonly actionFeedback = signal<string | null>(null);
  readonly lastRefreshedAt = signal<string | null>(null);

  readonly adminEnabled = computed(() => this.config.cfg()?.adminDashboardEnabled ?? false);
  readonly notifications = computed(() => this.snapshot()?.notifications ?? []);
  readonly history = computed(() => this.snapshot()?.history.recentSessions ?? []);

  /** Raised at logout: an answer asked for before it must not bring the data back. */
  private generation = 0;

  async login(user: string, mdp: string): Promise<boolean> {
    const apiPath = this.config.cfg()?.adminApiPath;
    if (!apiPath) {
      return false;
    }

    this.loading.set(true);
    this.authError.set(null);

    try {
      // Le serveur pose le cookie de session ; le corps de la réponse n'est pas lu.
      await firstValueFrom(
        this.http.post(`${apiPath}/login`, { user: user.trim(), mdp }, ADMIN_REQUEST_OPTIONS)
      );
      this.setSessionOpen(true);
    } catch (error) {
      this.handleAuthError(error);
      return false;
    } finally {
      this.loading.set(false);
    }

    const loaded = await this.refreshAll();
    // The password was accepted and the next call refused: the cookie was not kept.
    if (!loaded && !this.authenticated()) {
      this.authError.set(
        "Connexion acceptée, mais le navigateur n'a pas gardé le cookie de session : le tableau de bord exige HTTPS."
      );
    }
    return loaded;
  }

  logout(): void {
    const apiPath = this.config.cfg()?.adminApiPath;
    const wasOpen = this.authenticated();

    this.generation += 1;
    this.setSessionOpen(false);
    this.snapshot.set(null);
    this.logs.set([]);
    this.authError.set(null);
    this.actionFeedback.set(null);

    if (wasOpen && apiPath) {
      // The local session ends at once. Le serveur révoque le jeton du cookie et efface ce dernier.
      this.http.post(`${apiPath}/logout`, null, ADMIN_REQUEST_OPTIONS).subscribe({
        error: (error: unknown) => {
          // Refused: the server already holds no session for this cookie.
          if (error instanceof HttpErrorResponse && error.status === 401) return;
          this.authError.set(
            "La déconnexion n'a pas atteint le serveur : la session peut y rester valide 15 minutes."
          );
        },
      });
    }
  }

  async refreshAll(): Promise<boolean> {
    const apiPath = this.config.cfg()?.adminApiPath;
    if (!this.authenticated() || !apiPath) {
      return false;
    }

    this.loading.set(true);
    this.authError.set(null);
    const generation = this.generation;

    try {
      const [snapshot, logs] = await Promise.all([
        firstValueFrom(
          this.http.get<AdminDashboardSnapshot>(`${apiPath}/summary`, ADMIN_REQUEST_OPTIONS)
        ),
        firstValueFrom(
          this.http.get<{ lines: AdminLogEntry[] }>(
            `${apiPath}/logs?limit=200`,
            ADMIN_REQUEST_OPTIONS
          )
        ),
      ]);

      if (generation !== this.generation) return false;
      this.snapshot.set(snapshot);
      this.logs.set(logs.lines);
      this.lastRefreshedAt.set(new Date().toISOString());
      return true;
    } catch (error) {
      if (generation === this.generation) this.handleAuthError(error);
      return false;
    } finally {
      this.loading.set(false);
    }
  }

  async refreshLogs(): Promise<void> {
    const apiPath = this.config.cfg()?.adminApiPath;
    if (!this.authenticated() || !apiPath) {
      return;
    }

    this.logsLoading.set(true);
    const generation = this.generation;
    try {
      const response = await firstValueFrom(
        this.http.get<{ lines: AdminLogEntry[] }>(
          `${apiPath}/logs?limit=200`,
          ADMIN_REQUEST_OPTIONS
        )
      );
      if (generation === this.generation) this.logs.set(response.lines);
    } catch (error) {
      if (generation === this.generation) this.handleAuthError(error);
    } finally {
      this.logsLoading.set(false);
    }
  }

  async setMaintenance(enabled: boolean, message: string): Promise<void> {
    await this.runAction(async (apiPath) => {
      await firstValueFrom(
        this.http.post(
          `${apiPath}/controls/maintenance`,
          { enabled, message: message.trim() || null },
          ADMIN_REQUEST_OPTIONS
        )
      );
      this.actionFeedback.set(enabled ? 'Mode maintenance activé.' : 'Mode maintenance désactivé.');
    });
  }

  async updateBackpressure(config: {
    maxActiveRequests: number;
    maxEventLoopLagMs: number;
    maxMemoryUsageMB: number;
  }): Promise<void> {
    await this.runAction(async (apiPath) => {
      await firstValueFrom(
        this.http.post(`${apiPath}/controls/backpressure`, config, ADMIN_REQUEST_OPTIONS)
      );
      this.actionFeedback.set('Seuils de backpressure mis à jour.');
    });
  }

  async rotateLogs(): Promise<void> {
    await this.runAction(async (apiPath) => {
      const response = await firstValueFrom(
        this.http.post<{ rotated: boolean }>(`${apiPath}/logs/rotate`, {}, ADMIN_REQUEST_OPTIONS)
      );
      this.actionFeedback.set(
        response.rotated
          ? 'Rotation des logs effectuée.'
          : 'Aucune rotation nécessaire pour le moment.'
      );
    });
  }

  async rollback(revision: string): Promise<void> {
    await this.runAction(async (apiPath) => {
      await firstValueFrom(
        this.http.post(
          `${apiPath}/revisions/${encodeURIComponent(revision)}/rollback`,
          {},
          ADMIN_REQUEST_OPTIONS
        )
      );
      this.actionFeedback.set('Publication revenue à la révision choisie.');
    });
  }

  private async runAction(action: (apiPath: string) => Promise<void>): Promise<void> {
    const apiPath = this.config.cfg()?.adminApiPath;
    if (!this.authenticated() || !apiPath) {
      return;
    }

    this.actionLoading.set(true);
    this.actionFeedback.set(null);

    try {
      await action(apiPath);
      await this.refreshAll();
    } catch (error) {
      this.handleAuthError(error, "L'action a échoué. Réessaie.");
      // The list on screen still offers the revision that is gone.
      if (error instanceof HttpErrorResponse && error.error?.error === 'revision_unavailable') {
        await this.refreshAll();
      }
    } finally {
      this.actionLoading.set(false);
    }
  }

  private handleAuthError(error: unknown, actionFailure?: string): void {
    if (error instanceof HttpErrorResponse && error.status === 429) {
      this.authError.set(buildTooManyAttemptsMessage(error.headers.get('Retry-After')));
      return;
    }

    if (error instanceof HttpErrorResponse && (error.status === 401 || error.status === 403)) {
      // Lu avant de fermer la session : login() ne l'ouvre qu'en cas de succès, donc une session
      // ouverte ici veut dire un cookie refusé, pas un mauvais mot de passe.
      const hadSession = this.authenticated();
      this.setSessionOpen(false);
      this.snapshot.set(null);
      this.logs.set([]);
      this.authError.set(
        hadSession ? 'Session expirée, reconnecte-toi.' : 'Identifiants admin invalides.'
      );
      return;
    }

    if (error instanceof HttpErrorResponse && error.error?.error === 'publication_in_progress') {
      this.actionFeedback.set('Une publication est en cours, réessaie ensuite.');
      return;
    }

    if (error instanceof HttpErrorResponse && error.error?.error === 'revision_unavailable') {
      this.actionFeedback.set("Cette révision n'est plus disponible.");
      return;
    }

    if (
      error instanceof HttpErrorResponse &&
      error.error?.error === 'invalid_backpressure_payload'
    ) {
      this.actionFeedback.set('Valeurs de backpressure invalides.');
      return;
    }

    if (
      error instanceof HttpErrorResponse &&
      error.error?.error === 'invalid_maintenance_payload'
    ) {
      this.actionFeedback.set('Payload maintenance invalide.');
      return;
    }

    if (actionFailure) {
      this.actionFeedback.set(actionFailure);
      return;
    }

    this.authError.set("Impossible de charger le dashboard d'administration.");
  }

  // sessionStorage peut lever (stockage bloqué, quota, navigation privée) : l'indicateur vit
  // alors seulement en mémoire pour la page courante.
  private setSessionOpen(open: boolean): void {
    this.authenticated.set(open);
    if (!this.isBrowser) {
      return;
    }

    try {
      if (open) {
        sessionStorage.setItem(this.SESSION_FLAG_KEY, '1');
      } else {
        sessionStorage.removeItem(this.SESSION_FLAG_KEY);
      }
    } catch {
      // Un échec de persistance ne doit faire échouer ni le login ni la déconnexion.
    }
  }

  private loadSessionFlag(): boolean {
    if (!this.isBrowser) {
      return false;
    }

    for (const key of this.LEGACY_KEYS) {
      try {
        sessionStorage.removeItem(key);
      } catch {
        // Stockage indisponible : rien à purger.
      }
    }

    try {
      return sessionStorage.getItem(this.SESSION_FLAG_KEY) === '1';
    } catch {
      return false;
    }
  }

  private get isBrowser(): boolean {
    return isPlatformBrowser(this.platformId);
  }
}

function buildTooManyAttemptsMessage(retryAfterHeader: string | null): string {
  const retryAfterSeconds = Number(retryAfterHeader);
  if (retryAfterHeader !== null && Number.isInteger(retryAfterSeconds) && retryAfterSeconds > 0) {
    return `Trop de tentatives, réessaie dans ${retryAfterSeconds} s.`;
  }
  return 'Trop de tentatives, réessaie dans un instant.';
}
