/**
 * Checks the digital signatures of a PDF: what they cover, whether the signed bytes changed, and
 * who signed. Everything runs here; no certificate or revocation list is downloaded.
 */
import { PdfBastionError } from '@pdfbastion/core';
import { openSignedFile, type StoredSignature } from '@pdfbastion/core/internal';

import type {
  CertificateInfo,
  SignatureProblem,
  SignatureReport,
  TimestampReport,
  VerifyOptions,
} from './report.ts';
import { type Certificate, isTrusted, validAt, verifySignature } from './certificate.ts';
import { DATA, parseSignedData, type SignedData, UnsupportedCms } from './cms.ts';
import { concat, DerError, sameBytes } from './der.ts';
import { readCertificateFiles } from './certificate-files.ts';
import { findToken, mayTimestamp, readTimestamp } from './timestamp.ts';

/** Formats holding a CMS signature of the document's bytes. */
const FORMATS = ['adbe.pkcs7.detached', 'ETSI.CAdES.detached'];

/** Problems that prove the signature wrong, rather than leave it unconfirmed. */
const DISPROVED: ReadonlySet<SignatureProblem> = new Set([
  'INVALID_BYTE_RANGE',
  'DIGEST_MISMATCH',
  'SIGNATURE_MISMATCH',
  'CERTIFICATE_MISMATCH',
]);

interface Coverage {
  readonly signed: Uint8Array<ArrayBuffer>;
  readonly signature: Uint8Array;
  readonly wholeFile: boolean;
}

function hexDigit(byte: number): number {
  if (byte >= 0x30 && byte <= 0x39) return byte - 0x30;
  const lower = byte | 0x20;
  return lower >= 0x61 && lower <= 0x66 ? lower - 0x57 : -1;
}

/** The bytes of `<…>`; `undefined` when anything but hex digits and spaces is inside. */
function readHexString(text: Uint8Array): Uint8Array | undefined {
  if (text[0] !== 0x3c || text.at(-1) !== 0x3e) return undefined;
  const out = new Uint8Array(Math.ceil(text.length / 2));
  let digits = 0;
  for (const byte of text.subarray(1, -1)) {
    if (byte === 0x20 || byte === 0x0a || byte === 0x0d || byte === 0x09) continue;
    const value = hexDigit(byte);
    if (value < 0) return undefined;
    const at = digits >> 1;
    out[at] = (out[at] ?? 0) | (digits % 2 === 0 ? value << 4 : value);
    digits += 1;
  }
  return out.subarray(0, Math.ceil(digits / 2));
}

/**
 * Split the file by a signature's byte range. The range must start at the first byte and leave
 * out exactly one hexadecimal string, the signature: a larger gap could hide changed content.
 * The signature is read from that gap, so what is checked is always what was left out.
 */
function coverageOf(file: Uint8Array, range: readonly number[]): Coverage | undefined {
  const [start, gapStart = -1, gapEnd = -1, tail = -1] = range;
  if (range.length !== 4 || !range.every((value) => Number.isSafeInteger(value) && value >= 0)) {
    return undefined;
  }
  const end = gapEnd + tail;
  if (start !== 0 || gapStart >= gapEnd || end > file.length) return undefined;
  const signature = readHexString(file.subarray(gapStart, gapEnd));
  if (!signature) return undefined;
  return {
    signed: concat([file.subarray(0, gapStart), file.subarray(gapEnd, end)]),
    signature,
    wholeFile: end === file.length,
  };
}

