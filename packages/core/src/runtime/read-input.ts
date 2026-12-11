/**
 * Turns any supported input into bytes, enforcing `limits.maxInputBytes`.
 */
import type { BinaryInput } from '../api/inputs.ts';
import { PdfBastionError } from '../errors.ts';

export interface ReadInput {
  readonly bytes: Uint8Array;
  /** File name without extension when known (File name, Node path), for output naming. */
  readonly name: string | undefined;
}

function tooLarge(size: number, max: number): PdfBastionError {
  return new PdfBastionError(
    'LIMIT_EXCEEDED',
    `Input is ${size} bytes, above limits.maxInputBytes (${max}).`,
    { details: { limit: 'maxInputBytes', size, max } },
  );
}

function stem(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(0, dot) : base;
}

function isNode(): boolean {
  const proc = (globalThis as { process?: { versions?: { node?: string } } }).process;
  return typeof proc?.versions?.node === 'string';
}

async function readPath(path: string, maxBytes: number): Promise<Uint8Array> {
  if (!isNode()) {
    throw new PdfBastionError(
      'INVALID_INPUT',
      'A string input is a file system path and only works in Node. In browsers, pass bytes, a Blob or a File. URLs are never fetched.',
    );
  }
  // Specifier kept out of static analysis so browser bundlers do not try to resolve it.
  const specifier = 'node:fs/promises';
  const fs = (await import(/* webpackIgnore: true */ /* @vite-ignore */ specifier)) as {
    stat(path: string): Promise<{ size: number; isFile(): boolean }>;
    readFile(path: string): Promise<Uint8Array>;
  };
  let info: { size: number; isFile(): boolean };
  try {
    info = await fs.stat(path);
  } catch (cause) {
    throw new PdfBastionError('INVALID_INPUT', `Cannot read file "${path}".`, { cause });
  }
  if (!info.isFile()) throw new PdfBastionError('INVALID_INPUT', `"${path}" is not a file.`);
  if (info.size > maxBytes) throw tooLarge(info.size, maxBytes);
  const data = await fs.readFile(path);
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

async function readStream(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw tooLarge(size, maxBytes);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** @internal */
export async function readInput(input: BinaryInput, maxBytes: number): Promise<ReadInput> {
  if (input instanceof Uint8Array) {
    if (input.byteLength > maxBytes) throw tooLarge(input.byteLength, maxBytes);
    return { bytes: input, name: undefined };
  }
  if (input instanceof ArrayBuffer) {
    if (input.byteLength > maxBytes) throw tooLarge(input.byteLength, maxBytes);
    return { bytes: new Uint8Array(input), name: undefined };
  }
  if (typeof Blob !== 'undefined' && input instanceof Blob) {
    if (input.size > maxBytes) throw tooLarge(input.size, maxBytes);
    const name = (input as Blob & { name?: unknown }).name;
    return {
      bytes: new Uint8Array(await input.arrayBuffer()),
      name: typeof name === 'string' && name !== '' ? stem(name) : undefined,
    };
  }
  if (typeof ReadableStream !== 'undefined' && input instanceof ReadableStream) {
    return { bytes: await readStream(input, maxBytes), name: undefined };
  }
  if (typeof input === 'string') {
    return { bytes: await readPath(input, maxBytes), name: stem(input) };
  }
  throw new PdfBastionError(
    'INVALID_INPUT',
    'Unsupported input: expected Uint8Array, ArrayBuffer, Blob/File, ReadableStream or (Node) a file path.',
  );
}

/** True when `value` is one of the accepted binary input forms. @internal */
export function isBinaryInput(value: unknown): value is BinaryInput {
  return (
    typeof value === 'string' ||
    value instanceof Uint8Array ||
    value instanceof ArrayBuffer ||
    (typeof Blob !== 'undefined' && value instanceof Blob) ||
    (typeof ReadableStream !== 'undefined' && value instanceof ReadableStream)
  );
}
