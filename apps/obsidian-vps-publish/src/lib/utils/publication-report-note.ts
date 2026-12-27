import { normalizePropertyKey } from '@core-domain/utils/string.utils';

import { translate } from '../../i18n';
import type { Translations } from '../../i18n/locales';
import type { BaseIssue, BaseWarning } from '../bases/build-base-pages';
import type { BaseFailureReason } from '../bases/extract-base-view';
import type { FinalizationReport } from '../services/session-api.client';
import type { MissingAsset, RejectedAsset } from './publication-report';

/** Frontmatter property of the report notes: a note that carries it is never published. */
export const REPORT_NOTE_PROPERTY = 'obsidianVpsPublishReport';

/** The names given by `reportNoteName`. */
const REPORT_NOTE_NAME = /^Publication \d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2}\.md$/;

export interface ReportNoteData extends FinalizationReport {
  date: Date;
  vpsName: string;
  /** Message of the failure; absent for a successful publication. */
  error?: string;
  rejected: readonly RejectedAsset[];
  missing: readonly MissingAsset[];
  /** Vault paths of the notes left out of the publication. */
  ignored: readonly string[];
  /** Bases retirées de la publication : chemin et code de raison seulement. */
  bases?: ReadonlyArray<BaseIssue<BaseFailureReason>>;
  baseWarnings?: ReadonlyArray<BaseIssue<BaseWarning>>;
}

/**
 * A report names notes that the publisher keeps private. It is recognised by its property, or
 * by its name in the report folder. The other notes of that folder are published as usual:
 * excluding them would remove their pages from the site.
 */
export function isPublicationReportNote(
  note: { vaultPath: string; frontmatter?: { flat?: Record<string, unknown> } },
  reportFolder: string
): boolean {
  const folder = normalizeReportFolder(reportFolder);
  const inFolder = folder && note.vaultPath.startsWith(`${folder}/`);
  if (inFolder && REPORT_NOTE_NAME.test(note.vaultPath.slice(folder.length + 1))) return true;
  const marker = normalizePropertyKey(REPORT_NOTE_PROPERTY);
  return Object.keys(note.frontmatter?.flat ?? {}).some(
    (key) => normalizePropertyKey(key) === marker
  );
}

export function normalizeReportFolder(folder: string | undefined): string {
  return (folder ?? '').trim().replace(/^\/+|\/+$/g, '');
}

export function reportNoteName(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  const time = `${two(date.getHours())}-${two(date.getMinutes())}-${two(date.getSeconds())}`;
  return `Publication ${day} ${time}.md`;
}

/** Written as code: a report must not create links or backlinks in the vault. */
function code(value: string): string {
  return `\`${value.replace(/`/g, "'").replace(/\r?\n/g, ' ')}\``;
}

export function buildReportNote(data: ReportNoteData, translations: Translations): string {
  const t = translations.publicationReportNote;
  const lines = [
    '---',
    `${REPORT_NOTE_PROPERTY}: true`,
    '---',
    '',
    translate(translations, 'publicationReportNote.intro', { vps: data.vpsName }),
    '',
    data.error ? t.failed : t.succeeded,
  ];

  const section = (heading: string, entries: string[], total = entries.length) => {
    if (entries.length === 0) return;
    lines.push('', `## ${heading} (${total})`, '', ...entries.map((entry) => `- ${entry}`));
    if (total > entries.length) lines.push('- …');
  };

  section(t.errors, [
    ...(data.error ? [code(data.error)] : []),
    ...data.rejected.map(({ assetName, message }) => `${code(assetName)} : ${code(message)}`),
  ]);
  section(
    t.brokenLinks,
    (data.brokenLinks?.items ?? []).map(({ page, target }) => `${code(page)} → ${code(target)}`),
    data.brokenLinks?.count
  );
  section(
    t.missingAssets,
    data.missing.map(({ fileName, notePath }) => `${code(fileName)} (${code(notePath)})`)
  );
  section(t.ignoredNotes, data.ignored.map(code));
  section(
    t.bases,
    (data.bases ?? []).map(({ basePath, reason }) => `${code(basePath)} : ${t.baseReasons[reason]}`)
  );
  section(
    t.baseWarnings,
    (data.baseWarnings ?? []).map(
      ({ basePath, reason }) => `${code(basePath)} : ${t.baseWarningReasons[reason]}`
    )
  );
  section(t.warnings, (data.warnings ?? []).map(code));
  section(
    t.timings,
    Object.entries(data.finalizationTimings ?? {}).map(
      ([phase, milliseconds]) => `${code(phase)} : ${(milliseconds / 1000).toFixed(1)} s`
    )
  );

  return `${lines.join('\n')}\n`;
}
