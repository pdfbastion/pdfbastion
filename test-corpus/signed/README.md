# Signed files

PDFs signed by **OpenSSL** (`openssl cms -sign`) for the tests of `verifySignatures()`, with
certificates made for them. Content and certificates are this project's own (MIT).

Regenerate them with `pnpm corpus:sign` (needs OpenSSL 3.4 or later). The private keys are thrown
away, so all the files change together.

| File                    | Content                                                                 |
| ----------------------- | ----------------------------------------------------------------------- |
| `rsa.pdf`               | RSA 2048, SHA-256; certificate from `intermediate.pem`, from `root.pem` |
| `cades.pdf`             | The same as `ETSI.CAdES.detached`, with the signing certificate's hash  |
| `pss.pdf`               | RSA-PSS, SHA-384                                                        |
| `ecdsa-p256.pdf`        | ECDSA P-256, SHA-256                                                    |
| `ecdsa-p384.pdf`        | ECDSA P-384, SHA-512, signer given by key identifier                    |
| `no-attributes.pdf`     | Signature over the document itself, without signed attributes           |
| `indefinite-length.pdf` | BER with indefinite lengths                                             |
| `encrypted.pdf`         | AES-256, password "secret"                                              |
| `two-signatures.pdf`    | `rsa.pdf` signed again in an update                                     |
| `sha1.pdf`              | SHA-1: not accepted                                                     |
| `weak-key.pdf`          | RSA 1024: not accepted                                                  |
| `timestamp.pdf`         | Marked `ETSI.RFC3161`: not supported                                    |
| `no-certificate.pdf`    | Without the signer's certificate                                        |
| `expired.pdf`           | Certificate that ended in 2021                                          |
| `deep-chain.pdf`        | Chain longer than `intermediate.pem` allows                             |
| `forged-chain.pdf`      | Certificate issued by a signer's certificate, which may not issue any   |
| `stranger.pem`          | Another authority with the name of `root.pem`                           |
