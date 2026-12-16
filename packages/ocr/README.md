# @pdfbastion/ocr

PDF Bastion plugin: make scanned PDFs searchable with text recognition (OCR). Everything runs
locally: no file leaves the device.

Part of [PDF Bastion](https://github.com/pdfbastion/pdfbastion). The API is stable:
[what a new version may change](https://docs.pdfbastion.com/docs/concepts/versions).

## Install

```bash
npm install pdfbastion @pdfbastion/ocr
```

Install both in the same version: they share the PDF engines, and `use()` refuses another one. The `pdfbastion` package does not include this plugin, because the recognition engine is large
(about 730 kB compressed). Register it yourself:

```ts
import { readFile } from 'node:fs/promises';

import { ocrPlugin } from '@pdfbastion/ocr';
import { pdf, use } from 'pdfbastion';

use(ocrPlugin);

const language = await readFile('fra.traineddata');
const searchable = await pdf('scan.pdf').ocr({ language }).save();
const text = await pdf('scan.pdf').ocr({ language }).toText();
```

`ocr` reads the words in the picture of each page and writes them over it as invisible text. What
the page shows does not change, but the document can be searched, copied from, and redacted by
text.

## Languages

The package contains no language and downloads none: give the content of a Tesseract language file.
The official files are in [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast)
(Apache-2.0), one per language, 0.6 to 4 MB for most: `eng.traineddata`, `fra.traineddata`,
`ara.traineddata`… Host them with your application.

One step reads one language. For a document whose pages are in different languages, use one step
for each, with `pages`.

## Options

- `language`: content of the language file.
- `pages`: pages to read. Default: all.
- `force`: also read the pages that already have text, and add only the missing words. By default
  these pages are skipped, with an `OCR_PAGE_SKIPPED` warning.
- `dpi`: resolution the pages are read at. Default: that of the scan, or 300 for other pages.

A page where nothing is read gives an `OCR_NO_TEXT` warning.

## Limits

- **Check what matters.** Recognition is a reading, not a proof: names, numbers and dates can be
  wrong, above all on poor scans.
- It reads printed text, not handwriting. Below 150 dpi, expect more mistakes.
- Arabic is read and can be searched, with more mistakes than Latin scripts.
- Pages scanned sideways or upside down are read in the right direction, but not turned: use
  `rotate`.
- Before redacting a scan by text, know that a word read wrong is not found: check each page.

Pages are read in workers, several at once, as many as `configure({ workers: { max } })` allows.
The rest of a pipeline with an `ocr` step runs on the calling thread.

The WASM files are in `dist/wasm/`. To serve them yourself, put them in the folder of those of
`@pdfbastion/core`, and set `configure({ wasm: { baseUrl } })`.

On the command line: `pdfbastion ocr`, in [`@pdfbastion/cli`](../cli).

## Documentation

- [Make scans searchable](https://docs.pdfbastion.com/docs/guides/ocr)
- [API reference](https://docs.pdfbastion.com/docs/api/ocr)

## License

MIT. The engine is [Tesseract](https://github.com/tesseract-ocr/tesseract) (Apache-2.0) with
Leptonica (BSD-2-Clause), compiled to WebAssembly by
[tesseract-wasm](https://github.com/robertknight/tesseract-wasm) (BSD-2-Clause).
