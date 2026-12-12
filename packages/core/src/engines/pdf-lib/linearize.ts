/**
 * Writes a document as a linearized PDF (ISO 32000-1, Annex F): the first page comes first, with
 * what it needs, and hint tables say where the other pages are. Loaded on first use.
 *
 * Objects are sorted into sections the way qpdf does, because `qpdf --check-linearization` is what
 * our tests measure the result with. Section numbers below are those of the specification.
 */
import {
  PDFArray,
  PDFDict,
  type PDFDocument,
  PDFHexString,
  type PDFName,
  PDFNull,
  PDFNumber,
  type PDFObject,
  PDFPageLeaf,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
} from '@cantoo/pdf-lib';

import { name, nameOf } from './objects.ts';
import { collectGarbage } from './pages.ts';

const INHERITED = ['Resources', 'MediaBox', 'CropBox', 'Rotate'].map(name);
/** Catalog entries a reader needs before the first page. */
const OPENING = new Set(['ViewerPreferences', 'PageMode', 'Threads', 'OpenAction', 'AcroForm']);
const TYPE = name('Type');
const PARENT = name('Parent');
const KIDS = name('Kids');
const THUMB = name('Thumb');
const LENGTH = name('Length');
const OUTLINES = name('Outlines');
const CONTENTS = name('Contents');

const encoder = new TextEncoder();
const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);
const least = (values: readonly number[]): number =>
  values.reduce((a, b) => Math.min(a, b), values[0] ?? 0);
const most = (values: readonly number[]): number => values.reduce((a, b) => Math.max(a, b), 0);
/** Bits needed to write any number up to `value`. */
const bitsFor = (value: number): number => (value === 0 ? 0 : Math.floor(Math.log2(value)) + 1);

/** Big-endian bit stream of the hint tables. */
class BitWriter {
  readonly bytes: number[] = [];
  #current = 0;
  #count = 0;

