/**
 * Installs each example from the `pnpm pack` tarballs and checks that it works, the way a user's
 * project would get the packages from npm:
 *
 * - node: type-checks the scripts, runs the ES module and CommonJS scripts and the CLI binary.
 * - vite, next: production build (Next.js: Turbopack and webpack) and size budgets (Vite). The
 *   production and dev servers are then opened in headless Chromium, which loads two PDFs, renders
 *   thumbnails with PDFium in a Web Worker and downloads the merged file. Any request leaving
 *   localhost fails the check.
 *
 * Usage: `pnpm examples:check [node] [vite] [next]` (default: all), after `pnpm build`.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { readdir, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium, type Page } from 'playwright';

import { packAll, ROOT } from './pack.ts';

const EXAMPLES = ['node', 'vite', 'next'] as const;
type Example = (typeof EXAMPLES)[number];

const CORPUS = ['simple.pdf', 'mixed-sizes.pdf'].map((name) =>
  fileURLToPath(new URL(`test-corpus/${name}`, ROOT)),
);

function exampleDir(example: Example): string {
  return fileURLToPath(new URL(`examples/${example}/`, ROOT));
}

function fail(message: string): never {
  throw new Error(message);
}

/** Runs a command to completion; returns its stdout, fails on a non-zero exit. */
/** No telemetry from the examples' tools (Next.js would send it). */
const ENV = { ...process.env, NEXT_TELEMETRY_DISABLED: '1' };

function run(command: string, args: readonly string[], cwd: string): Promise<string> {
  console.log(`$ ${[command, ...args].join(' ')}   (in ${cwd})`);
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: ENV, stdio: ['ignore', 'pipe', 'inherit'] });
    let stdout = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
      process.stdout.write(chunk);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(`${command} ${args.join(' ')} exited with code ${code}`));
    });
  });
}

/** Starts a long-running server in its own process group, so it can be stopped with its children. */
function start(command: string, args: readonly string[], cwd: string): ChildProcess {
  console.log(`$ ${[command, ...args].join(' ')} &   (in ${cwd})`);
  return spawn(command, args, {
    cwd,
    env: ENV,
    stdio: ['ignore', 'inherit', 'inherit'],
    detached: true,
  });
}

function stop(child: ChildProcess): void {
  if (child.pid !== undefined && child.exitCode === null) {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      // Already gone.
    }
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => {
        if (address !== null && typeof address === 'object') resolve(address.port);
        else reject(new Error('No port'));
      });
    });
  });
}

async function waitForServer(url: string, child: ChildProcess, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) fail(`The server for ${url} exited with code ${child.exitCode}`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  fail(`${url} did not answer within ${timeoutMs} ms`);
}

/** Fresh install from the tarballs: no lockfile, so the new tarball contents are always read. */
async function install(example: Example): Promise<void> {
  const dir = exampleDir(example);
  await rm(join(dir, 'pnpm-lock.yaml'), { force: true });
  await run('pnpm', ['install', '--prefer-offline'], dir);
}

async function checkNode(): Promise<void> {
  const dir = exampleDir('node');
  await rm(join(dir, 'out'), { recursive: true, force: true });
  await run('pnpm', ['run', 'typecheck'], dir);

  const esm = await run('node', ['index.js', ...CORPUS], dir);
  if (!esm.includes('merged.pdf: 6 pages')) fail('index.js: expected a 6-page merged.pdf');
  // Plugin operations run in the pdfbastion package's worker: no fallback to this thread.
  if (esm.includes('WORKERS_UNAVAILABLE')) fail(`index.js: workers did not start\n${esm}`);
  const png = await readFile(join(dir, 'out', 'page-1.png'));
  if (png.readUInt32BE(0) !== 0x89504e47) fail('index.js: page-1.png is not a PNG');

  const cjs = await run('node', ['index.cjs', CORPUS[0] ?? ''], dir);
  if (!cjs.includes('split into 3 files')) fail('index.cjs: expected 3 files');
  const pages = await readdir(join(dir, 'out', 'pages'));
  if (pages.length !== 3) fail(`index.cjs: wrote ${pages.length} files instead of 3`);

  const json = await run('pnpm', ['exec', 'pdfbastion', 'info', 'out/merged.pdf', '--json'], dir);
  const info = JSON.parse(json) as { pageCount?: unknown };
  if (info.pageCount !== 6) fail(`pdfbastion info: pageCount ${String(info.pageCount)}`);
}

