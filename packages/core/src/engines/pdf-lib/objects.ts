/**
 * Low-level helpers over pdf-lib objects.
 */
import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFStream,
  PDFString,
  type PDFContext,
  type PDFDocument,
  type PDFObject,
} from '@cantoo/pdf-lib';

/** @internal */
export const name = (value: string): PDFName => PDFName.of(value);

/** Resolve a reference (or return a direct object). @internal */
export function resolve(context: PDFContext, value: PDFObject | undefined): PDFObject | undefined {
  return value instanceof PDFRef ? context.lookup(value) : value;
}

/** @internal */
export function dictOf(context: PDFContext, value: PDFObject | undefined): PDFDict | undefined {
  const resolved = resolve(context, value);
  if (resolved instanceof PDFDict) return resolved;
  if (resolved instanceof PDFStream) return resolved.dict;
  return undefined;
}

/** @internal */
export function arrayOf(context: PDFContext, value: PDFObject | undefined): PDFArray | undefined {
  const resolved = resolve(context, value);
  return resolved instanceof PDFArray ? resolved : undefined;
}

/** @internal */
export function numberOf(context: PDFContext, value: PDFObject | undefined): number | undefined {
  const resolved = resolve(context, value);
  return resolved instanceof PDFNumber ? resolved.asNumber() : undefined;
}

/** @internal */
export function nameOf(context: PDFContext, value: PDFObject | undefined): string | undefined {
  const resolved = resolve(context, value);
  return resolved instanceof PDFName ? resolved.decodeText() : undefined;
}

/** @internal */
export function textOf(context: PDFContext, value: PDFObject | undefined): string | undefined {
  const resolved = resolve(context, value);
  return resolved instanceof PDFString || resolved instanceof PDFHexString
    ? resolved.decodeText()
    : undefined;
}

/** Entries of a name tree (`/Names` + `/Kids`), depth- and cycle-limited. @internal */
export function nameTreeEntries(
  context: PDFContext,
  root: PDFObject | undefined,
): [string, PDFObject][] {
  const out: [string, PDFObject][] = [];
  const seen = new Set<PDFObject>();
  const visit = (node: PDFObject | undefined, depth: number): void => {
    const dict = dictOf(context, node);
    if (!dict || seen.has(dict) || depth > 32) return;
    seen.add(dict);
    const names = arrayOf(context, dict.get(name('Names')));
    if (names) {
      for (let i = 0; i + 1 < names.size(); i += 2) {
        const key = textOf(context, names.get(i));
        const value = names.get(i + 1);
        if (key !== undefined) out.push([key, value]);
      }
    }
    const kids = arrayOf(context, dict.get(name('Kids')));
    if (kids) for (let i = 0; i < kids.size(); i += 1) visit(kids.get(i), depth + 1);
  };
  visit(root, 0);
  return out;
}

/** Walk the AcroForm field tree; `visit` gets every node with its parent chain. @internal */
export function walkFields(
  context: PDFContext,
  fields: PDFArray | undefined,
  visit: (node: PDFDict, ref: PDFObject, terminal: boolean) => void,
): void {
  if (!fields) return;
  const seen = new Set<PDFDict>();
  const walk = (entry: PDFObject, depth: number): void => {
    const node = dictOf(context, entry);
    if (!node || seen.has(node) || depth > 64) return;
    seen.add(node);
    const kids = arrayOf(context, node.get(name('Kids')));
    let hasFieldKids = false;
    if (kids) {
      for (let i = 0; i < kids.size(); i += 1) {
        const kid = dictOf(context, kids.get(i));
        if (kid?.has(name('T'))) hasFieldKids = true;
      }
    }
    visit(node, entry, !hasFieldKids);
    if (kids && hasFieldKids) for (let i = 0; i < kids.size(); i += 1) walk(kids.get(i), depth + 1);
  };
  for (let i = 0; i < fields.size(); i += 1) walk(fields.get(i), 0);
}

/**
 * Finds the index of the page showing a form widget, from its /P entry or the pages' /Annots. The
 * pages are read on first need.
 *
 * @internal
 */
export function pageFinder(pdf: PDFDocument): (widget: PDFDict) => number | undefined {
  let byPage: Map<PDFObject, number> | undefined;
  let byAnnotation: Map<PDFObject, number> | undefined;
  return (widget) => {
    byPage ??= new Map(pdf.getPages().map((page, index) => [page.ref, index]));
    const pageRef = widget.get(name('P'));
    const index = pageRef && byPage.get(pageRef);
    if (index !== undefined) return index;
    if (!byAnnotation) {
      byAnnotation = new Map();
      for (const [at, page] of pdf.getPages().entries()) {
        for (const entry of page.node.Annots()?.asArray() ?? []) {
          if (!byAnnotation.has(entry)) byAnnotation.set(entry, at);
        }
      }
    }
    const ref = pdf.context.getObjectRef(widget);
    return byAnnotation.get(widget) ?? (ref && byAnnotation.get(ref));
  };
}
