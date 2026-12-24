import { parseArgs } from 'node:util';

import { type SignatureProblem, type SignatureReport, verifySignatures } from '@pdfbastion/secure';

import { COMMON_OPTIONS, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { CliError, input, plain, UsageError, writeOutput } from '../io.ts';

const EXPLANATIONS: Readonly<Record<SignatureProblem, string>> = {
  INVALID_BYTE_RANGE: 'the signature does not say properly what it covers',
  DIGEST_MISMATCH: 'the signed content was changed',
  SIGNATURE_MISMATCH: "the signature was not made with the signer's key",
  CERTIFICATE_MISMATCH: 'the signature names another certificate',
  CHANGED_AFTER_SIGNING: 'something was added to the file after signing',
  CERTIFICATE_EXPIRED: "the signer's certificate was not valid at that date",
  UNTRUSTED_SIGNER: 'the certificate does not lead to a trusted one',
  UNSUPPORTED_ALGORITHM: 'the algorithm is not supported, or too weak',
  UNSUPPORTED_FORMAT: 'this kind of signature is not supported',
  NO_SIGNER_CERTIFICATE: "the signer's certificate is not in the file",
  UNREADABLE_SIGNATURE: 'the signature is damaged',
};

/** Human-readable reports. @internal */
export function formatReports(reports: readonly SignatureReport[]): string {
  if (reports.length === 0) return 'No digital signature.\n';
  const blocks = reports.map((report, index) => {
    const lines: [string, string][] = [['Status', report.status]];
    const place = report.page === undefined ? '' : ` (page ${report.page})`;
    if (report.field !== undefined) lines.push(['Field', `${plain(report.field)}${place}`]);
    if (report.signer) {
      lines.push(['Signer', plain(report.signer.subject)]);
      lines.push(['Issuer', plain(report.signer.issuer)]);
    }
    if (report.signedAt) lines.push(['Date', `${report.signedAt.toISOString()} (not confirmed)`]);
    if (report.timestamp) {
      const { time, authority, intact, trusted } = report.timestamp;
      const state = !intact
        ? 'wrong or not supported'
        : trusted === undefined
          ? 'authority not checked (see --trust)'
          : trusted
            ? 'trusted'
            : 'authority not trusted';
      const by = authority ? ` by ${plain(authority.subject)}` : '';
      lines.push(['Timestamp', `${time.toISOString()}${by}, ${state}`]);
    }
    if (report.reason !== undefined) lines.push(['Reason', plain(report.reason)]);
    lines.push(['Intact', report.intact ? 'yes' : 'no']);
    lines.push(['Whole file', report.coversWholeFile ? 'yes' : 'no']);
    lines.push([
      'Trusted',
      report.trusted === undefined ? 'not checked (see --trust)' : report.trusted ? 'yes' : 'no',
    ]);
    for (const problem of report.problems) {
      lines.push(['Problem', `${EXPLANATIONS[problem]} [${problem}]`]);
    }
    return [
      `Signature ${index + 1} of ${reports.length}`,
      ...lines.map(([key, value]) => `  ${`${key}:`.padEnd(12)}${value}`),
    ].join('\n');
  });
  return `${blocks.join('\n\n')}\n`;
}

/** @internal */
export const verify: Command = {
  name: 'verify',
  summary: 'Check the digital signatures of a PDF',
  help: `Usage: pdfbastion verify <in.pdf> [--trust <cert>]... [--json]

Exits with 0 when the file is signed and every signature is valid, 1 otherwise. Without --trust,
nothing is said about who signed. Works offline: revoked certificates are not detected.

Options:
      --trust <cert>    Certificate you trust, DER or PEM (repeatable)
      --json            Print JSON (dates as ISO 8601 strings)
      --password <pw>   Password of the input
  -o, --output <file>   Write to a file instead of stdout
  -f, --force           Replace the output file if it exists
  -h, --help            Show this help`,
  async run(args, context) {
    const { values, positionals } = usage(() =>
      parseArgs({
        args: [...args],
        options: {
          ...COMMON_OPTIONS,
          json: { type: 'boolean' },
          password: { type: 'string' },
          trust: { type: 'string', multiple: true },
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    if (positionals.length !== 1) throw new UsageError('verify takes one input file.');
    const ctx = context(values.quiet === true);
    const trusted = await Promise.all((values.trust ?? []).map((path) => input(ctx.io, path)));
    const reports = await verifySignatures(await input(ctx.io, positionals[0] ?? ''), {
      trusted,
      onWarning: ctx.onWarning,
      ...(values.password === undefined ? {} : { password: values.password }),
    });
    const text =
      values.json === true ? `${JSON.stringify(reports, null, 2)}\n` : formatReports(reports);
    await writeOutput(ctx.io, values.output ?? '-', text, values.force === true);
    if (reports.length === 0) throw new CliError('NOT_SIGNED', 'The file is not signed.');
    const failed = reports.filter((report) => report.status !== 'valid').length;
    if (failed > 0) {
      throw new CliError(
        'SIGNATURES_NOT_VALID',
        `${failed} of ${reports.length} signature(s) could not be confirmed.`,
      );
    }
  },
};
