---
'@pdfbastion/core': minor
'pdfbastion': minor
---

**Breaking:** `merge()` asks for the owner password of an added file that opens without a password but restricts changes, and fails with `PASSWORD_REQUIRED` without it, as every other operation does for the first file. It used to add the pages and drop the restrictions. Pass the password with the file: `merge([{ input: annex, password: 'secret' }])`.
