import type { Metadata } from 'next';
import { HomeLayout } from 'fumadocs-ui/layouts/home';

import { Playground } from '@/components/playground/Playground.tsx';
import { baseOptions } from '@/lib/layout.shared.tsx';

export const metadata: Metadata = {
  title: 'Playground',
  description: 'Run a pdfbastion recipe on your own PDF, in your browser. Nothing is uploaded.',
  alternates: { canonical: '/playground' },
};

export default function PlaygroundPage() {
  return (
    <HomeLayout {...baseOptions()}>
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-10">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold tracking-tight">Playground</h1>
          <p className="max-w-3xl text-fd-muted-foreground">
            Pick a file, edit the recipe, run it. Everything happens in this browser with the
            library itself: the same recipe runs in your code with <code>runRecipe()</code> and on
            the command line with <code>pdfbastion run</code>.
          </p>
        </div>
        <Playground />
      </div>
    </HomeLayout>
  );
}
