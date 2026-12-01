import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { StagingManager } from '../infra/filesystem/staging-manager';

describe('StagingManager.purgeAll with a sessions root', () => {
  let base: string;

  beforeEach(() => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'purge-sessions-'));
    for (const dir of ['content', 'assets', 'sessions']) {
      fs.mkdirSync(path.join(base, dir));
      fs.writeFileSync(path.join(base, dir, 'file.json'), '{}');
    }
  });

  afterEach(() => {
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('also empties the sessions root', async () => {
    const manager = new StagingManager(
      path.join(base, 'content'),
      path.join(base, 'assets'),
      undefined,
      path.join(base, 'sessions')
    );

    await manager.purgeAll();

    expect(fs.readdirSync(path.join(base, 'content'))).toEqual([]);
    expect(fs.readdirSync(path.join(base, 'assets'))).toEqual([]);
    expect(fs.readdirSync(path.join(base, 'sessions'))).toEqual([]);
  });

  it('leaves sessions alone when no sessions root is given', async () => {
    const manager = new StagingManager(path.join(base, 'content'), path.join(base, 'assets'));

    await manager.purgeAll();

    expect(fs.readdirSync(path.join(base, 'sessions'))).toEqual(['file.json']);
  });
});
