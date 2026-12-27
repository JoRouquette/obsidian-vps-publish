import type { BaseLinkResolver, BaseView } from '@core-domain/entities/base-view';
import type { SanitizationRules } from '@core-domain/entities/sanitization-rules';

import { filterBaseView } from './filter-base-view';
import { renderBasePage } from './render-base-page';
import { sanitizeBaseView } from './sanitize-cells';

export interface BuildBasePageOptions {
  publishedPaths: ReadonlySet<string>;
  excludedPropertyKeys: readonly string[];
  excludedTags: readonly string[];
  cleanupRules: readonly SanitizationRules[];
  resolveLink: BaseLinkResolver;
}

/** Chaîne unique entre les vues lues dans Obsidian et le contenu envoyé. */
export function buildBasePage(
  views: readonly BaseView[],
  options: BuildBasePageOptions
): { content: string; hasErrorValue: boolean } {
  let hasErrorValue = false;
  const pageViews = views.map((view) => {
    const sanitized = sanitizeBaseView(filterBaseView(view, options), options);
    hasErrorValue ||= sanitized.hasErrorValue;
    return sanitized.view;
  });
  return { content: renderBasePage(pageViews), hasErrorValue };
}
