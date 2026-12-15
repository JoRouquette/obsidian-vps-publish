import { type ManifestPage, type SanitizationRules, type SourcePackageNote } from '@core-domain';

export type UploadSessionNote = SourcePackageNote;

export interface UploadNotesCommand {
  sessionId: string;
  notes: UploadSessionNote[];
  cleanupRules?: SanitizationRules[];
  folderDisplayNames?: Record<string, string>;
  /**
   * Pages already published but absent from this batch (unchanged notes skipped by the plugin).
   * Used as link targets when rendering; they are never rendered nor stored.
   */
  existingPages?: readonly ManifestPage[];
}

export interface UploadNotesResult {
  sessionId: string;
  published: number;
  errors?: { noteId: string; message: string }[];
}
