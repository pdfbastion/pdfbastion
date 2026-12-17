# 0008. A PDF from text or Markdown

- Status: Accepted
- Date: 2026-12-17

## Context

A pipeline starts from a PDF (`pdf()`) or from images (`fromImages()`). The catalog of the project also planned a start from text and from Markdown. This ADR proposes both, for a minor version: nothing here breaks existing code.

### What was tried

A prototype, outside the packages, with pdf-lib and two Markdown parsers that other tools had already installed:

- It draws headings, paragraphs, bold, italic, strikethrough, code, links that can be clicked, nested lists, task lists, quotes, tables that go on over several pages, and rules.
- The README of this repository gives 4 pages in about 30 ms, and a text of 0.46 MB 367 pages in 1.3 s.
- Text made to slow a parser down (60 kB of unclosed `*a`) takes `marked` 9.1.6 16 s, and `markdown-it` 14.3.3 4 ms. The layout was tried with `marked` only.
- 5 000 quotes inside each other overflow the stack of the prototype: the depth needs a limit.

## Decision

### Two functions

```ts
import { fromMarkdown, fromText } from 'pdfbastion';

const report = await fromMarkdown(file, { pageSize: 'A4' })
  .pageNumbers({ format: '{page} / {total}' })
  .save();

const letter = await fromText({ text: 'Dear Ann,\n\n…' }).save();
```

They start a pipeline, as `fromImages()` does: any step can follow.

```ts
/** A file, as everywhere in the library (a string is a path), or the text itself. */
type TextSource = BinaryInput | { readonly text: string };

function fromMarkdown(source: TextSource, options?: FromMarkdownOptions): PdfPipeline;
function fromText(source: TextSource, options?: FromTextOptions): PdfPipeline;

interface TextPageOptions {
  /** Default `'A4'`. */
  readonly pageSize?: PageSize;
  /** Default 56 points. */
  readonly margin?: Margins;
  /** Default 11. Headings and code follow it. */
  readonly fontSize?: Points;
  /** A character the font lacks: fail (default), or write `?` with a warning. */
  readonly missingCharacters?: 'error' | 'replace';
}

interface FromMarkdownOptions extends TextPageOptions {
  /** Font files, for other scripts than Latin ones. Default: Helvetica, and Courier for code. */
  readonly fonts?: {
    readonly regular: FontInput;
    readonly bold?: FontInput;
    readonly italic?: FontInput;
    readonly boldItalic?: FontInput;
    readonly code?: FontInput;
  };
  /** The images of the text, by the address it gives them. */
  readonly images?: Readonly<Record<string, ImageInput>>;
  /** Make a bookmark of each heading. Default `true`. */
  readonly bookmarks?: boolean;
}

interface FromTextOptions extends TextPageOptions {
  /** Default `'Helvetica'`. `'Courier'` keeps columns aligned. */
  readonly font?: StandardFont | { readonly file: FontInput };
}
```

### `{ text }` for the text itself

A string is a path everywhere in the library. `fromMarkdown('# Title')` would look for a file of that name, and a string read as text would make a PDF that says "notes.md". `{ text }` leaves no doubt, and TypeScript shows it.

### What Markdown may hold

CommonMark, with tables, strikethrough and task lists (GitHub's additions).

- **Images** are never downloaded: give them in `images`. Without it, the alternative text is written, with an `IMAGE_NOT_INCLUDED` warning.
- **HTML** is left out, with an `HTML_IGNORED` warning. Only `<br>` is read.
- **Links** are kept for `http:`, `https:`, `mailto:` and `tel:`, as in `addLink()`. Others become plain text.
- `fromText()` keeps the lines as they are, wraps those that are too long, and starts a page at a form feed (`\f`), which `toText()` writes between pages.

### Recipes

The text is an input of the recipe, not a part of it, also when it is given as `{ text }`: a recipe still holds no content of a document.

### A new library: `markdown-it`

Reading Markdown well is long work: its rules about nesting and emphasis fill a book of examples. `markdown-it` (MIT) follows CommonMark and stays fast on text made to slow it down. It is about 53 kB compressed, loaded only by `fromMarkdown()`. It and the 5 small packages it needs (MIT and BSD-2-Clause) are written into our own file, with their licenses: nothing more to install, and nothing more to set in a bundler. A fix of theirs then needs a release of ours.

### Command line

```bash
pdfbastion create notes.md -o notes.pdf
pdfbastion create notes.txt --font Courier -o notes.pdf
```

The extension tells the format; `--format markdown` or `text` says it for standard input. Images are read from the folder of the file, and never from outside it.

## Consequences

- **Arabic, Hebrew and other complex scripts are refused**, as in `addText()`: the library does not shape them yet. The docs say so.
- **One look**, simple and neutral. No style sheet: size, margins and fonts only.
- The PDF has no accessibility tags. Headings become bookmarks.
- Lists inside each other are limited to 48 levels, quotes to 97: deeper, the parser would lose text, so the run fails instead. Pages are limited to `limits.maxPages`.
- A heading stays with the text that follows it, and the first row of a table with the next one.

## Left for later

Each can be added without breaking anything: colors and styles, headers given in the text, footnotes, syntax colors in code, a table of contents, accessibility tags.

## Alternatives considered

- **`marked`**: five times smaller (11 kB) and without dependency, but a text of 60 kB can block it for 16 s. Version 18 was not tried.
- **Our own parser**, for a part of Markdown: no dependency, but people paste texts made elsewhere, and each rule left out gives a wrong page.
- **A package of its own**, as for OCR: one more thing to install, for code that loads only when it is used.
- **`fromHtml()`**: a page layout engine, with style sheets. Out of reach for a library of this size.
- **`fromSVG()`**, also in the catalog: few needs, and `fromImages()` takes the same drawing as a PNG. Dropped unless someone asks.
