import { createHash } from 'node:crypto';
import path from 'node:path';

import { EnvConfig } from '../infra/config/env-config';

const ORIGINAL_ENV = { ...process.env };
const BOM = String.fromCharCode(0xfeff);

describe('EnvConfig', () => {
  const originalCwd = process.cwd();

  afterEach(() => {
    process.chdir(originalCwd);
    process.env = { ...ORIGINAL_ENV };
  });

  it('should parse allowed origins as a trimmed list', () => {
    process.env.ALLOWED_ORIGINS = ' https://a.com , http://b.local ,, ';
    expect(EnvConfig.allowedOrigins()).toEqual(['https://a.com', 'http://b.local']);
  });

  it('should fall back to defaults when env vars are missing', () => {
    delete process.env.ASSETS_ROOT;
    delete process.env.CONTENT_ROOT;
    delete process.env.UI_ROOT;
    delete process.env.API_KEY;
    delete process.env.PORT;
    delete process.env.LOGGER_LEVEL;
    delete process.env.LOG_FILE_PATH;
    delete process.env.MAX_EVENT_LOOP_LAG_MS;
    delete process.env.MAX_MEMORY_USAGE_MB;
    process.env.NODE_ENV = 'test';

    expect(EnvConfig.assetsRoot()).toBe(path.resolve('./tmp/assets'));
    expect(EnvConfig.contentRoot()).toBe(path.resolve('./tmp/site-content'));
    expect(EnvConfig.uiRoot()).toBe(path.resolve('./tmp/ui'));
    expect(EnvConfig.apiKey()).toBe('devkeylocal');
    expect(EnvConfig.port()).toBe(3000);
    expect(EnvConfig.loggerLevel()).toBe('info');
    expect(EnvConfig.logFilePath()).toBe(path.resolve('./node.log'));
    expect(EnvConfig.maxEventLoopLagMs()).toBe(5000);
    expect(EnvConfig.maxMemoryUsageMB()).toBe(2048);
    expect(EnvConfig.finalizationSseEnabled()).toBe(true);
  });

  it('should coerce and clamp logger level to allowed values', () => {
    process.env.LOGGER_LEVEL = 'DeBuG';
    expect(EnvConfig.loggerLevel()).toBe('debug');

    process.env.LOGGER_LEVEL = 'unknown';
    expect(EnvConfig.loggerLevel()).toBe('info');
  });

  it('should normalize and parse port numbers safely', () => {
    process.env.PORT = '8081';
    expect(EnvConfig.port()).toBe(8081);

    process.env.PORT = 'not-a-number';
    expect(EnvConfig.port()).toBe(3000);
  });

  it('should parse configurable backpressure thresholds', () => {
    process.env.MAX_EVENT_LOOP_LAG_MS = '750';
    process.env.MAX_MEMORY_USAGE_MB = '768';

    expect(EnvConfig.maxEventLoopLagMs()).toBe(750);
    expect(EnvConfig.maxMemoryUsageMB()).toBe(768);
  });

  describe('apiKeys (API_KEYS)', () => {
    const HASH = 'A'.repeat(64);

    it('is empty when API_KEYS is not set', () => {
      delete process.env.API_KEYS;
      expect(EnvConfig.apiKeys()).toEqual([]);
    });

    it('parses the JSON list and lowercases the hashes', () => {
      process.env.API_KEYS = JSON.stringify([
        { id: 'laptop', label: 'Laptop', hash: HASH },
        { id: 'desktop', hash: 'b'.repeat(64) },
      ]);
      expect(EnvConfig.apiKeys()).toEqual([
        { id: 'laptop', label: 'Laptop', hash: 'a'.repeat(64) },
        { id: 'desktop', hash: 'b'.repeat(64) },
      ]);
    });

    it.each([
      ['not JSON', 'nope'],
      ['not a list', JSON.stringify({ id: 'a', hash: HASH })],
      ['an empty id', JSON.stringify([{ id: ' ', hash: HASH }])],
      ['a hash that is not sha256 hex', JSON.stringify([{ id: 'a', hash: 'abc' }])],
      [
        'a duplicated id',
        JSON.stringify([
          { id: 'a', hash: HASH },
          { id: 'a', hash: HASH },
        ]),
      ],
      ['the id reserved for API_KEY', JSON.stringify([{ id: 'default', hash: HASH }])],
      [
        'the same hash under two ids',
        JSON.stringify([
          { id: 'a', hash: HASH },
          { id: 'b', hash: HASH },
        ]),
      ],
    ])('throws on %s', (_case, value) => {
      process.env.API_KEYS = value;
      expect(() => EnvConfig.apiKeys()).toThrow(/API_KEYS/);
    });

    it('refuses an entry that repeats the key of API_KEY', () => {
      process.env.API_KEY = 'shared-key';
      const hash = createHash('sha256').update('shared-key').digest('hex');
      process.env.API_KEYS = JSON.stringify([{ id: 'a', hash }]);
      expect(() => EnvConfig.apiKeys()).toThrow(/API_KEYS/);
    });

    it.each([
      [undefined, 0.5],
      ['0', 0],
      ['0.8', 0.8],
      ['2', 0.5],
      ['abc', 0.5],
    ])('reads PUBLISH_MAX_DELETE_RATIO=%s as %s', (value, expected) => {
      if (value === undefined) delete process.env.PUBLISH_MAX_DELETE_RATIO;
      else process.env.PUBLISH_MAX_DELETE_RATIO = value;
      expect(EnvConfig.publishMaxDeleteRatio()).toBe(expected);
      delete process.env.PUBLISH_MAX_DELETE_RATIO;
    });

    it('lets API_KEY be absent in production when API_KEYS is set', () => {
      delete process.env.API_KEY;
      process.env.NODE_ENV = 'production';
      process.env.API_KEYS = JSON.stringify([{ id: 'a', hash: HASH }]);
      expect(EnvConfig.apiKey()).toBe('');
    });

    it('still requires a key in production when neither is set', () => {
      delete process.env.API_KEY;
      delete process.env.API_KEYS;
      process.env.NODE_ENV = 'production';
      expect(() => EnvConfig.apiKey()).toThrow(/API_KEY/);
    });
  });

  describe('sessionLockWaitWarnSeconds', () => {
    it('defaults to 30 seconds', () => {
      delete process.env.SESSION_LOCK_WAIT_WARN_SECONDS;
      expect(EnvConfig.sessionLockWaitWarnSeconds()).toBe(30);
    });

    it('reads a valid value', () => {
      process.env.SESSION_LOCK_WAIT_WARN_SECONDS = ' 45 ';
      expect(EnvConfig.sessionLockWaitWarnSeconds()).toBe(45);
    });

    it.each(['not-a-number', '0', '-5', 'Infinity', ''])('falls back to 30 for %p', (value) => {
      process.env.SESSION_LOCK_WAIT_WARN_SECONDS = value;
      expect(EnvConfig.sessionLockWaitWarnSeconds()).toBe(30);
    });
  });

  describe('sessionAbandonAfterHours', () => {
    it('defaults to 48 hours', () => {
      delete process.env.SESSION_ABANDON_AFTER_HOURS;
      expect(EnvConfig.sessionAbandonAfterHours()).toBe(48);
    });

    it('reads a valid value, tolerating spaces and a BOM', () => {
      process.env.SESSION_ABANDON_AFTER_HOURS = ' 72 ';
      expect(EnvConfig.sessionAbandonAfterHours()).toBe(72);

      process.env.SESSION_ABANDON_AFTER_HOURS = `${BOM}12`;
      expect(EnvConfig.sessionAbandonAfterHours()).toBe(12);
    });

    it('accepts 0, which disables the purge', () => {
      process.env.SESSION_ABANDON_AFTER_HOURS = '0';
      expect(EnvConfig.sessionAbandonAfterHours()).toBe(0);
    });

    it.each(['not-a-number', '-5', 'Infinity', '', '   '])('falls back to 48 for %p', (value) => {
      process.env.SESSION_ABANDON_AFTER_HOURS = value;
      expect(EnvConfig.sessionAbandonAfterHours()).toBe(48);
    });
  });

  describe('sessionRetentionDays', () => {
    it('defaults to 30 days', () => {
      delete process.env.SESSION_RETENTION_DAYS;
      expect(EnvConfig.sessionRetentionDays()).toBe(30);
    });

    it('reads a valid value, tolerating spaces and a BOM', () => {
      process.env.SESSION_RETENTION_DAYS = ' 90 ';
      expect(EnvConfig.sessionRetentionDays()).toBe(90);

      process.env.SESSION_RETENTION_DAYS = `${BOM}7`;
      expect(EnvConfig.sessionRetentionDays()).toBe(7);
    });

    it('accepts 0, which disables the deletion', () => {
      process.env.SESSION_RETENTION_DAYS = '0';
      expect(EnvConfig.sessionRetentionDays()).toBe(0);
    });

    it.each(['not-a-number', '-5', 'Infinity', '', '   '])('falls back to 30 for %p', (value) => {
      process.env.SESSION_RETENTION_DAYS = value;
      expect(EnvConfig.sessionRetentionDays()).toBe(30);
    });
  });

  describe('finalizationHistoryMaxBytes', () => {
    it('defaults to 5 MiB', () => {
      delete process.env.FINALIZATION_HISTORY_MAX_BYTES;
      expect(EnvConfig.finalizationHistoryMaxBytes()).toBe(5242880);
    });

    it('reads a valid value, tolerating spaces and a BOM', () => {
      process.env.FINALIZATION_HISTORY_MAX_BYTES = ' 1048576 ';
      expect(EnvConfig.finalizationHistoryMaxBytes()).toBe(1048576);

      process.env.FINALIZATION_HISTORY_MAX_BYTES = `${BOM}4096`;
      expect(EnvConfig.finalizationHistoryMaxBytes()).toBe(4096);
    });

    it('accepts 0, which disables the rotation', () => {
      process.env.FINALIZATION_HISTORY_MAX_BYTES = '0';
      expect(EnvConfig.finalizationHistoryMaxBytes()).toBe(0);
    });

    it.each(['not-a-number', '-5', 'Infinity', '', '   '])(
      'falls back to 5242880 for %p',
      (value) => {
        process.env.FINALIZATION_HISTORY_MAX_BYTES = value;
        expect(EnvConfig.finalizationHistoryMaxBytes()).toBe(5242880);
      }
    );
  });

  describe.each([
    ['UPLOAD_MAX_CHUNKS_PER_UPLOAD', () => EnvConfig.uploadMaxChunksPerUpload(), 200],
    ['UPLOAD_MAX_BYTES_PER_UPLOAD', () => EnvConfig.uploadMaxBytesPerUpload(), 512 * 1024 ** 2],
    [
      'UPLOAD_MAX_INFLIGHT_BYTES_PER_SESSION',
      () => EnvConfig.uploadMaxInflightBytesPerSession(),
      1024 ** 3,
    ],
    ['UPLOAD_MAX_INFLIGHT_BYTES_TOTAL', () => EnvConfig.uploadMaxInflightBytesTotal(), 1024 ** 3],
    [
      'UPLOAD_MAX_DECOMPRESSED_BYTES',
      () => EnvConfig.uploadMaxDecompressedBytes(),
      256 * 1024 ** 2,
    ],
  ])('%s', (name, read, fallback) => {
    it('has its documented default', () => {
      delete process.env[name];
      expect(read()).toBe(fallback);
    });

    it('reads a valid value, tolerating spaces and a BOM', () => {
      process.env[name] = ' 300 ';
      expect(read()).toBe(300);
      process.env[name] = `${BOM}7`;
      expect(read()).toBe(7);
    });

    it('accepts 0, which disables the limit', () => {
      process.env[name] = '0';
      expect(read()).toBe(0);
    });

    it.each(['not-a-number', '-5', 'Infinity', '1.5', '', '   '])(
      'falls back to the default for %p',
      (value) => {
        process.env[name] = value;
        expect(read()).toBe(fallback);
      }
    );
  });

  describe('sessionPurgeIntervalMinutes', () => {
    it('defaults to 60 minutes', () => {
      delete process.env.SESSION_PURGE_INTERVAL_MINUTES;
      expect(EnvConfig.sessionPurgeIntervalMinutes()).toBe(60);
    });

    it('reads an integer or a decimal value, tolerating spaces and a BOM', () => {
      process.env.SESSION_PURGE_INTERVAL_MINUTES = ' 15 ';
      expect(EnvConfig.sessionPurgeIntervalMinutes()).toBe(15);

      process.env.SESSION_PURGE_INTERVAL_MINUTES = '0.5';
      expect(EnvConfig.sessionPurgeIntervalMinutes()).toBe(0.5);

      process.env.SESSION_PURGE_INTERVAL_MINUTES = `${BOM}30`;
      expect(EnvConfig.sessionPurgeIntervalMinutes()).toBe(30);
    });

    it.each(['not-a-number', '0', '-1', 'Infinity', ''])('falls back to 60 for %p', (value) => {
      process.env.SESSION_PURGE_INTERVAL_MINUTES = value;
      expect(EnvConfig.sessionPurgeIntervalMinutes()).toBe(60);
    });

    it('accepts 35791 minutes, the largest interval setInterval can hold', () => {
      process.env.SESSION_PURGE_INTERVAL_MINUTES = '35791';
      expect(EnvConfig.sessionPurgeIntervalMinutes()).toBe(35791);
    });

    // Above 2147483647 ms, Node runs setInterval every 1 ms instead.
    it.each(['35791.5', '35792', '100000'])(
      'falls back to 60 for %p, too large for setInterval',
      (value) => {
        process.env.SESSION_PURGE_INTERVAL_MINUTES = value;
        expect(EnvConfig.sessionPurgeIntervalMinutes()).toBe(60);
      }
    );
  });

  it('should allow realtime finalization SSE to be disabled explicitly', () => {
    process.env.FINALIZATION_SSE_ENABLED = 'false';

    expect(EnvConfig.finalizationSseEnabled()).toBe(false);
  });

  it('should normalize admin dashboard configuration', () => {
    process.env.ADMIN_API_PATH = 'internal/admin/';
    process.env.ADMIN_USERNAME_HASH = 'hash-user';
    process.env.ADMIN_PASSWORD_HASH = 'hash-password';

    expect(EnvConfig.adminApiPath()).toBe('/internal/admin');
    expect(EnvConfig.adminDashboardEnabled()).toBe(true);
  });

  describe('baseUrlOrNull', () => {
    it('returns the origin of a valid BASE_URL, dropping path and credentials', () => {
      process.env.BASE_URL = ' https://user:pw@Example.com:8443/some/path?x=1 ';

      expect(EnvConfig.baseUrlOrNull()).toBe('https://example.com:8443');
    });

    it.each([
      ['http://localhost:3000/x', 'http://localhost:3000'],
      ['HTTPS://Example.com', 'https://example.com'],
    ])('accepts the http(s) value %j', (value, origin) => {
      const logger = { warn: jest.fn() };
      process.env.BASE_URL = value;

      expect(EnvConfig.baseUrlOrNull(logger)).toBe(origin);
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it('returns undefined without warning when BASE_URL is unset or blank', () => {
      const logger = { warn: jest.fn() };
      delete process.env.BASE_URL;
      expect(EnvConfig.baseUrlOrNull(logger)).toBeUndefined();

      process.env.BASE_URL = '   ';
      expect(EnvConfig.baseUrlOrNull(logger)).toBeUndefined();

      expect(logger.warn).not.toHaveBeenCalled();
    });

    it.each([
      'not a url',
      'example.com',
      '/relative',
      'data:text/plain,x',
      'ftp://x',
      'ws://x',
      'wss://x.example',
      'file:///etc/passwd',
    ])('returns undefined and warns for the invalid value %j', (value) => {
      const logger = { warn: jest.fn() };
      process.env.BASE_URL = value;

      expect(EnvConfig.baseUrlOrNull(logger)).toBeUndefined();
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(logger.warn.mock.calls[0][0]).not.toContain(value);
    });
  });

  describe('adminSessionSecret', () => {
    it('returns the trimmed secret when set', () => {
      process.env.ADMIN_SESSION_SECRET = '  a-long-random-secret \n';

      expect(EnvConfig.adminSessionSecret()).toBe('a-long-random-secret');
    });

    it('returns undefined when unset or blank', () => {
      delete process.env.ADMIN_SESSION_SECRET;
      expect(EnvConfig.adminSessionSecret()).toBeUndefined();

      process.env.ADMIN_SESSION_SECRET = '  ';
      expect(EnvConfig.adminSessionSecret()).toBeUndefined();
    });
  });

  describe('trustProxy', () => {
    it('defaults to 0 hops', () => {
      delete process.env.TRUST_PROXY;
      expect(EnvConfig.trustProxy()).toBe(0);
    });

    it('returns the configured number of hops', () => {
      process.env.TRUST_PROXY = ' 2 ';
      expect(EnvConfig.trustProxy()).toBe(2);
    });

    it.each(['-1', '1.5', 'true', 'abc', ''])('falls back to 0 for %j', (value) => {
      process.env.TRUST_PROXY = value;
      expect(EnvConfig.trustProxy()).toBe(0);
    });
  });

  describe('adminBearerScriptsEnabled', () => {
    it('is disabled by default', () => {
      delete process.env.ADMIN_BEARER_SCRIPTS_ENABLED;
      expect(EnvConfig.adminBearerScriptsEnabled()).toBe(false);
    });

    it.each(['true', ' TRUE ', '1'])('is enabled for %j', (value) => {
      process.env.ADMIN_BEARER_SCRIPTS_ENABLED = value;
      expect(EnvConfig.adminBearerScriptsEnabled()).toBe(true);
    });

    it.each(['false', '0', 'yes', ''])('stays disabled for %j', (value) => {
      process.env.ADMIN_BEARER_SCRIPTS_ENABLED = value;
      expect(EnvConfig.adminBearerScriptsEnabled()).toBe(false);
    });
  });

  describe('adminLegacyStreamTokenEnabled', () => {
    it('is disabled by default', () => {
      delete process.env.ADMIN_LEGACY_STREAM_TOKEN;
      expect(EnvConfig.adminLegacyStreamTokenEnabled()).toBe(false);
    });

    it.each(['true', ' TRUE ', '1'])('is enabled for %j', (value) => {
      process.env.ADMIN_LEGACY_STREAM_TOKEN = value;
      expect(EnvConfig.adminLegacyStreamTokenEnabled()).toBe(true);
    });

    it.each(['false', '0', 'yes', ''])('stays disabled for %j', (value) => {
      process.env.ADMIN_LEGACY_STREAM_TOKEN = value;
      expect(EnvConfig.adminLegacyStreamTokenEnabled()).toBe(false);
    });
  });

  describe('adminSecureCookie', () => {
    it('is on in production', () => {
      process.env.NODE_ENV = 'production';
      expect(EnvConfig.adminSecureCookie()).toBe(true);
    });

    it.each(['development', 'test'])('is off in %s', (env) => {
      process.env.NODE_ENV = env;
      expect(EnvConfig.adminSecureCookie()).toBe(false);
    });
  });

  describe('adminRevokedTokensFile', () => {
    it('defaults to a file ignored by the session listing, next to the sessions', () => {
      delete process.env.ADMIN_REVOKED_TOKENS_FILE;
      process.env.SESSIONS_ROOT = path.resolve('/data/sessions');

      expect(EnvConfig.adminRevokedTokensFile()).toBe(
        path.join(path.resolve('/data/sessions'), '_admin-revoked-tokens.json')
      );
    });

    it('can be overridden', () => {
      process.env.ADMIN_REVOKED_TOKENS_FILE = path.resolve('/x/revoked.json');

      expect(EnvConfig.adminRevokedTokensFile()).toBe(path.resolve('/x/revoked.json'));
    });
  });

  it('should resolve relative paths from the workspace root even if cwd changes', () => {
    process.chdir(path.join(originalCwd, 'apps', 'node'));
    process.env.CONTENT_ROOT = './tmp/site-content';
    process.env.LOG_FILE_PATH = './tmp/logs/node.log';

    expect(EnvConfig.contentRoot()).toBe(path.join(originalCwd, 'tmp', 'site-content'));
    expect(EnvConfig.logFilePath()).toBe(path.join(originalCwd, 'tmp', 'logs', 'node.log'));
  });
});
