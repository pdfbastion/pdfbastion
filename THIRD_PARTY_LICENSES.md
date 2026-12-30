# Third-party licenses

The published packages (`pdfbastion`, `@pdfbastion/*`) are MIT licensed. They depend on the
libraries below, all under permissive licenses, except the decoder of `@pdfbastion/heic`, a separate
package that nothing else depends on (see [HEIC decoder](#heic-decoder)). No GPL or AGPL code is used.

## Engines and codecs

These are the runtime dependencies of `@pdfbastion/core`. The plugin packages depend only on
`@cantoo/pdf-lib` and `@pdfbastion/core`, except `@pdfbastion/ocr`, which adds `tesseract-wasm`,
`@pdfbastion/heic`, which adds `libheif-js`, and `@pdfbastion/tiff`, which adds `@imgalchemy/core`.

| Library            | Version | License                                                      | Used for                                 | Source                                         |
| ------------------ | ------- | ------------------------------------------------------------ | ---------------------------------------- | ---------------------------------------------- |
| `@embedpdf/pdfium` | 2.15.1  | MIT; PDFium itself: BSD-3-Clause and Apache-2.0              | Rendering, text, redaction, repair       | https://github.com/embedpdf/embed-pdf-viewer   |
| `@cantoo/pdf-lib`  | 2.11.1  | MIT                                                          | Reading and writing PDFs                 | https://github.com/cantoo-scribe/pdf-lib       |
| `@cantoo/fontkit`  | 2.0.12  | MIT                                                          | Embedding font files given by the caller | https://github.com/cantoo-scribe/fontkit       |
| `@jsquash/jpeg`    | 1.6.0   | Apache-2.0; MozJPEG: IJG, BSD-3-Clause and zlib              | JPEG encoding and decoding               | https://github.com/jamsinclair/jSquash         |
| `@jsquash/png`     | 3.1.1   | Apache-2.0; PNG codec: BSD-3-Clause                          | PNG encoding and decoding                | https://github.com/jamsinclair/jSquash         |
| `@jsquash/webp`    | 1.5.0   | Apache-2.0; libwebp: BSD-3-Clause                            | WebP encoding and decoding               | https://github.com/jamsinclair/jSquash         |
| `tesseract-wasm`   | 0.11.0  | BSD-2-Clause; Tesseract: Apache-2.0; Leptonica: BSD-2-Clause | Text recognition, in `@pdfbastion/ocr`   | https://github.com/robertknight/tesseract-wasm |
| `@imgalchemy/core` | 1.0.1   | MIT                                                          | Reading TIFF, in `@pdfbastion/tiff`      | https://www.npmjs.com/package/@imgalchemy/core |
| `zod`              | 4.6.7   | MIT                                                          | Validating options and recipes           | https://github.com/colinhacks/zod              |
| `html-entities`    | 2.6.0   | MIT                                                          | Peer dependency of pdf-lib               | https://github.com/mdevils/html-entities       |

Their own dependencies:

| Library                   | Version | License    | Pulled in by                     |
| ------------------------- | ------- | ---------- | -------------------------------- |
| `fflate`                  | 0.8.3   | MIT        | pdf-lib, fontkit                 |
| `culori`                  | 4.0.2   | MIT        | pdf-lib                          |
| `node-html-better-parser` | 1.5.9   | MIT        | pdf-lib                          |
| `tslib`                   | 2.9.1   | 0BSD       | pdf-lib                          |
| `brotli`                  | 1.3.3   | MIT        | fontkit                          |
| `dfa`                     | 1.2.0   | MIT        | fontkit                          |
| `restructure`             | 3.0.2   | MIT        | fontkit                          |
| `comlink`                 | 4.4.2   | Apache-2.0 | tesseract-wasm, @imgalchemy/core |
| `@imgalchemy/formats`     | 1.0.1   | MIT        | @imgalchemy/core                 |
| `@jsquash/avif`           | 2.1.1   | Apache-2.0 | @imgalchemy/core                 |
| `@jsquash/jxl`            | 1.3.0   | Apache-2.0 | @imgalchemy/core                 |
| `@jsquash/oxipng`         | 2.3.0   | Apache-2.0 | @imgalchemy/core                 |
| `wasm-feature-detect`     | 1.10.1  | Apache-2.0 | @imgalchemy/core                 |

Written into the file that `fromMarkdown()` loads, with their licenses in `dist/licenses/`:

| Library       | Version | License      | Used for         |
| ------------- | ------- | ------------ | ---------------- |
| `markdown-it` | 14.3.3  | MIT          | Reading Markdown |
| `entities`    | 4.5.0   | BSD-2-Clause | markdown-it      |
| `linkify-it`  | 5.0.2   | MIT          | markdown-it      |
| `mdurl`       | 2.1.0   | MIT          | markdown-it      |
| `punycode.js` | 2.3.1   | MIT          | markdown-it      |
| `uc.micro`    | 2.1.0   | MIT          | markdown-it      |

The image codecs come from Google's [Squoosh](https://github.com/GoogleChromeLabs/squoosh) app,
packaged by jSquash.

## WebAssembly files

`@pdfbastion/core` and `@pdfbastion/ocr` ship unmodified copies of the engines' `.wasm` files in
`dist/wasm/`, so that an application can serve them itself. The license of each file is copied next to it, in
`dist/wasm/licenses/`:

| File                                                   | License                             |
| ------------------------------------------------------ | ----------------------------------- |
| `pdfium.wasm`                                          | PDFium: BSD-3-Clause and Apache-2.0 |
| `squoosh_png_bg.wasm`                                  | BSD-3-Clause                        |
| `mozjpeg_enc.wasm`, `mozjpeg_dec.wasm`                 | IJG, BSD-3-Clause and zlib          |
| `webp_enc.wasm`, `webp_enc_simd.wasm`, `webp_dec.wasm` | BSD-3-Clause                        |
| `tesseract-core.wasm`, `tesseract-core-fallback.wasm`  | Apache-2.0 and BSD-2-Clause         |

## HEIC decoder

`@pdfbastion/heic` depends on [`libheif-js`](https://github.com/catdad-experiments/libheif-js)
1.23.7, a build of [libheif](https://github.com/strukturag/libheif) and
[libde265](https://github.com/strukturag/libde265), all under **LGPL-3.0**. It is a normal npm
dependency: our package contains no part of it, loads its file as it is, and works with another
version put in its place. No other PDF Bastion package depends on it.

HEIC pictures are compressed with HEVC, on which companies hold patents, in some countries. The
license of the decoder grants no right on them: whoever distributes an application that decodes HEIC
should check whether it needs one.

## Language files

`@pdfbastion/ocr` contains no language file. The official Tesseract files that the documentation
links to, and that our tests download, are under Apache-2.0.

## Fonts

No font file is bundled. Text in the 14 standard PDF fonts (Helvetica, Times, Courier…) uses the
font metrics vendored in `@cantoo/pdf-lib` (MIT); the fonts themselves are provided by PDF
readers. A font file passed to `addText()` is embedded as given: its license is the caller's
responsibility.

## Not distributed

Tools used only to build and test this repository are not part of the published packages. Among
them, [qpdf](https://github.com/qpdf/qpdf) (Apache-2.0), through `@neslinesli93/qpdf-wasm` (ISC),
checks the files our engine tests write.

The pdfbastion.com website lives in a separate repository, with its own third-party notices.
