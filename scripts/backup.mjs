#!/usr/bin/env node
/**
 * Backup, verification and restore of a deployment's data. See docs/backup.md.
 *
 * node scripts/backup.mjs backup  --content <dir> --assets <dir> --sessions <dir> [--config <file>]... --out <dir>
 * node scripts/backup.mjs verify  --from <backup dir>
 * node scripts/backup.mjs restore --from <backup dir> --content <dir> --assets <dir> --sessions <dir> [--config-out <dir>]
 */
import { createHash } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const DATA_PARTS = ['content', 'assets', 'sessions'];
const MANIFEST = 'backup-manifest.json';
const OPTIONS = {
  backup: ['content', 'assets', 'sessions', 'config', 'out', 'allow-empty'],
  verify: ['from'],
  restore: ['content', 'assets', 'sessions', 'config-out', 'from'],
};

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = { config: [] };
  for (let i = 0; i < rest.length; i += 2) {
    const name = rest[i];
    const value = rest[i + 1];
    if (!name.startsWith('--') || value === undefined) throw new Error(`Invalid argument: ${name}`);
    // A mistyped option would silently leave something out of the backup or the restore.
    if (OPTIONS[command] && !OPTIONS[command].includes(name.slice(2))) {
      throw new Error(`Unknown option for ${command}: ${name}`);
    }
    if (name === '--config') options.config.push(value);
    else options[name.slice(2)] = value;
  }
  return { command, options };
}

function required(options, name) {
  if (!options[name]) throw new Error(`Missing --${name}`);
  return path.resolve(options[name]);
}

/** The real path of a folder or file that may not exist yet. */
async function realPath(target) {
  try {
    return await fs.realpath(target);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const parent = path.dirname(target);
    return parent === target ? target : path.join(await realPath(parent), path.basename(target));
  }
}

function isInside(child, parent) {
  const relative = path.relative(parent, child);
  return !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative);
}

async function assertSeparate(folders) {
  const resolved = await Promise.all(folders.map(realPath));
  resolved.forEach((folder, i) => {
    resolved.forEach((other, j) => {
      if (i !== j && isInside(folder, other)) {
        throw new Error(`Folders must not contain each other: ${folders[i]} and ${folders[j]}`);
      }
    });
  });
}

/**
 * The revision served when the backup starts, read once. Only it is copied: the others can be
 * removed by a publication, and are history.
 */
async function servedRevision(content) {
  const folder = path.join(content, '.revisions');
  const names = await fs.readdir(folder).catch((error) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  // Half moved: a backup taken now would miss part of the publication and still verify.
  if (names.includes('migration.json')) {
    throw new Error('A revision migration is unfinished: start the server, then back up');
  }
  if (!names.includes('current.json')) {
    if (names.some((name) => name.endsWith('.meta.json'))) {
      throw new Error('Revisions exist without their pointer: restore current.json first');
    }
    return null;
  }
  const raw = await fs.readFile(path.join(folder, 'current.json'), 'utf8');
  const { state, revision } = JSON.parse(raw);
  if (state !== 'active') return { pointer: raw, revision: null };
  if (!/^[0-9a-f-]{36}$/.test(revision)) throw new Error('Invalid revision pointer');
  return { pointer: raw, revision };
}

/** What of `.revisions` belongs to the backup. */
function inRevisionBackup(relative, served) {
  const [top, name] = relative.split('/');
  if (top !== '.revisions' || name === undefined) return true;
  // A temporary file of an intent being written is not an intent, and will be gone soon.
  if (name.startsWith('intent-')) return !name.endsWith('.tmp');
  return served?.revision === name || name === `${served?.revision}.meta.json`;
}

/** Files and folders under root, as sorted paths relative to it. A symbolic link is refused. */
async function walk(root, keep = () => true, relative = '') {
  const found = { files: [], folders: [] };
  const entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    if (!keep(child)) continue;
    if (entry.isDirectory()) {
      const below = await walk(root, keep, child);
      // Not spread into push(): a large folder would overflow the stack.
      found.folders = found.folders.concat(child, below.folders);
      found.files = found.files.concat(below.files);
    } else if (entry.isFile()) {
      found.files.push(child);
    } else {
      throw new Error(`Not a regular file, refusing to back it up: ${path.join(root, child)}`);
    }
  }
  return found;
}

async function sha256(file) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

async function copyFile(source, target) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.copyFile(source, target);
  const { atime, mtime } = await fs.stat(source);
  await fs.utimes(target, atime, mtime);
}

async function backup(options) {
  const sources = Object.fromEntries(DATA_PARTS.map((part) => [part, required(options, part)]));
  const out = required(options, 'out');
  await assertSeparate([...Object.values(sources), out]);

  const names = options.config.map((file) => path.basename(file));
  if (new Set(names).size !== names.length)
    throw new Error('Two --config files have the same name');

  const createdAt = new Date().toISOString();
  const target = path.join(out, createdAt.replace(/[:.]/g, '-'));
  const partial = `${target}.partial`;
  // The backup holds sessions and, with --config, secrets: only its owner may read it.
  await fs.mkdir(partial, { recursive: true, mode: 0o700 });
  try {
    const count = await copyInto(partial, createdAt, sources, options);
    await fs.rename(partial, target);
    console.log(`Backup written to ${target} (${count} files)`);
  } catch (error) {
    // Left behind, it would keep a partial copy of the sessions and of the secrets.
    await fs.rm(partial, { recursive: true, force: true });
    throw error;
  }
}

