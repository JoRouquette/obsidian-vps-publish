export interface FinishSessionCommand {
  sessionId: string;
  notesProcessed: number;
  assetsProcessed: number;
  /** Vault paths of every publishable note. Absent when an older plugin finishes the session. */
  vaultPaths?: string[];
}
