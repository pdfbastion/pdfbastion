/**
 * A text to lay out, whatever it was written in: blocks one under the other, made of runs of text.
 */

/** Text in one style. A line break is a run of its own. @internal */
export interface Run {
  readonly text: string;
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly strike?: boolean;
  readonly code?: boolean;
  /** Address of a link. */
  readonly href?: string;
  /** Go to the next line; `text` is empty. */
  readonly lineBreak?: true;
}

/** @internal */
export type Align = 'left' | 'center' | 'right';

/** @internal */
export type Block =
  | { readonly type: 'heading'; readonly level: number; readonly runs: readonly Run[] }
  | { readonly type: 'paragraph'; readonly runs: readonly Run[] }
  /** Lines kept as they are, in the font of code, on a gray background. */
  | { readonly type: 'code'; readonly text: string }
  | { readonly type: 'quote'; readonly blocks: readonly Block[] }
  | {
      readonly type: 'list';
      /** Number of the first item; `undefined` for a list with bullets. */
      readonly start: number | undefined;
      readonly items: readonly ListItem[];
      /** No space between the items. */
      readonly tight: boolean;
    }
  | {
      readonly type: 'table';
      readonly align: readonly Align[];
      /** The first one is the header. Cells of runs. */
      readonly rows: readonly (readonly (readonly Run[])[])[];
    }
  | { readonly type: 'image'; readonly address: string; readonly text: string }
  | { readonly type: 'rule' };

/** @internal */
export interface ListItem {
  readonly blocks: readonly Block[];
  /** For an item of a task list: whether it is done. */
  readonly done?: boolean;
}

/** The address of every image, once. @internal */
export function imagesOf(
  blocks: readonly Block[],
  found: Set<string> = new Set<string>(),
): Set<string> {
  for (const block of blocks) {
    if (block.type === 'image') found.add(block.address);
    else if (block.type === 'quote') imagesOf(block.blocks, found);
    else if (block.type === 'list') for (const item of block.items) imagesOf(item.blocks, found);
  }
  return found;
}
