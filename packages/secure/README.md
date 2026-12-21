# @pdfbastion/secure

PDF Bastion plugin: password protection, true redaction, sanitization and digital
signatures of PDFs. Everything runs locally: no
file leaves the device.

Part of [PDF Bastion](https://github.com/pdfbastion/pdfbastion). The API is stable:
[what a new version may change](https://docs.pdfbastion.com/docs/concepts/versions).

## Install

```bash
npm install @pdfbastion/core @pdfbastion/secure
```

Or install [`pdfbastion`](../pdfbastion), which includes every plugin and registers them.

```ts
import { pdf, use } from '@pdfbastion/core';
import { securePlugin } from '@pdfbastion/secure';

use(securePlugin); // the all-in-one `pdfbastion` package does it for you

const clean = await pdf(file).sanitize().save();
const redacted = await pdf(file)
  .redact({ text: ['Jane Doe'], patterns: [/\d{2} \d{2} \d{2} \d{2} \d{2}/] })
  .save();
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
needs its owner password. There is no other way, by design. The same goes for files added with
`merge()`, whose encryption is removed: `merge([{ input: file, password: 'secret' }])`.

## redact

True redaction: what is redacted is removed from the file, not covered.

- `areas`: rectangles to clear, as `{ page, area }`, in points from the top-left of the displayed page.
- `text`: strings to find on every page, ignoring case, any run of white space matching any
  other (as `search()`).
- `patterns`: regular expressions, matched against the page text as written.
- `detect`: personal data, see below.
- `fill`: color of the boxes drawn over what was removed, default black. `overlayText`: text
  drawn in each box (Latin-1, e.g. `'[REDACTED]'`).

### Personal data (`detect`)

| Detector        | Finds                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------ |
| `email`         | Email addresses                                                                            |
| `phone`         | `+CC` or `00CC` numbers of a valid length (E.164), French numbers `0X XX XX XX XX`         |
| `iban`          | IBANs of the right length for their country, with a valid mod-97 key                       |
| `credit-card`   | 13–19 digit card numbers with a known issuer prefix and a valid Luhn key                   |
| `fr-nir`        | French social security numbers (Corsica 2A/2B included) with a valid key                   |
| `fr-siret`      | SIRET numbers with a valid Luhn key (La Poste's rule included)                             |
| `fr-siren`      | SIREN numbers with a valid Luhn key                                                        |
| `es-dni`        | Spanish identity numbers (DNI), with their control letter                                  |
| `es-nie`        | Spanish numbers of foreigners (NIE), with their control letter                             |
| `pt-nif`        | Portuguese tax numbers (NIF) of people, with their key                                     |
| `br-cpf`        | Brazilian tax numbers (CPF), with their keys                                               |
| `de-steuer-id`  | German tax identification numbers (Steuer-ID), with their key                              |
| `gb-nino`       | British National Insurance numbers. They have no key: the letters are checked              |
| `us-ssn`        | American social security numbers, written with dashes or spaces. They have no key          |
| `date-of-birth` | A date right after a birth label in English, French, Spanish, German, Portuguese or Arabic |

Spaces, dots and dashes inside numbers are allowed. A number with a wrong key is left alone, and
so is a date without a birth label. Detection is a help, not a guarantee: check the result, or
list the hits first with `openDocument(file).findPersonalData(detectors)`. A SIREN is a public
company number: detect it only when it should go. Use `patterns` for anything else.

On the pages (PDFium), inside each area and around each match:

- text glyphs are removed from the content, form XObjects included; the rest of the line stays;
- image pixels are painted with the fill color and the image is written back, so the pixels
  under the box are gone; an image too large to decode (over 50 million pixels) is removed;
- paths and shadings that overlap the box are removed whole, even where they reach outside it;
- a filled box (and `overlayText`) is drawn over it.

Then, outside the page content (pdf-lib):

- annotations in an area, or whose text matches, are removed with their popups;
- form fields whose value, default value or options match are removed with their widgets, and so
  are fields with a widget in an area;
- matches are cut out of every other string in the file: document information, bookmark titles,
  alternate texts, page labels…, and out of the XMP metadata.

A warning (`REDACTED_OUTSIDE_PAGES`) lists what was removed or cut there.

Limits:

- **Text inside images** (scans, screenshots) cannot be found: run `ocr` first, from
  [`@pdfbastion/ocr`](../ocr), or redact the area. In a scan that was read, by it or by other software, matches are removed from the picture too, where the
  software placed the words: check that each one is fully covered.
  `redact` warns with `TEXT_IN_IMAGES` when it searched pages that hold images.
- Text is found as PDFium extracts it: a word split by unusual spacing or drawn with a font
  without a Unicode mapping may not match. Check the result with `toText()` or `search()`.
- Attachments are not opened: remove them with `removeAttachments()` or `sanitize()` (a warning
  says so).
- Removed objects are dropped when the file is saved, so `redact()` cannot be saved
  incrementally.

## sanitize

Removes what a document carries besides its visible content. Each part can be turned off:

| Option         | Default | Removes                                                                                 |
| -------------- | ------- | --------------------------------------------------------------------------------------- |
| `metadata`     | on      | Document information (title, author…), XMP metadata everywhere, the modification date   |
| `javascript`   | on      | Document, page, link and field scripts; XFA forms (their scripts)                       |
| `attachments`  | on      | Attachments, associated files, portfolios, file attachment and media annotations        |
| `hiddenLayers` | on      | Content of layers hidden in the default view, then every layer definition               |
| `formActions`  | on      | Field actions (submit, reset, import…), automatic actions of the document and its pages |
| `thumbnails`   | on      | Page thumbnails                                                                         |
| `privateData`  | on      | Private application data (`/PieceInfo`, `/LastModified`)                                |
| `links`        | off     | Link annotations                                                                        |

Hidden layers are removed, never revealed: inside a hidden section, text, paths, images and
XObjects are cut from the drawing instructions of the pages, form XObjects and annotation
appearances, while the graphics state stays as it was, so the visible content does not move.
Annotations and XObjects in a hidden layer are removed too. Layers shown by default stay visible.

Objects left unused are dropped when the file is saved, so `sanitize()` cannot be saved
incrementally.

## addSignature

```ts
import { addSignature } from '@pdfbastion/secure'; // needs no `use()`

const signed = await addSignature(file, {
  signer: { p12, password },
  reason: 'I approve this contract',
  appearance: { signature: { text: 'Ann Smith' }, page: 1, area },
});
```

Adds a digital signature (PAdES, level B-B) after the bytes of the file. Sign last.

- `signer`: a `.p12` or `.pfx` file with its password, or `{ certificates, sign }`, where `sign` asks a
  card or a service. RSA (2048 bits or more) and ECDSA (P-256, P-384, P-521).
- `field`: an empty signature field of the document, or the name of a new one.
- `appearance`: what the page shows; nothing by default.
- `reason` and `location`.
- `timestamp`: a function that sends a request to a timestamp authority (RFC 3161) and gives its
  answer, for a date that others can check (level B-T). The library never goes online itself.

An encrypted file cannot be signed. See
[Sign with a certificate](https://docs.pdfbastion.com/docs/guides/digital-signature).

## verifySignatures

```ts
import { verifySignatures } from '@pdfbastion/secure'; // needs no `use()`

const reports = await verifySignatures(file, { trusted: [companyRoot] });
```

For an encrypted file, pass `{ input: file, password }`. One report per digital signature:

- `status`: `'valid'`, `'invalid'` (proven wrong) or `'unknown'` (not confirmed), and `problems`;
- `intact`: the signed bytes are unchanged; `coversWholeFile`: nothing was added after signing;
- `trusted`: the signer's certificate leads to one of yours. Without `trusted` certificates, a
  `'valid'` status says nothing about who signed;
- `timestamp`: the date of an authority, to believe only when it is `trusted`;
- `signer`, `signedAt` (claimed by the signer), `reason`, `field`, `page`.

Accepted: `adbe.pkcs7.detached` and `ETSI.CAdES.detached`, RSA (PKCS#1 v1.5, PSS, 2048 bits or
more) and ECDSA (P-256, P-384, P-521), SHA-256 to SHA-512. Nothing is downloaded, so **revoked
certificates are not detected**. See [Verify signatures](https://docs.pdfbastion.com/docs/guides/verify).

## Documentation

- [Redact safely](https://docs.pdfbastion.com/docs/guides/redact)
- [Security model](https://docs.pdfbastion.com/docs/security)
- [API reference](https://docs.pdfbastion.com/docs/api/secure)

## License

MIT
