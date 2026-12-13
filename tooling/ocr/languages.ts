/**
 * `pnpm ocr:languages`: downloads the Tesseract language files the tests of `@pdfbastion/ocr`
 * read with, into `packages/test-utils/languages/` (not in Git). They come from a fixed commit of
 * the official repository and are checked against their SHA-256.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const SOURCE =
  'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/87416418657359cb625c412a48b6e1d6d41c29bd/';

const LANGUAGES = {
  ara: 'e3206d3dc87fd50c24a0fb9f01838615911d25168f4e64415244b67d2bb3e729',
  fra: 'ced037562e8c80c13122dece28dd477d399af80911a28791a66a63ac1e3445ca',
} as const;

const folder = new URL('../../packages/test-utils/languages/', import.meta.url);

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

await mkdir(folder, { recursive: true });
for (const [language, expected] of Object.entries(LANGUAGES)) {
  const name = `${language}.traineddata`;
  const file = new URL(name, folder);
  const present = await readFile(file).catch(() => undefined);
  if (present && sha256(present) === expected) {
    console.log(`${name}: already there`);
    continue;
  }
  const response = await fetch(new URL(name, SOURCE));
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (sha256(bytes) !== expected) throw new Error(`${name}: not the expected file`);
  await writeFile(file, bytes);
  console.log(`${name}: ${bytes.length} bytes`);
}
