import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { Provider } from '@/components/provider.tsx';
import { BRAND_NAME } from '@/lib/brand.ts';
import { site } from '@/lib/site.ts';

import './global.css';

export const metadata: Metadata = {
  title: { default: `${BRAND_NAME} documentation`, template: `%s | ${BRAND_NAME} docs` },
  description:
    'Documentation of pdfbastion, the TypeScript PDF library that runs in the browser and Node.js: guides, concepts, API reference and a recipe playground.',
  metadataBase: new URL(site.url),
  // Only production builds are indexed (lib/site.ts): local, CI and staging builds never are.
  robots: site.indexable ? { index: true, follow: true } : { index: false, follow: false },
};

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="flex min-h-screen flex-col">
        <Provider>{children}</Provider>
      </body>
    </html>
  );
}
