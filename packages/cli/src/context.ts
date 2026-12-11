/**
 * What a command receives.
 */
import type { PdfBastionWarning } from '@pdfbastion/core';

import type { CliIo } from './io.ts';

/** @internal */
export interface CommandContext {
  readonly io: CliIo;
  /** Print a line to stdout unless `--quiet`. */
  readonly report: (line: string) => void;
  readonly onWarning: (warning: PdfBastionWarning) => void;
}

/** @internal */
export interface Command {
  readonly name: string;
  readonly summary: string;
  readonly help: string;
  run(args: readonly string[], context: (quiet: boolean) => CommandContext): Promise<void>;
}
