import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

/**
 * Finds the German texts a problem document can carry in the server sources: literal arguments of `new Problem`,
 * `notFound`, `conflict`, `forbidden` and local problem helpers, `message:` values, constraint messages and zod
 * messages. Template literals come out with `{name}` placeholders. Used by the test that every such text has an
 * English entry in the catalog (tests/english-server.test.ts); not loaded by the running server.
 */
const CALLS = new Set(['Problem', 'notFound', 'conflict', 'forbidden', 'validation', 'invalid', 'bad', 'gone', 'refuse', 'problem']);
const ZOD = new Set(['date', 'time', 'datetime', 'string', 'number', 'min', 'max', 'length', 'regex', 'refine', 'superRefine', 'email', 'url', 'uuid', 'int', 'positive', 'nonnegative', 'nonempty', 'gte', 'lte']);
const PROPS = new Set(['message', 'title', 'detail']);

const isGerman = (s: string) => /[a-zäöüß]/i.test(s) && (/[äöüßÄÖÜ]/.test(s) || /\b(der|die|das|ist|nicht|gibt|Bitte|Du|Dein|Dich|Dir|ein|eine|mit|und|zu|noch|schon|kein|keine|hier|nur|oder|gesperrt|nicht)\b/.test(s));

function text(node: ts.Node): string | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    let s = node.head.text;
    for (const span of node.templateSpans) s += `{${span.expression.getText().replace(/\W+/g, '_')}}` + span.literal.text;
    return s;
  }
  return undefined;
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.ts$/.test(n) && !/\.test\.ts$/.test(n) ? [p] : [];
  });
}

export function problemTexts(root: string) {
  const out = new Map<string, string>();
  for (const file of [...files(join(root, 'src/server')), ...files(join(root, 'src/shared'))]) {
    if (/[\\/](lang|agents|demo|packs|haccp-export|notify|mail)[\\/]/.test(file) || /routes[\\/]agents\.ts$/.test(file)) continue;
    // Outside the routes, `title:` and `detail:` are document texts, not problems.
    const props = /src[\\/]server[\\/](?!pdf)/.test(file) ? PROPS : new Set(['message']);
    const src = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const add = (n: ts.Node, any = false): void => {
      // A ternary or || between literals: both sides.
      if (ts.isConditionalExpression(n)) return void (add(n.whenTrue, any), add(n.whenFalse, any));
      if (ts.isParenthesizedExpression(n)) return add(n.expression, any);
      if (ts.isBinaryExpression(n) && [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(n.operatorToken.kind)) return void (add(n.left, any), add(n.right, any));
      const t = text(n);
      if (t !== undefined && (any || isGerman(t))) out.set(t, file.slice(root.length + 1));
    };
    const visit = (n: ts.Node) => {
      if (ts.isNewExpression(n) || ts.isCallExpression(n)) {
        const callee = n.expression;
        const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
        // notFound('Gerät'): the noun is translated too, whatever it looks like.
        if (name === 'notFound' || name === 'conflict' || name === 'unknown') n.arguments?.forEach((a) => add(a, true));
        // new Problem(status, type, title, detail): title and detail whatever they look like.
        else if (name === 'Problem') n.arguments?.slice(2, 4).forEach((a) => add(a, true));
        // Strings given to a zod check are its message.
        else if (ts.isPropertyAccessExpression(callee) && ZOD.has(name) && !/\.fn$/.test(callee.expression.getText())) n.arguments?.forEach((a) => add(a, true));
        else if (CALLS.has(name)) n.arguments?.forEach((a) => add(a));
      }
      if (ts.isPropertyAssignment(n) && props.has(n.name.getText())) add(n.initializer);
      if (ts.isVariableDeclaration(n) && n.name.getText() === 'CONSTRAINT_MESSAGES' && n.initializer && ts.isObjectLiteralExpression(n.initializer)) {
        for (const p of n.initializer.properties) if (ts.isPropertyAssignment(p)) add(p.initializer);
      }
      ts.forEachChild(n, visit);
    };
    visit(src);
  }
  return out;
}
