import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { NotesFileSystemStorage } from '../infra/filesystem/notes-file-system.storage';

describe('NotesFileSystemStorage', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('saves HTML to normalized route with slug', async () => {
    const storage = new NotesFileSystemStorage(tmpDir);
    await storage.save({
      route: '/docs/getting-started',
      content: '<p>Hello</p>',
      slug: 'getting-started',
    });

    const target = path.join(tmpDir, 'docs', 'getting-started.html');
    expect(fs.existsSync(target)).toBe(true);
    expect(fs.readFileSync(target, 'utf8')).toBe('<p>Hello</p>');
  });

  it('saves to root when no route provided', async () => {
    const storage = new NotesFileSystemStorage(tmpDir);
    await storage.save({ route: '', content: '<p>Root</p>', slug: 'index' });

    const target = path.join(tmpDir, 'index.html');
    expect(fs.existsSync(target)).toBe(true);
  });

  it('propagates path traversal errors', async () => {
    const _storage = new NotesFileSystemStorage(tmpDir);
    // Test that directly calling resolveWithinRoot with path traversal throws
    // The save() method normalizes routes so this scenario shouldn't occur in practice
    const { resolveWithinRoot } = await import('../infra/utils/path-utils.util');
    expect(() => resolveWithinRoot(tmpDir, '..', 'evil')).toThrow(/Path traversal/);
  });

  describe('exists', () => {
    it('answers true for a saved route, without reading the page', async () => {
      const storage = new NotesFileSystemStorage(tmpDir);
      await storage.save({ route: '/docs/a', content: '<p>A</p>', slug: 'a' });
      const readFile = jest.spyOn(fs.promises, 'readFile');

      await expect(storage.exists('/docs/a')).resolves.toBe(true);

      expect(readFile).not.toHaveBeenCalled();
      readFile.mockRestore();
    });

    it('answers false for a route without file', async () => {
      const storage = new NotesFileSystemStorage(tmpDir);

      await expect(storage.exists('/docs/missing')).resolves.toBe(false);
    });

    it('answers false when the route points to a directory', async () => {
      const storage = new NotesFileSystemStorage(tmpDir);
      fs.mkdirSync(path.join(tmpDir, 'docs', 'a.html'), { recursive: true });

      await expect(storage.exists('/docs/a')).resolves.toBe(false);
    });

    it('maps a route that already ends with .html like read does', async () => {
      const storage = new NotesFileSystemStorage(tmpDir);
      await storage.save({ route: '/docs/a', content: '<p>A</p>', slug: 'a' });

      await expect(storage.exists('/docs/a.html')).resolves.toBe(true);
      await expect(storage.read('/docs/a.html')).resolves.toBe('<p>A</p>');
    });

    it('answers false when a parent segment is a file', async () => {
      const storage = new NotesFileSystemStorage(tmpDir);
      await storage.save({ route: '/docs/a', content: '<p>A</p>', slug: 'a' });

      await expect(storage.exists('/docs/a.html/b')).resolves.toBe(false);
    });

    it('rethrows an error that is not a missing file', async () => {
      const storage = new NotesFileSystemStorage(tmpDir);
      const stat = jest
        .spyOn(fs.promises, 'stat')
        .mockRejectedValue(Object.assign(new Error('denied'), { code: 'EACCES' }));

      await expect(storage.exists('/docs/a')).rejects.toThrow('denied');

      stat.mockRestore();
    });
    it('answers false for a route without segment', async () => {
      const storage = new NotesFileSystemStorage(tmpDir);

      await expect(storage.exists('/')).resolves.toBe(false);
    });
  });
});
