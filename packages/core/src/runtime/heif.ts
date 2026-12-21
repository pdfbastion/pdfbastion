/** Telling apart the pictures in HEIF files: HEIC, AVIF. */

/**
 * The kind of a HEIF file, from the brands it says it follows. `mif1` alone says nothing of how the
 * picture is stored: it is most often HEIC.
 *
 * @internal
 */
export function heifFormat(bytes: Uint8Array): 'heic' | 'avif' | undefined {
  const ascii = (at: number): string => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (ascii(4) !== 'ftyp') return undefined;
  const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  const brands: string[] = [];
  // At 12, the version of the first brand.
  for (let at = 8; at + 4 <= Math.min(size, bytes.length, 256); at += at === 8 ? 8 : 4) {
    brands.push(ascii(at));
  }
  if (brands.some((brand) => /^avi[fs]$/.test(brand))) return 'avif';
  if (brands.some((brand) => /^(?:hei[cxms]|hev[cxms]|mif1|msf1)$/.test(brand))) return 'heic';
  return undefined;
}
