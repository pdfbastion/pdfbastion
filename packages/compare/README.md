# @pdfbastion/compare

Compare two PDFs: changed areas, changed words, added and removed pages. Everything runs locally: no
file leaves the device.

Part of [PDF Bastion](https://github.com/pdfbastion/pdfbastion). The API is stable:
[what a new version may change](https://docs.pdfbastion.com/docs/concepts/versions).

## Install

```bash
npm install @pdfbastion/core @pdfbastion/compare
```

Or install [`pdfbastion`](../pdfbastion), which includes it.

```ts
import { compare } from '@pdfbastion/compare'; // needs no `use()`

const { identical, pages } = await compare(before, after);
for (const page of pages) {
  console.log(page.a, page.b, page.status, page.textChanges, page.areas);
}
```

Each page is `'same'`, `'changed'`, `'added'` or `'removed'`. For a changed page:

- `textChanges`: the words deleted and inserted, in reading order;
- `areas`: the areas that look different, in points from the top-left corner;
- `visualDiff`: the share of pixels that differ, 0 to 1;
- `image`: a PNG of the page with what was removed in red and what was added in blue.

| Option      | Default              | Effect                                             |
| ----------- | -------------------- | -------------------------------------------------- |
| `pages`     | all                  | Pages to compare, in both documents                |
| `modes`     | `['visual', 'text']` | Compare the look, the text or both                 |
| `dpi`       | `96`                 | Resolution the pages are drawn at                  |
| `threshold` | `0.1`                | Color distance up to which two pixels are the same |
| `images`    | `true`               | Give the pictures                                  |

An encrypted document is given with its password: `compare(before, { input: after, password })`.

Metadata, attachments and links are not compared. See
[Compare two PDFs](https://docs.pdfbastion.com/docs/guides/compare) for the limits.

## License

MIT
