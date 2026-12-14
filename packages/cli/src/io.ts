/**
 * Reading inputs and writing outputs for the CLI: paths are resolved against the working
 * directory, `-` means stdin/stdout, and existing files are only replaced with `--force`.
 */
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';

/** Where the CLI reads and writes; replaced in tests. @public */
export interface CliIo {
  readonly cwd: string;
  readonly stdin: AsyncIterable<Uint8Array | string>;
  readonly stdout: { write(chunk: Uint8Array | string): unknown };
  readonly stderr: { write(chunk: string): unknown };
  readonly env: Readonly<Record<string, string | undefined>>;
}

/** A failure the user can fix from the command line (exit code 2). @internal */
export class UsageError extends Error {
  override readonly name = 'UsageError';
}

/** A failure outside the library (exit code 1), with a code like the library's. @internal */
export class CliError extends Error {
  override readonly name = 'CliError';
  readonly code: string;
  constructor(code: string, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.code = code;
  }
}

/** Text from the file, without the control characters that could rewrite the terminal. @internal */
export function plain(text: string): string {
  return text.replace(/[\p{Cc}\p{Cf}]/gu, ' ');
}

/** @internal */
export function absolutePath(io: CliIo, path: string): string {
  return isAbsolute(path) ? path : resolve(io.cwd, path);
}

/** A path as shown to the user: relative to the working directory when inside it. */
function shown(io: CliIo, file: string): string {
  const rel = relative(io.cwd, file);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel) ? rel : file;
}

/** Bytes of stdin. @internal */
export async function readStdin(io: CliIo): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of io.stdin) {
    chunks.push(typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk);
  }
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/**
 * An input as the library takes it: the absolute path (the library reads it and knows its
 * name), or the bytes of stdin for `-`.
 *
 * @internal
 */
export async function input(io: CliIo, path: string): Promise<string | Uint8Array> {
  if (path === '-') return readStdin(io);
  const file = absolutePath(io, path);
  let info;
  try {
    info = await stat(file);
  } catch (cause) {
    throw new CliError('INPUT_NOT_FOUND', `Cannot read ${path}: no such file.`, { cause });
  }
  if (!info.isFile()) throw new CliError('INPUT_NOT_FOUND', `Cannot read ${path}: not a file.`);
  return file;
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/** Write a file through a temporary file, so a failed write never leaves half a file. */
async function writeAtomic(path: string, bytes: Uint8Array | string): Promise<void> {
  const temp = join(dirname(path), `.${basename(path)}.${String(process.pid)}.tmp`);
  try {
    await writeFile(temp, bytes);
    await rename(temp, path);
  } catch (cause) {
    await rm(temp, { force: true });
    throw new CliError('OUTPUT_FAILED', `Cannot write ${path}.`, { cause });
  }
}

/** Write one output file, or stdout for `-`. Returns the path as shown to the user. @internal */
export async function writeOutput(
  io: CliIo,
  path: string,
  bytes: Uint8Array | string,
  force: boolean,
): Promise<string> {
  if (path === '-') {
    io.stdout.write(bytes);
    return '-';
  }
  const file = absolutePath(io, path);
  if (!force && (await exists(file))) {
    throw new CliError('OUTPUT_EXISTS', `${path} already exists: use --force to replace it.`);
  }
  await mkdir(dirname(file), { recursive: true });
  await writeAtomic(file, bytes);
  return shown(io, file);
}

/**
 * Write several files into a directory (created when missing). Nothing is written when one of
 * them exists and `force` is not set.
 *
 * @internal
 */
export async function writeAll(
  io: CliIo,
  directory: string,
  files: readonly { readonly name: string; readonly bytes: Uint8Array }[],
  force: boolean,
): Promise<string[]> {
  if (directory === '-')
    throw new UsageError('This command writes several files: -o needs a directory.');
  const dir = absolutePath(io, directory);
  if ((await exists(dir)) && !(await stat(dir)).isDirectory()) {
    throw new UsageError(`${directory} is a file: -o needs a directory.`);
  }
  const targets = files.map((f) => ({ ...f, path: join(dir, basename(f.name)) }));
  if (!force) {
    for (const target of targets) {
      if (await exists(target.path)) {
        throw new CliError(
          'OUTPUT_EXISTS',
          `${target.path} already exists: use --force to replace it.`,
        );
      }
    }
  }
  await mkdir(dir, { recursive: true });
  for (const target of targets) await writeAtomic(target.path, target.bytes);
  return targets.map((t) => shown(io, t.path));
}

/** File name without extension, for naming outputs. @internal */
export function stem(path: string): string {
  return basename(path, extname(path));
}

const EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

/** Extension of an image file. @internal */
export function imageExtension(mimeType: string): string {
  return EXTENSIONS[mimeType] ?? 'img';
}
