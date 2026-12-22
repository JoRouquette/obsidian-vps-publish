import { createHash } from 'crypto';
import { gunzipSync } from 'zlib';

import { AssetsUploaderAdapter } from '../lib/infra/assets-uploader.adapter';
import { AssetHashService } from '../lib/infra/crypto/asset-hash.service';

const makeLogger = () =>
  ({
    child: jest.fn().mockReturnThis(),
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }) as any;

const makeAssetHasher = () =>
  ({
    computeHash: jest.fn().mockResolvedValue('mock-hash-abc123'),
  }) as any;

describe('AssetsUploaderAdapter', () => {
  const sessionClient = {
    uploadAssets: jest.fn(),
    uploadAssetChunk: jest.fn().mockResolvedValue(undefined),
    getUploadedBatchIds: jest.fn(),
  } as any;

  beforeEach(() => {
    jest.resetAllMocks();
    sessionClient.getUploadedBatchIds.mockResolvedValue([]);
  });

  it('skips the batches the server already acknowledged in a resumed session', async () => {
    const asset = {
      relativeAssetPath: 'img/a.png',
      vaultPath: '/vault/img/a.png',
      fileName: 'a.png',
      content: new TextEncoder().encode('data'),
    } as any;
    const build = () =>
      new AssetsUploaderAdapter(sessionClient, 's1', makeAssetHasher(), makeLogger(), 10_000);

    await build().upload([asset]);
    const [, chunk] = sessionClient.uploadAssetChunk.mock.calls[0];
    expect(chunk.metadata.uploadId).toMatch(/^assets-s1-[0-9a-f]{32}$/);
    sessionClient.uploadAssetChunk.mockClear();
    sessionClient.getUploadedBatchIds.mockResolvedValue([chunk.metadata.uploadId]);

    await expect(build().upload([asset])).resolves.toBe(true);

    expect(sessionClient.uploadAssetChunk).not.toHaveBeenCalled();
  });

  it('keeps the files that the server refused, from every batch', async () => {
    const refused = { assetName: 'a.png', message: 'Asset content refused' };
    sessionClient.uploadAssetChunk.mockResolvedValueOnce([refused]);
    const adapter = new AssetsUploaderAdapter(
      sessionClient,
      's1',
      makeAssetHasher(),
      makeLogger(),
      10_000
    );

    await adapter.upload([
      {
        relativeAssetPath: 'a.png',
        vaultPath: 'a.png',
        fileName: 'a.png',
        content: new Uint8Array([1, 2, 3]),
      },
    ] as any);

    expect(adapter.getRejectedAssets()).toEqual([refused]);
  });

  it('retourne false si aucun asset', async () => {
    const adapter = new AssetsUploaderAdapter(
      sessionClient,
      's1',
      makeAssetHasher(),
      makeLogger(),
      1024
    );
    await expect(adapter.upload([])).resolves.toBe(false);
    expect(sessionClient.uploadAssets).not.toHaveBeenCalled();
  });

  it('upload en lots et encode en base64', async () => {
    const adapter = new AssetsUploaderAdapter(
      sessionClient,
      's1',
      makeAssetHasher(),
      makeLogger(),
      200
    );
    const asset = {
      relativeAssetPath: 'img/a.png',
      vaultPath: '/vault/img/a.png',
      fileName: 'a.png',
      content: new TextEncoder().encode('data'),
    } as any;

    await adapter.upload([asset, asset]);

    expect(sessionClient.uploadAssetChunk).toHaveBeenCalled();
    const firstCall = sessionClient.uploadAssetChunk.mock.calls[0];
    expect(firstCall[0]).toBe('s1');
    expect(firstCall[1]).toHaveProperty('metadata');
    expect(firstCall[1]).toHaveProperty('data');
  });

  it("lève si un asset n'a pas de contenu", async () => {
    const adapter = new AssetsUploaderAdapter(
      sessionClient,
      's1',
      makeAssetHasher(),
      makeLogger(),
      200
    );
    const bad = {
      relativeAssetPath: 'img/a.png',
      vaultPath: '/vault/img/a.png',
      fileName: 'a.png',
      content: undefined,
    } as any;

    await expect(adapter.upload([bad])).rejects.toThrow('ResolvedAssetFile has no content');
  });

  it('désactive la déduplication client des assets quand l’option est décochée', async () => {
    const hasher = makeAssetHasher();
    const adapter = new AssetsUploaderAdapter(
      sessionClient,
      's1',
      hasher,
      makeLogger(),
      200,
      undefined,
      1,
      ['mock-hash-abc123'],
      false
    );
    const asset = {
      relativeAssetPath: 'img/a.png',
      vaultPath: '/vault/img/a.png',
      fileName: 'a.png',
      content: new TextEncoder().encode('data'),
    } as any;

    await expect(adapter.upload([asset])).resolves.toBe(true);

    expect(hasher.computeHash).not.toHaveBeenCalled();
    expect(sessionClient.uploadAssetChunk).toHaveBeenCalled();
  });
  describe('getUnchangedAssetHashes', () => {
    const makeAsset = (name: string): any => ({
      relativeAssetPath: `img/`,
      vaultPath: `/vault/img/`,
      fileName: name,
      content: new TextEncoder().encode(name),
    });
    const makeHasher = () =>
      ({
        computeHash: jest.fn(
          async (buffer: Uint8Array) => `hash-${new TextDecoder().decode(buffer)}`
        ),
      }) as any;
    const makeAdapter = (existing: string[], deduplicationEnabled: boolean) =>
      new AssetsUploaderAdapter(
        sessionClient,
        's1',
        makeHasher(),
        makeLogger(),
        10_000,
        undefined,
        1,
        existing,
        deduplicationEnabled
      );

    it('answers the hashes of the assets that the server already holds', async () => {
      const adapter = makeAdapter(['hash-a.png'], true);
      const assets = [makeAsset('a.png'), makeAsset('b.png')];

      await expect(adapter.getUnchangedAssetHashes(assets)).resolves.toEqual(['hash-a.png']);
    });

    it('lists a hash once when several assets share it', async () => {
      const adapter = makeAdapter(['hash-a.png'], true);
      const assets = [makeAsset('a.png'), makeAsset('a.png')];

      await expect(adapter.getUnchangedAssetHashes(assets)).resolves.toEqual(['hash-a.png']);
    });

    it('answers an empty list when the client deduplication is off', async () => {
      const adapter = makeAdapter(['hash-a.png'], false);

      await expect(adapter.getUnchangedAssetHashes([makeAsset('a.png')])).resolves.toEqual([]);
    });

    it('answers an empty list when the server holds none of the assets', async () => {
      const adapter = makeAdapter(['hash-z.png'], true);

      await expect(adapter.getUnchangedAssetHashes([makeAsset('a.png')])).resolves.toEqual([]);
    });

    it('answers an empty list when there is no asset', async () => {
      await expect(makeAdapter(['hash-a.png'], true).getUnchangedAssetHashes([])).resolves.toEqual(
        []
      );
    });
  });

  describe('images optimized by the server', () => {
    const makeAsset = (name: string): any => ({
      relativeAssetPath: `img/${name}`,
      vaultPath: `/vault/img/${name}`,
      fileName: name,
      content: new TextEncoder().encode(name),
    });
    const makeHasher = () =>
      ({
        computeHash: jest.fn(
          async (buffer: Uint8Array) => `hash-${new TextDecoder().decode(buffer)}`
        ),
      }) as any;
    const makeAdapter = (existing: string[], sources: string[], deduplicationEnabled = true) =>
      new AssetsUploaderAdapter(
        sessionClient,
        's1',
        makeHasher(),
        makeLogger(),
        10_000,
        undefined,
        1,
        existing,
        deduplicationEnabled,
        sources
      );

    const sentPayloads = (): string =>
      sessionClient.uploadAssetChunk.mock.calls
        .map(([, chunk]: [string, { data: unknown }]) => {
          const bytes =
            typeof chunk.data === 'string'
              ? Buffer.from(chunk.data, 'base64')
              : Buffer.from(chunk.data as Uint8Array);
          try {
            return gunzipSync(bytes).toString();
          } catch {
            return bytes.toString();
          }
        })
        .join('');

    beforeEach(() => {
      sessionClient.registerSkippedImages = jest.fn().mockResolvedValue([]);
    });

    it('sends a descriptor instead of the bytes of an image the server optimized', async () => {
      const adapter = makeAdapter([], ['hash-a.png']);

      await adapter.upload([makeAsset('a.png'), makeAsset('b.png')]);

      expect(sessionClient.registerSkippedImages).toHaveBeenCalledWith('s1', [
        { relativePath: 'img/a.png', sourceHash: 'hash-a.png' },
      ]);
      const sent = sentPayloads();
      expect(sent).toContain('img/b.png');
      expect(sent).not.toContain('img/a.png');
    });

    it('sends the bytes again of a skipped image that the server could not resolve', async () => {
      sessionClient.registerSkippedImages.mockResolvedValue(['img/a.png']);

      await makeAdapter([], ['hash-a.png']).upload([makeAsset('a.png'), makeAsset('b.png')]);

      const sent = sentPayloads();
      expect(sent).toContain('img/a.png');
      expect(sent).toContain('img/b.png');
    });

    it('registers the descriptors after the batches', async () => {
      const calls: string[] = [];
      sessionClient.uploadAssetChunk.mockImplementation(async () => {
        calls.push('chunk');
      });
      sessionClient.registerSkippedImages.mockImplementation(async () => {
        calls.push('descriptors');
        return [];
      });

      await makeAdapter([], ['hash-a.png']).upload([makeAsset('a.png'), makeAsset('b.png')]);

      expect(calls[calls.length - 1]).toBe('descriptors');
    });

    it('sends nothing for an image that only has descriptors', async () => {
      const adapter = makeAdapter([], ['hash-a.png']);

      await expect(adapter.upload([makeAsset('a.png')])).resolves.toBe(true);

      expect(sessionClient.uploadAssetChunk).not.toHaveBeenCalled();
      expect(sessionClient.registerSkippedImages).toHaveBeenCalledTimes(1);
    });

    it('prefers the published hash over the source hash', async () => {
      const adapter = makeAdapter(['hash-a.png'], ['hash-a.png']);

      await adapter.upload([makeAsset('a.png')]);

      expect(sessionClient.registerSkippedImages).not.toHaveBeenCalled();
      await expect(adapter.getUnchangedAssetHashes([makeAsset('a.png')])).resolves.toEqual([
        'hash-a.png',
      ]);
    });

    it('does not declare the source hashes as unchanged assets', async () => {
      const adapter = makeAdapter([], ['hash-a.png']);

      await expect(adapter.getUnchangedAssetHashes([makeAsset('a.png')])).resolves.toEqual([]);
    });

    it('sends every image when the client deduplication is off', async () => {
      await makeAdapter([], ['hash-a.png'], false).upload([makeAsset('a.png')]);

      expect(sessionClient.registerSkippedImages).not.toHaveBeenCalled();
      expect(sessionClient.uploadAssetChunk).toHaveBeenCalled();
    });

    it('sends the image again when its source hash is unknown', async () => {
      await makeAdapter([], ['hash-z.png']).upload([makeAsset('a.png')]);

      expect(sessionClient.registerSkippedImages).not.toHaveBeenCalled();
      expect(sessionClient.uploadAssetChunk).toHaveBeenCalled();
    });
  });
  it('reuses prepared asset payloads between getBatchInfo and upload', async () => {
    const adapter = new AssetsUploaderAdapter(
      sessionClient,
      's1',
      makeAssetHasher(),
      makeLogger(),
      200
    );
    const buildApiAssetSpy = jest.spyOn(adapter as any, 'buildApiAsset');
    const assets = [
      {
        relativeAssetPath: 'img/a.png',
        vaultPath: '/vault/img/a.png',
        fileName: 'a.png',
        content: new TextEncoder().encode('data-a'),
      },
      {
        relativeAssetPath: 'img/b.png',
        vaultPath: '/vault/img/b.png',
        fileName: 'b.png',
        content: new TextEncoder().encode('data-b'),
      },
    ] as any;

    const batchInfo = await adapter.getBatchInfo(assets);
    await adapter.upload(assets);

    expect(batchInfo.batchCount).toBeGreaterThan(0);
    expect(buildApiAssetSpy).toHaveBeenCalledTimes(2);
  });

  describe('preparation cost with an incremental publication', () => {
    const makeAsset = (name: string): any => ({
      relativeAssetPath: `img/${name}`,
      vaultPath: `/vault/img/${name}`,
      fileName: name,
      content: new TextEncoder().encode(name),
    });
    const makeHasher = () =>
      ({
        computeHash: jest.fn(
          async (buffer: Uint8Array) => `hash-${new TextDecoder().decode(buffer)}`
        ),
      }) as any;
    const makeAdapter = (hasher: any, existing: string[], sources: string[] = []) =>
      new AssetsUploaderAdapter(
        sessionClient,
        's1',
        hasher,
        makeLogger(),
        10_000,
        undefined,
        1,
        existing,
        true,
        sources
      );

    beforeEach(() => {
      sessionClient.registerSkippedImages = jest.fn().mockResolvedValue([]);
    });

    it('encodes in base64 only the assets that are sent', async () => {
      const adapter = makeAdapter(makeHasher(), ['hash-a.png'], ['hash-b.png']);
      const encode = jest.spyOn(adapter as any, 'toBase64');

      await adapter.upload([makeAsset('a.png'), makeAsset('b.png'), makeAsset('c.png')]);

      expect(encode).toHaveBeenCalledTimes(1);
    });

    it('encodes nothing when the server already holds every asset', async () => {
      const adapter = makeAdapter(makeHasher(), ['hash-a.png', 'hash-b.png']);
      const encode = jest.spyOn(adapter as any, 'toBase64');

      await adapter.upload([makeAsset('a.png'), makeAsset('b.png')]);

      expect(encode).not.toHaveBeenCalled();
      expect(sessionClient.uploadAssetChunk).not.toHaveBeenCalled();
    });

    it('hashes the raw bytes of the asset', async () => {
      const hasher = makeHasher();
      const adapter = makeAdapter(hasher, ['hash-a.png']);

      await adapter.getUnchangedAssetHashes([makeAsset('a.png')]);

      const hashed = hasher.computeHash.mock.calls[0][0];
      expect(Buffer.from(hashed).toString()).toBe('a.png');
    });

    it('hashes a view of a larger buffer like the server hashes the decoded bytes', async () => {
      const whole = new Uint8Array(32).map((_, index) => index);
      const view = new Uint8Array(whole.buffer, 7, 5);
      const expected = createHash('sha256').update(Buffer.from(view)).digest('hex');
      const asset = { ...makeAsset('a.png'), content: view };
      const adapter = makeAdapter(new AssetHashService(), [expected]);

      await expect(adapter.getUnchangedAssetHashes([asset])).resolves.toEqual([expected]);
    });

    it('rejects an asset without content when the deduplication is active', async () => {
      const adapter = makeAdapter(makeHasher(), ['hash-a.png']);
      const bad = { ...makeAsset('b.png'), content: undefined };

      await expect(adapter.upload([bad])).rejects.toThrow('ResolvedAssetFile has no content');
    });
    it('encodes a skipped image only when the server cannot resolve it', async () => {
      sessionClient.registerSkippedImages.mockResolvedValue(['img/a.png']);
      const adapter = makeAdapter(makeHasher(), [], ['hash-a.png']);
      const encode = jest.spyOn(adapter as any, 'toBase64');

      await adapter.upload([makeAsset('a.png'), makeAsset('b.png')]);

      expect(encode).toHaveBeenCalledTimes(2);
    });
  });
});
