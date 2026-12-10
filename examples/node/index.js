// @ts-check
// ES module example: merge, rotate, number the pages, sanitize, inspect, render a page and turn the image back into a PDF.
// Usage: node index.js [first.pdf] [second.pdf]   (writes into ./out/)
import { mkdir, writeFile } from 'node:fs/promises';

import { fromImages, pdf } from 'pdfbastion';

const [first = '../../test-corpus/simple.pdf', second = '../../test-corpus/mixed-sizes.pdf'] =
  process.argv.slice(2);
const out = new URL('./out/', import.meta.url);
await mkdir(out, { recursive: true });

// In Node, an input can be a file path. Nothing is read until save().
const merged = await pdf(first)
  .merge([second])
  .rotate({ pages: '1', degrees: 90 })
  .pageNumbers({ format: 'Page {page} of {total}' })
  .setMetadata({ title: 'Merged with PDF Bastion' })
  // sanitize() comes from a plugin: with the pdfbastion package it runs in the worker too.
  .sanitize({ metadata: false })
  .save({ onWarning: (warning) => console.log(`warning ${warning.code}: ${warning.message}`) });
await writeFile(new URL('merged.pdf', out), merged);

const info = await pdf(merged).info();
console.log(`merged.pdf: ${info.pageCount} pages, title "${info.metadata.title}"`);

// Rendering loads the PDFium WASM file from the installed package, in a worker thread.
const [page] = await pdf(merged).toImages({ pages: '1', dpi: 72 });
if (page === undefined) throw new Error('No page rendered');
await writeFile(new URL('page-1.png', out), page.bytes);
console.log(`page-1.png: ${page.width} × ${page.height} px`);

const fromImage = await fromImages([page.bytes], { pageSize: 'A4', margin: 36 }).save();
await writeFile(new URL('from-image.pdf', out), fromImage);
console.log(`from-image.pdf: ${fromImage.byteLength} bytes`);
