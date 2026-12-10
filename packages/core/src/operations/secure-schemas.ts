/**
 * Argument schemas of the operations implemented by `@pdfbastion/secure` (recipe/JSON form, after
 * `$secret` references are resolved). They live in core, next to the other official schemas, and
 * reach the plugin through `@pdfbastion/core/internal`.
 */
import * as z from 'zod/mini';

type Opt<T> = T | undefined;

/** @internal */
export interface SecureArgsMap {
  protect: {
    userPassword?: Opt<string>;
    ownerPassword?: Opt<string>;
    permissions?: Opt<{
      print?: Opt<boolean | 'low-resolution'>;
      copy?: Opt<boolean>;
      modify?: Opt<boolean>;
      annotate?: Opt<boolean>;
      fillForms?: Opt<boolean>;
      assemble?: Opt<boolean>;
      accessibility?: Opt<boolean>;
    }>;
    algorithm?: Opt<'aes-256' | 'aes-128'>;
  };
  unlock: Record<string, never>;
  sanitize: {
    metadata?: Opt<boolean>;
    javascript?: Opt<boolean>;
    embeddedFiles?: Opt<boolean>;
    hiddenLayers?: Opt<boolean>;
    formActions?: Opt<boolean>;
    links?: Opt<boolean>;
    thumbnails?: Opt<boolean>;
    privateData?: Opt<boolean>;
  };
}
/** @internal */
export type SecureOp = keyof SecureArgsMap;
/** @internal */
export type SecureArgs<K extends SecureOp> = SecureArgsMap[K];

/** Passwords are encoded as UTF-8 for AES-256 (ISO 32000-2 §7.6.4.3.3), truncated at 127 bytes. */
const password = z.string().check(
  z.refine((value) => new TextEncoder().encode(value).length <= 127, {
    message: 'Passwords are limited to 127 bytes (UTF-8).',
  }),
);
const flag = z.optional(z.boolean());
// eslint-disable-next-line no-control-regex -- the Latin-1 range is the point
const latin1 = (value: string): boolean => /^[\u0000-\u00ff]*$/.test(value);

/** @internal */
export const secureSchemas: { readonly [K in SecureOp]: z.core.$ZodType<SecureArgsMap[K]> } = {
  protect: z
    .strictObject({
      userPassword: z.optional(password),
      ownerPassword: z.optional(password.check(z.minLength(1))),
      permissions: z.optional(
        z.strictObject({
          print: z.optional(z.union([z.boolean(), z.literal('low-resolution')])),
          copy: flag,
          modify: flag,
          annotate: flag,
          fillForms: flag,
          assemble: flag,
          accessibility: flag,
        }),
      ),
      algorithm: z.optional(z.enum(['aes-256', 'aes-128'])),
    })
    .check(
      z.refine((args) => !!args.userPassword || !!args.ownerPassword || !!args.permissions, {
        message: 'Give a userPassword, an ownerPassword or permissions: nothing to protect.',
      }),
      z.refine(
        (args) =>
          args.algorithm !== 'aes-128' ||
          [args.userPassword, args.ownerPassword].every((p) => p === undefined || latin1(p)),
        { message: 'AES-128 passwords may only use Latin-1 characters: use AES-256.' },
      ),
      z.refine(
        (args) => args.ownerPassword === undefined || args.ownerPassword !== args.userPassword,
        {
          message:
            'ownerPassword must differ from userPassword: with the same password, readers get full access and the permissions are not enforced.',
        },
      ),
    ),
  unlock: z.strictObject({}),
  sanitize: z.strictObject({
    metadata: flag,
    javascript: flag,
    embeddedFiles: flag,
    hiddenLayers: flag,
    formActions: flag,
    links: flag,
    thumbnails: flag,
    privateData: flag,
  }),
};
