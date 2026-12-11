import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { type Download, type Page, expect, test } from '@playwright/test';
import { pdf } from 'pdfbastion';

function corpus(name: string): string {
  return fileURLToPath(new URL(`../../../test-corpus/${name}`, import.meta.url));
}

async function bytesOf(download: Download): Promise<Uint8Array> {
  return new Uint8Array(await readFile(await download.path()));
}

const editor = (page: Page) => page.getByRole('textbox', { name: 'Recipe JSON' });

async function example(page: Page, title: string): Promise<void> {
  await page
    .getByRole('combobox', { name: 'Start from an example' })
    .selectOption({ label: title });
}

async function downloadFirst(page: Page): Promise<Download> {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download' }).first().click();
  return downloading;
}

/** Content Security Policy violations seen by the page (out/_headers, served by scripts/serve.ts). */
const refused = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const messages: string[] = [];
  refused.set(page, messages);
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('Content Security Policy')) {
      messages.push(message.text());
    }
  });
  await page.goto('/playground');
});

// The engines run WebAssembly in workers: the CSP of the deployed site must let every recipe run.
test.afterEach(({ page }) => {
  expect(refused.get(page)).toEqual([]);
});

test('runs the default recipe on a file and downloads the result', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Run recipe' })).toBeDisabled();
  await page.getByTestId('input-document').setInputFiles(corpus('simple.pdf'));
  await page.getByRole('button', { name: 'Run recipe' }).click();
  await expect(page.getByRole('status')).toContainText('Done: pdf result');
  const download = await downloadFirst(page);
  expect(download.suggestedFilename()).toBe('simple-result.pdf');
  const text = await pdf(await bytesOf(download)).toText();
  expect(text).toContain('Page p2');
});

test('merges two inputs and numbers the pages', async ({ page }) => {
  await example(page, 'Merge and number pages');
  await page.getByTestId('input-document').setInputFiles(corpus('simple.pdf'));
  await expect(page.getByText('Choose a file for annex')).toBeVisible();
  await page.getByTestId('input-annex').setInputFiles(corpus('rotated.pdf'));
  await page.getByRole('button', { name: 'Run recipe' }).click();
  await expect(page.getByRole('status')).toContainText('Done');
  const info = await pdf(await bytesOf(await downloadFirst(page))).info();
  expect(info.pageCount).toBe(7);
});

test('asks for the secrets a recipe references', async ({ page }) => {
  await example(page, 'Protect with a password');
  await page.getByTestId('input-document').setInputFiles(corpus('simple.pdf'));
  await page.getByLabel('Secret password').fill('s3cret');
  await page.getByRole('button', { name: 'Run recipe' }).click();
  await expect(page.getByRole('status')).toContainText('Done');
  const bytes = await bytesOf(await downloadFirst(page));
  await expect(pdf(bytes).toText()).rejects.toMatchObject({ code: 'PASSWORD_REQUIRED' });
  expect(await pdf(bytes, { password: 's3cret' }).toText()).toContain('Page p1');
});

test('shows text and info results on the page', async ({ page }) => {
  await page.getByTestId('input-document').setInputFiles(corpus('simple.pdf'));
  await example(page, 'Extract text');
  await page.getByRole('button', { name: 'Run recipe' }).click();
  await expect(page.getByRole('textbox', { name: 'Text' })).toHaveValue(/Page p1[\s\S]*Page p3/);
  await example(page, 'Document info');
  await page.getByRole('button', { name: 'Run recipe' }).click();
  await expect(page.locator('pre[aria-label="Document info"]')).toContainText('"pageCount": 3');
});

test('explains invalid JSON and library errors', async ({ page }) => {
  await editor(page).fill('{ "inputs": ');
  await expect(page.getByText(/Not valid JSON/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run recipe' })).toBeDisabled();
  await editor(page).fill(
    JSON.stringify({
      version: 1,
      inputs: [{ id: 'document', kind: 'pdf' }],
      steps: [{ op: 'rotate', args: { degrees: 45 } }],
      output: { kind: 'pdf' },
    }),
  );
  await page.getByTestId('input-document').setInputFiles(corpus('simple.pdf'));
  await page.getByRole('button', { name: 'Run recipe' }).click();
  await expect(page.getByRole('status')).toContainText('INVALID_ARGUMENT');
});

test('a shared link opens the same recipe, without any file', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await example(page, 'Watermark');
  await page.getByRole('button', { name: 'Copy a link to this recipe' }).click();
  await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible();
  const url = page.url();
  expect(url).toMatch(/#recipe=[\w-]+$/);
  const other = await context.newPage();
  await other.goto(url);
  await expect(editor(other)).toHaveValue(/"text": "DRAFT"/);
});
