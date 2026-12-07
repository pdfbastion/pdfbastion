# PDF Bastion

**Your PDFs never leave your fortress.**

The privacy-first PDF toolkit: merge, compress, sign, redact and sanitize PDFs locally, in the browser or Node, without ever uploading a file.

This monorepo contains:

- `pdfbastion` and `@pdfbastion/*`: the open-source TypeScript library (MIT)
- `apps/web`: the pdfbastion.com website, free online PDF tools that run 100 % in your browser
- `apps/docs`: the documentation site and recipe playground

> Work in progress. Nothing is published yet.

## Development

Requirements: Node 26 (`.nvmrc`) and pnpm 12 (version pinned in `package.json`).

```bash
pnpm install
pnpm build        # all packages (tsdown, ESM + CJS + types), cached by Turborepo
pnpm typecheck
pnpm lint         # includes the no-network rules for packages/*
pnpm test         # Vitest
pnpm changeset    # describe a change to a published package
```

## License

Library packages (`packages/*`): [MIT](LICENSE). Website (`apps/web`): all rights reserved, source visible; see [apps/web/LICENSE](apps/web/LICENSE).
