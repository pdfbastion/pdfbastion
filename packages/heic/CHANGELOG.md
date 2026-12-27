# @pdfbastion/heic

## 1.3.0

### Minor Changes

- 2f4a39d: HEIC photos: with the new package `@pdfbastion/heic` and `use(heicPlugin)`, every operation that takes an image accepts those of iPhones and iPads. They are turned upright and converted to sRGB, on the device. The package is separate because its decoder, libheif, is large and under LGPL-3.0.
  
  For plugin authors (beta): a plugin can read other picture formats, with `images`.

### Patch Changes

- Updated dependencies [0dfb651]
- Updated dependencies [94ac699]
- Updated dependencies [2f4a39d]
- Updated dependencies [4cd1242]
- Updated dependencies [f3bfdd2]
- Updated dependencies [8e20937]
  - @pdfbastion/core@1.3.0
