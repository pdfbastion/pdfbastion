import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export async function pdfiumWasmNode(): Promise<ArrayBuffer> {
  const bytes = await readFile(require.resolve('@embedpdf/pdfium/pdfium.wasm'));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

export function qpdfWasmPathNode(): string {
  return require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm');
}
