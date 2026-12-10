export interface FinishSessionCommand {
  sessionId: string;
  notesProcessed: number;
  assetsProcessed: number;
  /** Vault paths of every publishable note, including the unchanged ones. Absent: old plugin. */
  vaultPaths?: string[];
}