function certificateInfo(certificate: Certificate): CertificateInfo {
  const hex = Array.from(certificate.serial, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return {
    subject: certificate.subjectName,
    issuer: certificate.issuerName,
    serialNumber: hex.replace(/^(?:00)+(?=.)/, '').toUpperCase(),
    validFrom: certificate.validFrom,
    validTo: certificate.validTo,
  };
}

async function digestOf(hash: string, data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  return new Uint8Array(await globalThis.crypto.subtle.digest(hash, data));
}

/** Compare the digest, then check the signature value. Returns what is wrong, if anything. */
async function integrityProblem(
  data: SignedData,
  signer: Certificate,
  signed: Uint8Array<ArrayBuffer>,
): Promise<SignatureProblem | undefined> {
  const { attributes, digest, algorithm, signature } = data;
  if (!digest) return 'UNSUPPORTED_ALGORITHM';
  if (attributes && !sameBytes(await digestOf(digest, signed), attributes.messageDigest)) {
    return 'DIGEST_MISMATCH';
  }
  const ok = await verifySignature(
    signer,
    algorithm,
    signature,
    attributes?.bytes ?? signed,
    digest,
  );
  if (ok === undefined) return 'UNSUPPORTED_ALGORITHM';
  return ok ? undefined : 'SIGNATURE_MISMATCH';
}

/** The timestamp added to a signature. One that cannot be read is as if it were not there. */
async function timestampOf(
  { unsigned, signature }: SignedData,
  anchors: readonly Certificate[] | undefined,
): Promise<TimestampReport | undefined> {
  try {
    const token = unsigned && findToken(unsigned);
    if (!token) return undefined;
    const { time, authority, certificates, intact } = await readTimestamp(token, signature);
    const trusted =
      anchors &&
      intact === true &&
      authority !== undefined &&
      mayTimestamp(authority) &&
      time <= new Date() &&
      (await isTrusted(authority, certificates, anchors, time));
    return {
      time,
      ...(authority === undefined ? {} : { authority: certificateInfo(authority) }),
      intact: intact === true,
      ...(trusted === undefined ? {} : { trusted }),
    };
  } catch (error) {
    if (error instanceof DerError || error instanceof UnsupportedCms) return undefined;
    throw error;
  }
}

/** Check one signature of a file. Without `anchors`, nothing is said about trust. */
export async function check(
  file: Uint8Array,
  stored: StoredSignature,
  anchors: readonly Certificate[] | undefined,
): Promise<SignatureReport> {
  const problems: SignatureProblem[] = [];
  let signer: Certificate | undefined;
  let signedAt = stored.date;
  let timestamp: TimestampReport | undefined;
  let intact = false;
  let trusted = anchors ? false : undefined;

  const coverage = coverageOf(file, stored.byteRange);
  if (!coverage) {
    problems.push('INVALID_BYTE_RANGE');
  } else {
    if (!coverage.wholeFile) problems.push('CHANGED_AFTER_SIGNING');
    if (!FORMATS.includes(stored.subFilter)) {
      problems.push('UNSUPPORTED_FORMAT');
    } else {
      try {
        const data = parseSignedData(coverage.signature, DATA);
        signer = data.signer;
        signedAt = data.attributes?.signingTime ?? signedAt;
        timestamp = await timestampOf(data, anchors);
        if (!signer) {
          problems.push('NO_SIGNER_CERTIFICATE');
        } else {
          const problem = await integrityProblem(data, signer, coverage.signed);
          if (problem) problems.push(problem);
          intact = problem === undefined;
          const reference = data.attributes?.certificateHash;
          if (
            reference?.hash &&
            !sameBytes(
              await digestOf(reference.hash, new Uint8Array(signer.bytes)),
              reference.value,
            )
          ) {
            problems.push('CERTIFICATE_MISMATCH');
          }
          // A date in the future is wrong: do not let it stretch the certificate's life.
          const now = new Date();
          const claimed = signedAt && signedAt < now ? signedAt : now;
          const date = timestamp?.trusted === true ? timestamp.time : claimed;
          if (!validAt(signer, date)) problems.push('CERTIFICATE_EXPIRED');
          if (anchors) {
            trusted = intact && (await isTrusted(signer, data.certificates, anchors, date));
            if (!trusted) problems.push('UNTRUSTED_SIGNER');
          }
        }
      } catch (error) {
        if (error instanceof UnsupportedCms) problems.push('UNSUPPORTED_FORMAT');
        else if (error instanceof DerError) problems.push('UNREADABLE_SIGNATURE');
        else throw error;
      }
    }
  }

  return {
    ...(stored.field === undefined ? {} : { field: stored.field }),
    ...(stored.page === undefined ? {} : { page: stored.page }),
    subFilter: stored.subFilter,
    ...(signedAt === undefined ? {} : { signedAt }),
    ...(timestamp === undefined ? {} : { timestamp }),
    ...(stored.reason === undefined ? {} : { reason: stored.reason }),
    ...(signer === undefined ? {} : { signer: certificateInfo(signer) }),
    intact,
    coversWholeFile: coverage?.wholeFile ?? false,
    ...(trusted === undefined ? {} : { trusted }),
    status:
      problems.length === 0
        ? 'valid'
        : problems.some((problem) => DISPROVED.has(problem))
          ? 'invalid'
          : 'unknown',
    problems,
  };
}

/** Browsers offer WebCrypto only to pages served over HTTPS (or localhost). */
export function requireWebCrypto(): void {
  if ((globalThis as { crypto?: { subtle?: unknown } }).crypto?.subtle !== undefined) return;
  throw new PdfBastionError(
    'UNSUPPORTED_FEATURE',
    'Digital signatures need WebCrypto: serve the page over HTTPS.',
  );
}

export async function verify(
  input: Parameters<typeof openSignedFile>[0],
  options: VerifyOptions,
): Promise<SignatureReport[]> {
  const { signal, onProgress, trusted } = options;
  const checkSignal = (): void => {
    if (signal?.aborted) throw new PdfBastionError('ABORTED', 'The operation was aborted.');
  };
  const progress = (percent: number, stage: 'load' | 'run'): void => {
    onProgress?.({ percent, step: stage === 'load' ? -1 : 0, stepCount: 1, stage });
  };
  checkSignal();
  requireWebCrypto();
  progress(0, 'load');
  // No certificate given and an empty list are the same: nothing to judge trust with.
  const anchors =
    trusted && trusted.length > 0 ? await readCertificateFiles(trusted, 'trusted') : undefined;
  const { bytes, signatures } = await openSignedFile(input, options.password, signal);
  const reports: SignatureReport[] = [];
  for (const stored of signatures) {
    checkSignal();
    progress(Math.round(20 + (reports.length / signatures.length) * 80), 'run');
    reports.push(await check(bytes, stored, anchors));
  }
  checkSignal();
  progress(100, 'run');
  return reports;
}
