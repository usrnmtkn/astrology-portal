import ts from 'typescript';

function classTokens(text, skipFirst = false, skipLast = false) {
  const tokens = text.trim().split(/\s+/u);
  return tokens.slice(skipFirst ? 1 : 0, skipLast ? -1 : undefined)
    .filter(token => /^-?[_a-z][\w-]*$/iu.test(token));
}

/** Inventory class names present in JSX without evaluating runtime code. */
export function studioMarkupClasses(file, source) {
  const classes = new Set();
  const add = (text, ...boundaries) => classTokens(text, ...boundaries).forEach(token => classes.add(token));
  function collect(expression) {
    if (!expression) return;
    if (ts.isStringLiteralLike(expression)) {
      add(expression.text);
    } else if (ts.isParenthesizedExpression(expression)) {
      collect(expression.expression);
    } else if (ts.isConditionalExpression(expression)) {
      collect(expression.whenTrue);
      collect(expression.whenFalse);
    } else if (ts.isBinaryExpression(expression)) {
      const operator = expression.operatorToken.kind;
      if (operator === ts.SyntaxKind.BarBarToken || operator === ts.SyntaxKind.QuestionQuestionToken) collect(expression.left);
      if ([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(operator)) {
        collect(expression.right);
      }
    } else if (ts.isTemplateExpression(expression)) {
      const parts = [expression.head.text, ...expression.templateSpans.map(span => span.literal.text)];
      for (const [index, part] of parts.entries()) {
        const first = index === 0;
        const last = index === parts.length - 1;
        add(part, !first && !/^\s/u.test(part), !last && !/\s$/u.test(part));
        const next = parts[index + 1];
        if (!last && (/\s$/u.test(part) || first && !part)
          && (/^\s/u.test(next) || index === parts.length - 2 && !next)) collect(expression.templateSpans[index].expression);
      }
    } else if (ts.isArrayLiteralExpression(expression)) {
      expression.elements.forEach(collect);
    } else if (ts.isCallExpression(expression) && ts.isPropertyAccessExpression(expression.expression)
      && ['join', 'filter'].includes(expression.expression.name.text)) {
      collect(expression.expression.expression);
    }
  }
  function visit(node) {
    if (ts.isJsxAttribute(node) && node.name.getText() === 'className' && node.initializer) {
      collect(ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer);
    }
    ts.forEachChild(node, visit);
  }
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true));
  return classes;
}

export function studioStylesheetClasses(stylesheets) {
  const classes = new Set();
  for (const stylesheet of stylesheets) stylesheet.walkRules(rule => {
    for (const match of rule.selector.matchAll(/\.(-?[_a-z][\w-]*)/giu)) classes.add(match[1]);
  });
  return classes;
}
