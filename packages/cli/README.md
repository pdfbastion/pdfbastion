# @pdfbastion/cli

The `pdfbastion` command: merge, split, rotate, compress, turn to gray, protect, redact, repair and inspect PDFs,
get their text and images, read scans, and run recipes, on your own machine. Files are never uploaded anywhere.

Part of [PDF Bastion](https://github.com/pdfbastion/pdfbastion). The API is stable:
[what a new version may change](https://docs.pdfbastion.com/docs/concepts/versions).

## Install

```bash
npm install --global @pdfbastion/cli
```

Then run `pdfbastion <command>`, or run it once without installing it:
`npx @pdfbastion/cli <command>`.

```bash
pdfbastion merge a.pdf b.pdf -o merged.pdf
pdfbastion split big.pdf --every 10 -o parts/
pdfbastion rotate scan.pdf --degrees 90 --pages even -o upright.pdf
pdfbastion remove-blank scan.pdf -o clean.pdf
pdfbastion compress big.pdf -o small.pdf
pdfbastion grayscale flyer.pdf -o gray.pdf
pdfbastion protect payslip.pdf --user-password secret -o locked.pdf
pdfbastion ocr scan.pdf --language fra.traineddata -o searchable.pdf
pdfbastion text report.pdf --pages 1-3 -o report.txt
pdfbastion tables report.pdf -o tables/
pdfbastion images slides.pdf --format jpeg -o slides/
pdfbastion create notes.md -o notes.pdf
pdfbastion info report.pdf --json
pdfbastion sign contract.pdf --p12 ann.p12 --p12-password-file password.txt -o signed.pdf
pdfbastion verify contract.pdf --trust company-root.pem
pdfbastion compare v1.pdf v2.pdf -o differences/
pdfbastion xfdf export reviewed.pdf -o comments.xfdf
pdfbastion run recipe.json --input contract=in.pdf -o out.pdf
```

Requires Node.js 22 or later. `pdfbastion <command> --help` lists a command's options.

## Commands

| Command         | What it does                                                                                                                                                                                                                                                                            |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `merge`         | Merges files in the order given; form fields and bookmarks kept (`--no-bookmarks` to drop them).                                                                                                                                                                                        |
| `split`         | Splits into a directory: `--every <n>`, `--ranges <pages>` (repeatable), `--max-bytes 2M`, or `--by-bookmarks [--level n]`; part names from `--name "{name}-{index}"`.                                                                                                                  |
| `rotate`        | `--degrees 90` (or 180, 270, -90…) on `--pages` (`"1-3, 8"`, `odd`, `even`, `last`…; default all).                                                                                                                                                                                      |
| `remove-blank`  | Removes the pages where nothing is seen, such as the empty backs of a scan; `--list` prints their numbers instead, `--pages` limits where to look.                                                                                                                                      |
| `compress`      | Makes a file smaller: `--level light`, `balanced` (the default) or `strong`; `--dpi` and `--quality` for its images.                                                                                                                                                                    |
| `grayscale`     | Turns every color into a gray level, to print without color ink. Text stays text.                                                                                                                                                                                                       |
| `protect`       | Encrypts with AES-256: `--user-password` to open the file, `--owner-password` to lift the restrictions, `--deny copy,print…` for what readers should refuse. `--password` is the current password of an encrypted input.                                                                |
| `unlock`        | Removes the encryption of a file, with its `--password`.                                                                                                                                                                                                                                |
| `redact`        | True redaction: `--detect email,iban,phone…`, `--text` and `--pattern /regex/flags` (repeatable), `--area page:x,y,width,height` in points from the top-left, `--fill`, `--overlay '[REDACTED]'`. Fields, annotations, metadata and bookmarks are cleaned too.                          |
| `repair`        | Rebuilds a damaged file, or keeps the pages that are left of one cut before its end, with a warning.                                                                                                                                                                                    |
| `ocr`           | Makes scanned pages searchable: `--language <file>` (required, see below), `--pages`, `--pages-with-text` to read the pages that already have text too, `--dpi`.                                                                                                                        |
| `text`          | The text of the pages, on stdout by default; `--pages`, `--markdown` for titles, lists and tables, `--json` for positions and font sizes.                                                                                                                                               |
| `images`        | Draws each page into a directory: `--format png`, `jpeg` or `webp`, `--dpi`, `--quality`, `--background`, `--pages`. `--extract` writes the images inside the PDF instead.                                                                                                              |
| `tables`        | Writes each table as a CSV file into `-o <directory>`, or one of them with `--table <number>`, or all as JSON with `--json`; `--pages`, `--separator comma\|semicolon\|tab`, `--keep-formulas`.                                                                                         |
| `accessibility` | Finds what makes a PDF hard to read with a screen reader: missing title, language, tags, texts of pictures, headers of tables…; `--json`. Exits with 1 when there are issues.                                                                                                           |
| `create`        | Makes a PDF from Markdown, plain text or an SVG drawing: `--page-size`, `--margin`, `--font-size`, `--font`, `--format` for stdin, `--replace-missing`, `--no-bookmarks`. Only the images in the folder of the file are used.                                                           |
| `info`          | Pages and their sizes, metadata, encryption, forms, signatures, attachments, JavaScript, layers, page labels. `--json` for scripts.                                                                                                                                                     |
| `sign`          | Signs with a certificate: `--p12 <file>` with `--p12-password` or `--p12-password-file`, `--reason`, `--location`, `--field`, and `--text` or `--image` at `--area page:x,y,width,height` to show it.                                                                                   |
| `verify`        | Checks each digital signature: changes since signing, signer, date. `--trust <cert>` (repeatable) to check who signed, `--json` for scripts. Exits with 0 only when every signature is valid.                                                                                           |
| `compare`       | Differences between two files: changed words, added and removed pages. `-o <dir>` writes a picture of each page that looks different; `--mode visual` or `text`, `--pages`, `--dpi`, `--threshold`, `--json`. Exits with 0 only when the pages are the same.                            |
| `xfdf`          | Annotations as an XFDF file: `xfdf export in.pdf -o comments.xfdf` (`--pages`, `--type`, repeatable) and `xfdf import in.pdf comments.xfdf -o out.pdf` (`--keep-both` to keep annotations of the same name).                                                                            |
| `run`           | Runs a recipe saved with `toRecipe()` (forms, annotate, optimize and ocr operations included): one `--input id=file` per recipe input, `--secret name=value` for its `$secret` references. Writes a PDF, a directory of PDFs or images, or prints text / JSON, depending on the recipe. |

Common options: `-o, --output` (file or directory; `-` for stdout), `-f, --force` to replace
existing files, `-q, --quiet`, `--password` for an encrypted input. Use `-` as an input to read
stdin:

```bash
cat scan.pdf | pdfbastion rotate - --degrees 90 -o - > upright.pdf
```

The commands that write one PDF take `--linearize`, which lets a reader show the first page before the
rest is downloaded. In a recipe, it is the output option `"linearize": true`.

A result is never saved without the encryption of its input by accident: the commands that change a
PDF refuse an encrypted file unless you add `--unlock`. It needs the
password, and the owner password for a file that opens without one but restricts changes. In a
recipe, it is the `unlock` step. For `merge`, both options are about the first file; give the
passwords of the others with a recipe.

```bash
pdfbastion rotate locked.pdf --degrees 90 --password secret --unlock -o open.pdf
```

Output files are written whole or not at all, and never replace an existing file without
`--force`. JavaScript in the inputs is removed from the outputs, with a warning.

Passwords and secrets given as arguments can be seen by other users of the same machine (process
list, shell history).

## Language files for `ocr`

The command contains no language and downloads none. Get the official Tesseract file of the language
from [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) (Apache-2.0), such as
`eng.traineddata` or `fra.traineddata`, and give it with `--language`.

Recognition is a reading, not a proof: check names, numbers and dates. To redact a scan by text, read
it first, then look at every page of the result:

```bash
pdfbastion ocr scan.pdf --language fra.traineddata -o - | pdfbastion redact - --detect iban -o clean.pdf
```

## Exit codes

| Code | Meaning                                                                                                                                                                                                                             |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Success                                                                                                                                                                                                                             |
| 1    | Failure: `error [CODE]: message` on stderr, with the library's error codes (`PASSWORD_REQUIRED`, `PAGE_OUT_OF_RANGE`…) or `INPUT_NOT_FOUND`, `OUTPUT_EXISTS`, `OUTPUT_FAILED`, `NOT_SIGNED`, `SIGNATURES_NOT_VALID`, `FILES_DIFFER` |
| 2    | Invalid command line                                                                                                                                                                                                                |

## From code

```ts
import { main } from '@pdfbastion/cli';

const exitCode = await main(['info', 'report.pdf', '--json']);
```

## Documentation

- [Command-line guide](https://docs.pdfbastion.com/docs/guides/cli)
- [API reference](https://docs.pdfbastion.com/docs/api/cli)

## License

MIT. Depends on [`@pdfbastion/core`](../core) and the official plugins (MIT), and through
[`@pdfbastion/ocr`](../ocr) on Tesseract (Apache-2.0).
