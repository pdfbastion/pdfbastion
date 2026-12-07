/**
 * Byte helpers shared by the engines and the executor.
 */

/**
 * The bytes in a plain `ArrayBuffer` of their own: no `SharedArrayBuffer`, no view into a larger
 * buffer. WASM compilation and worker transfers refuse views, and results are typed
 * `Uint8Array<ArrayBuffer>` so callers can pass them to `Blob`, `Response` or `crypto.subtle`.
 * Copies only when needed.
 * @internal
 */
export function exact(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes as Uint8Array<ArrayBuffer>;
  }
  return bytes.slice();
}
