# PDF Bastion WASM files for OCR

Files loaded by `@pdfbastion/ocr`, copied here so an application can serve them itself with
`configure({ wasm: { baseUrl } })`. They are unmodified copies of the files of `tesseract-wasm`
(BSD-2-Clause); the licenses are in `licenses/`.

| File                           | Contains                           | License                     |
| ------------------------------ | ---------------------------------- | --------------------------- |
| `tesseract-core.wasm`          | Tesseract, Leptonica               | Apache-2.0 and BSD-2-Clause |
| `tesseract-core-fallback.wasm` | The same, for engines without SIMD | Apache-2.0 and BSD-2-Clause |
