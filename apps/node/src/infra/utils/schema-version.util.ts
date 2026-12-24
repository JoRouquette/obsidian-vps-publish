/** Version written in every persisted session file and production manifest. */
export const SCHEMA_VERSION = 1;

type Persisted = Record<string, unknown>;

/** `migrations[n]` turns a version n document into version n + 1. */
export type SchemaMigration = (doc: Persisted) => Persisted;

/**
 * Migration chains of the persisted documents. Entry `n` upgrades version n (index 0 is
 * unused). All are empty while no format has changed since version 1: raising
 * `SCHEMA_VERSION` requires an entry for every older version in each chain.
 */
export const SESSION_MIGRATIONS: readonly SchemaMigration[] = [];
export const MANIFEST_MIGRATIONS: readonly SchemaMigration[] = [];
export const UPLOADS_MIGRATIONS: readonly SchemaMigration[] = [];

/**
 * Brings a persisted document to the current schema and drops its `schemaVersion`.
 * An absent version counts as 1 (files written before versioning). A version without a
 * migration (unknown, newer, not a number) is read as is: reading must not fail on it.
 */
export function readVersioned<T>(doc: T, migrations: readonly SchemaMigration[] = []): T {
  const { schemaVersion, ...rest } = doc as Persisted;
  let version = typeof schemaVersion === 'number' ? schemaVersion : 1;
  let current: Persisted = rest;
  while (migrations[version]) {
    current = migrations[version](current);
    version++;
  }
  return current as unknown as T;
}
