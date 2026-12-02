import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { PublishableNote } from '@core-domain';

import { SessionNotesFileStorage } from '../infra/filesystem/session-notes-file.storage';
import { NoteIdSchema } from '../infra/http/express/dto/upload-notes.dto';

describe('NoteIdSchema', () => {
  it.each(['123e4567-e89b-12d3-a456-426614174000', crypto.randomUUID(), 'note_1', 'a'.repeat(128)])(
    'accepts %s',
    (value) => {
      expect(NoteIdSchema.safeParse(value).success).toBe(true);
    }
  );

  it.each([
    '',
    '..',
    '.',
    '../evil',
    '..\\evil',
    'a/b',
    'a\\b',
    'a b',
    'a.json',
    'a\u0000b',
    'a'.repeat(129),
  ])('rejects %j', (value) => {
    expect(NoteIdSchema.safeParse(value).success).toBe(false);
  });
});

describe('SessionNotesFileStorage confinement', () => {
  let root: string;
  let storage: SessionNotesFileStorage;

  const note = (noteId: string): PublishableNote =>
    ({ noteId, title: 't', content: 'c', publishedAt: new Date() }) as unknown as PublishableNote;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-storage-'));
    storage = new SessionNotesFileStorage(path.join(root, 'content'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('stores a regular note under the session notes folder, outside the staging', async () => {
    await storage.append('s1', [note('abc-123')]);

    const file = path.join(root, 'content', '.session-notes', 's1', '_raw-notes', 'abc-123.json');
    expect(fs.existsSync(file)).toBe(true);
  });

  it('refuses a noteId that escapes the session folder and writes nothing', async () => {
    await expect(storage.append('s1', [note('../../../../evil')])).rejects.toThrow(
      /Path traversal|Invalid/
    );

    expect(fs.existsSync(path.join(root, 'evil.json'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'content', 'evil.json'))).toBe(false);
  });

  it('refuses a sessionId that escapes the session notes folder', async () => {
    await expect(storage.append('../../outside', [note('abc')])).rejects.toThrow(
      /Path traversal|Invalid/
    );
    await expect(storage.loadAll('../../outside')).rejects.toThrow(/Path traversal|Invalid/);
    expect(fs.existsSync(path.join(root, 'outside'))).toBe(false);
  });
});
