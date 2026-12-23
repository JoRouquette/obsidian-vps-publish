import z from 'zod';

export const FinishSessionBodyDto = z.object({
  notesProcessed: z.number().int().nonnegative(),
  assetsProcessed: z.number().int().nonnegative(),
  vaultPaths: z.array(z.string()).optional(),
  unchangedAssetHashes: z.array(z.string().min(1)).max(100_000).optional(),
  allowMassDelete: z.boolean().optional(),
});
