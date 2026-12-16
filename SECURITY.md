# Security

## Reporting a vulnerability

Please report security problems **privately**, never in a public issue:

- with GitHub's private vulnerability reporting: the **Report a vulnerability** button on the
  [Security tab](https://github.com/pdfbastion/pdfbastion/security) of this repository;
- or by email to **contact@pdfbastion.com**, with "Security" in the subject.

Include what is affected (package and version, or the website page), how to reproduce it, and a
file or recipe that shows it if you have one. Do not send documents with real personal data.

What happens next:

1. We confirm we received the report within 7 days.
2. We confirm or rule out the problem, and agree on a disclosure date with you. We aim to release a
   fix within 90 days.
3. The fix is released, then a GitHub security advisory is published. You are credited, unless you
   prefer not to be.

## Supported versions

| Version            | Security fixes                                                 |
| ------------------ | -------------------------------------------------------------- |
| Latest `1.x` minor | Yes, as a patch version                                        |
| Older `1.x` minors | No: upgrade to the latest minor, which keeps your code working |
| `0.x`              | No: [move to 1.0](https://docs.pdfbastion.com/docs/upgrade)    |
| pdfbastion.com     | Always the deployed version                                    |

All published packages share one version number, so a fix is released for all of them at once.

## Security model

The full model is on the docs site:
[Security model](https://docs.pdfbastion.com/docs/security). In short:

**Files stay where the code runs.**

- The published packages make no network request: no `fetch`, XHR, WebSocket, beacon, remote import
  or Node networking module. A lint rule and a test enforce it. The only address the library
  reads is the location of its WebAssembly files, which you configure.
- No telemetry, no `eval`, no `new Function`.
- The website processes files in the browser. It has no upload endpoint, no account and no
  database.

**Every PDF is treated as hostile.**

- The engines that parse untrusted bytes (PDFium and the image codecs) run as WebAssembly, in
  workers.
- Input size, page count and run time are limited (`configure({ limits })`).
- JavaScript embedded in a PDF is never run, and is removed from saved files unless you ask to
  keep it.

**Passwords.**

- `unlock()` needs the correct password. There is no guessing, brute force or bypass.
- An encrypted file is never saved without its encryption by accident.
- Recipes never contain passwords: they hold references, filled in when the recipe runs.

**Redaction removes content.** `redact()` deletes text, images and drawings from the page content,
and cleans form fields, annotations, metadata and bookmarks. It cannot read text inside images
(scans) unless `ocr()`, from `@pdfbastion/ocr`, has read it first, and recognition can miss words. Always check a redacted document before you
share it.

## What is out of scope

- Restrictions set by an owner password (no printing, no copying) are honored by most PDF readers,
  but they are not a security boundary: any software can ignore them. Only the user password
  protects a file's content.
- A visible signature added by `signVisual()` is an image, not a digital signature.
- A digital signature made by `addSignature()` is as sure as its certificate. Its date is the one of
  the signer's computer.
- Problems in third-party engines that we cannot fix ourselves are reported upstream; we then
  update the dependency.

## Supply chain

From the first release, packages are published from GitHub Actions with npm provenance, so each
version can be traced to the commit and workflow that built it. Dependencies are kept few, and
Dependabot alerts are on.
