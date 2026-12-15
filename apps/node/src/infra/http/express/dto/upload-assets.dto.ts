import { z } from 'zod';

export const ApiAssetDto = z.object({
  relativePath: z.string().min(1),
  vaultPath: z.string().min(1),
  fileName: z.string().min(1),
  mimeType: z.string().min(1),
  contentBase64: z.string().min(1),
});

/**
 * An image the plugin did not send: the server optimized it earlier and its original bytes still
 * hash to `sourceHash`. The server answers with the path it published the image under.
 */
export const ApiSkippedImageDto = z.object({
  relativePath: z.string().min(1),
  sourceHash: z.string().min(1),
});

export const ApiAssetsBodyDto = z
  .object({
    assets: z.array(ApiAssetDto).default([]),
    skippedImages: z.array(ApiSkippedImageDto).max(100_000).optional(),
  })
  .refine((body) => body.assets.length > 0 || (body.skippedImages?.length ?? 0) > 0, {
    message: 'assets or skippedImages must not be empty',
  });

export type ApiAsset = z.infer<typeof ApiAssetDto>;
export type ApiSkippedImage = z.infer<typeof ApiSkippedImageDto>;
export type ApiAssetsBody = z.infer<typeof ApiAssetsBodyDto>;
