import type { ContentBacklinks } from '@core-domain';

export interface BacklinksRepository {
  load(): Promise<ContentBacklinks>;
}
