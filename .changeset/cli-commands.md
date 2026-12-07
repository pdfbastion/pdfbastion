---
'@pdfbastion/cli': minor
---

Add the `pdfbastion` command with `merge`, `split`, `rotate`, `info` and `run` (recipes), stdin and
stdout through `-`, outputs that are never overwritten without `--force`, and exit codes 0 (success),
1 (failure, with the library's error code) and 2 (invalid command line). `main(argv)` runs it from
code.
