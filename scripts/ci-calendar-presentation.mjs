import {execFileSync} from 'node:child_process';
import {lstatSync,readFileSync} from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import ts from 'typescript';

export const phaseSource = 'apps/web/src/features/calendar/calendarPhaseReadings.ts';
export const hourSource = 'api/_lib/calendar-planetary-hour-readings.ts';
const styles = new Set(['apps/web/src/styles/lunar-calendar.css','apps/web/src/styles/calendar-planetary-hours.css']);
const phaseKeys = ['new-moon','waxing-crescent','first-quarter','waxing-gibbous','full-moon','disseminating','last-quarter','balsamic'];
const rulers = new Set(['Sun','Moon','Mercury','Venus','Mars','Jupiter','Saturn']);

// Compare the code surrounding approved prose slots. No module is imported or evaluated.
function readingShape(file, source, detailOnly=false) {
  const tree = ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true);
  if (tree.parseDiagnostics.length) return;
  const slots = [];
  function prose(node) {
    if (!ts.isStringLiteral(node) || !node.text.trim()) return false;
    slots.push(node);
    return true;
  }
  if (file === phaseSource) {
    const [statement] = tree.statements;
    if (tree.statements.length !== 1 || !ts.isVariableStatement(statement)) return;
    const record = statement.declarationList.declarations[0].initializer;
    if (!record || !ts.isObjectLiteralExpression(record) || record.properties.length !== phaseKeys.length) return;
    // Only this complete literal form is safe even at the first addition of the module.
    if (source.slice(statement.getStart(),record.getStart()).trim() !== 'export const calendarPhaseReadings: Readonly<Record<string, string>> =' ||
        source.slice(record.end).trim() !== ';') return;
    for (const [i,entry] of record.properties.entries()) {
      if (!ts.isPropertyAssignment(entry) || !ts.isStringLiteral(entry.name) || entry.name.text !== phaseKeys[i]) return;
      const join = entry.initializer;
      if (!ts.isCallExpression(join) || join.questionDotToken || join.typeArguments ||
          !ts.isPropertyAccessExpression(join.expression) || join.expression.questionDotToken ||
          join.expression.name.text !== 'join' || join.arguments.length !== 1 ||
          !ts.isStringLiteral(join.arguments[0]) || join.arguments[0].text !== '\n\n') return;
      const lines = join.expression.expression;
      if (!ts.isArrayLiteralExpression(lines) || !lines.elements.length || !lines.elements.every(prose)) return;
    }
  } else {
    function visit(node,keys) {
      if (ts.isSatisfiesExpression(node)) return visit(node.expression,keys);
      if (ts.isObjectLiteralExpression(node)) {
        for (const entry of node.properties) {
          if (!ts.isPropertyAssignment(entry) || !(ts.isStringLiteral(entry.name)||ts.isIdentifier(entry.name))) return false;
          if (!visit(entry.initializer,[...keys,entry.name.text])) return false;
        }
      } else if (ts.isArrayLiteralExpression(node)) {
        return node.elements.every((child,index)=>visit(child,[...keys,index]));
      } else {
        const [table,group,ruler,field] = keys;
        const reading = table === 'planetaryHourReadings' && group === 'rulers' && rulers.has(ruler) &&
          (keys.length === 4 || (keys.length === 5 && field === 'daytime')) && ['preview','schedule','ritual'].includes(keys.at(-1));
        const contact = table === 'planetaryHourContacts' && rulers.has(group) && Number.isInteger(ruler) && keys.length === 4 && field === 'body';
        if (detailOnly) {
          // Contact guidance and the Calendar preview must remain byte-identical.
          if (reading && keys.at(-1) !== 'preview') return prose(node);
        } else if (reading || contact) return prose(node);
        return ts.isStringLiteral(node);
      }
      return true;
    }
    for (const stmt of tree.statements) if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (!decl.initializer || !visit(decl.initializer,[decl.name.text])) return;
      }
    }
  }
  if (!slots.length) return;
  // Keep delimiters, keys, text outside these slots, and expression boundaries intact.
  const code = [];
  let cursor = 0;
  for (const node of slots) {
    code.push(source.slice(cursor,node.getStart()));
    cursor = node.end;
  }
  code.push(source.slice(cursor));
  // The heading comment above the hour table documents the editorial revision.
  if (file === hourSource && !detailOnly) code[0] = code[0].replace(/^\/\/ (?:Verbatim )?Calendar readings,.*$/mu,'');
  return {code:JSON.stringify(code),values:slots.map(node=>node.text)};
}

