/** The tags of a page: what the software that made the PDF says its text is. */
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';

import { utf16 } from './page.ts';

/** @internal */
export interface Tag {
  /** Standard type: `H1`, `P`, `Table`… */
  readonly type: string;
  /** Other tags, and numbers of marked contents, in reading order. */
  readonly children: readonly (Tag | number)[];
}

const MAX_DEPTH = 60;

/** @internal */
export function readTags(m: WrappedPdfiumModule, page: number): Tag[] {
  const tree = m.FPDF_StructTree_GetForPage(page);
  if (!tree) return [];
  const read = (element: number, depth: number): Tag => {
    const type = utf16(m, (at, length) => m.FPDF_StructElement_GetType(element, at, length));
    const children: (Tag | number)[] = [];
    const count = depth < MAX_DEPTH ? m.FPDF_StructElement_CountChildren(element) : 0;
    for (let i = 0; i < count; i += 1) {
      const mark = m.FPDF_StructElement_GetChildMarkedContentID(element, i);
      if (mark >= 0) {
        children.push(mark);
        continue;
      }
      const child = m.FPDF_StructElement_GetChildAtIndex(element, i);
      if (child) children.push(read(child, depth + 1));
      // An empty cell: PDFium does not give it, but it holds a place.
      else if (type === 'TR') children.push({ type: 'TD', children: [] });
    }
    return { type, children };
  };
  try {
    const tags: Tag[] = [];
    const count = m.FPDF_StructTree_CountChildren(tree);
    for (let i = 0; i < count; i += 1) {
      const child = m.FPDF_StructTree_GetChildAtIndex(tree, i);
      if (child) tags.push(read(child, 0));
    }
    return tags;
  } finally {
    m.FPDF_StructTree_Close(tree);
  }
}
