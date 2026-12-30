/** `toMarkdown()` through the public pipeline, on documents made here. */
import type { PDFRef } from '@cantoo/pdf-lib';
import {
  PDFArray,
  PDFDocument,
  type PDFFont,
  PDFName,
  type PDFPage,
  StandardFonts,
} from '@cantoo/pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { configure } from '../../../config.ts';
import { isPdfBastionError } from '../../../errors.ts';
import { fromMarkdown, pdf, runRecipe } from '../../../pipeline.ts';

beforeAll(() => {
  configure({ workers: { enabled: false } });
});
afterAll(() => {
  configure({ workers: { enabled: true } });
});

const LOREM =
  'The committee reads its long recommendations about international trade while the others wait outside in the garden for the end of the meeting';

interface Pen {
  readonly page: PDFPage;
  readonly text: (text: string, x: number, y: number, size?: number, bold?: boolean) => void;
  /** Lines of at most `width` points; gives the place of the next one. */
  readonly wrapped: (text: string, x: number, y: number, width: number) => number;
}

/** A page of 400 × 600 points; `y` from the top. */
async function drawing(...draws: readonly ((pen: Pen) => void)[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonts: Record<'plain' | 'bold', PDFFont> = {
    plain: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
  };
  for (const draw of draws) {
    const page = doc.addPage([400, 600]);
    const text: Pen['text'] = (value, x, y, size = 10, bold = false) => {
      page.drawText(value, { x, y: 600 - y, size, font: bold ? fonts.bold : fonts.plain });
    };
    const wrapped: Pen['wrapped'] = (value, x, y, width) => {
      let line = '';
      let at = y;
      for (const word of value.split(' ')) {
        const longer = line === '' ? word : `${line} ${word}`;
        if (fonts.plain.widthOfTextAtSize(longer, 10) > width) {
          text(line, x, at);
          at += 12;
          line = word;
        } else line = longer;
      }
      text(line, x, at);
      return at + 12;
    };
    draw({ page, text, wrapped });
  }
  return doc.save();
}

const drawn = async (...draws: readonly ((pen: Pen) => void)[]): Promise<string> =>
  pdf(await drawing(...draws)).toMarkdown();

describe('toMarkdown', () => {
  it('gives back the Markdown a document was made from', async () => {
    const source = `# Annual report

${LOREM}, with **bold words**, *italic ones* and a [link](https://example.com/a?b=1).

## Results

- First item
- ${LOREM}
  - Nested item
- Third item

1. Open the file
2. Close it

| Country | Sales |
| --- | --- |
| France | 1 200 |
| Spain | 900 |

Call \`save()\` at the end:

\`\`\`
if (a) {
  run(a);
}
\`\`\``;
    expect(await pdf(await fromMarkdown({ text: source }).save()).toMarkdown()).toBe(source);
  });

  it('reads columns one after the other', async () => {
    const markdown = await drawn(({ text, wrapped }) => {
      text('Two columns', 40, 40, 18);
      wrapped(`Left. ${LOREM}. ${LOREM}.`, 40, 70, 150);
      wrapped(`Right. ${LOREM}. ${LOREM}.`, 215, 70, 150);
    });
    expect(markdown).toBe(
      `# Two columns\n\nLeft. ${LOREM}. ${LOREM}.\n\nRight. ${LOREM}. ${LOREM}.`,
    );
  });

  it('puts words cut at the end of a line together', async () => {
    const markdown = await drawn(({ text }) => {
      text('A line that is long enough, and whose end is recom-', 40, 40);
      text('mended by the well-known committee of the whole city.', 40, 52);
    });
    expect(markdown).toBe(
      'A line that is long enough, and whose end is recommended by the well-known committee of the whole city.',
    );
  });

  it('reads a table drawn with lines, with an empty cell and a cell of two lines', async () => {
    const markdown = await drawn(({ page, text }) => {
      for (const y of [40, 60, 92, 112]) {
        page.drawLine({ start: { x: 40, y: 600 - y }, end: { x: 340, y: 600 - y } });
      }
      for (const x of [40, 140, 240, 340]) {
        page.drawLine({ start: { x, y: 560 }, end: { x, y: 488 } });
      }
      const rows = [
        ['Name', 'Role', 'Notes'],
        ['Ann', 'Chair', 'Opens it | closes it'],
        ['Bob', '', 'Writes'],
      ];
      rows.forEach((row, r) => {
        row.forEach((cell, c) => {
          text(cell, 45 + c * 100, [54, 74, 106][r] ?? 0, 10, r === 0);
        });
      });
      text('and leads', 45, 86);
    });
    expect(markdown).toBe(
      [
        '| Name | Role | Notes |',
        '| --- | --- | --- |',
        '| Ann and leads | Chair | Opens it \\| closes it |',
        '| Bob |  | Writes |',
      ].join('\n'),
    );
  });

  it('reads a table whose texts are only aligned, after a line that hides its columns', async () => {
    const markdown = await drawn(({ text }) => {
      text('The prices of this year, for all of our shops:', 40, 40);
      [
        ['Item', 'Price', 'Stock'],
        ['Pen', '1.20', '40'],
        ['White paper', '3.00', '12'],
        ['Ink', '7.50', '9'],
      ].forEach((row, r) => {
        row.forEach((cell, c) => {
          text(cell, 40 + c * 90, 60 + r * 14);
        });
      });
    });
    expect(markdown).toBe(
      'The prices of this year, for all of our shops:\n\n| Item | Price | Stock |\n| --- | --- | --- |\n| Pen | 1.20 | 40 |\n| White paper | 3.00 | 12 |\n| Ink | 7.50 | 9 |',
    );
  });

  it('joins pages, writes headers once and leaves page numbers out', async () => {
    const page =
      (n: number, body: string) =>
      ({ text, wrapped }: Pen): void => {
        text('ACME, 1 Main Street', 40, 25, 8);
        wrapped(body, 40, 80, 320);
        text(`Page ${n} of 3`, 180, 580, 8);
      };
    const markdown = await drawn(
      page(1, `${LOREM} and`),
      page(2, `then ${LOREM}.`),
      page(3, 'The end.'),
    );
    expect(markdown).toBe(`ACME, 1 Main Street\n\n${LOREM} and then ${LOREM}.\n\nThe end.`);
  });

  it('keeps the rows of a table that are the same at the top of each page', async () => {
    const rows = 120;
    const table = `| a | b |\n| --- | --- |\n${'| 0.00 | 1 |\n'.repeat(rows)}`;
    const markdown = await pdf(await fromMarkdown({ text: table }).save()).toMarkdown();
    expect(markdown.split('\n')).toHaveLength(rows + 2);
  });

  it('knows a page number inside a footer', async () => {
    const page =
      (n: number, body: string) =>
      ({ text, wrapped }: Pen): void => {
        wrapped(body, 40, 80, 320);
        text(`Report 2026, sheet ${n}`, 40, 580, 8);
      };
    const markdown = await drawn(page(4, 'One.'), page(5, 'Two.'), page(6, 'Three.'));
    expect(markdown).toBe('One.\n\nReport 2026, sheet 4\n\nTwo.\n\nThree.');
  });

  it('keeps pages that hold nothing but the same text', async () => {
    const draw = ({ text }: Pen): void => {
      text('Page left blank', 40, 40);
    };
    expect(await drawn(draw, draw, draw)).toBe(
      'Page left blank\n\nPage left blank\n\nPage left blank',
    );
  });

  it('writes signs of Markdown so that they stay text', async () => {
    const markdown = await drawn(({ text }) => {
      ['# not a title', '2024. Not an item', 'a * b * c, <b>, snake_case', '[a](b)'].forEach(
        (line, i) => {
          text(line, 40, 40 + i * 30);
        },
      );
    });
    expect(markdown.split('\n\n')).toEqual([
      '\\# not a title',
      '2024\\. Not an item',
      'a \\* b \\* c, \\<b>, snake_case',
      '[a\\](b)',
    ]);
  });

  it('takes bold lines alone for titles, and keeps slanted and turned texts', async () => {
    const markdown = await drawn(({ page, text, wrapped }) => {
      text('Introduction', 40, 40, 10, true);
      wrapped(`${LOREM}.`, 40, 60, 300);
      page.drawText('DRAFT', {
        x: 100,
        y: 200,
        size: 40,
        rotate: { type: 'degrees', angle: 45 } as never,
      });
      page.drawText('Side note', {
        x: 20,
        y: 200,
        rotate: { type: 'degrees', angle: 90 } as never,
      });
    });
    expect(markdown).toContain(`# Introduction\n\n${LOREM}.`);
    expect(markdown).toContain('DRAFT');
    expect(markdown).toContain('Side note');
  });

  it('is the same on a page displayed turned', async () => {
    const bytes = await fromMarkdown({ text: `# Title\n\n${LOREM}.\n\n- One\n- Two` }).save();
    const turned = await pdf(bytes).rotate({ degrees: 90 }).toMarkdown();
    expect(turned).toBe(await pdf(bytes).toMarkdown());
  });

  it('follows the tags of a document', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([400, 600]);
    const { context } = doc;
    const font = await doc.embedFont(StandardFonts.Helvetica);
    page.node.setFontDictionary(PDFName.of('F'), font.ref);
    // All in one size, and in another order than the one of the tags.
    const texts = ['Cell B', 'Cell A', 'Second', 'The title', 'First', 'Words with', 'a link.'];
    const operators = texts.map(
      (text, i) => `/X <</MCID ${i}>> BDC BT /F 10 Tf 40 ${500 - i * 40} Td (${text}) Tj ET EMC`,
    );
    page.node.set(PDFName.of('Contents'), context.register(context.stream(operators.join('\n'))));
    page.node.set(PDFName.of('StructParents'), context.obj(0));
    const parents: PDFRef[] = [];
    const root = context.nextRef();
    interface Node {
      readonly type: string;
      readonly children: readonly (Node | number)[];
    }
    const add = ({ type, children }: Node, parent: PDFRef): PDFRef => {
      const ref = context.nextRef();
      const kids = children.map((child) => {
        if (typeof child !== 'number') return add(child, ref);
        parents[child] = ref;
        return context.obj(child);
      });
      context.assign(
        ref,
        context.obj({ Type: 'StructElem', S: type, P: parent, Pg: page.ref, K: kids }),
      );
      return ref;
    };
    const tag = (type: string, ...children: (Node | number)[]): Node => ({ type, children });
    const top = add(
      tag(
        'Document',
        tag('H2', 3),
        tag('P', 5, tag('Link', 6)),
        tag('L', tag('LI', tag('LBody', 4)), tag('LI', tag('LBody', 2))),
        tag('Table', tag('TR', tag('TH', 1), tag('TH', 0)), tag('TR', tag('TD'), tag('TD', 7))),
      ),
      root,
    );
    page.node.set(
      PDFName.of('Contents'),
      context.register(
        context.stream(
          `${operators.join('\n')}\n/X <</MCID 7>> BDC BT /F 10 Tf 40 60 Td (Cell C) Tj ET EMC`,
        ),
      ),
    );
    const nums = PDFArray.withContext(context);
    nums.push(context.obj(0));
    nums.push(context.obj(parents));
    context.assign(
      root,
      context.obj({ Type: 'StructTreeRoot', K: [top], ParentTree: { Nums: nums } }),
    );
    doc.catalog.set(PDFName.of('StructTreeRoot'), root);
    doc.catalog.set(PDFName.of('MarkInfo'), context.obj({ Marked: true }));
    expect(await pdf(await doc.save()).toMarkdown()).toBe(
      '## The title\n\nWords with a link.\n\n- First\n- Second\n\n| Cell A | Cell B |\n| --- | --- |\n|  | Cell C |',
    );
  });

  it('is an output of recipes', async () => {
    const bytes = await fromMarkdown({ text: '# One\n\nText.' }).save();
    const recipe = {
      version: 2,
      inputs: [{ id: 'main', kind: 'pdf' }],
      steps: [],
      output: { kind: 'text', options: { format: 'markdown', pages: 'all' } },
    } as const;
    const options = { inputs: { main: bytes } };
    expect(await runRecipe(recipe, options)).toMatchObject({
      kind: 'text',
      text: '# One\n\nText.',
    });
    const both = { format: 'markdown', withPositions: true };
    const error: unknown = await runRecipe(
      { ...recipe, output: { kind: 'text', options: both } },
      options,
    ).catch((cause: unknown) => cause);
    expect(isPdfBastionError(error, 'INVALID_ARGUMENT')).toBe(true);
  });
});

