# Timestamp authority

Keys and certificates of an authority made for the tests of the `timestamp` option of
`addSignature()`, written by OpenSSL. They are this project's own (MIT). The private keys are public:
believe no date they give.

Regenerate them with `pnpm corpus:timestamps`. All the files change together. The password is
"secret".

| File            | Content                                                    |
| --------------- | ---------------------------------------------------------- |
| `root.pem`      | The root                                                   |
| `authority.p12` | A timestamp authority, from `root.pem`                     |
| `other.p12`     | A certificate from `root.pem` that may not give timestamps |
