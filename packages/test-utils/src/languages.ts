/** URL of a Tesseract language file, once `pnpm ocr:languages` has downloaded it. */
export function languageUrl(language: 'ara' | 'fra'): URL {
  return new URL(`../languages/${language}.traineddata`, import.meta.url);
}
