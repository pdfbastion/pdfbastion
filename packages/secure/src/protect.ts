/**
 * `protect`: encrypt the document with pdf-lib (ADR 0002). AES-256 (revision 6) by default, AES-128
 * on request; RC4 is never written.
 */
import type { OperationContext, OperationImplementation } from '@pdfbastion/core';
import type { SecureArgs } from '@pdfbastion/core/internal';
import type { PdfLibDocument } from '@pdfbastion/core/internal/pdf-lib';

type Permissions = NonNullable<SecureArgs<'protect'>['permissions']>;

/** A random owner password: without one, permissions could not be changed by anyone. */
function randomPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Our permission names to pdf-lib's; a permission not given is allowed. */
function userPermissions(permissions: Permissions = {}) {
  const print = permissions.print ?? true;
  return {
    printing:
      print === 'low-resolution'
        ? ('lowResolution' as const)
        : print
          ? ('highResolution' as const)
          : false,
    copying: permissions.copy ?? true,
    modifying: permissions.modify ?? true,
    annotating: permissions.annotate ?? true,
    fillingForms: permissions.fillForms ?? true,
    documentAssembly: permissions.assemble ?? true,
    contentAccessibility: permissions.accessibility ?? true,
  };
}

/** @internal */
export const protect: OperationImplementation = {
  run: (ctx, raw) => {
    const { doc } = ctx as OperationContext<PdfLibDocument>;
    const args = raw as SecureArgs<'protect'>;
    doc.pdf.encrypt({
      userPassword: args.userPassword ?? '',
      ownerPassword: args.ownerPassword ?? randomPassword(),
      permissions: userPermissions(args.permissions),
      algorithm: args.algorithm === 'aes-128' ? 'AES-128' : 'AES-256',
    });
    return Promise.resolve();
  },
};
