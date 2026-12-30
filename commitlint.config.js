// Conventional Commits with the scopes listed in the spec (§20.3).
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'scope-enum': [
      2,
      'always',
      [
        'core',
        'forms',
        'annotate',
        'secure',
        'optimize',
        'compare',
        'ocr',
        'heic',
        'tiff',
        'cli',
        'web',
        'docs',
        'i18n',
        'seo',
        'ci',
        'deps',
        'corpus',
        'release',
        'repo',
      ],
    ],
  },
};
