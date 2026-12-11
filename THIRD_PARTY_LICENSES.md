# Third-party licenses

The published packages (`pdfbastion`, `@pdfbastion/*`) are MIT licensed. They depend on the
libraries below, all under permissive licenses. No GPL or AGPL code is used.

## Engines and codecs

These are the runtime dependencies of `@pdfbastion/core`. The plugin packages depend only on
`@cantoo/pdf-lib` and `@pdfbastion/core`.

| Library            | Version | License                                         | Used for                                 | Source                                       |
| ------------------ | ------- | ----------------------------------------------- | ---------------------------------------- | -------------------------------------------- |
| `@embedpdf/pdfium` | 2.15.1  | MIT; PDFium itself: BSD-3-Clause and Apache-2.0 | Rendering, text, redaction, repair       | https://github.com/embedpdf/embed-pdf-viewer |
| `@cantoo/pdf-lib`  | 2.11.1  | MIT                                             | Reading and writing PDFs                 | https://github.com/cantoo-scribe/pdf-lib     |
| `@cantoo/fontkit`  | 2.0.12  | MIT                                             | Embedding font files given by the caller | https://github.com/cantoo-scribe/fontkit     |
| `@jsquash/jpeg`    | 1.6.0   | Apache-2.0; MozJPEG: IJG, BSD-3-Clause and zlib | JPEG encoding and decoding               | https://github.com/jamsinclair/jSquash       |
| `@jsquash/png`     | 3.1.1   | Apache-2.0; PNG codec: BSD-3-Clause             | PNG encoding and decoding                | https://github.com/jamsinclair/jSquash       |
| `@jsquash/webp`    | 1.5.0   | Apache-2.0; libwebp: BSD-3-Clause               | WebP encoding and decoding               | https://github.com/jamsinclair/jSquash       |
| `zod`              | 4.6.7   | MIT                                             | Validating options and recipes           | https://github.com/colinhacks/zod            |
| `html-entities`    | 2.6.0   | MIT                                             | Peer dependency of pdf-lib               | https://github.com/mdevils/html-entities     |

Their own dependencies:

| Library                   | Version | License | Pulled in by     |
| ------------------------- | ------- | ------- | ---------------- |
| `fflate`                  | 0.8.3   | MIT     | pdf-lib, fontkit |
| `culori`                  | 4.0.2   | MIT     | pdf-lib          |
| `node-html-better-parser` | 1.5.9   | MIT     | pdf-lib          |
| `tslib`                   | 2.9.1   | 0BSD    | pdf-lib          |
| `brotli`                  | 1.3.3   | MIT     | fontkit          |
| `dfa`                     | 1.2.0   | MIT     | fontkit          |
| `restructure`             | 3.0.2   | MIT     | fontkit          |

The image codecs come from Google's [Squoosh](https://github.com/GoogleChromeLabs/squoosh) app,
packaged by jSquash.

## WebAssembly files

`@pdfbastion/core` ships unmodified copies of the engines' `.wasm` files in `dist/wasm/`, so that
an application can serve them itself. The license of each file is copied next to it, in
`dist/wasm/licenses/`:

| File                                                   | License                             |
| ------------------------------------------------------ | ----------------------------------- |
| `pdfium.wasm`                                          | PDFium: BSD-3-Clause and Apache-2.0 |
| `squoosh_png_bg.wasm`                                  | BSD-3-Clause                        |
| `mozjpeg_enc.wasm`, `mozjpeg_dec.wasm`                 | IJG, BSD-3-Clause and zlib          |
| `webp_enc.wasm`, `webp_enc_simd.wasm`, `webp_dec.wasm` | BSD-3-Clause                        |

## Fonts

No font file is bundled. Text in the 14 standard PDF fonts (Helvetica, Times, Courier…) uses the
font metrics vendored in `@cantoo/pdf-lib` (MIT); the fonts themselves are provided by PDF
readers. A font file passed to `addText()` is embedded as given: its license is the caller's
responsibility.

## Not distributed

Tools used only to build and test this repository are not part of the published packages. Among
them, [qpdf](https://github.com/qpdf/qpdf) (Apache-2.0), through `@neslinesli93/qpdf-wasm` (ISC),
checks the files our engine tests write, and Lighthouse (Apache-2.0) audits the website.

The website bundles a few more libraries (including an LGPL-3.0 HEIC decoder loaded as a separate
file): they are listed in [apps/web/THIRD_PARTY_NOTICES.md](apps/web/THIRD_PARTY_NOTICES.md).
