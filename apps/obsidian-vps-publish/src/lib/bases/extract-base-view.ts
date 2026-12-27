import type { BaseView } from '@core-domain/entities/base-view';
import type { CancellationPort } from '@core-domain/ports/cancellation-port';

export type BaseFailureReason =
  | 'not-published-folder'
  | 'missing'
  | 'read'
  | 'format'
  | 'no-table-view'
  | 'bases-disabled'
  | 'version'
  | 'cache-incomplete'
  | 'vault-moving'
  | 'timeout'
  | 'route-taken';

export interface BaseViewRendering {
  delivery: Promise<BaseView>;
  dispose(): void;
}

/** Ce que l'extraction demande à Obsidian. */
export interface BaseExtractionHost {
  versionStatus(): 'too-old' | 'tested' | 'newer';
  isViewRegistered(): boolean;
  uncachedMarkdownCount(): number;
  onVaultChange(listener: () => void): () => void;
  renderView(definition: Record<string, unknown>, sourcePath: string): BaseViewRendering;
}

export interface ExtractBaseViewOptions {
  cancellation?: CancellationPort;
  timeoutMs?: number;
  maxAttempts?: number;
  pollMs?: number;
}

export type ExtractBaseViewResult =
  | { ok: true; view: BaseView }
  | { ok: false; reason: BaseFailureReason };

/**
 * La première livraison d'une vue n'est complète que si toutes les notes ont leur cache
 * et si le vault ne bouge pas pendant la lecture.
 */
export async function extractBaseView(
  host: BaseExtractionHost,
  definition: Record<string, unknown>,
  sourcePath: string,
  options: ExtractBaseViewOptions = {}
): Promise<ExtractBaseViewResult> {
  const { cancellation, timeoutMs = 5 * 60_000, maxAttempts = 3, pollMs = 250 } = options;

  if (host.versionStatus() === 'too-old') return { ok: false, reason: 'version' };
  if (!host.isViewRegistered()) return { ok: false, reason: 'bases-disabled' };

  const deadline = Date.now() + timeoutMs;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    cancellation?.throwIfCancelled();
    while (host.uncachedMarkdownCount() > 0) {
      if (Date.now() >= deadline) return { ok: false, reason: 'cache-incomplete' };
      await new Promise((resolve) => window.setTimeout(resolve, pollMs));
      cancellation?.throwIfCancelled();
    }

    let changed = false;
    const unsubscribe = host.onVaultChange(() => {
      changed = true;
    });
    let rendering: BaseViewRendering | undefined;
    let timer: number | undefined;
    try {
      rendering = host.renderView(definition, sourcePath);
      const stopped = new Promise<null>((resolve, reject) => {
        timer = window.setInterval(() => {
          try {
            cancellation?.throwIfCancelled();
          } catch (error) {
            reject(error instanceof Error ? error : new Error(String(error)));
          }
          if (Date.now() >= deadline) resolve(null);
        }, pollMs);
      });
      const delivered = rendering.delivery.then(
        (view) => ({ view }),
        () => ({ view: undefined })
      );
      const outcome = await Promise.race([delivered, stopped]);
      cancellation?.throwIfCancelled();

      if (outcome === null) return { ok: false, reason: 'timeout' };
      // Le message d'Obsidian peut citer une valeur : il n'est pas repris (FR-019).
      if (!outcome.view) return { ok: false, reason: 'read' };
      if (!changed) return { ok: true, view: outcome.view };
    } catch (error) {
      cancellation?.throwIfCancelled();
      if (!rendering) return { ok: false, reason: 'read' };
      throw error;
    } finally {
      window.clearInterval(timer);
      rendering?.dispose();
      unsubscribe();
    }
  }
  return { ok: false, reason: 'vault-moving' };
}
