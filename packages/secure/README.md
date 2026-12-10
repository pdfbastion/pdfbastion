# @pdfbastion/secure

PDF Bastion plugin: password protection and sanitization of PDFs. Everything runs locally: no
file leaves the device.

> Work in progress: not published yet. See the [PDF Bastion repository](https://github.com/pdfbastion/pdfbastion).

```ts
import { pdf, use } from '@pdfbastion/core';
import { securePlugin } from '@pdfbastion/secure';

use(securePlugin); // the all-in-one `pdfbastion` package does it for you

const clean = await pdf(file).sanitize().save();
const locked = await pdf(file)
  .protect({ userPassword: 'secret', permissions: { copy: false, print: 'low-resolution' } })
  .save();
const open = await pdf(locked, { password: 'secret' }).unlock().save();
```

## protect

Encrypts with AES-256 (default) or AES-128 (`algorithm: 'aes-128'`); RC4 is never written.

- `userPassword` is needed to open the file; without it anyone can open it, with the permissions.
- `ownerPassword` lifts the permissions. When omitted, a random one is used: nobody can change
  the permissions later. It must differ from the user password.
- `permissions`: `print` (`true`, `false` or `'low-resolution'`), `copy`, `modify`, `annotate`,
  `fillForms`, `assemble`, `accessibility`. A permission not given is allowed.
- `protect()` must reach the saved PDF: it cannot be followed by a step on another engine
  (`repair`), by `unlock()`, by a split, or end in images or text, and it cannot be saved
  incrementally.

Permissions are a request to readers, not a protection: a reader that ignores them can print or
copy. Only the user password keeps the content secret.

## unlock

Removes the encryption, with a password only: the file must have been opened with one of its
passwords (`pdf(file, { password })`). A file that opens without a password but restricts changes
needs its owner password. There is no other way, by design.

## sanitize

Removes what a document carries besides its visible content. Each part can be turned off:

| Option          | Default | Removes                                                                                 |
| --------------- | ------- | --------------------------------------------------------------------------------------- |
| `metadata`      | on      | Document information (title, author…), XMP metadata everywhere, the modification date   |
| `javascript`    | on      | Document, page, link and field scripts; XFA forms (their scripts)                       |
| `embeddedFiles` | on      | Attachments, associated files, portfolios, file attachment and media annotations        |
| `hiddenLayers`  | on      | Content of layers hidden in the default view, then every layer definition               |
| `formActions`   | on      | Field actions (submit, reset, import…), automatic actions of the document and its pages |
| `thumbnails`    | on      | Page thumbnails                                                                         |
| `privateData`   | on      | Private application data (`/PieceInfo`, `/LastModified`)                                |
| `links`         | off     | Link annotations                                                                        |

Hidden layers are removed, never revealed: inside a hidden section, text, paths, images and
XObjects are cut from the drawing instructions of the pages, form XObjects and annotation
appearances, while the graphics state stays as it was, so the visible content does not move.
Annotations and XObjects in a hidden layer are removed too. Layers shown by default stay visible.

Objects left unused are dropped when the file is saved, so `sanitize()` cannot be saved
incrementally.

## License

MIT
