# Compression

`compress()` (`@pdfbastion/optimize`) makes PDFs smaller in three ways:

1. **Images.** Each image it can decode exactly is re-encoded as a JPEG with MozJPEG. An image
   drawn at more than the target resolution is downsampled first, by area averaging. The new
   image replaces the old one only when it saves at least 5 %.
2. **Unused objects.** Objects nothing points to any more are dropped (not with
   `save({ incremental: true })`, which keeps the original file intact).
3. **Object streams.** The file is written with compressed object streams, like every PDF saved
   by the pdf-lib engine.

| Level      | Target resolution | JPEG quality | Lossless (Flate) images |
| ---------- | ----------------- | ------------ | ----------------------- |
| `light`    | 300 dpi           | 85           | left as they are        |
| `balanced` | 150 dpi (default) | 75           | may become JPEG         |
| `strong`   | 96 dpi            | 60           | may become JPEG         |

`imageDpi` and `imageQuality` override the level's values.

## What is left alone

- **Images compress cannot rewrite exactly:**
  - not 8 bits per component;
  - not gray or RGB (CMYK, indexed, Lab, separations);
  - JPEG 2000, JBIG2 or CCITT;
  - chained filters, the TIFF predictor;
  - a `/Decode` array or a color-key mask.
- **Images used as another image's mask**, which stay lossless.
- **Resolution of images drawn only outside page content** (patterns, annotation appearances).
  The effective resolution is measured from the page content and the form XObjects it draws, so
  these images are re-encoded but never downsampled.

An image that should have been decoded but could not be is left as it was, with an
`IMAGES_NOT_COMPRESSED` warning.

## Benchmarks

`pnpm bench:compress` (after `pnpm build`) runs `compress()` at each level on generated
documents, so anyone can reproduce the numbers. Each cell gives the output size, its share of the
input and the time taken. Measured on an Apple M4, Node 26, one thread (workers off).

| Document                                       | Input   | light                 | balanced             | strong               |
| ---------------------------------------------- | ------- | --------------------- | -------------------- | -------------------- |
| Photos: 4 pages, 3000×2000 JPEG q95            | 7142 KB | 2761 KB (39 %, 2.4 s) | 294 KB (4 %, 0.9 s)  | 101 KB (1 %, 0.5 s)  |
| Scans: 3 pages, gray JPEG q90 at 300 dpi       | 5379 KB | 4300 KB (80 %, 2.1 s) | 712 KB (13 %, 0.8 s) | 258 KB (5 %, 0.5 s)  |
| Screenshots: 4 pages, 1600×1000 PNG            | 88 KB   | 88 KB (100 %, 0.0 s)  | 88 KB (100 %, 0.3 s) | 88 KB (100 %, 0.2 s) |
| Text only: 120 pages (corpus `many-pages.pdf`) | 51 KB   | 47 KB (92 %, 0.0 s)   | 47 KB (92 %, 0.0 s)  | 47 KB (92 %, 0.0 s)  |

How to read the results:

- **Photos and scans** shrink the most. The photos sit at about 270 dpi on the page; the scans are
  300 dpi.
- **Screenshots** do not change: Flate already stores flat colors better than JPEG would, so the
  new image is never kept.
- **Text-only files** gain only from unused objects and object streams.
- **Generated images** are smoother than real photos and compress better. Expect smaller savings
  on camera pictures; the ranking of the levels stays the same.
