import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { ConfigFacade } from '../../facades/config-facade';
import { type AdminDashboardSnapshot, AdminDashboardService } from '../admin-dashboard.service';

const ADMIN_API_PATH = '/admin-api';
const SESSION_FLAG_KEY = 'vps-admin-session-open';
const CSRF_HEADER = 'X-Admin-CSRF';

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function createService(): AdminDashboardService {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      AdminDashboardService,
      {
        provide: ConfigFacade,
        useValue: { cfg: () => ({ adminApiPath: ADMIN_API_PATH, adminDashboardEnabled: true }) },
      },
      { provide: PLATFORM_ID, useValue: 'browser' },
    ],
  });
  return TestBed.inject(AdminDashboardService);
}

describe('AdminDashboardService', () => {
  let service: AdminDashboardService;
  let httpTestingController: HttpTestingController;

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    service = createService();
    httpTestingController = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTestingController.verify();
    sessionStorage.clear();
    localStorage.clear();
  });

  function flushRefresh(): void {
    httpTestingController
      .expectOne((r) => r.url === `${ADMIN_API_PATH}/summary`)
      .flush({ notifications: [], history: { recentSessions: [] } });
    httpTestingController
      .expectOne((r) => r.url.startsWith(`${ADMIN_API_PATH}/logs`))
      .flush({ lines: [] });
  }

  /** Simule une session ouverte (cookie posé par le serveur, indicateur local présent). */
  function openSession(): AdminDashboardService {
    sessionStorage.setItem(SESSION_FLAG_KEY, '1');
    service = createService();
    httpTestingController = TestBed.inject(HttpTestingController);
    return service;
  }

  it('relies on the session cookie after login, without reading or storing any token', async () => {
    const loginPromise = service.login('admin', 'secret');

    const loginRequest = httpTestingController.expectOne(`${ADMIN_API_PATH}/login`);
    expect(loginRequest.request.method).toBe('POST');
    expect(loginRequest.request.body).toEqual({ user: 'admin', mdp: 'secret' });
    expect(loginRequest.request.withCredentials).toBe(true);
    // Même si un serveur configuré pour les scripts renvoie le jeton, l'UI l'ignore.
    loginRequest.flush({
      token: 'tok-123',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    await tick();

    const summaryRequest = httpTestingController.expectOne(
      (r) => r.url === `${ADMIN_API_PATH}/summary`
    );
    expect(summaryRequest.request.headers.has('Authorization')).toBe(false);
    expect(summaryRequest.request.headers.has('x-admin-mdp')).toBe(false);
    expect(summaryRequest.request.withCredentials).toBe(true);
    summaryRequest.flush({ notifications: [], history: { recentSessions: [] } });
    httpTestingController
      .expectOne((r) => r.url.startsWith(`${ADMIN_API_PATH}/logs`))
      .flush({ lines: [] });

    const ok = await loginPromise;

    expect(ok).toBe(true);
    expect(service.isAuthenticated()).toBe(true);
    const stored = JSON.stringify({ ...sessionStorage }) + JSON.stringify({ ...localStorage });
    expect(stored).not.toContain('tok-123');
    expect(stored).not.toContain('secret');
  });

  it('sends the CSRF header on modifying admin requests', async () => {
    openSession();

    const actionPromise = service.rotateLogs();
    const rotate = httpTestingController.expectOne(`${ADMIN_API_PATH}/logs/rotate`);
    expect(rotate.request.method).toBe('POST');
    expect(rotate.request.headers.get(CSRF_HEADER)).toBe('1');
    expect(rotate.request.headers.has('Authorization')).toBe(false);
    expect(rotate.request.withCredentials).toBe(true);
    rotate.flush({ rotated: true });
    await tick();
    flushRefresh();
    await actionPromise;

    const maintenancePromise = service.setMaintenance(true, 'travaux');
    const maintenance = httpTestingController.expectOne(`${ADMIN_API_PATH}/controls/maintenance`);
    expect(maintenance.request.headers.get(CSRF_HEADER)).toBe('1');
    maintenance.flush({});
    await tick();
    flushRefresh();
    await maintenancePromise;

    const backpressurePromise = service.updateBackpressure({
      maxActiveRequests: 1,
      maxEventLoopLagMs: 1,
      maxMemoryUsageMB: 1,
    });
    const backpressure = httpTestingController.expectOne(`${ADMIN_API_PATH}/controls/backpressure`);
    expect(backpressure.request.headers.get(CSRF_HEADER)).toBe('1');
    backpressure.flush({});
    await tick();
    flushRefresh();
    await backpressurePromise;
  });

  it('ends the session when the API rejects the cookie', async () => {
    const loginPromise = service.login('admin', 'secret');
    httpTestingController.expectOne(`${ADMIN_API_PATH}/login`).flush({ expiresAt: 'x' });
    await tick();

    httpTestingController
      .match((r) => r.url === `${ADMIN_API_PATH}/summary`)
      .forEach((r) => r.flush('unauthorized', { status: 401, statusText: 'Unauthorized' }));
    httpTestingController
      .match((r) => r.url.startsWith(`${ADMIN_API_PATH}/logs`))
      .forEach((r) => r.flush('unauthorized', { status: 401, statusText: 'Unauthorized' }));

    const ok = await loginPromise;

    expect(ok).toBe(false);
    expect(service.isAuthenticated()).toBe(false);
    expect(sessionStorage.getItem(SESSION_FLAG_KEY)).toBeNull();
  });

  it('calls logout with the CSRF header so the server revokes and clears the cookie', () => {
    openSession();

    service.logout();

    const logoutRequest = httpTestingController.expectOne(`${ADMIN_API_PATH}/logout`);
    expect(logoutRequest.request.method).toBe('POST');
    expect(logoutRequest.request.headers.get(CSRF_HEADER)).toBe('1');
    expect(logoutRequest.request.headers.has('Authorization')).toBe(false);
    expect(logoutRequest.request.withCredentials).toBe(true);
    logoutRequest.flush(null, { status: 204, statusText: 'No Content' });
    expect(service.isAuthenticated()).toBe(false);
    expect(sessionStorage.getItem(SESSION_FLAG_KEY)).toBeNull();
  });

  it('clears the local session even when the logout call fails', () => {
    openSession();

    expect(() => service.logout()).not.toThrow();
    httpTestingController
      .expectOne(`${ADMIN_API_PATH}/logout`)
      .flush('server error', { status: 500, statusText: 'Internal Server Error' });

    expect(service.isAuthenticated()).toBe(false);
    expect(sessionStorage.getItem(SESSION_FLAG_KEY)).toBeNull();
    expect(service.snapshot()).toBeNull();
  });

  it('does not call the server on logout when no session is open', () => {
    service.logout();

    httpTestingController.expectNone(`${ADMIN_API_PATH}/logout`);
    expect(service.isAuthenticated()).toBe(false);
  });

  it('reports a failed login without opening a session', async () => {
    const loginPromise = service.login('admin', 'wrong');

    httpTestingController
      .expectOne(`${ADMIN_API_PATH}/login`)
      .flush('forbidden', { status: 403, statusText: 'Forbidden' });

    const ok = await loginPromise;

    expect(ok).toBe(false);
    expect(service.isAuthenticated()).toBe(false);
    expect(sessionStorage.getItem(SESSION_FLAG_KEY)).toBeNull();
  });

  describe('session storage', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('starts unauthenticated when reading the storage throws', () => {
      jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('storage blocked');
      });

      expect(createService().isAuthenticated()).toBe(false);
    });

    it('purges the legacy clear-text credentials and the legacy stored token on load', () => {
      sessionStorage.setItem('vps-admin-credentials', '{"user":"admin","mdp":"secret"}');
      sessionStorage.setItem('vps-admin-session', 'tok-legacy');

      createService();

      expect(sessionStorage.getItem('vps-admin-credentials')).toBeNull();
      expect(sessionStorage.getItem('vps-admin-session')).toBeNull();
    });

    it('restores an open session on load from the flag alone', () => {
      sessionStorage.setItem(SESSION_FLAG_KEY, '1');

      expect(createService().isAuthenticated()).toBe(true);
    });

    it('still completes the login when persisting the flag throws', async () => {
      jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('quota exceeded');
      });

      const loginPromise = service.login('admin', 'secret');
      httpTestingController.expectOne(`${ADMIN_API_PATH}/login`).flush({ expiresAt: 'x' });
      await tick();
      flushRefresh();

      expect(await loginPromise).toBe(true);
      expect(service.isAuthenticated()).toBe(true);
    });

    it('does not throw on logout when clearing the flag throws', () => {
      openSession();
      jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
        throw new Error('storage blocked');
      });

      expect(() => service.logout()).not.toThrow();
      httpTestingController
        .expectOne(`${ADMIN_API_PATH}/logout`)
        .flush(null, { status: 204, statusText: 'No Content' });

      expect(service.isAuthenticated()).toBe(false);
    });
  });

  describe('error messages', () => {
    function failRefresh(
      status: number,
      statusText: string,
      headers: Record<string, string> = {}
    ): void {
      httpTestingController
        .match((r) => r.url === `${ADMIN_API_PATH}/summary`)
        .forEach((r) => r.flush('error', { status, statusText, headers }));
      httpTestingController
        .match((r) => r.url.startsWith(`${ADMIN_API_PATH}/logs`))
        .forEach((r) => r.flush('error', { status, statusText, headers }));
    }

    it('tells how long to wait when rate limited with a Retry-After header', async () => {
      const loginPromise = service.login('admin', 'secret');

      httpTestingController.expectOne(`${ADMIN_API_PATH}/login`).flush('too many', {
        status: 429,
        statusText: 'Too Many Requests',
        headers: { 'Retry-After': '42' },
      });
      await loginPromise;

      expect(service.authError()).toBe('Trop de tentatives, réessaie dans 42 s.');
    });

    it('asks to retry shortly when rate limited without a Retry-After header', async () => {
      const loginPromise = service.login('admin', 'secret');

      httpTestingController
        .expectOne(`${ADMIN_API_PATH}/login`)
        .flush('too many', { status: 429, statusText: 'Too Many Requests' });
      await loginPromise;

      expect(service.authError()).toBe('Trop de tentatives, réessaie dans un instant.');
    });

    it('keeps the open session and its data when rate limited', async () => {
      openSession();
      const snapshot = { notifications: [] } as unknown as AdminDashboardSnapshot;
      service.snapshot.set(snapshot);
      const refreshPromise = service.refreshAll();

      failRefresh(429, 'Too Many Requests', { 'Retry-After': '3' });
      await refreshPromise;

      expect(service.authError()).toBe('Trop de tentatives, réessaie dans 3 s.');
      expect(service.isAuthenticated()).toBe(true);
      expect(sessionStorage.getItem(SESSION_FLAG_KEY)).toBe('1');
      expect(service.snapshot()).toBe(snapshot);
    });

    it('reports an expired session when an open session is refused with 401', async () => {
      openSession();
      const refreshPromise = service.refreshAll();

      failRefresh(401, 'Unauthorized');
      await refreshPromise;

      expect(service.authError()).toBe('Session expirée, reconnecte-toi.');
      expect(service.isAuthenticated()).toBe(false);
      expect(sessionStorage.getItem(SESSION_FLAG_KEY)).toBeNull();
      expect(service.snapshot()).toBeNull();
      expect(service.logs()).toEqual([]);
    });

    it('reports invalid credentials when the login itself is refused with 401', async () => {
      const loginPromise = service.login('admin', 'wrong');

      httpTestingController
        .expectOne(`${ADMIN_API_PATH}/login`)
        .flush('unauthorized', { status: 401, statusText: 'Unauthorized' });
      await loginPromise;

      expect(service.authError()).toBe('Identifiants admin invalides.');
      expect(service.isAuthenticated()).toBe(false);
    });
  });
});
