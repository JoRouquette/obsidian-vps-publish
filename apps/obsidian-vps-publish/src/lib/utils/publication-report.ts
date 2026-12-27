/** A file that the server refused, as its upload response describes it. */
export interface RejectedAsset {
  assetName: string;
  message: string;
}

/** A file that a note references and that the vault does not hold. */
export interface MissingAsset {
  fileName: string;
  notePath: string;
}

export type PublicationProblem =
  | { kind: 'extension-mismatch'; fileName: string; expectedExtension: string }
  | { kind: 'rejected'; fileName: string; detail: string }
  | ({ kind: 'missing' } & MissingAsset)
  | { kind: 'base'; fileName: string; detail: string };

export interface PublicationCounts {
  notesSent: number;
  notesDeleted: number;
  /** Referenced files that the site serves after the publication. */
  attachments: number;
}

export interface PublicationReport {
  status: 'success' | 'issues';
  counts: PublicationCounts;
  problems: PublicationProblem[];
  /** Bases publiées avec une réserve : ce ne sont pas des problèmes. */
  warnings?: ReadonlyArray<{ fileName: string; detail: string }>;
}

export interface PublicationReportInput extends PublicationCounts {
  rejected: readonly RejectedAsset[];
  missing: readonly MissingAsset[];
  failedBases?: ReadonlyArray<{ fileName: string; detail: string }>;
  baseWarnings?: ReadonlyArray<{ fileName: string; detail: string }>;
}

const EXTENSION_MISMATCH = /^Asset extension does not match its content type: (\S+)/;

const EXTENSIONS_BY_MIME_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'application/pdf': 'pdf',
};

function toProblem({ assetName, message }: RejectedAsset): PublicationProblem {
  const expectedExtension = EXTENSIONS_BY_MIME_TYPE[EXTENSION_MISMATCH.exec(message)?.[1] ?? ''];
  return expectedExtension
    ? { kind: 'extension-mismatch', fileName: assetName, expectedExtension }
    : { kind: 'rejected', fileName: assetName, detail: message };
}

export function buildPublicationReport(input: PublicationReportInput): PublicationReport {
  // The server only names files, so two files of one name refused for one reason still count once.
  const rejected = [
    ...new Map(input.rejected.map((item) => [`${item.assetName}\n${item.message}`, item])).values(),
  ];
  const problems: PublicationProblem[] = [
    ...rejected.map(toProblem),
    ...input.missing.map((item): PublicationProblem => ({ kind: 'missing', ...item })),
    ...(input.failedBases ?? []).map((item): PublicationProblem => ({ kind: 'base', ...item })),
  ];

  return {
    status: problems.length > 0 ? 'issues' : 'success',
    counts: {
      notesSent: input.notesSent,
      notesDeleted: input.notesDeleted,
      attachments: Math.max(0, input.attachments - rejected.length),
    },
    problems,
    ...(input.baseWarnings?.length ? { warnings: input.baseWarnings } : {}),
  };
}
