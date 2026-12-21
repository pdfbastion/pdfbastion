---
'@pdfbastion/heic': minor
'@pdfbastion/core': minor
'pdfbastion': minor
---

HEIC photos: with the new package `@pdfbastion/heic` and `use(heicPlugin)`, every operation that takes an image accepts those of iPhones and iPads. They are turned upright and converted to sRGB, on the device. The package is separate because its decoder, libheif, is large and under LGPL-3.0.

For plugin authors (beta): a plugin can read other picture formats, with `images`.
