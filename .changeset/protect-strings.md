---
'@pdfbastion/core': patch
'@pdfbastion/secure': patch
---

Security: `protect()` left some texts readable in the file: those written in the pages and the
catalog themselves (such as annotations stored in a page, or the language), in attachment details
(dates), in signature details, and in objects changed by an earlier incremental save. Page contents,
attachments, metadata and most annotations were encrypted. Protect again, from the original, the
files that hold sensitive texts.
