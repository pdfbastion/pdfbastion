/**
 * Writes `test-corpus/timestamps/`: a timestamp authority of our own, for the tests of the
 * `timestamp` option of `addSignature()`. Run it with `pnpm corpus:timestamps`. Every run makes new
 * keys, so all files change.
 *
 * The keys are public: they date nothing but tests.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../../../test-corpus/timestamps/', import.meta.url));
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'pdfbastion-timestamps-'));
const openssl = (...args: string[]): void => {
  execFileSync('openssl', args, { cwd: work, stdio: ['ignore', 'pipe', 'pipe'] });
};

/** Longer than those of `signers/`: a test dates a signature between the two. */
const DAYS = '7600';

function certificate(id: string, name: string, extensions: string[], issuer?: string): void {
  writeFileSync(
    join(work, `${id}.cnf`),
    `[req]\ndistinguished_name=dn\nprompt=no\n[dn]\nO=PDF Bastion Tests\nCN=${name}\n[ext]\n${extensions.join('\n')}\n`,
  );
  openssl('genrsa', '-out', `${id}.key`, '2048');
  openssl('req', '-new', '-key', `${id}.key`, '-config', `${id}.cnf`, '-out', `${id}.csr`);
  openssl(
    'x509', '-req', '-in', `${id}.csr`, '-out', `${id}.pem`, '-days', DAYS, '-sha256',
    '-extfile', `${id}.cnf`, '-extensions', 'ext',
    ...(issuer === undefined
      ? ['-signkey', `${id}.key`]
      : ['-CA', `${issuer}.pem`, '-CAkey', `${issuer}.key`, '-CAcreateserial']),
  ); // prettier-ignore
}

const SIGNER = ['basicConstraints=critical,CA:FALSE', 'keyUsage=critical,digitalSignature'];
certificate('root', 'Timestamps Root', [
  'basicConstraints=critical,CA:TRUE',
  'keyUsage=critical,keyCertSign,cRLSign',
]);
certificate(
  'authority',
  'Timestamp Authority',
  [...SIGNER, 'extendedKeyUsage=critical,timeStamping'],
  'root',
);
certificate('other', 'Not a Timestamp Authority', SIGNER, 'root');
for (const id of ['authority', 'other']) {
  openssl(
    'pkcs12', '-export', '-inkey', `${id}.key`, '-in', `${id}.pem`, '-certfile', 'root.pem',
    '-keypbe', 'AES-256-CBC', '-certpbe', 'AES-256-CBC', '-macalg', 'sha256',
    '-passout', 'pass:secret', '-out', join(out, `${id}.p12`),
  ); // prettier-ignore
}
copyFileSync(join(work, 'root.pem'), join(out, 'root.pem'));
rmSync(work, { recursive: true });
console.log('Wrote the timestamp authority.');
