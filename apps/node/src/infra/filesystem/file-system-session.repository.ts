import { promises as fs } from 'node:fs';

import { type SessionRepository } from '@core-application';
import { type LoggerPort, type Session, SessionNotFoundError } from '@core-domain';

import { writeFileAtomic } from '../utils/atomic-write.util';
import { resolveWithinRoot } from '../utils/path-utils.util';
import { assertSafeId, isSafeId } from '../utils/safe-id.util';
import {
  readVersioned,
  SCHEMA_VERSION,
  SESSION_MIGRATIONS,
  UPLOADS_MIGRATIONS,
} from '../utils/schema-version.util';

/** `<sessionId>.uploads.json`: acknowledged uploads of a session, never a session file. */
const UPLOADS_SUFFIX = '.uploads.json';

export class FileSystemSessionRepository implements SessionRepository {
  constructor(
    private readonly sessionRoot: string,
    private readonly logger?: LoggerPort
  ) {}

  private toPersist(session: Session): Omit<Session, 'createdAt' | 'updatedAt'> & {
    createdAt: string;
    updatedAt: string;
  } {
    return {
      ...session,
      createdAt: session.createdAt.toISOString(),
      updatedAt: session.updatedAt.toISOString(),
    };
  }

  /**
   * Construit le chemin absolu du fichier de session, en restant confiné
   * dans le répertoire racine (via resolveWithinRoot).
   */
  private getSessionFilePath(sessionId: string): string {
    assertSafeId(sessionId, 'session id');
    return resolveWithinRoot(this.sessionRoot, `${sessionId}.json`);
  }

  /**
   * Sérialise une Session vers un objet JSON safe (dates → ISO string).
   */
  private serialize(session: Session) {
    return { schemaVersion: SCHEMA_VERSION, ...this.toPersist(session) };
  }

  /**
   * Désérialise le JSON brut en Session, en recréant les Date.
   * (Tu peux ajouter plus de validation si nécessaire.)
   */
  private deserialize(persisted: Session & { createdAt: string; updatedAt: string }): Session {
    const raw = readVersioned(persisted, SESSION_MIGRATIONS);
    return {
      ...raw,
      createdAt: new Date(raw.createdAt),
      updatedAt: new Date(raw.updatedAt),
    };
  }

  /**
   * Création d'une nouvelle session.
   * Échoue si le fichier existe déjà (EEXIST).
   */
  async create(session: Session): Promise<void> {
    const filePath = this.getSessionFilePath(session.id);

    await fs.mkdir(this.sessionRoot, { recursive: true });

    const payload = JSON.stringify(this.serialize(session), null, 2);

    try {
      // 'wx' => écriture exclusive, échoue si le fichier existe déjà
      await fs.writeFile(filePath, payload, { flag: 'wx' });
    } catch (err: unknown) {
      const code = (err as { code?: string } | undefined)?.code;
      if (code === 'EEXIST') {
        // À toi de voir : soit tu laisses l'erreur brute,
        // soit tu jettes un SessionInvalidError.
        throw err;
      }
      throw err;
    }
  }

