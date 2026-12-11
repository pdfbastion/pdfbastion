'use client';

import { isPdfBastionError, pdf, type RenderedPage } from 'pdfbastion';
import { useEffect, useState } from 'react';

interface Thumbnail {
  readonly page: number;
  readonly url: string;
  readonly width: number;
  readonly height: number;
}

function describe(error: unknown): string {
  console.error(error);
  return isPdfBastionError(error)
    ? `Error ${error.code}: ${error.message}`
    : `Error: ${String(error)}`;
}

function thumbnail(image: RenderedPage): Thumbnail {
  return {
    page: image.page,
    url: URL.createObjectURL(new Blob([image.bytes], { type: image.mimeType })),
    width: image.width,
    height: image.height,
  };
}

/** Client component: the PDF Bastion pipeline runs in the browser, never on the server. */
export function PdfTool() {
  const [files, setFiles] = useState<File[]>([]);
  const [status, setStatus] = useState('');
  const [thumbnails, setThumbnails] = useState<Thumbnail[]>([]);

  // Shows the first file's pages, rendered by PDFium in a worker.
  useEffect(() => {
    const [file] = files;
    if (file === undefined) return;
    let cancelled = false;
    let created: Thumbnail[] = [];
    setStatus(`Reading ${file.name}…`);
    (async () => {
      const info = await pdf(file).info();
      const images = await pdf(file).toImages({ dpi: 36, format: 'webp' });
      created = images.map(thumbnail);
      if (cancelled) return;
      setThumbnails(created);
      setStatus(`${file.name}: ${info.pageCount} pages, ${images.length} rendered`);
    })().catch((error: unknown) => {
      if (!cancelled) setStatus(describe(error));
    });
    return () => {
      cancelled = true;
      for (const { url } of created) URL.revokeObjectURL(url);
    };
  }, [files]);

  async function mergeAndDownload(): Promise<void> {
    const [first, ...rest] = files;
    if (first === undefined) return;
    setStatus('Merging…');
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
    setStatus(`Merged ${files.length} files: ${pageCount} pages, ${bytes.byteLength} bytes`);
  }

  return (
    <>
      <label>
        PDF files
        <input
          id="files"
          type="file"
          accept="application/pdf"
          multiple
          onChange={(event) => setFiles([...(event.currentTarget.files ?? [])])}
        />
      </label>
      <button
        id="merge"
        type="button"
        disabled={files.length === 0}
        onClick={() => {
          mergeAndDownload().catch((error: unknown) => setStatus(describe(error)));
        }}
      >
        Merge and download
      </button>
      <p id="status" role="status">
        {status}
      </p>
      <div id="pages" className="pages">
        {thumbnails.map((image) => (
          // Blob URLs of local renders: next/image would add nothing here.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={image.url}
            src={image.url}
            width={image.width}
            height={image.height}
            alt={`Page ${image.page}`}
          />
        ))}
      </div>
    </>
  );
}
