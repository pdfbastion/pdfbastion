# pdfbastion

The privacy-first PDF toolkit: merge, compress, sign, redact and sanitize PDFs in the browser or Node, without uploading a file.

> Early release (0.1.x): the API may still change before 1.0. See the [PDF Bastion repository](https://github.com/pdfbastion/pdfbastion).

## Install

```bash
npm install pdfbastion
```

Install this one package to get everything: it re-exports `@pdfbastion/core` and the forms,
annotate, secure and optimize plugins and `compare()`, and registers the plugins, so every
operation works without `use()`.

```ts
import { pdf } from 'pdfbastion';

const out = await pdf(file)
  .fillForm({ name: 'Ann' })
  .redact({ detect: ['email'] })
  .compress()
  .save();
```

Every run happens in a worker, plugin operations included: the package ships its own worker
script (`dist/worker.js`), with the plugins registered, loaded with
`new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })` as core's is. Installing
the packages separately works too, but plugin operations then run on the calling thread.

## Documentation

- [Getting started](https://docs.pdfbastion.com/docs)
- [API reference](https://docs.pdfbastion.com/docs/api)

## License

MIT
