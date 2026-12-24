# @pdfbastion/optimize

PDF Bastion plugin: compress PDFs, and turn them to grayscale. Everything runs locally: no file leaves the device.

Part of [PDF Bastion](https://github.com/pdfbastion/pdfbastion). The API is stable:
[what a new version may change](https://docs.pdfbastion.com/docs/concepts/versions).

## Install

```bash
npm install @pdfbastion/core @pdfbastion/optimize
```

Or install [`pdfbastion`](../pdfbastion), which includes every plugin and registers them.

```ts
import { pdf, use } from '@pdfbastion/core';
import { optimizePlugin } from '@pdfbastion/optimize';

use(optimizePlugin); // the all-in-one `pdfbastion` package does it for you

const smaller = await pdf(file).compress().save(); // balanced: 150 dpi, JPEG quality 75
const smallest = await pdf(file).compress({ level: 'strong' }).save();
const custom = await pdf(file).compress({ imageDpi: 200, imageQuality: 80 }).save();
const gray = await pdf(file).grayscale().save();
```

`compress` re-encodes images with MozJPEG and downsamples those drawn above the target
resolution. It also drops unused objects and writes object streams. Levels:

- `light`: 300 dpi, quality 85, JPEG images only;
- `balanced` (default): 150 dpi, quality 75;
- `strong`: 96 dpi, quality 60.

Images that cannot be decoded exactly (CMYK, JPEG 2000, masks…) are left as they are. The
[compression guide](https://github.com/pdfbastion/pdfbastion/blob/develop/docs/compression.md)
covers the rules and gives benchmarks.

`grayscale` turns every color into a gray level: text, drawings, gradients, pictures, annotations
and form fields. Text stays text. A color it cannot read stays, with a `COLORS_NOT_CONVERTED`
warning.

The plugin's operations run on the calling thread, not in a worker, and load on first use with
the JPEG codec (`mozjpeg_dec.wasm`, `mozjpeg_enc.wasm`, shipped by `@pdfbastion/core`).

## Documentation

- [Compress PDFs](https://docs.pdfbastion.com/docs/guides/compress)
- [Turn PDFs to grayscale](https://docs.pdfbastion.com/docs/guides/grayscale)
- [API reference](https://docs.pdfbastion.com/docs/api/optimize)

## License

MIT. The MozJPEG codec (from `@jsquash/jpeg`, Apache-2.0) is under the IJG, BSD-3-Clause and
zlib licenses.
