import path from 'node:path';

import { EnvConfig } from '../infra/config/env-config';

const ORIGINAL_ENV = { ...process.env };

describe('EnvConfig.sessionsRoot', () => {
  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it('defaults to a folder that is not served and is not inside the content root', () => {
    delete process.env.SESSIONS_ROOT;
    delete process.env.CONTENT_ROOT;

    const sessions = EnvConfig.sessionsRoot();
    const content = EnvConfig.contentRoot();

    expect(sessions).toBe(path.resolve('./tmp/sessions'));
    expect(sessions).not.toBe(content);
    expect(sessions.startsWith(content + path.sep)).toBe(false);
    expect(content.startsWith(sessions + path.sep)).toBe(false);
  });

  it('honours SESSIONS_ROOT, absolute or relative', () => {
    process.env.SESSIONS_ROOT = path.resolve('/data/sessions');
    expect(EnvConfig.sessionsRoot()).toBe(path.resolve('/data/sessions'));

    process.env.SESSIONS_ROOT = './tmp/other-sessions';
    expect(EnvConfig.sessionsRoot()).toBe(path.resolve('./tmp/other-sessions'));
  });
});
