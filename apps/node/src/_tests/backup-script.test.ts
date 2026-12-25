import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { RevisionStore } from '../infra/filesystem/revision-store';

const SCRIPT = path.resolve(__dirname, '../../../../scripts/backup.mjs');

const run = (...args: string[]) => spawnSync('node', [SCRIPT, ...args], { encoding: 'utf8' });

describe('scripts/backup.mjs', () => {
  let root: string;
  const at = (...segments: string[]) => path.join(root, ...segments);

  const write = async (relative: string, content: string) => {
    await fs.mkdir(path.dirname(at(relative)), { recursive: true });
    await fs.writeFile(at(relative), content, 'utf8');
  };
  const read = (relative: string) => fs.readFile(at(relative), 'utf8');
  const exists = (relative: string) =>
    fs.stat(at(relative)).then(
      () => true,
      () => false
    );

  const backup = (out = 'backups') =>
    run(
      'backup',
      ...['--content', at('live/content'), '--assets', at('live/assets')],
      ...['--sessions', at('live/sessions'), '--config', at('live/compose.yml'), '--out', at(out)]
    );
  const latestBackup = async () => path.join(at('backups'), (await fs.readdir(at('backups')))[0]);
  const restore = (from: string) =>
    run(
      'restore',
      ...['--from', from, '--content', at('new/content'), '--assets', at('new/assets')],
      ...['--sessions', at('new/sessions'), '--config-out', at('new/config')]
    );

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'backup-'));
    await write('live/content/_manifest.json', '{"pages":[]}');
    await write('live/content/.admin/finalization-history.jsonl', '{"jobId":"1"}\n');
    await write('live/content/folder/page.html', '<p>Page</p>');
    await write('live/assets/image.png', 'png');
    await write('live/sessions/abc.json', '{"id":"abc"}');
    await write('live/compose.yml', 'services: {}');
    await fs.mkdir(at('live/assets/empty'), { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it.each([
    ['an unfinished migration', 'migration.json', 'unfinished'],
    ['revisions without pointer', '11111111-1111-4111-8111-111111111111.meta.json', 'pointer'],
  ])('refuses to back up %s', async (_label, file, message) => {
    await write(`live/content/.revisions/${file}`, '{}');

    const result = backup();

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(message);
  });

  it('keeps only the served revision and its pointer', async () => {
    const served = '11111111-1111-4111-8111-111111111111';
    const older = '22222222-2222-4222-8222-222222222222';
    const pointer = JSON.stringify({ state: 'active', revision: served });
    await write('live/content/.revisions/current.json', pointer);
    for (const id of [served, older]) {
      await write(`live/content/.revisions/${id}.meta.json`, '{}');
      await write(`live/content/.revisions/${id}/page.html`, id);
      await write(`live/assets/.revisions/${id}/image.png`, id);
    }

    expect(backup().status).toBe(0);
    expect(restore(await latestBackup()).stderr).toBe('');

    expect(await read('new/content/.revisions/current.json')).toBe(pointer);
    expect(await read(`new/content/.revisions/${served}/page.html`)).toBe(served);
    expect(await read(`new/assets/.revisions/${served}/image.png`)).toBe(served);
    expect(await exists(`new/content/.revisions/${older}`)).toBe(false);
    expect(await exists(`new/assets/.revisions/${older}`)).toBe(false);
  });

  it('restores what was backed up, history and empty folders included', async () => {
    expect(backup().status).toBe(0);

    const result = restore(await latestBackup());

    expect(result.stderr).toBe('');
    expect(await read('new/content/folder/page.html')).toBe('<p>Page</p>');
    expect(await read('new/content/.admin/finalization-history.jsonl')).toBe('{"jobId":"1"}\n');
    expect(await read('new/assets/image.png')).toBe('png');
    expect(await read('new/sessions/abc.json')).toBe('{"id":"abc"}');
    expect(await read('new/config/compose.yml')).toBe('services: {}');
    expect(await exists('new/assets/empty')).toBe(true);
  });

  it('verifies a backup without restoring it, and reports an altered file', async () => {
    backup();
    const from = await latestBackup();

    expect(run('verify', '--from', from).status).toBe(0);
    await fs.writeFile(path.join(from, 'assets/image.png'), 'altered', 'utf8');
    const result = run('verify', '--from', from);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Corrupted file in the backup: assets/image.png');
    expect(await exists('new')).toBe(false);
  });

  // The script cannot import the server code: this is what keeps their two layouts together.
  it('restores a store the server wrote into one the server serves', async () => {
    const storeAt = (base: string, enabled = true): RevisionStore => {
      const revisions = new RevisionStore(
        { contentRoot: () => at(base, 'content'), assetsRoot: () => at(base, 'assets') },
        { enabled, keep: 3 }
      );
      revisions.initialize(randomUUID);
      return revisions;
    };
    const served = storeAt('live').currentRevision();

    expect(backup().status).toBe(0);
    expect(restore(await latestBackup()).stderr).toBe('');
    const restored = storeAt('new');

    expect(restored.currentRevision()).toBe(served);
    expect(await fs.readFile(path.join(restored.contentRoot(), 'folder/page.html'), 'utf8')).toBe(
      '<p>Page</p>'
    );
    expect(await fs.readFile(path.join(restored.assetsRoot(), 'image.png'), 'utf8')).toBe('png');
  });

  it('refuses to back up a served revision that is missing from a volume', async () => {
    const served = '11111111-1111-4111-8111-111111111111';
    await write(
      'live/content/.revisions/current.json',
      JSON.stringify({ state: 'active', revision: served })
    );
    await write(`live/content/.revisions/${served}.meta.json`, '{}');
    await write(`live/content/.revisions/${served}/page.html`, 'page');

    const result = backup();

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('The served revision is missing from --assets');
  });

  it('backs up an emptied site only when told to', async () => {
    await fs.rm(at('live/content'), { recursive: true, force: true });
    await fs.mkdir(at('live/content'), { recursive: true });

    expect(backup().stderr).toContain('Nothing to back up in --content');
    const allowed = run(
      'backup',
      ...['--content', at('live/content'), '--assets', at('live/assets')],
      ...['--sessions', at('live/sessions'), '--out', at('backups'), '--allow-empty', 'yes']
    );

    expect(allowed.status).toBe(0);
  });

  it('restores nothing from a corrupted backup', async () => {
    backup();
    const from = await latestBackup();
    await fs.writeFile(path.join(from, 'assets/image.png'), 'altered', 'utf8');

    const result = restore(from);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Corrupted file in the backup: assets/image.png');
    expect(await exists('new')).toBe(false);
  });

  it('refuses a manifest that points outside the backup', async () => {
    backup();
    const from = await latestBackup();
    const manifestPath = path.join(from, 'backup-manifest.json');
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    manifest.files.push({ path: 'content/../../escaped', sha256: '0' });
    await fs.writeFile(manifestPath, JSON.stringify(manifest), 'utf8');

    const result = restore(from);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Unsafe path in the manifest');
  });

  it('never overwrites existing data', async () => {
    backup();
    await write('new/content/keep.html', 'keep');

    const result = restore(await latestBackup());

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Restore target is not empty');
    expect(await read('new/content/keep.html')).toBe('keep');
    expect(await exists('new/assets')).toBe(false);
  });

  it('refuses an option it does not know', async () => {
    const result = run('backup', '--configs', at('live/compose.yml'), '--out', at('backups'));

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Unknown option for backup: --configs');
  });

  it('refuses to write a backup inside the data it saves', async () => {
    const result = backup('live/content/backups');

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Folders must not contain each other');
    expect(await exists('live/content/backups')).toBe(false);
  });
});
