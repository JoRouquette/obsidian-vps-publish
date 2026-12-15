import { BrowserHashService } from '../infra/crypto/browser-hash.service';

const hasher = new BrowserHashService();

/**
 * UploadId of a batch, derived from its content: a resumed session sends the same batch under
 * the same id, so the batches the server acknowledged can be skipped. Prefixed with the endpoint
 * and the session, as the server requires; 32 hex characters keep it within its 200 characters.
 */
export async function batchUploadId(
  endpoint: 'notes' | 'assets',
  sessionId: string,
  payload: unknown
): Promise<string> {
  const hash = await hasher.computeHash(JSON.stringify(payload));
  return `${endpoint}-${sessionId}-${hash.slice(0, 32)}`;
}
