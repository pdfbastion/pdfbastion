/**
 * Writes the signed PDFs and certificates of `test-corpus/signed/`, with OpenSSL 3.4 or later:
 * the signatures come from another implementation than the one they test. Run it with
 * `pnpm corpus:sign`. Every run makes new keys, thrown away at the end, so all files change.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString } from '@cantoo/pdf-lib';

const out = new URL('../../../test-corpus/signed/', import.meta.url);
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'pdfbastion-signed-'));
const openssl = (...args: string[]): Buffer =>
  execFileSync('openssl', args, { cwd: work, stdio: ['ignore', 'pipe', 'pipe'] });

// ─── certificates ──────────────────────────────────────────────────────────────────────────

const RSA = ['-newkey', 'rsa:2048'];
const EC = (curve: string): string[] => ['-newkey', 'ec', '-pkeyopt', `ec_paramgen_curve:${curve}`];
const CA = ['basicConstraints=critical,CA:TRUE', 'keyUsage=critical,keyCertSign,cRLSign'];
const SIGNER = ['basicConstraints=CA:FALSE', 'keyUsage=critical,digitalSignature,nonRepudiation'];

/** Make `<id>.pem` and `<id>.key`, signed by `issuer` or by itself. */
function certificate(
  id: string,
  subject: string,
  {
    issuer,
    key = RSA,
    extensions = SIGNER,
    from = '20260101000000Z',
    to = '20460101000000Z',
  }: {
    issuer?: string;
    key?: string[];
    extensions?: string[];
    from?: string;
    to?: string;
  } = {},
): void {
  openssl(
    'req', '-x509', '-noenc', '-utf8', '-sha256', ...key, '-keyout', `${id}.key`, '-out', `${id}.pem`,
    '-subj', subject, '-not_before', from, '-not_after', to,
    ...(issuer === undefined ? [] : ['-CA', `${issuer}.pem`, '-CAkey', `${issuer}.key`]),
    ...extensions.flatMap((extension) => ['-addext', extension]),
  ); // prettier-ignore
}

certificate('root', '/C=FR/O=PDF Bastion Tests/CN=Test Root', { extensions: CA });
certificate('intermediate', '/C=FR/O=PDF Bastion Tests/CN=Test Intermediate', {
  issuer: 'root',
  extensions: [CA[0] + ',pathlen:0', CA[1] ?? ''],
});
certificate('ann', '/C=FR/O=Société Exemple, SA/CN=Ann Smith', { issuer: 'intermediate' });
certificate('p256', '/CN=Bob P-256', { issuer: 'intermediate', key: EC('P-256') });
certificate('p384', '/CN=Chloe P-384', { issuer: 'intermediate', key: EC('P-384') });
certificate('expired', '/CN=Dan Expired', {
  issuer: 'intermediate',
  from: '20200101000000Z',
  to: '20210101000000Z',
});
// Issued by a signer, who has no right to issue certificates.
certificate('forged', '/CN=Ann Smith', { issuer: 'ann' });
// An authority under `intermediate`, whose path length allows none.
certificate('deeper', '/CN=Deeper Authority', { issuer: 'intermediate', extensions: CA });
certificate('eve', '/CN=Eve', { issuer: 'deeper' });
certificate('weak', '/CN=Weak Key', { issuer: 'intermediate', key: ['-newkey', 'rsa:1024'] });
certificate('stranger', '/C=FR/O=PDF Bastion Tests/CN=Test Root', { extensions: CA });

// ─── signed PDFs ───────────────────────────────────────────────────────────────────────────

const ROOM = 12_000; // hex digits kept for the signature
const DATE = new Date('2026-06-01T10:00:00.000Z');

interface Signing {
  readonly signer: string;
  readonly subFilter?: string;
  readonly digest?: string;
  readonly options?: string[];
  readonly chain?: string[];
  readonly password?: string;
}

