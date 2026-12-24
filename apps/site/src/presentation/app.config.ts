import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import type { ApplicationConfig } from '@angular/core';
import { ANIMATION_MODULE_TYPE, isDevMode } from '@angular/core';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MAT_ICON_DEFAULT_OPTIONS } from '@angular/material/icon';
import {
  provideClientHydration,
  withEventReplay,
  withIncrementalHydration,
} from '@angular/platform-browser';
import { provideRouter, withInMemoryScrolling, withViewTransitions } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';

import {
  CONFIG_REPOSITORY,
  CONTENT_REPOSITORY,
  MANIFEST_REPOSITORY,
  BACKLINKS_REPOSITORY,
  SEARCH_INDEX_REPOSITORY,
} from '../domain/ports/tokens';
import { contentVersionInterceptor } from '../infrastructure/content-version';
import { HttpConfigRepository } from '../infrastructure/http/http-config.repository';
import { HttpContentRepository } from '../infrastructure/http/http-content.repository';
import { HttpManifestRepository } from '../infrastructure/http/http-manifest.repository';
import { HttpBacklinksRepository } from '../infrastructure/http/http-backlinks.repository';
import { HttpSearchIndexRepository } from '../infrastructure/http/http-search-index.repository';
import { APP_ROUTES } from './routes/app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(
      APP_ROUTES,
      withInMemoryScrolling({
        anchorScrolling: 'enabled',
        scrollPositionRestoration: 'enabled',
      }),
      withViewTransitions({ skipInitialTransition: true })
    ),
    provideHttpClient(withFetch(), withInterceptors([contentVersionInterceptor])),
    // Optimized hydration: event replay for better INP, incremental for reduced JS cost
    provideClientHydration(withEventReplay(), withIncrementalHydration()),
    // PWA Service Worker: enabled only in production mode, automatically guards for browser platform
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
    { provide: MAT_ICON_DEFAULT_OPTIONS, useValue: { fontSet: 'material-symbols-rounded' } },
    { provide: MANIFEST_REPOSITORY, useClass: HttpManifestRepository },
    { provide: CONFIG_REPOSITORY, useClass: HttpConfigRepository },
    { provide: CONTENT_REPOSITORY, useClass: HttpContentRepository },
    { provide: SEARCH_INDEX_REPOSITORY, useClass: HttpSearchIndexRepository },
    { provide: BACKLINKS_REPOSITORY, useClass: HttpBacklinksRepository },
    { provide: ANIMATION_MODULE_TYPE, useValue: 'BrowserAnimationsModule' },
    { provide: MATERIAL_ANIMATIONS, useValue: 'enabled' },
  ],
};
