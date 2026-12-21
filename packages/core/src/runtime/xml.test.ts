import { isPdfBastionError } from '@pdfbastion/core';
import { describe, expect, it } from 'vitest';

import { elements, escapeXml, parseXml, textContent } from './xml.ts';

describe('parseXml', () => {
  it('reads elements, attributes, text, entities, CDATA and comments', () => {
    const root = parseXml(
      `\uFEFF<?xml version="1.0"?>\r\n<!-- c --><x:Root xmlns:x="u" a="1 &lt; 2" B='"q"'>` +
        `<x:child/>a &amp; b&#10;&#x1F600;<![CDATA[<raw> & ]]><!-- <no/> --></x:Root>\n`,
    );
    expect(root.name).toBe('root');
    expect(root.attributes.get('a')).toBe('1 < 2');
    expect(root.attributes.get('b')).toBe('"q"');
    expect(elements(root, 'child')).toHaveLength(1);
    expect(textContent(root)).toBe('a & b\n😀<raw> & ');
  });

  it.each([
    ['a document type', '<!DOCTYPE x [<!ENTITY a "b">]><x>&a;</x>', 'document type'],
    ['an external entity', '<!DOCTYPE x SYSTEM "http://example.com/x.dtd"><x/>', 'document type'],
    ['an unknown entity', '<x>&nbsp;</x>', 'unknown entity'],
    ['a lone ampersand', '<x>a & b</x>', 'unknown entity'],
    ['an invalid character number', '<x>&#xD800;</x>', 'unknown entity'],
    ['mismatched tags', '<a><b></a></b>', 'mismatched'],
    ['a missing end', '<a><b></b>', 'ends too early'],
    ['an empty text', '', 'ends too early'],
    ['two roots', '<a/><b/>', 'more than one root'],
    ['text around the root', 'hello', 'outside the root'],
    ['a malformed tag', '<a b=c/>', 'malformed'],
    ['an endless comment', '<a><!-- </a>', 'without an end'],
    ['deep nesting', '<a>'.repeat(101), 'too deep'],
  ])('refuses %s', (_, xml, message) => {
    let error: unknown;
    try {
      parseXml(xml);
    } catch (cause) {
      error = cause;
    }
    expect(isPdfBastionError(error) && error.code).toBe('INVALID_ARGUMENT');
    expect(String(error)).toContain(message);
  });

  it('takes a time proportional to the size of hostile text', () => {
    const start = performance.now();
    for (const text of [' '.repeat(500_000), '&'.repeat(500_000), '<a '.repeat(150_000)]) {
      expect(() => parseXml(`<x ${text}`)).toThrow();
      expect(() => parseXml(`<x>${text}`)).toThrow();
    }
    expect(performance.now() - start).toBeLessThan(5000);
  });

  it('reads back what escapeXml writes', () => {
    const text = `<a b="c">&amp; ' é 日本 😀`;
    expect(textContent(parseXml(`<x>${escapeXml(text)}</x>`))).toBe(text);
    expect(escapeXml('a\u0000\u0007b\ud800')).toBe('ab�');
  });

  it('reads the files of other formats, when asked', () => {
    const text =
      '<!DOCTYPE a [<!ENTITY b "]>">]><a x:keep="1" x:drop="2" xmlns:x="y">&b;&amp;c</a>';
    const root = parseXml(text, { skipDoctype: true, keepAttribute: (_, name) => name === 'keep' });
    expect([[...root.attributes], root.children]).toEqual([[['keep', '1']], ['&c']]);
    expect(() => parseXml('<a>', { label: 'The file', code: 'INVALID_INPUT' })).toThrow(
      expect.objectContaining({
        code: 'INVALID_INPUT',
        message: expect.stringMatching(/^The file/) as string,
      }),
    );
  });
});
