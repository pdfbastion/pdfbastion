import type { Metadata } from 'next';
import Link from 'next/link';
import { HomeLayout } from 'fumadocs-ui/layouts/home';

import { WEBSITE_URL } from '@/lib/brand.ts';
import { baseOptions } from '@/lib/layout.shared.tsx';

export const metadata: Metadata = { alternates: { canonical: '/' } };

const START = [
  {
    title: 'Getting started',
    text: 'Install pdfbastion and run your first pipeline.',
    href: '/docs',
  },
  {
    title: 'Guides',
    text: 'Merge, compress, redact, fill forms, sign.',
    href: '/docs/guides/merge',
  },
  { title: 'API reference', text: 'Every export, generated from the source.', href: '/docs/api' },
  { title: 'Playground', text: 'Run a recipe on a PDF, in your browser.', href: '/playground' },
] as const;

export default function HomePage() {
  return (
    <HomeLayout {...baseOptions()}>
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-4 py-16">
        <div className="flex flex-col gap-4">
          <h1 className="text-4xl font-bold tracking-tight">
            PDF tools for TypeScript, without servers
          </h1>
          <p className="max-w-2xl text-lg text-fd-muted-foreground">
            pdfbastion merges, splits, compresses, redacts, fills, signs and protects PDFs in the
            browser and in Node.js, with one API. Files never leave the machine that runs your code.
          </p>
          <pre className="w-fit rounded-lg border bg-fd-card px-4 py-2 text-sm">
            <code>npm install pdfbastion</code>
          </pre>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2">
          {START.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className="flex h-full flex-col gap-1 rounded-xl border bg-fd-card p-5 transition-colors hover:bg-fd-accent"
              >
                <span className="font-semibold">{item.title}</span>
                <span className="text-sm text-fd-muted-foreground">{item.text}</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="text-sm text-fd-muted-foreground">
          Looking for the free online tools instead? They are built on this library:{' '}
          <a className="underline" href={WEBSITE_URL}>
            pdfbastion.com
          </a>
          .
        </p>
      </div>
    </HomeLayout>
  );
}
