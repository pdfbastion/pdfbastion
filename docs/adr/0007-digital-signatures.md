# 0007. Digital signatures (PAdES)

- Status: Accepted
- Date: 2026-12-16

## Context

`signVisual()` draws a signature and proves nothing. `verifySignatures()` checks digital signatures made by other tools. The library cannot make one. This ADR proposes the API for it, for a minor version after 1.0.0: nothing here breaks existing code.

A digital signature needs a private key and its certificate. People have them in a `.p12` (or `.pfx`) file with a password, or in something that never gives the key: a card, a token, a signing service.

### What was tried

A prototype, outside the packages, with our DER reader, WebCrypto and pdf-lib, and no new dependency:

- It signs with RSA 2048 and ECDSA P-256 keys read from `.p12` files, in the PAdES format (`ETSI.CAdES.detached`). `verifySignatures()` and the `openssl cms` command both accept the results.
- It signs 11 of the 15 PDF files at the top of `test-corpus/`. The 4 others are encrypted (see the limits).
- A second signature keeps the first one intact, and an empty field made by `addFormFields()` can be signed.
- The bytes of the original file are unchanged: the signature is added after them.
- The `openssl` of macOS (LibreSSL 3.3) writes `.p12` files with RC2 and Triple DES, which WebCrypto does not have. Both can be read: the prototype has its own RC2, and used that of Node.js for Triple DES.

Not tried: Adobe Acrobat, the validator of the European Commission (DSS), browsers, a card or a signing service.

## Decision

### A function, not a step

```ts
import { addSignature } from 'pdfbastion';

const signed = await addSignature(contract, {
  signer: { p12: file, password },
  reason: 'I approve this contract',
});
```

It goes with `verifySignatures()`, in `@pdfbastion/secure`. It is not a method of the pipeline:

- Nothing may follow a signature, since any change shows as one. A function that gives the final bytes says it.
- A recipe holds no file, password or code. A signature needs all three.

```ts
function addSignature(
  input: PdfSource,
  options: AddSignatureOptions,
): Promise<Uint8Array<ArrayBuffer>>;

interface AddSignatureOptions extends RunOptions {
  readonly signer: SignerFile | ExternalSigner;
  /** An empty signature field of the document, or the name of a new one. Default: a new field. */
  readonly field?: string;
  /** What the page shows. Default: nothing, the signature is in the file only. */
  readonly appearance?: SignatureAppearance;
  readonly reason?: string;
  readonly location?: string;
}

interface SignatureAppearance {
  /** As in `signVisual()`. */
  readonly signature: { readonly image: ImageInput } | ({ readonly text: string } & TextStyle);
  /** Where. Not needed for a field that already has a place. */
  readonly page?: PageNumber;
  readonly area?: Rect;
}
```

### Two kinds of signers

```ts
interface SignerFile {
  readonly p12: BinaryInput;
  readonly password: string;
}

/** The key stays where it is: a card, a token, a signing service, or a `CryptoKey`. */
interface ExternalSigner {
  /** The signer's certificate first, then those that issued it. DER or PEM. */
  readonly certificates: readonly BinaryInput[];
  /** Signs `data` and gives the value of the signature. */
  readonly sign: (
    data: Uint8Array<ArrayBuffer>,
    algorithm: 'RSA-SHA256' | 'ECDSA-SHA256' | 'ECDSA-SHA384' | 'ECDSA-SHA512',
  ) => Promise<Uint8Array | ArrayBuffer>;
}
```

The library makes no network request: `sign` is the code of the application, which may make one.

### Old `.p12` files are read

With our own Triple DES and RC2, for reading only. Refusing them would turn away files that common tools still write.

### What is checked

- Before signing: the certificate goes with the key, is valid today and may sign documents. Otherwise `INVALID_ARGUMENT`. A wrong password fails with `WRONG_PASSWORD`.
- A document whose author forbids any change (certified, `DocMDP` level 1) is refused: signing it would break the first signature.
- After signing: the value is checked with the certificate before the file is returned, so that a faulty `sign` never gives a broken file. It fails with a new code, `SIGNER_FAILED`.

### Command line

```bash
pdfbastion sign contract.pdf --p12 ann.p12 --p12-password … -o signed.pdf
```

`--p12-password-file` reads the password from a file, so that it is in no list of processes.

## Consequences

- **An encrypted file cannot be signed**, nor a signed one encrypted: the pdf-lib engine does not add to encrypted files. It fails with `UNSUPPORTED_FEATURE`, and the docs say so.
- **No timestamp:** the date is the one of the signer's computer (PAdES level B-B). After the certificate expires, software may no longer confirm the signature.
- **Readers show the signer as unknown** unless they trust the authority that issued the certificate. The library cannot change that.
- **Legal value:** the docs say that this is an electronic signature, and that its legal value depends on the certificate, on how the key is kept, and on the country. They never call it "qualified".
- The key is read in memory, imported as non-extractable, and never in an error, a warning or a recipe.
- The code loads on first use. The size of the other functions does not change.
- Before the release: a file opened in Adobe Acrobat and checked with the DSS validator. Acrobat was tried on 2026-12-17, and showed two defects that no other tool did: a list of objects of another kind than that of the file, and a page content rewritten by pdf-lib when a field is added. Both are fixed, and tested without Acrobat.

## Left for later

Each can be added without breaking anything:

- a timestamp, given by the application (`timestamp: (digest) => token`), since the library has no network;
- proofs for the long term (level B-LT): certificates and revocation answers kept in the file;
- certifying a document, to say which changes are allowed;
- signing encrypted files.

## Alternatives considered

- **A pipeline step `sign()` before `save()`.** Shorter to read, but it must come last, be refused in recipes and split files, and bring keys into workers.
- **The name `sign()`.** Too close to `signVisual()`: the two are already confused often.
- **A dependency** (`node-forge`, `pkijs`, `@signpdf`). It would save the writing of about 400 lines, for a much larger download and more code to trust with private keys. Our reader of certificates is already there.
- **`.p12` files only.** Simpler, but it leaves out cards and services, which keep keys better than a file.
