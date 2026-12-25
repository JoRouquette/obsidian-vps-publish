import { EnvConfig } from '../config/env-config';

/** Folder, at the top of each published root, reserved for the kept revisions. */
export const REVISIONS_DIR = '.revisions';

/**
 * Where the current publication is read from. Staging, session notes and cleanups stay on the
 * configured base roots. With revisions the roots change at each publication: resolve them at
 * each use, never at startup.
 */
export interface PublishedRoots {
  contentRoot(): string;
  assetsRoot(): string;
}

export const publishedRoots: PublishedRoots = {
  contentRoot: () => EnvConfig.contentRoot(),
  assetsRoot: () => EnvConfig.assetsRoot(),
};
