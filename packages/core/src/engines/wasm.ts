/**
 * Locates the WASM files of the engines and codecs (spec §5.5, §7.1).
 *
 * 1. `configure({ wasm: { resolve } })`: the application returns a URL or the bytes.
 * 2. Node: the file installed with the engine's package (`baseUrl` is ignored).
 * 3. Browsers, `configure({ wasm: { baseUrl } })`: a self-hosted copy of the files.
 * 4. Browsers: `undefined`, and the engine uses its own `new URL(…, import.meta.url)`, which
 *    bundlers emit next to the bundle.
 *
 * Only these locations are ever read: the library fetches nothing else.
 */
import type { WasmAsset } from '../api/config.ts';
import { getConfig } from '../config.ts';
import { PdfBastionError } from '../errors.ts';

function isNode(): boolean {
  const proc = (globalThis as { process?: { versions?: { node?: string } } }).process;
  return typeof proc?.versions?.node === 'string';
}

async function fetchBytes(url: string | URL, asset: WasmAsset): Promise<Uint8Array> {
  // Node: a file: URL or a plain file path (a scheme has at least 2 letters, unlike `C:\`).
  if (isNode() && (String(url).startsWith('file:') || !/^[a-z][a-z\d+.-]+:/i.test(String(url)))) {
    return readNodeFile(String(url).startsWith('file:') ? new URL(url) : url);
  }
  let response: Response;
  try {
    // eslint-disable-next-line no-restricted-globals -- loads a WASM asset from the URL the application configured (`wasm.resolve` / `wasm.baseUrl`); no document data is ever sent.
    response = await fetch(url);
  } catch (cause) {
    throw new PdfBastionError('ENGINE_LOAD_FAILED', `Cannot load ${asset} from ${String(url)}.`, {
      details: { asset },
      cause,
    });
  }
  if (!response.ok) {
    throw new PdfBastionError(
      'ENGINE_LOAD_FAILED',
      `Cannot load ${asset} from ${String(url)}: HTTP ${response.status}.`,
      { details: { asset, status: response.status } },
    );
  }
  return new Uint8Array(await response.arrayBuffer());
}

async function readNodeFile(path: string | URL): Promise<Uint8Array> {
  const specifier = 'node:fs/promises';
  const fs = (await import(/* webpackIgnore: true */ /* @vite-ignore */ specifier)) as {
    readFile: (path: string | URL) => Promise<Uint8Array>;
  };
  const data = await fs.readFile(path);
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

async function resolveInNode(packagePath: string): Promise<string> {
  const specifier = 'node:module';
  const { createRequire } = (await import(
    /* webpackIgnore: true */ /* @vite-ignore */ specifier
  )) as {
    createRequire: (from: string) => { resolve: (id: string) => string };
  };
  return createRequire(import.meta.url).resolve(packagePath);
}

/**
 * Bytes of a WASM asset, or `undefined` in browsers without configuration (the engine then
 * loads its file from next to the bundle).
 *
 * @param asset File name, as given to `wasm.resolve` and appended to `wasm.baseUrl`.
 * @param packagePath Where Node finds it, e.g. `@embedpdf/pdfium/pdfium.wasm`.
 * @internal
 */
export async function wasmBytes(
  asset: WasmAsset,
  packagePath: string,
): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const { resolve, baseUrl } = getConfig().wasm;
  try {
    if (resolve) {
      const located = await resolve(asset);
      return exact(located instanceof Uint8Array ? located : await fetchBytes(located, asset));
    }
    if (isNode()) return exact(await readNodeFile(await resolveInNode(packagePath)));
    if (baseUrl !== undefined) {
      const base = String(baseUrl).endsWith('/') ? String(baseUrl) : `${String(baseUrl)}/`;
      return exact(await fetchBytes(new URL(asset, base), asset));
    }
    return undefined;
  } catch (cause) {
    if (cause instanceof PdfBastionError && cause.code === 'ENGINE_LOAD_FAILED') throw cause;
    throw new PdfBastionError('ENGINE_LOAD_FAILED', `Cannot load ${asset}.`, {
      details: { asset },
      cause,
    });
  }
}

/** The bytes in a plain ArrayBuffer of their own (WASM and transfers refuse views). */
function exact(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes as Uint8Array<ArrayBuffer>;
  }
  return bytes.slice();
}

/** Compile WASM bytes. @internal */
export function compileWasm(bytes: Uint8Array<ArrayBuffer>): Promise<WebAssembly.Module> {
  return WebAssembly.compile(bytes);
}
