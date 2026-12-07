// @ts-check
// CommonJS example: the same packages through require().
// Usage: node index.cjs [file.pdf]   (writes one file per page into ./out/pages/)
const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');

const { pdf } = require('pdfbastion');

async function main() {
  const input = process.argv[2] ?? '../../test-corpus/simple.pdf';
  const dir = path.join(__dirname, 'out', 'pages');
  await mkdir(dir, { recursive: true });

  const parts = await pdf(input).split({ every: 1, fileName: 'page-{index}' }).saveAll();
  for (const part of parts) {
    await writeFile(path.join(dir, part.name), part.bytes);
  }
  console.log(`split into ${parts.length} files: ${parts.map((part) => part.name).join(', ')}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
