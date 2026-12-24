import { z } from 'zod';

export const PreviewSessionBodyDto = z.object({
  /** Vault paths of every publishable note, as sent with the finish. */
  vaultPaths: z.array(z.string()),
});
