import {
  MANIFEST_MIGRATIONS,
  readVersioned,
  SCHEMA_VERSION,
  type SchemaMigration,
  SESSION_MIGRATIONS,
  UPLOADS_MIGRATIONS,
} from '../infra/utils/schema-version.util';

describe('schema versions', () => {
  // A guard for later: with SCHEMA_VERSION 1, no chain may hold a step.
  it.each([
    ['session', SESSION_MIGRATIONS],
    ['manifest', MANIFEST_MIGRATIONS],
    ['uploads', UPLOADS_MIGRATIONS],
  ])('has a %s migration for every version older than the current one', (_name, chain) => {
    // As many steps as versions behind the current one, none today.
    expect(Object.keys(chain)).toHaveLength(SCHEMA_VERSION - 1);
    for (let version = 1; version < SCHEMA_VERSION; version++) {
      expect(chain[version]).toBeDefined();
    }
  });

  it('applies the migrations in order from the version of the document', () => {
    const chain: SchemaMigration[] = [];
    chain[1] = (doc) => ({ ...doc, steps: ['1'] });
    chain[2] = (doc) => ({ ...doc, steps: [...(doc.steps as string[]), '2'] });

    expect(readVersioned({ id: 'a' }, chain)).toEqual({ id: 'a', steps: ['1', '2'] });
    expect(readVersioned({ schemaVersion: 2, steps: [] }, chain)).toEqual({ steps: ['2'] });
  });
});
