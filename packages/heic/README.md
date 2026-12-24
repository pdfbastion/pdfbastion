# @pdfbastion/heic

PDF Bastion plugin: read HEIC photos, those of iPhones and iPads. Everything runs locally: no file
leaves the device.

Part of [PDF Bastion](https://github.com/pdfbastion/pdfbastion). The API is stable:
[what a new version may change](https://docs.pdfbastion.com/docs/concepts/versions).

## Install

```bash
npm install pdfbastion @pdfbastion/heic
```

Install both in the same version: `use()` refuses another one. The `pdfbastion` package does not
include this plugin, because its decoder is large and under another license (see below). Register it
yourself:

```ts
import { heicPlugin } from '@pdfbastion/heic';
import { fromImages, use } from 'pdfbastion';

use(heicPlugin);

const album = await fromImages(['IMG_0001.HEIC', 'IMG_0002.HEIC'], { pageSize: 'A4' }).save();
```

Every operation that takes an image then accepts HEIC: `fromImages()`, `addImage()`,
`addWatermark()`, `signVisual()`, the images of `fromMarkdown()` and `fromSVG()`…

## What happens to a photo

- It becomes a JPEG in the PDF, of high quality, or a PNG when it has transparent areas.
- It is turned upright, as the phone shows it.
- Its colors are converted from Display P3 to sRGB, which PDF readers expect.
- Its place, date and other data are not kept.

Photos are converted in workers, up to four at once, before the pipeline runs. A photo of 12 million
pixels takes one to two seconds.

## Limits

- Only the main picture of a file is used: not the video of a Live Photo, nor the other pictures of a
  burst.
- Photos above 50 million pixels fail with `LIMIT_EXCEEDED`.
- HDR photos lose their extra brightness.
- AVIF is not read.

## Documentation

- [Convert images](https://docs.pdfbastion.com/docs/guides/images)
- [API reference](https://docs.pdfbastion.com/docs/api/heic)

## License

This package is MIT. Its decoder is a dependency under **LGPL-3.0**:
[libheif](https://github.com/strukturag/libheif) and
[libde265](https://github.com/strukturag/libde265), compiled to WebAssembly by
[libheif-js](https://github.com/catdad-experiments/libheif-js). You may use it in any application,
open or not. If you distribute that application, say that it contains libheif, give its license, and
let people replace it, for example by keeping it in a file of its own.

HEIC pictures are compressed with HEVC, which is covered by patents in some countries. Check whether
your application needs a license.
