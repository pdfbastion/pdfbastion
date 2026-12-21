# 0009. Additions of 1.3

- Status: Accepted
- Date: 2026-12-21

## Context

Six additions for a minor version. Nothing here breaks existing code. Two of them, `grayscale()` and the personal numbers of more countries for `redact()`, follow patterns that exist. The four others need a decision.

## Decision

### `fromSVG()`

[ADR 0008](0008-text-to-pdf.md) dropped it unless someone asked, which happened. It starts a pipeline as `fromImages()` does, and the drawing stays made of lines and letters: it can be enlarged, and its text searched. What cannot be drawn is reported by a warning, never silently left out.

### HEIC photos: a plugin that converts images

```ts
import { heicPlugin } from '@pdfbastion/heic';

use(heicPlugin);
```

- A plugin may now hold `images`, converters from a format of image to JPEG or PNG. They run wherever the library takes an image. This part of the plugin contract is beta.
- **A package of its own.** The only decoder that works everywhere, `libheif-js`, is under LGPL-3.0, where all the others are permissive. It is a dependency of `@pdfbastion/heic` only, never bundled in our files, so that anyone can replace it and nobody gets it without choosing it. HEVC, the codec of these photos, is also covered by patents in some countries: the README of the package says so.
- It is not in `pdfbastion`, nor in the command line, for the same reason.

### `toMarkdown()`

An output of the pipeline, next to `toText()`. In a recipe it is the `text` output with `format: 'markdown'`, rather than a new kind of output.

- The tags of the document are followed when they tell its structure. Otherwise the structure is worked out from the page. No model is used: the same file always gives the same text.
- The result is a guess on documents without tags, and the docs say it. Its exact form may get better in minor versions; it is not part of what semver protects.

### Timestamps of signatures

```ts
addSignature(file, {
  signer,
  timestamp: async (request) => {
    const answer = await fetch(authority, { method: 'POST', headers, body: request });
    return answer.arrayBuffer();
  },
});
```

- **A function, not an address.** The packages never use the network, which a lint rule checks. As `sign` does for a card or a service, `timestamp` leaves the request to the caller, who also chooses the authority. There is no default one.
- The answer is checked before it goes in the file: hash, number of the request, signature, and purpose of the certificate. A new code, `TIMESTAMP_FAILED`, says what is wrong.
- `verifySignatures()` reports the timestamp apart. It does not change `status`, so that files valid until now stay so. Only a timestamp whose authority leads to one of `trusted` replaces the date claimed by the signer, since anyone can make a timestamp.
- The command line does not add timestamps: it would have to go online.

## Consequences

- 10 packages instead of 9. The first version of `@pdfbastion/heic` must be published by hand before the workflow can do it.
- A signature with a timestamp takes about 35 kB more: the room is kept before the answer is known.

## Left for later

- Long-term signatures (PAdES B-LT and B-LTA), which hold the proofs that certificates were not revoked, and document timestamps.
- In `toMarkdown()`: pictures, formulas, and bullets drawn as shapes.

## Alternatives considered

- **HEIC in `@pdfbastion/core`**: simpler to use, but it would bring LGPL code and about 2 MB to all.
- **A `timestampUrl` option**: shorter, but the library would go online, and most authorities refuse requests from a web page.
- **A new kind of output for Markdown in recipes**: readers of recipes would have one more case, for the same result, a text.
