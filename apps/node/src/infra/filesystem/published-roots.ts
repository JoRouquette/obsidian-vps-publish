import { EnvConfig } from '../config/env-config';

/** Folder, at the top of each published root, reserved for the kept revisions. */
export const REVISIONS_DIR = '.revisions';

/** Where the published site is read from and written to. */
export interface PublishedRoots {
  contentRoot(): string;
  assetsRoot(): string;
}

export const publishedRoots: PublishedRoots = {
  contentRoot: () => EnvConfig.contentRoot(),
  assetsRoot: () => EnvConfig.assetsRoot(),
};