  /**
   * Recherche d'une session par ID.
   * - retourne null si elle n'existe pas
   * - relance l'erreur pour tout autre problème (IO, JSON, etc.)
   */
  async findById(id: string): Promise<Session | null> {
    if (!isSafeId(id)) {
      return null;
    }
    const filePath = this.getSessionFilePath(id);

    try {
      const raw = await fs.readFile(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Session & { createdAt: string; updatedAt: string };
      return this.deserialize(parsed);
    } catch (err: unknown) {
      const code = (err as { code?: string } | undefined)?.code;
      if (code === 'ENOENT') {
        return null;
      }
      throw err;
    }
  }

  /**
   * Sauvegarde d'une session existante.
   * Ici je pars du principe que la session doit exister.
   * Si tu préfères un "upsert", tu peux enlever le check.
   */
  async save(session: Session): Promise<void> {
    const filePath = this.getSessionFilePath(session.id);

    // Optionnel : vérifier que la session existe déjà
    try {
      await fs.access(filePath);
    } catch (err: unknown) {
      const code = (err as { code?: string } | undefined)?.code;
      if (code === 'ENOENT') {
        // session inexistante → tu peux soit créer, soit jeter une SessionNotFoundError
        throw new SessionNotFoundError(session.id);
      }
      throw err;
    }

    const payload = JSON.stringify(this.serialize(session), null, 2);
    // The session file is the journal that a restart resumes from: a kill during the write must
    // leave the previous version readable, not a truncated file.
    await writeFileAtomic(filePath, payload);
  }

  /** Removes the session file and its acknowledged uploads; an absent file is not an error. */
  async delete(sessionId: string): Promise<void> {
    await fs.rm(this.getUploadsFilePath(sessionId), { force: true });
    await fs.rm(this.getSessionFilePath(sessionId), { force: true });
  }

  /**
   * Acknowledged uploads (one uploadId per batch fully processed) live in a file apart, so the
   * session file keeps its shape. Read-modify-write: the caller holds the session lock.
   */
  async recordUpload(sessionId: string, uploadId: string): Promise<void> {
    const uploadIds = await this.listUploads(sessionId);
    if (uploadIds.includes(uploadId)) return;
    await fs.mkdir(this.sessionRoot, { recursive: true });
    await writeFileAtomic(
      this.getUploadsFilePath(sessionId),
      JSON.stringify(
        { schemaVersion: SCHEMA_VERSION, uploadIds: [...uploadIds, uploadId] },
        null,
        2
      )
    );
  }

  async listUploads(sessionId: string): Promise<string[]> {
    const filePath = this.getUploadsFilePath(sessionId);
    try {
      const { uploadIds } = readVersioned(
        JSON.parse(await fs.readFile(filePath, 'utf-8')) as { uploadIds?: unknown },
        UPLOADS_MIGRATIONS
      );
      return Array.isArray(uploadIds)
        ? uploadIds.filter((id): id is string => typeof id === 'string')
        : [];
    } catch (err: unknown) {
      if ((err as { code?: string } | undefined)?.code === 'ENOENT') return [];
      throw err;
    }
  }

  private getUploadsFilePath(sessionId: string): string {
    assertSafeId(sessionId, 'session id');
    return resolveWithinRoot(this.sessionRoot, `${sessionId}${UPLOADS_SUFFIX}`);
  }

  /** Finished sessions whose finalization was queued or running when the process stopped. */
  async listFinalizing(): Promise<Session[]> {
    const sessions = await this.listRecent(Number.MAX_SAFE_INTEGER);
    return sessions.filter(
      (session) =>
        session.status === 'finished' &&
        (session.finalization?.state === 'queued' || session.finalization?.state === 'processing')
    );
  }

  /** Finished sessions without any finalization record: they were finished by an older version. */
  async listFinishedWithoutFinalization(): Promise<Session[]> {
    const sessions = await this.listRecent(Number.MAX_SAFE_INTEGER);
    return sessions.filter((session) => session.status === 'finished' && !session.finalization);
  }

  async listRecent(limit = 20): Promise<Session[]> {
    await fs.mkdir(this.sessionRoot, { recursive: true });

    const entries = await fs.readdir(this.sessionRoot, { withFileTypes: true });
    const sessions = await Promise.all(
      entries
        .filter(
          (entry) =>
            entry.isFile() &&
            entry.name.endsWith('.json') &&
            !entry.name.endsWith(UPLOADS_SUFFIX) &&
            !entry.name.startsWith('_')
        )
        .map(async (entry) => {
          try {
            const raw = await fs.readFile(
              this.getSessionFilePath(entry.name.replace(/\.json$/i, '')),
              'utf-8'
            );
            const parsed = JSON.parse(raw) as Session & { createdAt: string; updatedAt: string };
            return this.deserialize(parsed);
          } catch (error) {
            // A torn or unreadable file must not hide the other sessions, but it must be visible:
            // a session whose finalization was interrupted would otherwise never be resumed.
            this.logger?.warn('Unreadable session file ignored', {
              file: entry.name,
              error: error instanceof Error ? error.message : String(error),
            });
            return null;
          }
        })
    );

    return sessions
      .filter((session): session is Session => session !== null)
      .sort((left, right) => right.updatedAt.getTime() - left.updatedAt.getTime())
      .slice(0, limit);
  }
}
