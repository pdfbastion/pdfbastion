/** The part of `markdown-it` used here. The package has no types. */
declare module 'markdown-it' {
  export interface Token {
    readonly type: string;
    readonly tag: string;
    readonly attrs: readonly (readonly [string, string])[] | null;
    readonly content: string;
    readonly children: readonly Token[] | null;
    /** Depth in the document. */
    readonly level: number;
    readonly hidden: boolean;
  }
  export default class MarkdownIt {
    constructor(options?: { readonly html?: boolean; readonly maxNesting?: number });
    parse(text: string, environment: object): Token[];
  }
}
