# PDF Bastion user guide

**English** · [Français](fr/USER_GUIDE.md) · [Español](es/USER_GUIDE.md) ·
[Deutsch](de/USER_GUIDE.md) · [Português](pt/USER_GUIDE.md) · [العربية](ar/USER_GUIDE.md)

[pdfbastion.com](https://pdfbastion.com) offers free PDF tools that work inside your browser.
This guide explains how to use each tool, what it cannot do, and what to do when something goes
wrong.

## Your files stay on your device

- Your files are **never uploaded**. The tools run in your browser, on your phone or computer:
  nobody else can see your documents, not even us.
- Nothing is kept: close the page and everything is gone.
- No account, no ads, no watermark, no daily limit.
- The tools are built on [pdfbastion](https://github.com/pdfbastion/pdfbastion), an open-source
  library that makes no network requests. You can check it yourself: open your browser's developer
  tools, go to the Network tab, and use a tool. No file is sent.

## How every tool works

1. **Add your files.** Drop them on the page, paste them (Ctrl+V or ⌘V), or choose them on your
   device. Tools that take several files also accept a whole folder.
2. **Choose the options** the tool offers, and check the preview.
3. **Download the result.** When a tool makes several files, they come together in one ZIP file.

If a PDF is protected by a password, the tool asks for it. Each tool works with the mouse, touch
and the keyboard, and the site is available in English, French, Spanish, German, Portuguese and
Arabic.

## Organize

### Merge PDF

[Merge PDF](https://pdfbastion.com/merge-pdf) combines several PDFs into one. Each page appears as
a thumbnail: drag files and pages into the order you want, or move them with the arrow keys. You
can also rotate or delete pages and add blank pages before merging.

- Form fields are kept. Fields with the same name in two files are renamed, so none is lost.
- A protected PDF can be merged if you know its password; the merged file has no password.

### Split PDF

[Split PDF](https://pdfbastion.com/split-pdf) cuts a PDF into several files:

- **every page** in its own file;
- **every few pages**, for example every 2 pages;
- **custom ranges**, separated by commas: `1-3, 5, 8-` gives three files, pages 1 to 3, page 5,
  and page 8 to the end.

Pages are copied as they are: nothing loses quality.

### Organize PDF

[Organize PDF](https://pdfbastion.com/organize-pdf) lets you move, rotate and delete pages, or add
blank pages, in one or several PDFs. Select several pages to rotate or delete them together. You
get one new PDF; your original file is not changed.

### Rotate PDF

[Rotate PDF](https://pdfbastion.com/rotate-pdf) turns some pages, or all of them, left or right.
The rotation is saved in the file, so every PDF reader shows the pages the right way up. The
content of the page is not redrawn and keeps its quality.

### Delete pages

[Delete pages](https://pdfbastion.com/delete-pdf-pages) removes the pages you select. They are
really gone from the new file, not hidden.

### Extract pages

[Extract pages](https://pdfbastion.com/extract-pdf-pages) keeps only the pages you choose, in one
PDF or one PDF per page. Unlike splitting, the other pages are left out.

### Compare PDF

[Compare PDF](https://pdfbastion.com/compare-pdf) shows what changed between two versions of a
document, page by page. Check which file is the original, swap them if needed, then compare. What
was removed is in red, what was added is in blue, and the words removed and added are listed. The
marked pages can be downloaded.

- Metadata, attachments and links are not compared.
- Two scans of the same page always differ a little, and the words of a scan are listed only if it
  has been read by OCR.

## Convert

### PDF to JPG and PDF to PNG

[PDF to JPG](https://pdfbastion.com/pdf-to-jpg) and [PDF to PNG](https://pdfbastion.com/pdf-to-png)
turn each page into an image. Choose the quality: **screen** (72 DPI), **standard** (150 DPI) for
reading on screen, or **high** (300 DPI) for printing.

- **JPG** gives smaller files, best for photos.
- **PNG** keeps text and lines perfectly sharp, with bigger files.

### JPG, PNG, images and HEIC to PDF

[JPG to PDF](https://pdfbastion.com/jpg-to-pdf), [PNG to PDF](https://pdfbastion.com/png-to-pdf),
[Images to PDF](https://pdfbastion.com/images-to-pdf) and
[HEIC to PDF](https://pdfbastion.com/heic-to-pdf) put one image on each page. Drag the images into
order, then choose:

- the **page size**: the size of each image, A4 or US Letter;
- the **orientation**: automatic, portrait or landscape;
- the **margin** around the image: none, small or large.

JPG photos are placed in the PDF as they are, without losing quality. PNG images keep their
transparent areas. Images to PDF accepts JPG, PNG, WebP and HEIC together. HEIC is the photo format
of iPhones and iPads: add the photos directly, there is no need to convert them first.

### PDF to text

[PDF to text](https://pdfbastion.com/pdf-to-text) shows the text of each page. Copy it in one click
or download it as a `.txt` file. You get plain text in reading order, without fonts, layout or
images.

A scanned document is a photo of the page: it contains no text to extract. Use [OCR PDF](#ocr-pdf)
to read it.

### OCR PDF

[OCR PDF](https://pdfbastion.com/ocr-pdf) reads the text of scanned pages (OCR means text
recognition).

1. Choose the **language of the document**: English, French, Spanish, German, Portuguese or Arabic.
2. Choose the result: a **searchable PDF**, which looks the same but whose text can be searched and
   copied, or a **text file**.
3. Check names, numbers and dates: some words may be read wrong.

- Clean, printed pages are read well. Poor scans, small print, tables and photos give more mistakes,
  and so does Arabic. Handwriting is not supported.
- Pages that already have text are not read, unless you tick the option.
- The language file (2 MB at most) is downloaded from pdfbastion.com when you start. Your document
  is not sent.

## Edit and sign

### Sign PDF

[Sign PDF](https://pdfbastion.com/sign-pdf) adds your signature to a page:

1. **Type** your name, **draw** your signature with the mouse, a finger or a stylus, or **import**
   an image of it.
2. **Place** it on the page and resize it. You can put it on one page or on every page, and add
   today's date under it.

This is a visible signature, like signing on paper. It is **not** a certified digital signature:
for that, use a trusted signature service. Your signature stays in your browser and is not saved.

### Fill PDF form

[Fill PDF form](https://pdfbastion.com/fill-pdf-form) finds the fields of a PDF form: text fields,
check boxes, choices and lists. Fill them in, then choose:

- **make the answers final**: they become part of the page, like printed text, and can no longer
  be changed;
- or keep the form **editable**, to finish it later.

If the tool finds no field, the PDF is a "flat" form, made to be printed: use Edit PDF to write on
it.

### Edit PDF

[Edit PDF](https://pdfbastion.com/edit-pdf) adds things on top of the pages: text (size and color
of your choice), images such as a logo, frames, highlights and white boxes. Place and resize them
on each page.

- It **cannot change the text already in the PDF**. You can cover it with a white box and write
  over it.
- A white box only **hides** what is under it: the content stays in the file. To remove content
  for good, use Redact PDF.

### Watermark PDF

[Watermark PDF](https://pdfbastion.com/watermark-pdf) writes a text such as CONFIDENTIAL, DRAFT or
COPY on every page. Choose its size, color, opacity, direction (diagonal either way, or horizontal) and one of
nine positions. Put it behind the content to keep the page readable. The watermark becomes part of
the page: to stop others from removing it, also use Protect PDF.

### Add page numbers

[Add page numbers](https://pdfbastion.com/add-page-numbers) numbers every page. Choose:

- the **format**: `1`, `1 / 12` or `- 1 -`;
- the **position**: top or bottom, on the left, in the center or on the right;
- the **size** and the **first number**, for example to continue another document;
- to leave the **first page without a number**, for a cover page.

## Security

### Protect PDF

[Protect PDF](https://pdfbastion.com/protect-pdf) adds a password with AES-256 encryption, the
strongest one PDFs offer. Type the password twice, then choose what readers may do: print, copy
text and images, edit.

- **Keep the password safe.** Nobody can open the file without it, and nobody can recover it for
  you, not even us.
- Most PDF readers respect the print, copy and edit restrictions, but some programs ignore them.
  The password itself always protects the file.

### Unlock PDF

[Unlock PDF](https://pdfbastion.com/unlock-pdf) removes the password from a PDF you can open. Type
its password, and you get a copy without it; the original keeps its password. The tool **needs the
correct password**: it never guesses or bypasses one.

### Redact PDF

[Redact PDF](https://pdfbastion.com/redact-pdf) removes sensitive information **for good**. Choose
what to remove:

- **words or phrases**, one per line: every occurrence is removed;
- **personal data**: email addresses, phone numbers, bank account numbers (IBAN), card numbers,
  dates of birth, French social security, SIRET and SIREN numbers;
- **areas** you draw on the page.

Check the boxes in the preview, then apply. The text, images and drawings under each box are
deleted from the file, not just covered, and matching form fields, comments, bookmarks and
metadata are cleaned too. Choose black or white boxes, with an optional label such as
`[REDACTED]`.

Why not draw a black rectangle in another program? A black rectangle only hides the text: anyone
can still select and copy it underneath.

- Text inside images (scans, photos) is found only after [OCR PDF](#ocr-pdf) has read it. You can
  also draw an area over it.
- **Always check a redacted document before sharing it, and keep your original.**

### Remove metadata

[Remove metadata](https://pdfbastion.com/remove-pdf-metadata) removes hidden data before you share
a PDF. Choose what to remove:

| Item          | What it is                                   |
| ------------- | -------------------------------------------- |
| Metadata      | Author, title, software, dates               |
| Scripts       | JavaScript that runs when the file opens     |
| Attachments   | Files stored inside the PDF                  |
| Hidden layers | Content you cannot see on the page           |
| Form actions  | Where forms send their data                  |
| Links         | Links to websites                            |
| Thumbnails    | Small page previews stored in the file       |
| Private data  | Data left by the software that made the file |

What the pages show does not change.

## Optimize

### Compress PDF

[Compress PDF](https://pdfbastion.com/compress-pdf) makes a PDF smaller. Choose **light** (best
quality), **recommended**, or **strong** (smallest file); the tool shows the size before and after.
Images are resized and re-encoded, while text and drawings stay sharp. A PDF made only of text is
usually small already, so it may barely shrink.

### Repair PDF

[Repair PDF](https://pdfbastion.com/repair-pdf) rebuilds the structure of a damaged PDF and saves
what can still be read. A badly damaged or cut-off file may lose pages, or may not be saved at all.
You can repair several files at once.

## Troubleshooting

### The tool asks for a password

The PDF is protected. Type the password you use to open it. If it is refused, check the keyboard
layout and Caps Lock. Without the right password, no tool can open the file: there is no way
around it.

### Scanned documents

A scan is a picture of a page, not text. That is why PDF to text finds nothing in it, and why Redact
PDF cannot find words or personal data. Make the scan searchable with [OCR PDF](#ocr-pdf) first,
then open the result in these tools.

OCR can read a word wrong, and Redact PDF does not find such a word: look at every page after
redacting, and draw areas over what is left.

### Big files

There is no size limit on our side, but a very large file needs memory on your device, and a phone
has less than a computer. If a tool stops or the page reloads:

- close other tabs and apps;
- use a computer rather than a phone;
- split the file first, then work on the parts;
- for images, choose a lower quality.

### The page does not work

Use a recent version of Chrome, Edge, Firefox or Safari, with JavaScript enabled. Some browser
extensions can block the tools: try a private window. The tools work on phones, tablets and
computers.

### The result looks different in another program

PDF readers do not all display files the same way. If something looks wrong, open the file in
another reader, such as your browser. If the problem stays, please
[report it](https://github.com/pdfbastion/pdfbastion/issues) with a file that shows it, one that
contains no personal data.

## Contact

Questions and suggestions: **contact@pdfbastion.com**. Never send us a confidential document.
