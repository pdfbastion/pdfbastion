/**
 * How a file lists the positions of its objects.
 */

const text = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');

/**
 * Whether the last list of objects is a cross-reference stream, rather than a table.
 *
 * What an incremental save adds must be of the same kind: the list it adds points to the one
 * before. Most readers take a mix, but not all: Adobe Acrobat may call the signatures of such a
 * file invalid.
 */
export function endsWithStream(bytes: Uint8Array): boolean {
  const end = text(bytes.subarray(-2048));
  const position = /startxref\s+(\d+)(?![\s\S]*startxref)/.exec(end)?.[1];
  if (position === undefined) return false;
  // Positions count from the header, which may come after other bytes.
  const header = Math.max(0, text(bytes.subarray(0, 1024)).indexOf('%PDF-'));
  return [Number(position), Number(position) + header].some((at) =>
    /^\s*\d+\s+\d+\s+obj\b/.test(text(bytes.subarray(at, at + 40))),
  );
}
