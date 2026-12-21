import AxeBuilder from '@axe-core/playwright';
import { type Page, expect, test } from '@playwright/test';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function violations(page: Page): Promise<string[]> {
  // Let transitions end first (the mobile table of contents fades its active heading in):
  // contrast measured mid-fade is not what readers see. Endless animations are not awaited.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`);
}

const PAGES = [
  '/',
  '/docs',
  '/docs/concepts/recipes',
  '/docs/guides/redact',
  '/docs/guides/digital-signature',
  '/docs/guides/text',
  '/docs/guides/grayscale',
  '/docs/guides/svg',
  '/docs/api/core',
  '/docs/concepts/versions',
  '/docs/upgrade',
  '/docs/changelog',
  '/playground',
];

for (const path of PAGES) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`${path} has no accessibility violations (${colorScheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto(path);
      expect(await violations(page)).toEqual([]);
    });
  }
}

test('every page of the sidebar opens', async ({ page }) => {
  await page.goto('/docs');
  const links = await page
    .locator('aside a[href^="/docs"]')
    .evaluateAll((list) => [...new Set(list.map((a) => a.getAttribute('href') ?? ''))]);
  expect(links.length).toBeGreaterThan(20);
  for (const href of links) {
    const response = await page.request.get(href);
    expect(response.status(), href).toBe(200);
  }
});

test('relative links between pages lead to pages', async ({ page }) => {
  await page.goto('/docs/guides/cli');
  await page.getByRole('main').getByRole('link', { name: 'recipe', exact: true }).click();
  await expect(page).toHaveURL(/\/docs\/concepts\/recipes$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Recipes' })).toBeVisible();
});

test('search finds a guide, in the browser', async ({ page }) => {
  await page.goto('/docs');
  await page.getByRole('button', { name: 'Search' }).first().click();
  await page.getByRole('dialog').getByRole('combobox', { name: 'Search' }).fill('redact');
  const result = page.getByRole('dialog').getByText('Redact safely').first();
  await expect(result).toBeVisible();
  await result.click();
  await expect(page).toHaveURL(/\/docs\/guides\/redact/);
});

test('no request leaves the site', async ({ page, baseURL }) => {
  const outside: string[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith(baseURL ?? '') && !request.url().startsWith('data:')) {
      outside.push(request.url());
    }
  });
  await page.goto('/docs/concepts/pipeline');
  await page.goto('/playground');
  expect(outside).toEqual([]);
});

test('pages are served with the security headers of out/_headers', async ({ request }) => {
  const response = await request.get('/docs/guides/redact');
  const headers = response.headers();
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['x-content-type-options']).toBe('nosniff');
  // The e2e build is not a production build: never indexed.
  expect(headers['x-robots-tag']).toBe('noindex, nofollow');
});

test('llms.txt lists the pages with absolute links', async ({ request }) => {
  const text = await (await request.get('/llms.txt')).text();
  expect(text).toMatch(/^# pdfbastion\n\n> /);
  expect(text).toContain('(https://docs.pdfbastion.com/docs/guides/redact)');
});
