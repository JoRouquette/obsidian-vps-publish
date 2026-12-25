/**
 * Incremental publication: the plugin skips the assets already published, so the staging manifest
 * of the session lists the new or changed assets only. The promotion keeps the production assets
 * that the plugin declares unchanged (by hash) and deletes the others.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { StagingManager } from '../infra/filesystem/staging-manager';

describe('StagingManager - incremental publication and unchanged assets', () => {
  let tmpDir: string;
  let contentRoot: string;
  let assetsRoot: string;
  let stagingManager: StagingManager;
  const sessionId = 'session-2';

  const asset = (assetPath: string, hash: string): object => ({
    path: assetPath,
    hash,
    size: 11,
    mimeType: 'application/pdf',
    uploadedAt: new Date().toISOString(),
  });

  const writeManifest = async (dir: string, sid: string, assets: object[]): Promise<void> => {
    await fs.mkdir(dir, { recursive: true });
    const now = new Date().toISOString();
    await fs.writeFile(
      path.join(dir, '_manifest.json'),
      JSON.stringify({ sessionId: sid, createdAt: now, lastUpdatedAt: now, pages: [], assets })
    );
  };

  const writeProductionAsset = async (relativePath: string, content: string): Promise<void> => {
    const file = path.join(assetsRoot, relativePath);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
  };

  const stageAsset = async (relativePath: string, content: string): Promise<void> => {
    const file = path.join(stagingManager.assetsStagingPath(sessionId), relativePath);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
  };

  const exists = async (relativePath: string): Promise<boolean> =>
    fs
      .access(path.join(assetsRoot, relativePath))
      .then(() => true)
      .catch(() => false);

  const finalAssetPaths = async (): Promise<string[]> => {
    const manifest = JSON.parse(
      await fs.readFile(path.join(contentRoot, '_manifest.json'), 'utf8')
    );
    return (manifest.assets ?? []).map((a: { path: string }) => a.path).sort();
  };

  const promote = (unchangedAssetHashes?: string[]) =>
    stagingManager.promoteSession(sessionId, undefined, undefined, undefined, undefined, {
      unchangedAssetHashes,
    });

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'incremental-assets-'));
    contentRoot = path.join(tmpDir, 'content');
    assetsRoot = path.join(tmpDir, 'assets');
    await fs.mkdir(contentRoot, { recursive: true });
    await fs.mkdir(assetsRoot, { recursive: true });
    stagingManager = new StagingManager(contentRoot, assetsRoot);

    // Production after the first publication: a pdf and an image
    await writeProductionAsset('_assets/doc.pdf', 'pdf-content');
    await writeProductionAsset('_assets/old.png', 'png-content');
    await writeManifest(contentRoot, 'session-1', [
      asset('_assets/doc.pdf', 'pdf-hash'),
      asset('_assets/old.png', 'png-hash'),
    ]);
    // Second session: nothing staged
    await writeManifest(stagingManager.contentStagingPath(sessionId), sessionId, []);
    await fs.mkdir(stagingManager.assetsStagingPath(sessionId), { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('keeps the production asset whose hash is declared unchanged', async () => {
    await promote(['pdf-hash']);

    expect(await exists('_assets/doc.pdf')).toBe(true);
    await expect(fs.readFile(path.join(assetsRoot, '_assets', 'doc.pdf'), 'utf8')).resolves.toBe(
      'pdf-content'
    );
    expect(await finalAssetPaths()).toEqual(['_assets/doc.pdf']);
  });

  it('deletes the production asset whose hash is not declared', async () => {
    await promote(['pdf-hash']);

    expect(await exists('_assets/old.png')).toBe(false);
  });

  it('deletes no production asset when the plugin sent no list', async () => {
    await promote(undefined);

    expect(await exists('_assets/doc.pdf')).toBe(true);
    expect(await exists('_assets/old.png')).toBe(true);
    expect(await finalAssetPaths()).toEqual(['_assets/doc.pdf', '_assets/old.png']);
  });

  it('keeps only the staged assets when the list is empty', async () => {
    await stageAsset('_assets/new.pdf', 'new-content');
    await writeManifest(stagingManager.contentStagingPath(sessionId), sessionId, [
      asset('_assets/new.pdf', 'new-hash'),
    ]);

    await promote([]);

    expect(await exists('_assets/new.pdf')).toBe(true);
    expect(await exists('_assets/doc.pdf')).toBe(false);
    expect(await exists('_assets/old.png')).toBe(false);
    expect(await finalAssetPaths()).toEqual(['_assets/new.pdf']);
  });

  it('lets the staged asset win when the staging and production share a path', async () => {
    await stageAsset('_assets/doc.pdf', 'new-pdf-content');
    await writeManifest(stagingManager.contentStagingPath(sessionId), sessionId, [
      asset('_assets/doc.pdf', 'new-pdf-hash'),
    ]);

    await promote(['pdf-hash']);

    await expect(fs.readFile(path.join(assetsRoot, '_assets', 'doc.pdf'), 'utf8')).resolves.toBe(
      'new-pdf-content'
    );
    const manifest = JSON.parse(
      await fs.readFile(path.join(contentRoot, '_manifest.json'), 'utf8')
    );
    const docs = manifest.assets.filter((a: { path: string }) => a.path === '_assets/doc.pdf');
    expect(docs).toHaveLength(1);
    expect(docs[0].hash).toBe('new-pdf-hash');
  });

  it('keeps every production path that shares a declared hash', async () => {
    await writeProductionAsset('_assets/copy.pdf', 'pdf-content');
    await writeManifest(contentRoot, 'session-1', [
      asset('_assets/doc.pdf', 'pdf-hash'),
      asset('_assets/copy.pdf', 'pdf-hash'),
      asset('_assets/old.png', 'png-hash'),
    ]);

    await promote(['pdf-hash']);

    expect(await finalAssetPaths()).toEqual(['_assets/copy.pdf', '_assets/doc.pdf']);
    expect(await exists('_assets/copy.pdf')).toBe(true);
  });

  it('promotes a session without staging manifest and keeps the declared assets', async () => {
    await fs.rm(stagingManager.contentStagingPath(sessionId), { recursive: true, force: true });
    const promoteWithoutUpload = () =>
      stagingManager.promoteSession(sessionId, [], undefined, undefined, 'revision-2', {
        keepStaging: true,
        unchangedAssetHashes: ['pdf-hash'],
        allowEmptyStaging: true,
      });

    await promoteWithoutUpload();
    // A second identical call gives the same result
    await promoteWithoutUpload();

    expect(await finalAssetPaths()).toEqual(['_assets/doc.pdf']);
    expect(await exists('_assets/doc.pdf')).toBe(true);
    expect(await exists('_assets/old.png')).toBe(false);
  });
});