/** Fills the backup and writes its manifest. Returns the number of files held. */
async function copyInto(partial, createdAt, sources, options) {
  const manifest = { createdAt, folders: [], files: [] };
  const add = async (source, relative) => {
    const copy = path.join(partial, relative);
    await copyFile(source, copy);
    // Hash the copy: the manifest describes what the backup holds.
    manifest.files.push({ path: relative, sha256: await sha256(copy) });
  };

  const served = await servedRevision(sources.content);
  if (served?.revision) {
    for (const part of ['content', 'assets']) {
      await fs.access(path.join(sources[part], '.revisions', served.revision)).catch(() => {
        throw new Error(`The served revision is missing from --${part}: check the folder`);
      });
    }
  }
  for (const part of DATA_PARTS) {
    const keep = (relative) => part === 'sessions' || inRevisionBackup(relative, served);
    const { files, folders } = await walk(sources[part], keep);
    await fs.mkdir(path.join(partial, part), { recursive: true });
    for (const folder of folders) {
      await fs.mkdir(path.join(partial, part, folder), { recursive: true });
      manifest.folders.push(`${part}/${folder}`);
    }
    // An empty content folder is a wrong path far more often than a site with nothing on it.
    const emptied = served !== null && served.revision === null;
    if (part === 'content' && files.length === 0 && !emptied && options['allow-empty'] !== 'yes') {
      throw new Error(
        'Nothing to back up in --content: check the folder (--allow-empty yes for an empty site)'
      );
    }
    for (const file of files) {
      await add(path.join(sources[part], file), `${part}/${file}`).catch((error) => {
        // The server drops the intent of a publication once it is settled.
        const settled = error.code === 'ENOENT' && file.startsWith('.revisions/intent-');
        if (!settled) throw error;
      });
    }
  }
  // The publication of a site without revisions can move it into them during the copy.
  if (!served && (await servedRevision(sources.content))) {
    throw new Error('Revisions appeared during the backup: run it again');
  }
  if (served) {
    const relative = 'content/.revisions/current.json';
    await fs.mkdir(path.dirname(path.join(partial, relative)), { recursive: true });
    await fs.writeFile(path.join(partial, relative), served.pointer, 'utf8');
    manifest.files.push({ path: relative, sha256: await sha256(path.join(partial, relative)) });
  }
  if (served?.revision) {
    // A publication that ran during the copy may have removed it: the backup would be partial.
    await fs
      .access(path.join(sources.content, '.revisions', `${served.revision}.meta.json`))
      .catch(() => {
        throw new Error('The served revision was removed during the backup: run it again');
      });
  }
  for (const file of options.config) {
    await add(path.resolve(file), `config/${path.basename(file)}`);
  }

  await fs.writeFile(path.join(partial, MANIFEST), JSON.stringify(manifest, null, 2), 'utf8');
  return manifest.files.length;
}

/** Reads the manifest and checks every file of the backup against it. */
async function verify(from) {
  const manifest = JSON.parse(await fs.readFile(path.join(from, MANIFEST), 'utf8'));
  for (const relative of [...manifest.folders, ...manifest.files.map((file) => file.path)]) {
    if (path.isAbsolute(relative) || relative.split(/[\\/]/).includes('..')) {
      throw new Error(`Unsafe path in the manifest: ${relative}`);
    }
  }

  const listed = new Set(manifest.files.map((file) => file.path));
  const present = (await walk(from)).files.filter((file) => file !== MANIFEST);
  const unexpected = present.find((file) => !listed.has(file));
  if (unexpected) throw new Error(`File not listed in the manifest: ${unexpected}`);

  for (const file of manifest.files) {
    let actual;
    try {
      actual = await sha256(path.join(from, file.path));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      throw new Error(`Missing file in the backup: ${file.path}`);
    }
    if (actual !== file.sha256) throw new Error(`Corrupted file in the backup: ${file.path}`);
  }
  return manifest;
}

async function assertEmpty(folder) {
  try {
    if ((await fs.readdir(folder)).length > 0) {
      throw new Error(`Restore target is not empty: ${folder}`);
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

async function restore(options) {
  const from = required(options, 'from');
  const targets = Object.fromEntries(DATA_PARTS.map((part) => [part, required(options, part)]));
  if (options['config-out']) targets.config = path.resolve(options['config-out']);
  await assertSeparate([...Object.values(targets), from]);
  for (const target of Object.values(targets)) await assertEmpty(target);

  const manifest = await verify(from);
  for (const [part, target] of Object.entries(targets)) {
    // The restored configuration holds secrets.
    await fs.mkdir(target, { recursive: true, ...(part === 'config' && { mode: 0o700 }) });
  }

  const destination = (relative) => {
    const [part, ...rest] = relative.split('/');
    return targets[part] ? path.join(targets[part], ...rest) : null;
  };
  for (const folder of manifest.folders) {
    const target = destination(folder);
    if (target) await fs.mkdir(target, { recursive: true });
  }
  let restored = 0;
  for (const file of manifest.files) {
    const target = destination(file.path);
    if (!target) continue;
    await copyFile(path.join(from, file.path), target);
    if (file.path.startsWith('config/')) await fs.chmod(target, 0o600);
    restored++;
  }
  console.log(`Restored ${restored} files from ${from}`);
}

try {
  const { command, options } = parseArgs(process.argv.slice(2));
  if (command === 'backup') await backup(options);
  else if (command === 'restore') await restore(options);
  else if (command === 'verify') {
    const manifest = await verify(required(options, 'from'));
    console.log(`Backup is complete: ${manifest.files.length} files`);
  } else throw new Error('Usage: backup.mjs <backup|verify|restore> (see docs/backup.md)');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
