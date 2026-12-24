/**
 * Typed errors. Messages are English and meant for developers; applications
 * translate by `code`.
 */

/**
 * Stable error codes. Adding a code is a minor change; removing or renaming one is breaking.
 *
 * @public
 */
export const ERROR_CODES = [
  'INVALID_INPUT',
  'INVALID_ARGUMENT',
  'INVALID_RECIPE',
  'CORRUPT_FILE',
  'PASSWORD_REQUIRED',
  'WRONG_PASSWORD',
  'ENCRYPTION_UNSUPPORTED',
  'ENCRYPTION_CHOICE_REQUIRED',
  'UNSUPPORTED_OPERATION',
  'UNSUPPORTED_FEATURE',
  'PAGE_OUT_OF_RANGE',
  'FORM_FIELD_NOT_FOUND',
  'FORM_FIELD_EXISTS',
  'SIGNER_FAILED',
  'TIMESTAMP_FAILED',
  'LIMIT_EXCEEDED',
  'ABORTED',
  'WORKER_FAILED',
  'ENGINE_LOAD_FAILED',
  'INTERNAL',
] as const;

/** @public */
export type ErrorCode = (typeof ERROR_CODES)[number];

/** @public */
export interface PdfBastionErrorOptions {
  /** Machine-readable context, e.g. `{ page: 12, pageCount: 10 }`. Never file content. */
  readonly details?: Readonly<Record<string, unknown>>;
  readonly cause?: unknown;
}

/**
 * The only error type the library throws or rejects with.
 *
 * @public
 */
export class PdfBastionError extends Error {
  override readonly name = 'PdfBastionError';
  readonly code: ErrorCode;
  readonly details: Readonly<Record<string, unknown>>;

  constructor(code: ErrorCode, message: string, options: PdfBastionErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.code = code;
    this.details = options.details ?? {};
  }
}

/**
 * Type guard that also works across bundles/realms (worker results, duplicated copies of the
 * package), where `instanceof` fails.
 *
 * @public
 */
export function isPdfBastionError(error: unknown, code?: ErrorCode): error is PdfBastionError {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as { name?: unknown; code?: unknown };
  return (
    candidate.name === 'PdfBastionError' &&
    typeof candidate.code === 'string' &&
    (ERROR_CODES as readonly string[]).includes(candidate.code) &&
    (code === undefined || candidate.code === code)
  );
}