const lengthOrToken = /^(?:var\(--[a-zA-Z0-9_-]+\)|-?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|%)?)$/u;
function safeStyleValue(value) {
  const parts=value.split(/ +/u);
  return /^#[a-fA-F0-9]{3,8}$/u.test(value) || parts.length<=4 && parts.every(part=>lengthOrToken.test(part));
}

function styleScope(before,after) {
  const features = new Set();
  const a = postcss.parse(before), b = postcss.parse(after);
  const first = [], second = [];
  a.walkDecls(d=>first.push(d)); b.walkDecls(d=>second.push(d));
  if (first.length !== second.length) return;
  for (const [index,node] of second.entries()) {
    const original = first[index];
    if (node.value === original.value) continue;
    if (node.raws.value || original.raws.value || node.parent.type !== 'rule' || node.important || original.important ||
        !/^(?:(?:padding|margin)(?:-(?:top|bottom|left|right|inline|block))?|(?:row-|column-)?gap|font-(?:size|weight)|letter-spacing|line-height|border-radius|color|background-color)$/u.test(node.prop)) return;
    if (!safeStyleValue(original.value) || !safeStyleValue(node.value)) return;
    for (const selector of node.parent.selectors) {
      if (/[:~+&]|\\/u.test(selector)) return;
      if (/^\.planetary-[\w-]+/u.test(selector)) features.add('hour');
      else if (/^\.calendar-(?:phase|moon-sign|moon-reader|kind-label|sky-card)(?:[-_\s.]|$)/u.test(selector)) features.add('phase');
      else return;
    }
    node.value = original.value;
  }
  // Rules, global styles, at-rules, custom properties and everything else must be byte-identical.
  if (!features.size || b.toString() !== before) return;
  return [...features];
}

export function classifyCalendarPresentation(file,before,after) {
  if (typeof after !== 'string' || !after || before === after) return;
  if (styles.has(file)) {
    if (!before) return;
    try { return styleScope(before,after); } catch { return; }
  }
  if (file !== phaseSource && file !== hourSource) return;
  const current = readingShape(file,after);
  if (!current) return;
  if (file === phaseSource && before === null) return ['phase'];
  const prior = before && readingShape(file,before);
  if (!prior || prior.code !== current.code || prior.values.every((v,i)=>v===current.values[i])) return;
  // A reassignment between signs, rulers or paragraphs deserves the broader checks.
  if (current.values.some((v,i)=>prior.values[i]!==v && prior.values.includes(v))) return;
  return [file === phaseSource?'phase':'hour'];
}

// Called only after the ordinary Calendar classifier has verified every slot,
// including the prohibition on moving copy between rulers.
export function unchangedOutsideHourDetail(before,after) {
  const prior=readingShape(hourSource,before,true);
  return !!prior && prior.code===readingShape(hourSource,after,true)?.code;
}

export function baseSource(root,base,file) {
  if (!/^[a-f0-9]{40}$/u.test(base)) return;
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const entry=git('ls-tree',base,'--',file);
  if (entry && !entry.startsWith('100644 blob ')) return;
  return entry?git('show',base+':'+file):null;
}

export function calendarPresentation(root,base,file,readBase=baseSource) {
  if (![phaseSource,hourSource].includes(file) && !styles.has(file)) return;
  const source=path.join(root,file);
  if (!lstatSync(source,{throwIfNoEntry:false})?.isFile()) return;
  return classifyCalendarPresentation(file,readBase(root,base,file),readFileSync(source,'utf8'));
}

// Match the two final edition pins as a pair, in their original position.
// The required hour-copy command independently recomputes both from the book.
export function hourEditionOnly(root,base,file,readBase=baseSource) {
  const target=path.join(root,file);
  const info=lstatSync(target,{throwIfNoEntry:false});
  if(!info?.isFile() || (info.mode & 0o111))return false;
  const before=readBase(root,base,file),after=readFileSync(target,'utf8');
  const pins=/\n  assert\.equal\(source\.split\(\/\\s\+\/u\)\.length, [1-9]\d*\);\n  assert\.equal\(createHash\("sha256"\)\.update\(source\)\.digest\("hex"\), "([a-f0-9]{64})"\);\n\}\n?$/u;
  const old=typeof before==='string' && pins.exec(before),current=pins.exec(after);
  if(!old || !current || old[1]===current[1])return false;
  const edition=/(\nexport async function verifyHourReadings\(\) \{\n  \/\/ The )[A-Za-z0-9 ,.-]+( Pin paragraph boundaries, headings,\n  \/\/ typographic punctuation and order\.)/u;
  const stable=(source,match)=>source.slice(0,match.index).replace(edition,'$1$2');
  return stable(before,old)===stable(after,current);
}
