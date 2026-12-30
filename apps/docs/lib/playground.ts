/**
 * The playground's logic, apart from its interface: example recipes, reading a recipe typed by a
 * person, the files and secrets it needs, and the share link. The link carries the recipe only,
 * in the URL fragment, which browsers never send to a server; files never leave the page.
 */
import type { InputKind, Recipe, RecipeResult } from 'pdfbastion';

export interface Example {
  readonly id: string;
  readonly title: string;
  readonly recipe: Recipe;
}

const document = { id: 'document', kind: 'pdf' } as const;

/** Starting points, each a valid recipe (lib/playground.test.ts runs them all). */
export const EXAMPLES: readonly Example[] = [
  {
    id: 'compress',
    title: 'Compress',
    recipe: {
      version: 2,
      inputs: [document],
      steps: [{ op: 'compress', args: { level: 'balanced' } }],
      output: { kind: 'pdf' },
    },
  },
  {
    id: 'redact',
    title: 'Redact personal data',
    recipe: {
      version: 2,
      inputs: [document],
      steps: [
        {
          op: 'redact',
          args: { detect: ['email', 'phone', 'iban'], overlayText: '[REDACTED]' },
        },
        { op: 'sanitize', args: {} },
      ],
      output: { kind: 'pdf' },
    },
  },
  {
    id: 'merge',
    title: 'Merge and number pages',
    recipe: {
      version: 2,
      inputs: [document, { id: 'annex', kind: 'pdf' }],
      steps: [
        { op: 'merge', args: { inputs: [{ $input: 'annex' }] } },
        { op: 'pageNumbers', args: { format: '{page} / {total}' } },
      ],
      output: { kind: 'pdf' },
    },
  },
  {
    id: 'split',
    title: 'Split into pages',
    recipe: {
      version: 2,
      inputs: [document],
      steps: [{ op: 'split', args: { every: 1, fileName: '{name}-page-{index}' } }],
      output: { kind: 'pdfs' },
    },
  },
  {
    id: 'watermark',
    title: 'Watermark',
    recipe: {
      version: 2,
      inputs: [document],
      steps: [{ op: 'watermark', args: { text: 'DRAFT', opacity: 0.2 } }],
      output: { kind: 'pdf' },
    },
  },
  {
    id: 'protect',
    title: 'Protect with a password',
    recipe: {
      version: 2,
      inputs: [document],
      steps: [{ op: 'protect', args: { userPassword: { $secret: 'password' } } }],
      output: { kind: 'pdf' },
    },
  },
  {
    id: 'images',
    title: 'Pages to images',
    recipe: {
      version: 2,
      inputs: [document],
      steps: [],
      output: { kind: 'images', options: { format: 'png', dpi: 72 } },
    },
  },
  {
    id: 'text',
    title: 'Extract text',
    recipe: { version: 2, inputs: [document], steps: [], output: { kind: 'text' } },
  },
  {
    id: 'info',
    title: 'Document info',
    recipe: { version: 2, inputs: [document], steps: [], output: { kind: 'info' } },
  },
];

export function formatRecipe(recipe: Recipe): string {
  return `${JSON.stringify(recipe, null, 2)}\n`;
}

/** A recipe typed by a person: parsed JSON with the shape `runRecipe` checks further. */
export type Parsed =
  { readonly ok: true; readonly recipe: Recipe } | { readonly ok: false; readonly error: string };

export function parseRecipe(text: string): Parsed {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: `Not valid JSON: ${(error as Error).message}` };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: 'A recipe is a JSON object.' };
  }
  const { inputs, steps, output } = value as Partial<Record<keyof Recipe, unknown>>;
  if (
    !Array.isArray(inputs) ||
    !Array.isArray(steps) ||
    typeof output !== 'object' ||
    output === null
  ) {
    return { ok: false, error: 'A recipe needs "inputs", "steps" and "output".' };
  }
  const ids = inputs.map((i: unknown) => (i as { id?: unknown } | null)?.id);
  if (!ids.every((id): id is string => typeof id === 'string' && id !== '')) {
    return { ok: false, error: 'Every input needs an "id".' };
  }
  // The library validates the rest (operations, arguments) when it runs.
  return { ok: true, recipe: value as Recipe };
}

/** The files a recipe needs, in order. */
export function recipeInputs(recipe: Recipe): readonly { id: string; kind: InputKind }[] {
  return recipe.inputs.map((input) => ({ id: input.id, kind: input.kind }));
}

/** Names of the `$secret` references anywhere in a recipe, in order of appearance. */
export function secretNames(recipe: Recipe): readonly string[] {
  const names = new Set<string>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (typeof value === 'object' && value !== null) {
      const secret = (value as { $secret?: unknown }).$secret;
      if (typeof secret === 'string') names.add(secret);
      else Object.values(value).forEach(visit);
    }
  };
  visit(recipe);
  return [...names];
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

const HASH_KEY = 'recipe=';

/** The URL fragment that shares a recipe (`#recipe=…`): the recipe only, never a file. */
export function recipeHash(text: string): string {
  return `#${HASH_KEY}${toBase64Url(new TextEncoder().encode(text))}`;
}

/** The recipe text in a URL fragment, or null when there is none or it cannot be read. */
export function recipeFromHash(hash: string): string | null {
  const value = hash.replace(/^#/, '');
  if (!value.startsWith(HASH_KEY)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(
      fromBase64Url(value.slice(HASH_KEY.length)),
    );
  } catch {
    return null;
  }
}

/** A downloadable file of a result. */
export interface ResultFile {
  readonly name: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly mimeType: string;
}

/** The files of a result, named after the main input. Text and info results have none. */
export function resultFiles(result: RecipeResult, stem: string): readonly ResultFile[] {
  switch (result.kind) {
    case 'pdf':
      return [{ name: `${stem}-result.pdf`, bytes: result.bytes, mimeType: 'application/pdf' }];
    case 'pdfs':
    case 'imageFiles':
      return result.files;
    case 'images':
      return result.images.map((image) => ({
        name: `${stem}-${image.page}.${image.mimeType.slice('image/'.length).replace('jpeg', 'jpg')}`,
        bytes: image.bytes,
        mimeType: image.mimeType,
      }));
    case 'text':
    case 'tables':
    case 'info':
      return [];
  }
}
