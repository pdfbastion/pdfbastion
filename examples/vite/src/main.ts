import { isPdfBastionError, pdf } from 'pdfbastion';

function element<T extends HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (found === null) throw new Error(`Missing element ${selector}`);
  return found;
}

const filesInput = element<HTMLInputElement>('#files');
const mergeButton = element<HTMLButtonElement>('#merge');
const status = element<HTMLParagraphElement>('#status');
const pages = element<HTMLDivElement>('#pages');
let thumbnailUrls: string[] = [];

function selectedFiles(): File[] {
  return [...(filesInput.files ?? [])];
}

function report(error: unknown): void {
  console.error(error);
  status.textContent = isPdfBastionError(error)
    ? `Error ${error.code}: ${error.message}`
    : `Error: ${String(error)}`;
}

// Shows the first file's pages as thumbnails, rendered by PDFium in a worker.
async function preview(file: File): Promise<void> {
  status.textContent = `Reading ${file.name}…`;
  const info = await pdf(file).info();
  const images = await pdf(file).toImages({ dpi: 36, format: 'webp' });
  for (const url of thumbnailUrls) URL.revokeObjectURL(url);
  thumbnailUrls = images.map((image) =>
    URL.createObjectURL(new Blob([image.bytes], { type: image.mimeType })),
  );
  pages.replaceChildren(
    ...images.map((image, index) => {
      const img = document.createElement('img');
      img.src = thumbnailUrls[index] ?? '';
      img.width = image.width;
      img.height = image.height;
      img.alt = `Page ${image.page}`;
      return img;
    }),
  );
  status.textContent = `${file.name}: ${info.pageCount} pages, ${images.length} rendered`;
}

async function mergeAndDownload(files: File[]): Promise<void> {
  const [first, ...rest] = files;
  if (first === undefined) return;
  status.textContent = 'Merging…';
  // sanitize() comes from a plugin: with the pdfbastion package it runs in the worker too.
  const bytes = await pdf(first)
    .merge(rest)
    .pageNumbers({ format: '{page} / {total}' })
    .sanitize()
    .save({ onWarning: (warning) => console.warn(`${warning.code}: ${warning.message}`) });
  const { pageCount } = await pdf(bytes).info();
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'merged.pdf';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  status.textContent = `Merged ${files.length} files: ${pageCount} pages, ${bytes.byteLength} bytes`;
}

filesInput.addEventListener('change', () => {
  const files = selectedFiles();
  mergeButton.disabled = files.length === 0;
  if (files[0] !== undefined) preview(files[0]).catch(report);
});

mergeButton.addEventListener('click', () => {
  mergeAndDownload(selectedFiles()).catch(report);
});