/** The user's actions on the example page, the same in every example. */
async function exercise(page: Page): Promise<void> {
  await page.locator('#files').setInputFiles(CORPUS);
  const status = page.locator('#status');
  await status.filter({ hasText: 'simple.pdf: 3 pages, 3 rendered' }).waitFor({
    timeout: 60_000,
  });
  const widths = await page
    .locator('#pages img')
    .evaluateAll((images) => images.map((image) => (image as HTMLImageElement).naturalWidth));
  if (widths.length !== 3 || widths.some((width) => width === 0)) {
    fail(`Thumbnails not displayed: natural widths ${widths.join(', ')}`);
  }

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#merge').click(),
  ]);
  await status.filter({ hasText: 'Merged 2 files: 6 pages' }).waitFor({ timeout: 60_000 });
  const path = await download.path();
  const head = (await readFile(path)).subarray(0, 5).toString('latin1');
  if (head !== '%PDF-') fail(`The download is not a PDF (starts with ${JSON.stringify(head)})`);
}

/**
 * Loads the page, opens two PDFs, waits for the thumbnails (PDFium in a worker), merges and
 * downloads. Fails on page errors, console errors and any request that leaves localhost.
 */
async function checkInBrowser(url: string): Promise<void> {
  console.log(`Browser check: ${url}`);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ acceptDownloads: true });
    const problems: string[] = [];
    const requests: string[] = [];
    page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(`console error: ${message.text()}`);
      // A run that could not start a worker (the pdfbastion worker failed to load) warns.
      if (message.text().includes('WORKERS_UNAVAILABLE')) problems.push(message.text());
    });
    const workers: string[] = [];
    page.on('worker', (worker) => workers.push(worker.url()));
    // Covers the page and its workers.
    page.context().on('request', (request) => {
      requests.push(request.url());
    });

    const status = page.locator('#status');
    await page.goto(url);
    try {
      await exercise(page);
    } catch (error) {
      const shown = await status.textContent().catch(() => null);
      problems.push(`status: ${JSON.stringify(shown)}`);
      fail(`${url}\n  ${String(error)}\n  ${problems.join('\n  ')}`);
    }

    const origin = new URL(url).origin;
    const external = requests.filter(
      (request) => !request.startsWith(origin) && !/^(blob|data):/.test(request),
    );
    if (external.length > 0) problems.push(`requests outside ${origin}: ${external.join(', ')}`);
    if (!requests.some((request) => /pdfium[^/]*\.wasm/.test(request))) {
      problems.push('pdfium.wasm was never requested');
    }
    if (workers.length === 0) problems.push('no worker was started');
    if (problems.length > 0) fail(`${url}\n  ${problems.join('\n  ')}`);
    console.log(`Browser check passed: ${url} (workers: ${[...new Set(workers)].join(', ')})`);
  } finally {
    await browser.close();
  }
}

async function checkServer(
  example: Example,
  args: (port: number) => string[],
  timeoutMs: number,
): Promise<void> {
  const port = await freePort();
  const url = `http://localhost:${port}/`;
  const server = start('pnpm', ['exec', ...args(port)], exampleDir(example));
  try {
    await waitForServer(url, server, timeoutMs);
    await checkInBrowser(url);
  } finally {
    stop(server);
  }
}

async function checkVite(): Promise<void> {
  const dir = exampleDir('vite');
  await run('pnpm', ['run', 'build'], dir);
  await run('pnpm', ['run', 'size'], dir);
  await checkServer(
    'vite',
    (port) => ['vite', 'preview', '--port', `${port}`, '--strictPort'],
    30_000,
  );
  await checkServer('vite', (port) => ['vite', '--port', `${port}`, '--strictPort'], 30_000);
}

async function checkNext(): Promise<void> {
  const dir = exampleDir('next');
  const startServer = (port: number): string[] => ['next', 'start', '--port', `${port}`];
  // Turbopack (the default), then webpack, which many projects still use.
  await run('pnpm', ['run', 'build'], dir);
  await checkServer('next', startServer, 60_000);
  await checkServer('next', (port) => ['next', 'dev', '--port', `${port}`], 120_000);
  await run('pnpm', ['run', 'build:webpack'], dir);
  await checkServer('next', startServer, 60_000);
}

const CHECKS: Record<Example, () => Promise<void>> = {
  node: checkNode,
  vite: checkVite,
  next: checkNext,
};

const requested = process.argv.slice(2);
for (const name of requested) {
  if (!(EXAMPLES as readonly string[]).includes(name)) {
    fail(`Unknown example "${name}" (expected ${EXAMPLES.join(', ')})`);
  }
}
const selected = requested.length > 0 ? (requested as Example[]) : [...EXAMPLES];

const packed = await packAll();
console.log(`Packed ${packed.join(', ')}`);
for (const example of selected) {
  console.log(`\n=== examples/${example}`);
  await install(example);
  await CHECKS[example]();
}
console.log(`\nAll examples passed: ${selected.join(', ')}`);
