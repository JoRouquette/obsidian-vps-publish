import { CreateSessionBodyDto } from '../infra/http/express/dto/create-session-body.dto';
import { FinishSessionBodyDto } from '../infra/http/express/dto/finish-session-body.dto';
import { ApiAssetsBodyDto } from '../infra/http/express/dto/upload-assets.dto';
import { UploadSessionNotesBodyDto } from '../infra/http/express/dto/upload-session-notes-body.dto';

describe('DTO validation', () => {
  it('validates CreateSessionBodyDto', () => {
    const parsed = CreateSessionBodyDto.safeParse({
      notesPlanned: 1,
      assetsPlanned: 2,
      batchConfig: { maxBytesPerRequest: 1000 },
      ignoreRules: [{ property: 'publish', ignoreIf: false }],
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects invalid CreateSessionBodyDto', () => {
    const parsed = CreateSessionBodyDto.safeParse({});
    expect(parsed.success).toBe(false);
  });

  it('validates FinishSessionBodyDto', () => {
    const parsed = FinishSessionBodyDto.safeParse({ notesProcessed: 1, assetsProcessed: 1 });
    expect(parsed.success).toBe(true);
  });

  it('keeps the vault paths of FinishSessionBodyDto', () => {
    const parsed = FinishSessionBodyDto.safeParse({
      notesProcessed: 1,
      assetsProcessed: 0,
      vaultPaths: ['A.md', 'Notes/Ma Page.md'],
    });
    expect(parsed.success).toBe(true);
    expect(parsed.data).toEqual({
      notesProcessed: 1,
      assetsProcessed: 0,
      vaultPaths: ['A.md', 'Notes/Ma Page.md'],
    });
  });

  it('keeps an empty vault path list of FinishSessionBodyDto', () => {
    const parsed = FinishSessionBodyDto.safeParse({
      notesProcessed: 0,
      assetsProcessed: 0,
      vaultPaths: [],
    });
    expect(parsed.success).toBe(true);
    expect(parsed.data).toEqual({ notesProcessed: 0, assetsProcessed: 0, vaultPaths: [] });
  });

  it.each([['not-a-list'], [[1, 2]], [[null]]])(
    'rejects FinishSessionBodyDto vault paths of the wrong type (%j)',
    (vaultPaths) => {
      const parsed = FinishSessionBodyDto.safeParse({
        notesProcessed: 1,
        assetsProcessed: 0,
        vaultPaths,
      });
      expect(parsed.success).toBe(false);
    }
  );

  it('leaves the vault paths out of FinishSessionBodyDto when an older client sends none', () => {
    const parsed = FinishSessionBodyDto.safeParse({ notesProcessed: 1, assetsProcessed: 0 });
    expect(parsed.success).toBe(true);
    expect(parsed.data).not.toHaveProperty('vaultPaths');
  });

  it('keeps the unchanged asset hashes of FinishSessionBodyDto, an empty list included', () => {
    const body = { notesProcessed: 1, assetsProcessed: 0 };

    expect(
      FinishSessionBodyDto.safeParse({ ...body, unchangedAssetHashes: ['h1', 'h2'] }).data
    ).toEqual({ ...body, unchangedAssetHashes: ['h1', 'h2'] });
    expect(FinishSessionBodyDto.safeParse({ ...body, unchangedAssetHashes: [] }).data).toEqual({
      ...body,
      unchangedAssetHashes: [],
    });
  });

  it.each([['not-a-list'], [[1]], [['']], [[null]]])(
    'rejects FinishSessionBodyDto unchanged asset hashes of the wrong type (%j)',
    (unchangedAssetHashes) => {
      const parsed = FinishSessionBodyDto.safeParse({
        notesProcessed: 1,
        assetsProcessed: 0,
        unchangedAssetHashes,
      });
      expect(parsed.success).toBe(false);
    }
  );

  it('leaves the unchanged asset hashes out when an older client sends none', () => {
    const parsed = FinishSessionBodyDto.safeParse({ notesProcessed: 1, assetsProcessed: 0 });
    expect(parsed.data).not.toHaveProperty('unchangedAssetHashes');
  });

  it('accepts an upload made only of skipped images', () => {
    const parsed = ApiAssetsBodyDto.safeParse({
      skippedImages: [{ relativePath: 'a.png', sourceHash: 'h1' }],
    });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.assets).toEqual([]);
  });

  it('refuses an upload without assets nor skipped images', () => {
    expect(ApiAssetsBodyDto.safeParse({ assets: [] }).success).toBe(false);
    expect(ApiAssetsBodyDto.safeParse({ assets: [], skippedImages: [] }).success).toBe(false);
    expect(ApiAssetsBodyDto.safeParse({}).success).toBe(false);
  });

  it('refuses more skipped images than the limit', () => {
    const skippedImages = Array.from({ length: 100_001 }, (_, i) => ({
      relativePath: `a${i}.png`,
      sourceHash: 'h',
    }));
    expect(ApiAssetsBodyDto.safeParse({ skippedImages }).success).toBe(false);
  });

  it('refuses a skipped image without source hash', () => {
    const parsed = ApiAssetsBodyDto.safeParse({
      skippedImages: [{ relativePath: 'a.png', sourceHash: '' }],
    });
    expect(parsed.success).toBe(false);
  });
  it('validates ApiAssetsBodyDto', () => {
    const parsed = ApiAssetsBodyDto.safeParse({
      assets: [
        {
          fileName: 'a',
          mimeType: 'text/plain',
          contentBase64: 'YQ==',
          relativePath: 'a',
          vaultPath: 'a',
        },
        {
          fileName: 'b',
          mimeType: 'text/plain',
          contentBase64: 'Yg==',
          relativePath: 'b',
          vaultPath: 'b',
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it('validates UploadSessionNotesBodyDto', () => {
    const parsed = UploadSessionNotesBodyDto.safeParse({
      notes: [
        {
          noteId: '1',
          title: 'T',
          content: 'c',
          publishedAt: new Date().toISOString(),
          eligibility: { isPublishable: true },
          vaultPath: 'v',
          relativePath: 'r',
          frontmatter: { tags: [], flat: {}, nested: {} },
          folderConfig: {
            id: 'f',
            vaultFolder: 'v',
            routeBase: '/t',
            vpsId: 'vps',
            sanitization: [],
          },
          vpsConfig: { id: 'vps', name: 'vps', url: 'http://x', apiKey: 'k' },
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it('validates lean UploadSessionNotesBodyDto for canonical source packages', () => {
    const parsed = UploadSessionNotesBodyDto.safeParse({
      notes: [
        {
          noteId: '1',
          title: 'T',
          content: 'c',
          publishedAt: new Date().toISOString(),
          eligibility: { isPublishable: true },
          vaultPath: 'v',
          relativePath: 'r',
          frontmatter: { tags: [], flat: {}, nested: {} },
          folderConfig: {
            id: 'f',
            vaultFolder: 'v',
            routeBase: '/t',
            vpsId: 'vps',
            sanitization: [],
          },
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects UploadSessionNotesBodyDto without eligibility', () => {
    const parsed = UploadSessionNotesBodyDto.safeParse({
      notes: [
        {
          noteId: '1',
          title: 'T',
          content: 'c',
          publishedAt: new Date().toISOString(),
          vaultPath: 'v',
          relativePath: 'r',
          frontmatter: { tags: [], flat: {}, nested: {} },
          folderConfig: { id: 'f', vaultFolder: 'v', routeBase: '/t', vpsId: 'vps' },
          vpsConfig: { id: 'vps', name: 'vps', url: 'http://x', apiKey: 'k' },
        },
      ],
    });
    expect(parsed.success).toBe(false);
  });

  it('validates sanitization rules shape', () => {
    const parsed = UploadSessionNotesBodyDto.safeParse({
      notes: [
        {
          noteId: '1',
          title: 'T',
          content: 'c',
          publishedAt: new Date().toISOString(),
          eligibility: { isPublishable: true },
          vaultPath: 'v',
          relativePath: 'r',
          frontmatter: { tags: [], flat: {}, nested: {} },
          folderConfig: {
            id: 'f',
            vaultFolder: 'v',
            routeBase: '/t',
            vpsId: 'vps',
            sanitization: [{ name: 'rule', regex: 'foo', replacement: '', isEnabled: true }],
          },
          vpsConfig: { id: 'vps', name: 'vps', url: 'http://x', apiKey: 'k' },
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });
});
