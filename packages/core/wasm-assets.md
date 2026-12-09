# PDF Bastion WASM files

Files loaded by `@pdfbastion/core`, copied here so an application can serve them itself with
`configure({ wasm: { baseUrl } })`. They are unmodified copies of the files in these packages;
their licenses are in `licenses/`.

| File                  | From                         | License                                             |
| --------------------- | ---------------------------- | --------------------------------------------------- |
| `pdfium.wasm`         | `@embedpdf/pdfium` (MIT)     | PDFium: BSD-3-Clause and Apache-2.0                 |
| `squoosh_png_bg.wasm` | `@jsquash/png` (Apache-2.0)  | PNG codec: BSD-3-Clause                             |
| `mozjpeg_enc.wasm`    | `@jsquash/jpeg` (Apache-2.0) | MozJPEG / libjpeg-turbo: IJG, BSD-3-Clause and zlib |
| `mozjpeg_dec.wasm`    | `@jsquash/jpeg` (Apache-2.0) | MozJPEG / libjpeg-turbo: IJG, BSD-3-Clause and zlib |
| `webp_enc_simd.wasm`  | `@jsquash/webp` (Apache-2.0) | libwebp: BSD-3-Clause                               |
| `webp_enc.wasm`       | `@jsquash/webp` (Apache-2.0) | libwebp: BSD-3-Clause                               |
| `webp_dec.wasm`       | `@jsquash/webp` (Apache-2.0) | libwebp: BSD-3-Clause                               |
