import { buildNoteSourceFingerprintInput, type PublishableNote } from '@core-domain';

type HashService = {
  computeHash(content: string): Promise<string>;
};

const textEncoder = new TextEncoder();

function byteSize(content: string): number {
  return textEncoder.encode(content).length;
}

export interface FilterUnchangedNotesParams {
  notes: PublishableNote[];
  existingSourceNoteHashesByVaultPath?: Record<string, string>;
  pipelineChanged: boolean;
  hashService: HashService;
}

/** Why a note is sent again, kept for the performance debug report. */
export interface ResentNoteInfo {
  vaultPath: string;
  reason: 'new' | 'hash-changed';
  /** Size of the content that is sent, in bytes. */
  size: number;
  currentHash?: string;
  existingHash?: string;
}

export interface FilterUnchangedNotesResult {
  notesToUpload: PublishableNote[];
  skippedCount: number;
  applied: boolean;
  resentNotes: ResentNoteInfo[];
}

export async function filterUnchangedNotes({
  notes,
  existingSourceNoteHashesByVaultPath = {},
  pipelineChanged,
  hashService,
}: FilterUnchangedNotesParams): Promise<FilterUnchangedNotesResult> {
  if (pipelineChanged) {
    return {
      notesToUpload: notes,
      skippedCount: 0,
      applied: false,
      resentNotes: [],
    };
  }

  const activeHashMap = existingSourceNoteHashesByVaultPath;

  if (Object.keys(activeHashMap).length === 0) {
    return {
      notesToUpload: notes,
      skippedCount: 0,
      applied: false,
      resentNotes: [],
    };
  }

  const notesToUpload: PublishableNote[] = [];
  let skippedCount = 0;
  const resentNotes: ResentNoteInfo[] = [];

  for (const note of notes) {
    const dedupKey = note.vaultPath;
    const existingHash = dedupKey ? activeHashMap[dedupKey] : undefined;

    if (!existingHash) {
      notesToUpload.push(note);
      resentNotes.push({
        vaultPath: note.vaultPath,
        reason: 'new',
        size: byteSize(note.content),
      });
      continue;
    }

    // The hash covers the frontmatter and the route settings too: the server builds the same text from the note it received.
    const currentHash = await hashService.computeHash(
      buildNoteSourceFingerprintInput(note.content, note.frontmatter, note)
    );
    if (currentHash === existingHash) {
      skippedCount++;
      continue;
    }

    notesToUpload.push(note);
    resentNotes.push({
      vaultPath: note.vaultPath,
      reason: 'hash-changed',
      size: byteSize(note.content),
      currentHash,
      existingHash,
    });
  }

  return {
    notesToUpload,
    skippedCount,
    applied: true,
    resentNotes,
  };
}
