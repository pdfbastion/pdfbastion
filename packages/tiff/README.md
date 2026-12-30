# @pdfbastion/tiff

PDF Bastion plugin: read TIFF files, those of scanners and fax services. Everything runs locally: no
file leaves the device.

Part of [PDF Bastion](https://github.com/pdfbastion/pdfbastion). The API is stable:
[what a new version may change](https://docs.pdfbastion.com/docs/concepts/versions).

## Install

```bash
npm install pdfbastion @pdfbastion/tiff
```

Install both in the same version: `use()` refuses another one. The `pdfbastion` package does not
include this plugin, because its decoder is large: about 25 MB once installed. Register it yourself:

```ts
import { tiffPlugin } from '@pdfbastion/tiff';
import { fromImages, use } from 'pdfbastion';

use(tiffPlugin);

const document = await fromImages(['scan.tif'], { pageSize: 'A4' }).save();
```

Each page of the file becomes a page of the PDF, in order. Give `pageSize`: without it, an A4 sheet
scanned at 300 dpi becomes a page three times too large, because the resolution of the file is not used.

Every operation that takes an image then accepts TIFF: `addImage()`, `addWatermark()`,
`signVisual()`, the images of `fromMarkdown()` and `fromSVG()`… They draw one image: the first page,
with the warning `IMAGE_PAGES_IGNORED` when there are others.

## What happens to a page

- In black and white, or with a palette, it becomes a PNG: its edges stay sharp.
- In gray or in color, it becomes a JPEG of high quality, or a PNG when it has transparent areas.
- It is turned upright when the file says so.
- Thumbnails and masks stored in the file are left out.

Files are read in workers, up to four at once, before the pipeline runs, one page at a time.

## Limits

- If one page is damaged, the whole file is refused, with `INVALID_INPUT`.
- CMYK, BigTIFF and the raw files of cameras (DNG, NEF, ARW…) fail with `UNSUPPORTED_FEATURE`.
- Pages above 50 million pixels, and files with more pages than `limits.maxPages`, fail with
  `LIMIT_EXCEEDED`.

## Documentation

- [Convert images](https://docs.pdfbastion.com/docs/guides/images)
- [API reference](https://docs.pdfbastion.com/docs/api/tiff)

## License

MIT, like its decoder, [`@imgalchemy/core`](https://www.npmjs.com/package/@imgalchemy/core).
