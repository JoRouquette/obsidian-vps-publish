import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { removeLegacySessionFiles } from '../infra/filesystem/legacy-session-cleanup';

describe('removeLegacySessionFiles', () => {
  let root: string;
  const id = '123e4567-e89b-42d3-a456-426614174000';
  const session = { id, notesPlanned: 1, status: 'active' };

  const write = (name: string, body: unknown): void =>
    fs.writeFileSync(path.join(root, name), typeof body === 'string' ? body : JSON.stringify(body));

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-sessions-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('removes a legacy session file and keeps everything else', async () => {
    write(`${id}.json`, session);
    write('_manifest.json', { pages: [] });
    write('_search-index.json', []);
    write('page.html', '<p>x</p>');

    const removed = await removeLegacySessionFiles(root);

    expect(removed).toBe(1);
    expect(fs.existsSync(path.join(root, `${id}.json`))).toBe(false);
    expect(fs.readdirSync(root).sort()).toEqual([
      '_manifest.json',
      '_search-index.json',
      'page.html',
    ]);
  });

  it('keeps a UUID-named JSON file that is not a session of that id', async () => {
    write(`${id}.json`, { id: 'another-id', notesPlanned: 1 });
    write('223e4567-e89b-42d3-a456-426614174000.json', 'not json');
    write('323e4567-e89b-42d3-a456-426614174000.json', { title: 'a note payload' });

    expect(await removeLegacySessionFiles(root)).toBe(0);
    expect(fs.readdirSync(root)).toHaveLength(3);
  });

  it('does nothing when the content root does not exist yet', async () => {
    expect(await removeLegacySessionFiles(path.join(root, 'missing'))).toBe(0);
  });
});
