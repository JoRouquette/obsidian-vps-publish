import z from 'zod';

export const FinishSessionBodyDto = z.object({
  notesProcessed: z.number().int().nonnegative(),
  assetsProcessed: z.number().int().nonnegative(),
  // Inventory of the publishable notes of the vault, sent at finish. It lets the server keep the
  // published notes that were not re-uploaded and remove only those that left the vault.
  vaultPaths: z.array(z.string().min(1)).max(200_000).optional(),
});
