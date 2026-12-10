'use client';

import Link from 'next/link';
import type { RecipeResult } from 'pdfbastion';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import { bastion } from '@/lib/bastion.ts';
import {
  EXAMPLES,
  type ResultFile,
  formatRecipe,
  parseRecipe,
  recipeFromHash,
  recipeHash,
  recipeInputs,
  resultFiles,
  secretNames,
} from '@/lib/playground.ts';

const DEFAULT = EXAMPLES[0];
const field =
  'w-full rounded-lg border bg-fd-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-fd-primary';
const button =
  'inline-flex min-h-10 items-center justify-center rounded-lg px-4 text-sm font-medium disabled:opacity-50';
const primary = `${button} bg-fd-primary text-fd-primary-foreground`;
const secondary = `${button} border bg-fd-card hover:bg-fd-accent`;

type Run =
  | { readonly state: 'idle' }
  | { readonly state: 'running'; readonly percent: number }
  | { readonly state: 'done'; readonly result: RecipeResult; readonly files: readonly ResultFile[] }
  | { readonly state: 'failed'; readonly message: string };

function download(file: ResultFile): void {
  const url = URL.createObjectURL(new Blob([file.bytes], { type: file.mimeType }));
  const link = Object.assign(document.createElement('a'), { href: url, download: file.name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function size(bytes: number): string {
  return bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 ** 2
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

/**
 * Drop files, edit a recipe, run it in this browser. The recipe can be shared by link (in the
 * URL fragment, never sent to a server); the files stay on this device.
 */
export function Playground() {
  const id = useId();
  const [text, setText] = useState(DEFAULT === undefined ? '' : formatRecipe(DEFAULT.recipe));
  const [files, setFiles] = useState<Readonly<Record<string, File>>>({});
  const [secrets, setSecrets] = useState<Readonly<Record<string, string>>>({});
  const [run, setRun] = useState<Run>({ state: 'idle' });
  const [copied, setCopied] = useState(false);
  const controller = useRef<AbortController | null>(null);

  // A shared link opens with its recipe.
  useEffect(() => {
    const shared = recipeFromHash(window.location.hash);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the URL once, after hydration
    if (shared !== null) setText(shared);
  }, []);

  const parsed = useMemo(() => parseRecipe(text), [text]);
  const inputs = parsed.ok ? recipeInputs(parsed.recipe) : [];
  const secretList = parsed.ok ? secretNames(parsed.recipe) : [];
  const missing = inputs.filter((input) => files[input.id] === undefined);
  const running = run.state === 'running';

  async function start() {
    if (!parsed.ok || missing.length > 0) return;
    const abort = new AbortController();
    controller.current = abort;
    setRun({ state: 'running', percent: 0 });
    try {
      const { runRecipe, isPdfBastionError } = await bastion();
      try {
        const result = await runRecipe(parsed.recipe, {
          inputs: files,
          secrets,
          signal: abort.signal,
          onProgress: ({ percent }) => setRun({ state: 'running', percent }),
        });
        const main = inputs[0] === undefined ? undefined : files[inputs[0].id];
        const stem = main?.name.replace(/\.[^.]+$/, '') ?? 'result';
        setRun({ state: 'done', result, files: resultFiles(result, stem) });
      } catch (error) {
        setRun({
          state: 'failed',
          message: isPdfBastionError(error) ? `${error.code}: ${error.message}` : String(error),
        });
      }
    } catch (error) {
      setRun({ state: 'failed', message: `The library could not load: ${String(error)}` });
    } finally {
      controller.current = null;
    }
  }

  async function share() {
    const url = `${window.location.origin}${window.location.pathname}${recipeHash(text)}`;
    window.history.replaceState(null, '', url);
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <section aria-labelledby={`${id}-recipe`} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id={`${id}-recipe`} className="text-lg font-semibold">
            Recipe
          </h2>
          <label className="flex flex-col gap-1 text-sm">
            Start from an example
            <select
              className={field}
              defaultValue=""
              onChange={(e) => {
                const example = EXAMPLES.find((x) => x.id === e.currentTarget.value);
                if (example !== undefined) {
                  setText(formatRecipe(example.recipe));
                  setRun({ state: 'idle' });
                }
              }}
            >
              <option value="" disabled>
                Choose…
              </option>
              {EXAMPLES.map((example) => (
                <option key={example.id} value={example.id}>
                  {example.title}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label htmlFor={`${id}-json`} className="sr-only">
          Recipe JSON
        </label>
        <textarea
          id={`${id}-json`}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          spellCheck={false}
          rows={22}
          aria-invalid={!parsed.ok}
          aria-describedby={`${id}-json-help`}
          className={`${field} font-mono leading-relaxed`}
        />
        <p
          id={`${id}-json-help`}
          className={
            parsed.ok
              ? 'text-sm text-fd-muted-foreground'
              : 'text-sm text-red-600 dark:text-red-400'
          }
        >
          {parsed.ok ? (
            <>
              JSON, as <code>toRecipe()</code> writes it. See{' '}
              <Link className="underline" href="/docs/concepts/recipes">
                Recipes
              </Link>{' '}
              and the{' '}
              <Link className="underline" href="/docs/api/core">
                operations
              </Link>
              .
            </>
          ) : (
            parsed.error
          )}
        </p>
        <div>
          <button
            type="button"
            className={secondary}
            onClick={() => void share()}
            disabled={!parsed.ok}
          >
            {copied ? 'Link copied' : 'Copy a link to this recipe'}
          </button>
          <p className="mt-2 text-xs text-fd-muted-foreground">
            The link holds the recipe only: no file, no password.
          </p>
        </div>
      </section>

      <section aria-labelledby={`${id}-run`} className="flex flex-col gap-4">
        <h2 id={`${id}-run`} className="text-lg font-semibold">
          Files
        </h2>
        <p className="text-sm text-fd-muted-foreground">
          Your files are processed in this browser and never leave your device.
        </p>
        {inputs.length === 0 && <p className="text-sm">The recipe has no input.</p>}
        {inputs.map((input) => (
          <label key={input.id} className="flex flex-col gap-1 text-sm">
            <span>
              <code>{input.id}</code> (
              {input.kind === 'image' ? 'image' : input.kind === 'pdf' ? 'PDF' : 'file'})
            </span>
            <input
              type="file"
              data-testid={`input-${input.id}`}
              accept={
                input.kind === 'pdf'
                  ? 'application/pdf,.pdf'
                  : input.kind === 'image'
                    ? 'image/*'
                    : undefined
              }
              className={field}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                setFiles((current) => {
                  const next = { ...current };
                  if (file === undefined) delete next[input.id];
                  else next[input.id] = file;
                  return next;
                });
              }}
            />
          </label>
        ))}
        {secretList.map((name) => (
          <label key={name} className="flex flex-col gap-1 text-sm">
            <span>
              Secret <code>{name}</code>
            </span>
            <input
              type="password"
              autoComplete="off"
              className={field}
              value={secrets[name] ?? ''}
              onChange={(e) => {
                const value = e.currentTarget.value;
                setSecrets((current) => ({ ...current, [name]: value }));
              }}
            />
          </label>
        ))}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={primary}
            disabled={!parsed.ok || missing.length > 0 || running}
            onClick={() => void start()}
          >
            Run recipe
          </button>
          {running && (
            <button type="button" className={secondary} onClick={() => controller.current?.abort()}>
              Cancel
            </button>
          )}
          {parsed.ok && missing.length > 0 && (
            <span className="text-sm text-fd-muted-foreground">
              Choose a file for {missing.map((m) => m.id).join(', ')}
            </span>
          )}
        </div>

        <div role="status" aria-live="polite" className="flex flex-col gap-3">
          {run.state === 'running' && (
            <>
              <span className="text-sm">Running… {Math.round(run.percent)} %</span>
              <progress className="w-full" max={100} value={run.percent} aria-label="Progress" />
            </>
          )}
          {run.state === 'failed' && (
            <p className="text-sm text-red-600 dark:text-red-400">{run.message}</p>
          )}
          {run.state === 'done' && <Result result={run.result} files={run.files} />}
        </div>
      </section>
    </div>
  );
}

function Result({
  result,
  files,
}: {
  readonly result: RecipeResult;
  readonly files: readonly ResultFile[];
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-fd-card p-4">
      <p className="font-medium">Done: {result.kind} result</p>
      {files.length > 0 && (
        <ul className="flex flex-col gap-2">
          {files.map((file) => (
            <li
              key={file.name}
              className="flex flex-wrap items-center justify-between gap-2 text-sm"
            >
              <span>
                {file.name}{' '}
                <span className="text-fd-muted-foreground">({size(file.bytes.byteLength)})</span>
              </span>
              <button type="button" className={secondary} onClick={() => download(file)}>
                Download
              </button>
            </li>
          ))}
        </ul>
      )}
      {result.kind === 'text' && (
        <textarea
          readOnly
          aria-label="Text"
          rows={12}
          className={`${field} font-mono`}
          value={
            typeof result.text === 'string' ? result.text : JSON.stringify(result.text, null, 2)
          }
        />
      )}
      {result.kind === 'info' && (
        <pre
          className="max-h-96 overflow-auto rounded-lg bg-fd-background p-3 text-xs"
          tabIndex={0}
          aria-label="Document info"
        >
          {JSON.stringify(result.info, null, 2)}
        </pre>
      )}
    </div>
  );
}
