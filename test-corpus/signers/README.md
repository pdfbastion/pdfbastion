# Signers

`.p12` files, written by **LibreSSL** for the tests of `addSignature()`, with keys and certificates
made for them. They are this project's own (MIT). The private keys are public: trust nothing they
sign.

Regenerate them with `pnpm corpus:signers`. All the files change together.

The password is "secret" unless said otherwise. The chain is: the signer, an intermediate authority,
`root.pem`.

| File                  | Content                                                       |
| --------------------- | ------------------------------------------------------------- |
| `rsa.p12`             | RSA 2048; AES-256, as tools write today                       |
| `rsa-old.p12`         | The same signer; Triple DES and RC2 with 40 bits, SHA-1       |
| `rsa-old-128.p12`     | The same signer; Triple DES with 2 keys and RC2 with 128 bits |
| `rc4.p12`             | The same signer; RC4: not supported                           |
| `p256.p12`            | ECDSA P-256                                                   |
| `p384.p12`            | ECDSA P-384                                                   |
| `p521.p12`            | ECDSA P-521                                                   |
| `no-password.p12`     | The signer of `p256.p12`, with an empty password              |
| `accents.p12`         | The signer of `p256.p12`, password "clé secrète €"            |
| `k256.p12`            | A curve that WebCrypto does not have                          |
| `weak.p12`            | RSA 1024: refused                                             |
| `encryption.p12`      | A certificate that may not sign: refused                      |
| `rsa.pem`, `p256.pem` | The certificates of these signers, with those of their chain  |
