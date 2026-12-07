#!/usr/bin/env node
/**
 * The `pdfbastion` binary.
 */
import { main } from './main.ts';

void main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
