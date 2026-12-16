/**
 * Writes the `.p12` files of `test-corpus/signers/`, with OpenSSL or LibreSSL (the `openssl` of
 * macOS), so that `addSignature()` reads files it did not write. Run it with
 * `pnpm corpus:signers`. Every run makes new keys, so all files change.
 *
 * Unlike those of `signed/`, these files hold private keys. They sign nothing but tests.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const out = new URL('../../../test-corpus/signers/', import.meta.url);
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'pdfbastion-signers-'));
const openssl = (...args: string[]): string =>
  execFileSync('openssl', args, { cwd: work, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
/** OpenSSL 3 keeps the old ciphers apart. */
const legacy = openssl('version').startsWith('OpenSSL') ? ['-legacy'] : [];

const DAYS = '7300';
const CA = ['basicConstraints=critical,CA:TRUE', 'keyUsage=critical,keyCertSign,cRLSign'];
const SIGNER = [
  'basicConstraints=critical,CA:FALSE',
  'keyUsage=critical,digitalSignature,nonRepudiation',
];

function newKey(id: string, kind: string): void {
  if (kind.startsWith('rsa:')) openssl('genrsa', '-out', `${id}.key`, kind.slice(4));
  else openssl('ecparam', '-name', kind, '-genkey', '-noout', '-out', `${id}.key`);
}

/** Make `<id>.pem` and `<id>.key`, signed by `issuer` or by itself. */
function certificate(
  id: string,
  subject: string,
  {
    issuer,
    key = 'rsa:2048',
    extensions = SIGNER,
  }: {
    issuer?: string;
    key?: string;
    extensions?: string[];
  } = {},
): void {
  newKey(id, key);
  const config = `[req]\ndistinguished_name=dn\nprompt=no\nutf8=yes\n[dn]\n${subject}\n[ext]\n${extensions.join('\n')}\n`;
  writeFileSync(join(work, `${id}.cnf`), config);
  openssl('req', '-new', '-key', `${id}.key`, '-config', `${id}.cnf`, '-out', `${id}.csr`);
  openssl(
    'x509', '-req', '-in', `${id}.csr`, '-out', `${id}.pem`, '-days', DAYS, '-sha256',
    '-extfile', `${id}.cnf`, '-extensions', 'ext',
    ...(issuer === undefined
      ? ['-signkey', `${id}.key`]
      : ['-CA', `${issuer}.pem`, '-CAkey', `${issuer}.key`, '-CAcreateserial']),
  ); // prettier-ignore
}

certificate('root', 'C=FR\nO=PDF Bastion Tests\nCN=Signers Root', { extensions: CA });
certificate('intermediate', 'C=FR\nO=PDF Bastion Tests\nCN=Signers Intermediate', {
  issuer: 'root',
  extensions: [`${CA[0] ?? ''},pathlen:0`, CA[1] ?? ''],
});
const issuer = 'intermediate';
certificate('rsa', 'C=FR\nO=Société Exemple\nCN=Ann Smith', { issuer });
certificate('p256', 'CN=Bob P-256', { issuer, key: 'prime256v1' });
certificate('p384', 'CN=Chloe P-384', { issuer, key: 'secp384r1' });
certificate('p521', 'CN=Dan P-521', { issuer, key: 'secp521r1' });
certificate('k256', 'CN=Curve not supported', { issuer, key: 'secp256k1' });
certificate('weak', 'CN=Weak Key', { issuer, key: 'rsa:1024' });
certificate('encryption', 'CN=For encryption only', {
  issuer,
  extensions: [SIGNER[0] ?? '', 'keyUsage=critical,keyEncipherment'],
});
writeFileSync(
  join(work, 'chain.pem'),
  Buffer.concat(['intermediate', 'root'].map((id) => readFileSync(join(work, `${id}.pem`)))),
);

const MODERN = ['-keypbe', 'AES-256-CBC', '-certpbe', 'AES-256-CBC', '-macalg', 'sha256'];
const OLD = ['-keypbe', 'PBE-SHA1-3DES', '-certpbe', 'PBE-SHA1-RC2-40', '-macalg', 'sha1'];

function p12(name: string, id: string, options: string[] = MODERN, password = 'secret'): void {
  openssl(
    'pkcs12', '-export', '-inkey', `${id}.key`, '-in', `${id}.pem`, '-certfile', 'chain.pem',
    '-passout', `pass:${password}`, '-out', `${name}.p12`,
    ...options, ...(options === MODERN ? [] : legacy),
  ); // prettier-ignore
  writeFileSync(new URL(`${name}.p12`, out), readFileSync(join(work, `${name}.p12`)));
}
for (const id of ['rsa', 'p256', 'p384', 'p521', 'k256', 'weak', 'encryption']) p12(id, id);
p12('rsa-old', 'rsa', OLD);
p12('rsa-old-128', 'rsa', [
  '-keypbe', 'PBE-SHA1-2DES', '-certpbe', 'PBE-SHA1-RC2-128', '-macalg', 'sha512',
]); // prettier-ignore
p12('rc4', 'rsa', ['-keypbe', 'PBE-SHA1-RC4-128', '-certpbe', 'PBE-SHA1-RC4-128']);
p12('no-password', 'p256', MODERN, '');
p12('accents', 'p256', MODERN, 'clé secrète €');
writeFileSync(new URL('root.pem', out), readFileSync(join(work, 'root.pem')));
// The files of an external signer: certificates, and a key that WebCrypto imports.
for (const id of ['p256', 'rsa']) {
  writeFileSync(
    new URL(`${id}.pem`, out),
    Buffer.concat([readFileSync(join(work, `${id}.pem`)), readFileSync(join(work, 'chain.pem'))]),
  );
}
rmSync(work, { recursive: true });
console.log('Wrote the signers.');
