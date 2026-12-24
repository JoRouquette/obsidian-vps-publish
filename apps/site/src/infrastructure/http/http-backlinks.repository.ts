import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { ContentBacklinks } from '@core-domain';
import { firstValueFrom } from 'rxjs';

import { StringUtils } from '../../application/utils/string.utils';
import { CONTENT_ROOT } from '../../domain/constants/content-root.constant';
import type { BacklinksRepository } from '../../domain/ports/backlinks-repository.port';
import { ContentVersionService } from '../content-version/content-version.service';

@Injectable({ providedIn: 'root' })
export class HttpBacklinksRepository implements BacklinksRepository {
  private readonly http = inject(HttpClient);
  private readonly url = StringUtils.buildRoute(CONTENT_ROOT, '_backlinks.json');
  private cache: Promise<ContentBacklinks> | null = null;

  constructor() {
    inject(ContentVersionService)
      .versionChanged$.pipe(takeUntilDestroyed())
      .subscribe(() => (this.cache = null));
  }

  load(): Promise<ContentBacklinks> {
    // A failed load is not kept, so that opening the panel again retries.
    if (this.cache) return this.cache;
    const request: Promise<ContentBacklinks> = firstValueFrom(
      this.http.get<ContentBacklinks>(this.url, { headers: { 'Cache-Control': 'no-cache' } })
    ).catch((error: unknown) => {
      if (this.cache === request) this.cache = null;
      throw error;
    });
    this.cache = request;
    return request;
  }
}