/** Add a signature field to `pdf` and sign it, as an update when `pdf` is given. */
async function sign(
  {
    signer,
    subFilter = 'adbe.pkcs7.detached',
    digest = 'sha256',
    options = [],
    chain,
    password,
  }: Signing,
  pdf?: Uint8Array,
): Promise<Uint8Array> {
  const doc = pdf
    ? await PDFDocument.load(pdf, { updateMetadata: false, forIncrementalUpdate: true })
    : await PDFDocument.create({ updateMetadata: false });
  const page = pdf ? doc.getPage(0) : doc.addPage([300, 200]);
  if (!pdf) page.drawText('The price is 100 euros.', { x: 40, y: 120, size: 16 });
  const { context } = doc;
  const form = doc.getForm();
  const number = form.getFields().length + 1;
  const value = context.obj({
    Type: 'Sig',
    Filter: 'Adobe.PPKLite',
    SubFilter: subFilter,
    ByteRange: [0, 9999999999, 9999999999, 9999999999].map((n) => PDFNumber.of(n)),
    Contents: PDFHexString.of('0'.repeat(ROOM)),
    Reason: PDFHexString.fromText('I approve this contract'),
    M: PDFString.fromDate(DATE),
  });
  const field = context.obj({
    Type: 'Annot',
    Subtype: 'Widget',
    FT: 'Sig',
    T: PDFString.of(`Signature${number}`),
    Rect: [0, 0, 0, 0],
    F: 132,
    P: page.ref,
    V: context.register(value),
  });
  const ref = context.register(field);
  page.node.addAnnot(ref);
  form.acroForm.addField(ref);
  form.acroForm.dict.set(PDFName.of('SigFlags'), PDFNumber.of(3));
  if (password !== undefined) doc.encrypt({ userPassword: password, ownerPassword: password });
  const bytes = Buffer.from(
    await doc.save({ useObjectStreams: false, updateFieldAppearances: false, rewrite: !pdf }),
  );

  const text = bytes.toString('latin1');
  // The last one: earlier signatures come first. Encryption changes and lengthens the zeros, but
  // signatures themselves are never encrypted.
  const gap = [...text.matchAll(/(?<=\/Contents )<[0-9a-f]{12000,}>/gi)].at(-1);
  const placeholder = /\[ *0 9999999999 9999999999 9999999999 *\]/.exec(text);
  if (!gap || !placeholder) throw new Error('The signature placeholder was not written.');
  const gapStart = gap.index;
  const gapEnd = gapStart + gap[0].length;
  const range = `[0 ${gapStart} ${gapEnd} ${bytes.length - gapEnd}`;
  bytes.write(`${range.padEnd(placeholder[0].length - 1)}]`, placeholder.index, 'latin1');

  writeFileSync(
    join(work, 'content'),
    Buffer.concat([bytes.subarray(0, gapStart), bytes.subarray(gapEnd)]),
  );
  const certs = (chain ?? ['intermediate']).map((id) => readFileSync(join(work, `${id}.pem`)));
  writeFileSync(join(work, 'chain.pem'), Buffer.concat(certs));
  const signature = openssl(
    'cms', '-sign', '-binary', '-in', 'content', '-outform', 'DER', '-md', digest,
    '-signer', `${signer}.pem`, '-inkey', `${signer}.key`, '-certfile', 'chain.pem', ...options,
  ).toString('hex'); // prettier-ignore
  if (signature.length > ROOM) throw new Error('The signature is too large.');
  bytes.write(signature.padEnd(gap[0].length - 2, '0'), gapStart + 1, 'latin1');
  return bytes;
}

const pss = (digest: string): string[] =>
  ['rsa_padding_mode:pss', `rsa_mgf1_md:${digest}`, 'rsa_pss_saltlen:digest'].flatMap((option) => [
    '-keyopt',
    option,
  ]);

const rsa = await sign({ signer: 'ann' });
const files: Record<string, Uint8Array> = {
  'rsa.pdf': rsa,
  'cades.pdf': await sign({
    signer: 'ann',
    subFilter: 'ETSI.CAdES.detached',
    options: ['-cades'],
  }),
  'pss.pdf': await sign({ signer: 'ann', digest: 'sha384', options: pss('sha384') }),
  'ecdsa-p256.pdf': await sign({ signer: 'p256' }),
  'ecdsa-p384.pdf': await sign({ signer: 'p384', digest: 'sha512', options: ['-keyid'] }),
  'no-attributes.pdf': await sign({ signer: 'ann', options: ['-noattr'] }),
  'indefinite-length.pdf': await sign({ signer: 'ann', options: ['-indef'] }),
  'two-signatures.pdf': await sign({ signer: 'p256' }, rsa),
  'sha1.pdf': await sign({ signer: 'ann', digest: 'sha1' }),
  'weak-key.pdf': await sign({ signer: 'weak' }),
  'timestamp.pdf': await sign({ signer: 'ann', subFilter: 'ETSI.RFC3161' }),
  'no-certificate.pdf': await sign({ signer: 'ann', options: ['-nocerts'], chain: ['root'] }),
  'expired.pdf': await sign({ signer: 'expired' }),
  'encrypted.pdf': await sign({ signer: 'ann', password: 'secret' }),
  'deep-chain.pdf': await sign({ signer: 'eve', chain: ['deeper', 'intermediate'] }),
  'forged-chain.pdf': await sign({ signer: 'forged', chain: ['ann', 'intermediate'] }),
};
for (const [name, bytes] of Object.entries(files)) writeFileSync(new URL(name, out), bytes);
for (const id of ['root', 'intermediate', 'deeper', 'ann', 'stranger']) {
  writeFileSync(new URL(`${id}.pem`, out), readFileSync(join(work, `${id}.pem`)));
}
writeFileSync(new URL('root.der', out), openssl('x509', '-in', 'root.pem', '-outform', 'DER'));
rmSync(work, { recursive: true });
console.log(`Wrote ${Object.keys(files).length} signed files.`);