describe('toTables', () => {
  const grid =
    (rows: readonly (readonly string[])[], top = 40) =>
    ({ page, text }: Pen): void => {
      const bottom = top + rows.length * 20;
      const width = (rows[0]?.length ?? 0) * 100;
      for (let y = top; y <= bottom; y += 20) {
        page.drawLine({ start: { x: 40, y: 600 - y }, end: { x: 40 + width, y: 600 - y } });
      }
      for (let x = 40; x <= 40 + width; x += 100) {
        page.drawLine({ start: { x, y: 600 - top }, end: { x, y: 600 - bottom } });
      }
      rows.forEach((row, r) => {
        row.forEach((cell, c) => {
          text(cell, 45 + c * 100, top + 14 + r * 20, 10, r === 0);
        });
      });
    };
  const prices = [
    ['Item', 'Price', 'Note'],
    ['Paper', '1 234,50', 'a | b * c'],
    ['Ink', '-3,00', ''],
  ];

  it('gives the text of the cells, without signs of Markdown, and the page', async () => {
    const people = [
      ['Name', 'Role'],
      ['Ann', 'Chair'],
    ];
    const bytes = await drawing(
      ({ text }) => {
        text('No table on this page.', 40, 40);
      },
      (pen) => {
        pen.text('Prices and people', 40, 30, 18);
        grid(prices)(pen);
        pen.text('A sentence between the two tables of this page, long enough.', 40, 130);
        grid(people, 160)(pen);
      },
    );
    const tables = [
      { page: 2, rows: prices },
      { page: 2, rows: people },
    ];
    expect(await pdf(bytes).toTables()).toEqual(tables);
    expect(await pdf(bytes).toTables({ pages: '1' })).toEqual([]);
    // The number of the page is that of the document, not of the selection.
    expect(await pdf(bytes).toTables({ pages: '2' })).toEqual(tables);
  });

  it('gives a table that goes on to the next page once', async () => {
    const more = [
      ['Item', 'Price', 'Note'],
      ['Pen', '2,00', 'blue'],
    ];
    const tables = await pdf(await drawing(grid(prices), grid(more))).toTables();
    expect(tables).toEqual([{ page: 1, rows: [...prices, ...more.slice(1)] }]);
  });

  it('follows the tags, and puts the lines of a cell together', async () => {
    const source = `| Country | Sales |\n| --- | --- |\n| **France** ${'and its islands '.repeat(5)}| [1 200](https://example.com) |`;
    const [table] = await pdf(await fromMarkdown({ text: source }).save()).toTables();
    expect(table?.rows).toEqual([
      ['Country', 'Sales'],
      [`France ${'and its islands '.repeat(5)}`.trim(), '1 200'],
    ]);
  });

  it('is an output of recipes, in workers too', async () => {
    const recipe = {
      version: 2,
      inputs: [{ id: 'main', kind: 'pdf' }],
      steps: [],
      output: { kind: 'tables', options: { pages: '1' } },
    } as const;
    const main = await drawing(grid(prices));
    for (const enabled of [false, true]) {
      configure({ workers: { enabled } });
      expect(await runRecipe(recipe, { inputs: { main } })).toEqual({
        kind: 'tables',
        tables: [{ page: 1, rows: prices }],
      });
    }
    configure({ workers: { enabled: false } });
    const bad = pdf(main).toTables({ page: 1 } as never);
    await expect(bad).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });
});
