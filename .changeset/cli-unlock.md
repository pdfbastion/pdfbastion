---
'@pdfbastion/cli': minor
---

`merge`, `split`, `rotate`, `redact`, `ocr` and `xfdf import` take `--unlock`, which saves the result without the encryption of the input. `--password` alone always failed in these commands, with no way to go on; the error now says to add `--unlock`.
