/**
 * Website rule: layout utilities must be logical (ms-*, pe-*, start-*, border-s…), never left or
 * right ones, so Arabic mirrors correctly (spec §17, RTL).
 */

/** Physical (non-RTL-safe) Tailwind utilities. */
const PHYSICAL_CLASS =
  /(?:^|[\s:"'`])-?(?:(?:ml|mr|pl|pr|left|right|border-l|border-r|rounded-l|rounded-r|rounded-tl|rounded-tr|rounded-bl|rounded-br|scroll-ml|scroll-mr|scroll-pl|scroll-pr)-|(?:border-l|border-r|rounded-l|rounded-r|text-left|text-right|float-left|float-right)(?=$|[\s"'`]))/;

/** @type {import('eslint').Rule.RuleModule} */
export const logicalTailwind = {
  meta: {
    type: 'problem',
    docs: { description: 'Use logical Tailwind utilities (ms-*, pe-*, start-*…) for RTL support' },
    schema: [],
    messages: {
      physical:
        'Use logical utilities (ms-/me-/ps-/pe-/start-/end-/border-s/rounded-s/text-start…) instead of left/right ones (RTL).',
    },
  },
  create(context) {
    /** @param {import('eslint').Rule.Node} node @param {unknown} value */
    const check = (node, value) => {
      if (typeof value === 'string' && PHYSICAL_CLASS.test(value)) {
        context.report({ node, messageId: 'physical' });
      }
    };
    return {
      /** @param {any} node */
      'JSXAttribute[name.name="className"] Literal'(node) {
        check(node, node.value);
      },
      /** @param {any} node */
      'JSXAttribute[name.name="className"] TemplateElement'(node) {
        check(node, node.value.raw);
      },
      /** @param {any} node */
      'VariableDeclarator[id.name=/^[a-z]\\w*$/] > TemplateLiteral > TemplateElement'(node) {
        check(node, node.value.raw);
      },
    };
  },
};
