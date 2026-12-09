import { gzipSync } from 'node:zlib';

import { ChunkedUploadMiddleware } from '../chunked-upload.middleware';

const NO_LIMITS = {
  maxChunksPerUpload: 0,
  maxBytesPerUpload: 0,
  maxInflightBytesPerSession: 0,
  maxInflightBytesTotal: 0,
  maxDecompressedBytes: 0,
};

const gzipped = gzipSync(Buffer.from(JSON.stringify({ notes: [] })));

const chunkBody = (uploadId: string, overrides: Record<string, unknown> = {}) => ({
  metadata: {
    uploadId,
    chunkIndex: 0,
    totalChunks: 1,
    originalSize: 12,
    compressedSize: gzipped.length,
    ...overrides,
  },
  data: gzipped.toString('base64'),
});

const run = async (
  middleware: ChunkedUploadMiddleware,
  path: string,
  body: unknown
): Promise<{
  status?: number;
  json?: unknown;
  next: boolean;
  body: unknown;
  locals?: Record<string, unknown>;
}> => {
  const req = { path, body };
  return new Promise((resolve) => {
    const res = {
      locals: {} as Record<string, unknown>,
      status: (status: number) => ({
        json: (json: unknown) => resolve({ status, json, next: false, body: req.body }),
      }),
    };
    middleware.handle()(req as never, res as never, () =>
      resolve({
        next: true,
        body: req.body,
        ...(Object.keys(res.locals).length > 0 ? { locals: res.locals } : {}),
      })
    );
  });
};

describe('ChunkedUploadMiddleware', () => {
  let middleware: ChunkedUploadMiddleware;

  afterEach(() => middleware.shutdown());

  it('passes a non-chunked body through', async () => {
    middleware = new ChunkedUploadMiddleware(undefined, NO_LIMITS);
    await expect(run(middleware, '/session/s1/notes/upload', { notes: [] })).resolves.toEqual({
      next: true,
      body: { notes: [] },
    });
  });

  it('reassembles a chunked upload addressed to its own session and endpoint', async () => {
    middleware = new ChunkedUploadMiddleware(undefined, NO_LIMITS);
    await expect(
      run(middleware, '/session/s1/notes/upload', chunkBody('notes-s1-guid'))
    ).resolves.toMatchObject({ next: true, body: { notes: [] } });
  });

  it('hands the uploadId of a reassembled upload to the route, which acknowledges the batch', async () => {
    middleware = new ChunkedUploadMiddleware(undefined, NO_LIMITS);
    await expect(
      run(middleware, '/session/s1/notes/upload', chunkBody('notes-s1-guid'))
    ).resolves.toMatchObject({ next: true, locals: { uploadId: 'notes-s1-guid' } });
  });

  it.each([
    ['another session', '/session/s1/notes/upload', 'notes-s2-guid'],
    ['the other endpoint', '/session/s1/assets/upload', 'notes-s1-guid'],
    ['a route that takes no chunks', '/session/s1/finish', 'notes-s1-guid'],
  ])('answers 400 to an upload of %s', async (_label, path, uploadId) => {
    middleware = new ChunkedUploadMiddleware(undefined, NO_LIMITS);
    await expect(run(middleware, path, chunkBody(uploadId))).resolves.toMatchObject({
      status: 400,
      next: false,
    });
  });

  it('answers 413 to an upload over a size limit', async () => {
    middleware = new ChunkedUploadMiddleware(undefined, { ...NO_LIMITS, maxChunksPerUpload: 1 });
    await expect(
      run(middleware, '/session/s1/assets/upload', chunkBody('assets-s1-guid', { totalChunks: 2 }))
    ).resolves.toMatchObject({ status: 413, next: false });
  });

  it('answers 413 to an upload whose decompressed size exceeds the limit', async () => {
    middleware = new ChunkedUploadMiddleware(undefined, { ...NO_LIMITS, maxDecompressedBytes: 4 });
    await expect(
      run(middleware, '/session/s1/notes/upload', chunkBody('notes-s1-guid'))
    ).resolves.toMatchObject({ status: 413, next: false, json: { status: 'upload_too_large' } });
  });

  it('refuses the resent last chunk of an upload whose assembly failed', async () => {
    middleware = new ChunkedUploadMiddleware(undefined, NO_LIMITS);
    const notGzip = Buffer.from('this is not gzip data');
    const part = (chunkIndex: number, bytes: Buffer) => ({
      ...chunkBody('notes-s1-guid', {
        chunkIndex,
        totalChunks: 2,
        compressedSize: notGzip.length,
      }),
      data: bytes.toString('base64'),
    });
    const path = '/session/s1/notes/upload';
    const half = Math.floor(notGzip.length / 2);

    await expect(run(middleware, path, part(0, notGzip.subarray(0, half)))).resolves.toMatchObject({
      status: 202,
    });
    await expect(run(middleware, path, part(1, notGzip.subarray(half)))).resolves.toMatchObject({
      status: 500,
    });

    // The plugin retries the last chunk: it must fail, not be acknowledged as a batch received.
    await expect(run(middleware, path, part(1, notGzip.subarray(half)))).resolves.toMatchObject({
      status: 400,
      next: false,
    });
  });
});