  write(value: number, bits: number): void {
    for (let i = bits - 1; i >= 0; i -= 1) {
      this.#current = (this.#current << 1) | (Math.floor(value / 2 ** i) % 2);
      this.#count += 1;
      if (this.#count === 8) {
        this.bytes.push(this.#current);
        this.#current = 0;
        this.#count = 0;
      }
    }
  }

  /** One number per entry, then up to the next whole byte. */
  column(values: readonly number[], bits: number): void {
    for (const value of values) this.write(value, bits);
    while (this.#count !== 0) this.write(0, 1);
  }
}

/**
 * The pages in order. Each gets the attributes it inherits from the page tree, and is listed once:
 * the order of the file depends on both.
 */
function preparePages(pdf: PDFDocument): PDFRef[] {
  const { context } = pdf;
  const pages: PDFRef[] = [];
  const seen = new Set<PDFDict>();
  const visit = (node: PDFDict, inherited: ReadonlyMap<PDFName, PDFObject>): void => {
    if (seen.has(node)) return;
    seen.add(node);
    const attributes = new Map(inherited);
    for (const key of INHERITED) {
      const value = node.get(key);
      if (value === undefined) continue;
      // Shared by every page below: as an object of its own, it is written once.
      const own = value instanceof PDFDict || value instanceof PDFArray;
      attributes.set(key, own ? context.register(value) : value);
      node.delete(key);
    }
    const kids = node.lookupMaybe(KIDS, PDFArray);
    for (let i = 0; kids && i < kids.size(); i += 1) {
      const kid = context.lookup(kids.get(i));
      if (!(kid instanceof PDFDict)) continue;
      if (!(kid instanceof PDFPageLeaf)) {
        visit(kid, attributes);
        continue;
      }
      let page = kid;
      let ref = kids.get(i);
      if (!(ref instanceof PDFRef) || seen.has(kid)) {
        page = PDFPageLeaf.fromMapWithContext(new Map(kid.entries()), context, false);
        ref = context.register(page);
        kids.set(i, ref);
      }
      seen.add(page);
      for (const [key, value] of attributes) if (!page.has(key)) page.set(key, value);
      pages.push(ref as PDFRef);
    }
  };
  visit(pdf.catalog.Pages(), new Map());
  return pages;
}

/** Who needs an object. */
interface Users {
  root: boolean;
  outlines: boolean;
  opening: boolean;
  /** Indexes of the pages that use it. */
  readonly pages: number[];
  readonly thumbnails: number[];
  others: number;
}

type Found = (ref: PDFRef) => void;

/**
 * Report the objects `start` leads to, without entering other pages. `thumbnail` gets those only a
 * page's thumbnail leads to.
 */
function reach(
  pdf: PDFDocument,
  start: PDFObject,
  found: Found,
  thumbnail?: (start: PDFObject) => void,
): void {
  const seen = new Set<PDFRef>();
  const stack: PDFObject[] = [start];
  while (stack.length > 0) {
    const item = stack.pop();
    let value = item;
    if (item instanceof PDFRef) {
      if (seen.has(item)) continue;
      value = pdf.context.lookup(item);
      if (value === undefined) continue;
    }
    const isPage = value instanceof PDFDict && nameOf(pdf.context, value.get(TYPE)) === 'Page';
    if (isPage && item !== start) continue;
    if (item instanceof PDFRef) {
      seen.add(item);
      found(item);
    }
    if (value instanceof PDFArray) {
      for (let i = value.size() - 1; i >= 0; i -= 1) stack.push(value.get(i));
    } else if (value instanceof PDFDict || value instanceof PDFStream) {
      const entries = (value instanceof PDFStream ? value.dict : value).entries();
      for (const [key, entry] of entries.reverse()) {
        // The length of a stream is written in its dictionary.
        if (value instanceof PDFStream && key === LENGTH) continue;
        if (isPage && key === PARENT) continue;
        if (isPage && key === THUMB) thumbnail?.(entry);
        else stack.push(entry);
      }
    }
  }
}

/** The objects of each section, in the order they are written. */
interface Sections {
  /** 4: the catalog and what a reader needs to open the file. */
  readonly opening: PDFRef[];
  /** 6: the first page and what it uses. */
  readonly first: PDFRef[];
  /** 7: each other page with what only it uses. */
  readonly pages: PDFRef[][];
  /** 8: what several of the other pages share. */
  readonly shared: PDFRef[];
  /** 9 */
  readonly rest: PDFRef[];
  readonly outlines: PDFRef[];
  /** For each page, the objects of sections 6 and 8 it uses, as indexes in these two together. */
  readonly sharedByPage: number[][];
}

function sortObjects(pdf: PDFDocument, root: PDFRef, pages: readonly PDFRef[]): Sections {
  const { context } = pdf;
  const { Info: info, Encrypt: encrypt } = context.trailerInfo;
  const users = new Map<PDFRef, Users>();
  const usersOf = (ref: PDFRef): Users => {
    let entry = users.get(ref);
    if (!entry) {
      entry = {
        root: false,
        outlines: false,
        opening: false,
        pages: [],
        thumbnails: [],
        others: 0,
      };
      users.set(ref, entry);
    }
    return entry;
  };
  const byPage = pages.map((page, index) => {
    const used: PDFRef[] = [];
    reach(
      pdf,
      page,
      (ref) => {
        used.push(ref);
        usersOf(ref).pages.push(index);
      },
      (thumbnail) => {
        reach(pdf, thumbnail, (ref) => usersOf(ref).thumbnails.push(index));
      },
    );
    return used;
  });
  for (const [key, value] of pdf.catalog.entries()) {
    const entry = key.decodeText();
    reach(pdf, value, (ref) => {
      const user = usersOf(ref);
      if (OPENING.has(entry)) user.opening = true;
      else if (key === OUTLINES) user.outlines = true;
      else user.others += 1;
    });
  }
  usersOf(root).root = true;
  if (info) reach(pdf, info, (ref) => (usersOf(ref).others += 1));
  if (encrypt instanceof PDFRef) usersOf(encrypt).opening = true;

  const opening: PDFRef[] = [root];
  const outlines: PDFRef[] = [];
  const own: PDFRef[] = [];
  const firstShared: PDFRef[] = [];
  const pageOwned = new Set<PDFRef>();
  const shared: PDFRef[] = [];
  const thumbnails: PDFRef[][] = pages.map(() => []);
  const sharedThumbnails: PDFRef[] = [];
  const others: PDFRef[] = [];
  for (const [ref, user] of users) {
    const otherPages = user.pages.length - (user.pages[0] === 0 ? 1 : 0);
    const elsewhere = user.others + user.thumbnails.length;
    if (user.root) continue;
    if (user.outlines) outlines.push(ref);
    else if (user.opening) opening.push(ref);
    else if (user.pages[0] === 0) (otherPages + elsewhere === 0 ? own : firstShared).push(ref);
    else if (otherPages === 1 && elsewhere === 0) pageOwned.add(ref);
    else if (otherPages > 1) shared.push(ref);
    else if (user.thumbnails.length === 1 && user.others === 0) {
      thumbnails[user.thumbnails[0] ?? 0]?.push(ref);
    } else if (user.thumbnails.length > 1) sharedThumbnails.push(ref);
    else others.push(ref);
  }
  // The outline dictionary first.
  const outline = pdf.catalog.get(OUTLINES);
  outlines.sort((a, b) => Number(b === outline) - Number(a === outline));
  const outlinesFirst = nameOf(context, pdf.catalog.get(name('PageMode'))) === 'UseOutlines';

  const first = [...own, ...firstShared, ...(outlinesFirst ? outlines : [])];
  // Pages nothing in the page tree leads to, such as templates, and what only they use.
  const unknown = context
    .enumerateIndirectObjects()
    .map(([ref]) => ref)
    .filter((ref) => !users.has(ref));
  const index = new Map([...first, ...shared].map((ref, i) => [ref, i]));
  const uses = (user: Users | undefined): number =>
    user === undefined
      ? 0
      : user.pages.length +
        user.thumbnails.length +
        user.others +
        Number(user.opening) +
        Number(user.outlines);
  return {
    opening,
    first,
    pages: byPage.slice(1).map((used) => used.filter((ref) => pageOwned.has(ref))),
    shared,
    rest: [
      ...thumbnails.flat(),
      ...sharedThumbnails,
      ...(outlinesFirst ? [] : outlines),
      ...others,
      ...unknown,
    ],
    outlines,
    sharedByPage: byPage.map((used, page) =>
      page === 0
        ? []
        : used.flatMap((ref) => {
            const at = index.get(ref);
            return at !== undefined && uses(users.get(ref)) > 1 ? [at] : [];
          }),
    ),
  };
}

const hex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** Writes objects with their new numbers, encrypted when the document is protected. */
class ObjectWriter {
  readonly #pdf: PDFDocument;
  readonly #numbers: ReadonlyMap<PDFRef, number>;

  constructor(pdf: PDFDocument, numbers: ReadonlyMap<PDFRef, number>) {
    this.#pdf = pdf;
    this.#numbers = numbers;
  }

  /** A copy with the new numbers, and its strings through `encrypt`. */
  renumber(object: PDFObject, encrypt?: (bytes: Uint8Array) => Uint8Array): PDFObject {
    const { context } = this.#pdf;
    if (object instanceof PDFRef) {
      const number = this.#numbers.get(object);
      return number === undefined ? PDFNull : PDFRef.of(number);
    }
    if (object instanceof PDFArray) {
      const copy = PDFArray.withContext(context);
      for (const item of object.asArray()) copy.push(this.renumber(item, encrypt));
      return copy;
    }
    if (object instanceof PDFDict) {
      const copy = PDFDict.withContext(context);
      const signature = object.has(name('ByteRange'));
      for (const [key, value] of object.entries()) {
        // The value of a signature is never encrypted.
        copy.set(key, this.renumber(value, signature && key === CONTENTS ? undefined : encrypt));
      }
      return copy;
    }
    if (encrypt && (object instanceof PDFString || object instanceof PDFHexString)) {
      return PDFHexString.of(hex(encrypt(object.asBytes())));
    }
    return object;
  }

  bytes(object: Pick<PDFObject, 'sizeInBytes' | 'copyBytesInto'>): Uint8Array {
    const out = new Uint8Array(object.sizeInBytes());
    object.copyBytesInto(out, 0);
    return out;
  }

  /** The whole object, in pieces. */
  write(number: number, object: PDFObject, encrypted = true): Uint8Array[] {
    const encrypt = encrypted ? this.#pdf.context.security?.getEncryptFn(number, 0) : undefined;
    const start = encoder.encode(`${number} 0 obj\n`);
    if (!(object instanceof PDFStream)) {
      const body = this.bytes(this.renumber(object, encrypt));
      return [start, body, encoder.encode('\nendobj\n')];
    }
    const contents = object.getContents();
    const data = encrypt ? encrypt(contents) : contents;
    const dict = this.renumber(object.dict, encrypt) as PDFDict;
    dict.set(LENGTH, PDFNumber.of(data.length));
    return [
      start,
      this.bytes(dict),
      encoder.encode('\nstream\n'),
      data,
      encoder.encode('\nendstream\nendobj\n'),
    ];
  }
}

const size = (pieces: readonly Uint8Array[]): number => sum(pieces.map((piece) => piece.length));

function join(pieces: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(size(pieces));
  let offset = 0;
  for (const piece of pieces) {
    out.set(piece, offset);
    offset += piece.length;
  }
  return out;
}

interface HintInput {
  readonly sections: Sections;
  readonly numbers: ReadonlyMap<PDFRef, number>;
  readonly length: (ref: PDFRef) => number;
  /** Position of an object in the file, as if the hint stream were not in it. */
  readonly offset: (ref: PDFRef) => number;
}

/** The three hint tables: pages, shared objects, outlines. */
function hintTables({ sections, numbers, length, offset }: HintInput): {
  data: Uint8Array;
  shared: number;
  outlines: number | undefined;
} {
  const { first, pages, shared, outlines, sharedByPage } = sections;
  const bits = new BitWriter();
  const number = (ref: PDFRef | undefined): number => (ref && numbers.get(ref)) ?? 0;
  const at = (ref: PDFRef | undefined): number => (ref ? offset(ref) : 0);

  const groups = [first, ...pages];
  const counts = groups.map((group) => group.length);
  const lengths = groups.map((group) => sum(group.map(length)));
  const [minCount, minLength] = [least(counts), least(lengths)];
  const countBits = bitsFor(most(counts) - minCount);
  const lengthBits = bitsFor(most(lengths) - minLength);
  const referenceBits = bitsFor(most(sharedByPage.map((list) => list.length)));
  const identifierBits = bitsFor(first.length + shared.length);
  bits.write(minCount, 32);
  bits.write(at(first[0]), 32);
  bits.write(countBits, 16);
  bits.write(minLength, 32);
  bits.write(lengthBits, 16);
  // Where the content stream starts is left at 0, and its length is that of the page, as Acrobat
  // and qpdf write them.
  bits.write(0, 32);
  bits.write(0, 16);
  bits.write(0, 32);
  bits.write(lengthBits, 16);
  bits.write(referenceBits, 16);
  bits.write(identifierBits, 16);
  bits.write(0, 16);
  bits.write(4, 16);
  const lengthDeltas = lengths.map((value) => value - minLength);
  bits.column(
    counts.map((value) => value - minCount),
    countBits,
  );
  bits.column(lengthDeltas, lengthBits);
  bits.column(
    sharedByPage.map((list) => list.length),
    referenceBits,
  );
  bits.column(sharedByPage.flat(), identifierBits);
  bits.column(lengthDeltas, lengthBits);

  const sharedAt = bits.bytes.length;
  const sizes = [...first, ...shared].map(length);
  const minSize = least(sizes);
  const sizeBits = bitsFor(most(sizes) - minSize);
  bits.write(number(shared[0]), 32);
  bits.write(at(shared[0]), 32);
  bits.write(first.length, 32);
  bits.write(sizes.length, 32);
  bits.write(0, 16);
  bits.write(minSize, 32);
  bits.write(sizeBits, 16);
  bits.column(
    sizes.map((value) => value - minSize),
    sizeBits,
  );
  // No object has a signature (MD5).
  bits.column(
    sizes.map(() => 0),
    1,
  );

  const outlinesAt = bits.bytes.length;
  if (outlines.length > 0) {
    bits.write(number(outlines[0]), 32);
    bits.write(at(outlines[0]), 32);
    bits.write(outlines.length, 32);
    bits.write(sum(outlines.map(length)), 32);
  }
  return {
    data: Uint8Array.from(bits.bytes),
    shared: sharedAt,
    outlines: outlines.length > 0 ? outlinesAt : undefined,
  };
}

/** A number in a field of fixed width: the values are only known once everything has a place. */
const field = (value: number): string => String(value).padEnd(10, ' ');
const entry = (offset: number): string => `${String(offset).padStart(10, '0')} 00000 n \n`;

/**
 * The linearized file. The document must have its embedded files flushed and at least one page; it
 * is changed, and only good for this.
 *
 * @internal
 */
export function linearize(pdf: PDFDocument): Uint8Array {
  const { context, catalog } = pdf;
  // Written directly in each stream: the objects that held them are no longer needed.
  for (const [, object] of context.enumerateIndirectObjects()) {
    if (object instanceof PDFStream) object.dict.delete(LENGTH);
  }
  const pages = preparePages(pdf);
  const outlines = catalog.get(OUTLINES);
  if (outlines instanceof PDFDict) catalog.set(OUTLINES, context.register(outlines));
  const { trailerInfo } = context;
  if (trailerInfo.Info instanceof PDFDict) trailerInfo.Info = context.register(trailerInfo.Info);
  collectGarbage(pdf);
  const root = trailerInfo.Root as PDFRef;
  const encryption = trailerInfo.Encrypt;
  const sections = sortObjects(pdf, root, pages);

  // The second half of the file has the first numbers, so each half has one run of them.
  const { opening, first, shared, rest } = sections;
  const later = [...sections.pages.flat(), ...shared, ...rest];
  const numbers = new Map<PDFRef, number>();
  let next = 1;
  const assign = (refs: readonly PDFRef[]): void => {
    for (const ref of refs) numbers.set(ref, next++);
  };
  assign(later);
  const parametersNumber = next++;
  assign(opening);
  const hintNumber = next++;
  assign(first);
  const count = next;

  const writer = new ObjectWriter(pdf, numbers);
  const written = new Map<PDFRef, Uint8Array[]>();
  const lengths = new Map<PDFRef, number>();
  for (const [ref, number] of numbers) {
    const pieces = writer.write(number, context.lookup(ref) ?? PDFNull, ref !== encryption);
    written.set(ref, pieces);
    lengths.set(ref, size(pieces));
  }
  const length = (ref: PDFRef): number => lengths.get(ref) ?? 0;

  const offsets = new Map<PDFRef, number>();
  const hintStream = (shift: number): Uint8Array[] => {
    const tables = hintTables({
      sections,
      numbers,
      length,
      offset: (ref) => (offsets.get(ref) ?? 0) - shift,
    });
    const dict = context.obj({ S: tables.shared });
    if (tables.outlines !== undefined) dict.set(name('O'), PDFNumber.of(tables.outlines));
    return writer.write(hintNumber, PDFRawStream.of(dict, tables.data));
  };
  const hintLength = size(hintStream(0));

  const trailerEntry = (key: 'Root' | 'Info' | 'Encrypt' | 'ID'): string => {
    const value = trailerInfo[key];
    const direct = key === 'ID' && value ? context.lookup(value) : value;
    return direct ? ` /${key} ${writer.renumber(direct).toString()}` : '';
  };
  const header = [writer.bytes(context.header), encoder.encode('\n')];
  const parameters = (end: number, hint: number, firstEnd: number, table: number): Uint8Array =>
    encoder.encode(
      `${parametersNumber} 0 obj\n<< /Linearized 1 /L ${field(end)} /H [ ${field(hint)} ${field(hintLength)} ] /O ${numbers.get(pages[0] as PDFRef) ?? 0} /E ${field(firstEnd)} /N ${pages.length} /T ${field(table)} >>\nendobj\n`,
    );
  const firstTable = (at: readonly number[], previous: number): Uint8Array =>
    encoder.encode(
      `xref\n${parametersNumber} ${at.length}\n${at.map(entry).join('')}trailer\n<< /Size ${count}${trailerEntry('Root')}${trailerEntry('Info')}${trailerEntry('Encrypt')}${trailerEntry('ID')} /Prev ${field(previous)} >>\nstartxref\n0\n%%EOF\n`,
    );

  // Everything above has a known length: give each object its place.
  const parametersAt = size(header);
  const firstTableAt = parametersAt + parameters(0, 0, 0, 0).length;
  let position =
    firstTableAt + firstTable(Array<number>(count - parametersNumber).fill(0), 0).length;
  const place = (refs: readonly PDFRef[]): void => {
    for (const ref of refs) {
      offsets.set(ref, position);
      position += length(ref);
    }
  };
  place(opening);
  const hintAt = position;
  position += hintLength;
  place(first);
  const firstEnd = position;
  place(later);

  const mainTableAt = position;
  const mainHeading = `xref\n0 ${parametersNumber}`;
  const at = (refs: readonly PDFRef[]): number[] => refs.map((ref) => offsets.get(ref) ?? 0);
  const mainTable = encoder.encode(
    `${mainHeading}\n0000000000 65535 f \n${at(later).map(entry).join('')}trailer\n<< /Size ${parametersNumber}${trailerEntry('ID')} >>\nstartxref\n${firstTableAt}\n%%EOF\n`,
  );
  const pieces = (refs: readonly PDFRef[]): Uint8Array[] =>
    refs.flatMap((ref) => written.get(ref) ?? []);
  return join([
    ...header,
    parameters(
      mainTableAt + mainTable.length,
      hintAt,
      firstEnd,
      // The white space before the first entry of the table.
      mainTableAt + mainHeading.length,
    ),
    firstTable([parametersAt, ...at(opening), hintAt, ...at(first)], mainTableAt),
    ...pieces(opening),
    ...hintStream(hintLength),
    ...pieces(first),
    ...pieces(later),
    mainTable,
  ]);
}
