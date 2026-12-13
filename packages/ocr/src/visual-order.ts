/**
 * Order of the characters on the page. PDF text is drawn from left to right, so right-to-left
 * words are written last letter first; PDF readers put them back in reading order.
 */

/** Hebrew, Arabic, Syriac, Thaana, N'Ko and their presentation forms. */
const RTL = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/;

/** Digits (with the marks inside a number) and letters of left-to-right scripts. */
const LTR_RUN =
  /[\p{N}\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]+(?:[.,:/'’-][\p{N}\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]+)*/gu;

function reverse(text: string): string {
  return [...text].reverse().join('');
}

/** A word as drawn, from left to right. @internal */
export function visualOrder(word: string): string {
  if (!RTL.test(word)) return word;
  // Reversing the runs first, then the whole word, leaves numbers and Latin words as they read.
  return reverse(word.replace(LTR_RUN, reverse));
}
