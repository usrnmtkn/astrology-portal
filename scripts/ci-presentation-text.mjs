import {lstatSync,readFileSync} from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {baseSource,phaseSource} from './ci-calendar-presentation.mjs';

// Only presentation sources are eligible. Server inputs, records used to
// publish content, generated bundles and timing tables retain normal selection.
const source = /^(?:apps\/(?:admin|web)\/src|src\/shared\/(?:components|features))\/.+\.(?:[cm]?[jt]sx?|json)$/u;
const excluded = /(?:\/(?:services|assets|generated|fallbackArchitectureV3|canonicalContent)\/|\.d\.[cm]?ts$|(?:\.generated|Identity|SourceKeys|PublicationState|Timing|Schema|Validation|RequestPolicy|Credentials?)\.[^.]+$)/u;
const displayName = /(?:^|[a-z0-9_])(?:Label|Title|Heading|Subtitle|Subheading|Description|Introduction|Caption|Summary|Tooltip|Placeholder|Message|Hint|HelpText|ButtonText|LinkText|EmptyText|Copy|Paragraph|Prose|Excerpt|Body|Text|DisplayName)$/u;
const dictionary = /(?:Labels|Titles|Headings|Descriptions|Captions|Tooltips|Messages|Paragraphs)$/u;
const attributes = new Set(['aria-label','aria-description','aria-valuetext','alt','title','placeholder']);
const named = name=>name&&(ts.isIdentifier(name)||ts.isStringLiteral(name))?name.text:'';
// Normalize common constant styles (SAVE_LABEL, empty_message, saveLabel).
const capitalized = name=>name.split('_').map(part=>part.slice(0,1).toUpperCase()+
  (part===part.toUpperCase()?part.slice(1).toLowerCase():part.slice(1))).join('');
const display = name=>displayName.test(capitalized(name));
const plural = name=>dictionary.test(capitalized(name));

function supported(file) {
  // These client helpers also contain calculations. Only their named
  // display outputs qualify, with conditionals and numeric work held fixed.
  if(/^apps\/web\/src\/services\/(?:astrologyDisplay|zodiacWheelFacts)\.ts$/u.test(file))return true;
  return source.test(file)&&!excluded.test(file)&&file!==phaseSource&&
    !file.endsWith('/cmsSurfaceOverrides.ts')&&!file.endsWith('/calendarPlanetaryHours.ts');
}

function visibleChild(parent) {
  if(ts.isJsxFragment(parent))return true;
  if(!ts.isJsxElement(parent))return false;
  const tag=parent.openingElement.tagName.getText();
  if(['script','style','textarea'].includes(tag))return false;
  // An option without an explicit value submits its visible text.
  return tag!=='option'||parent.openingElement.attributes.properties.some(attr=>
    ts.isJsxAttribute(attr)&&named(attr.name)==='value'&&attr.initializer);
}

function dataField(node,file,list) {
  const field=named(node.name);
  if(!field)return false;
  // Follow only literal records, never request bodies or options passed to a call.
  let root=node.parent;
  while(ts.isPropertyAssignment(root.parent)||ts.isObjectLiteralExpression(root.parent)||
    ts.isArrayLiteralExpression(root.parent)||ts.isAsExpression(root.parent)||
    ts.isSatisfiesExpression(root.parent)||ts.isParenthesizedExpression(root.parent))root=root.parent;
  const owner=root.parent;
  const json=file.endsWith('.json');
  if(!json&&!(ts.isVariableDeclaration(owner)&&owner.initializer===root)&&!ts.isReturnStatement(owner)&&
      !(ts.isArrowFunction(owner)&&owner.body===root))return false;
  if(json) {
    for(let p=node.parent;p;p=p.parent)if(ts.isPropertyAssignment(p)&&named(p.name)==='provenance')return false;
    if(file.endsWith('/skyMoonSummaryBank.json'))return ['regular','newMoon','fullMoon','solarEclipse','lunarEclipse'].includes(field);
    if(file.endsWith('/skyDailySummaryClauses.json'))return ['sun','moon'].includes(named(node.parent.parent.name));
    if(/\/skyDailySummary(?:Legacy)?Assembly\.json$/u.test(file))return node.parent===root&&field!=='layout';
  }
  if(ts.isVariableDeclaration(owner)&&/(?:payload|request|query|options|headers)$/iu.test(named(owner.name)))return false;
  if(list)return plural(field);
  if(display(field))return true;
  const container=node.parent.parent;
  if(ts.isPropertyAssignment(container)&&plural(named(container.name)))return true;
  return ts.isVariableDeclaration(owner)&&node.parent.getStart()===root.getStart()&&
    (plural(named(owner.name))||named(owner.name)==='skyAspectVerbs');
}

// Only output positions qualify. A condition, property key, function argument,
// template expression, operand used as a switch or attribute like href never does.
function output(node,file) {
  let list=false;
  for(let p=node.parent;p;node=p,p=p.parent) {
    if(ts.isParenthesizedExpression(p)||ts.isAsExpression(p)||ts.isSatisfiesExpression(p)||
       ts.isConditionalExpression(p)&&p.condition!==node||
       ts.isBinaryExpression(p)&&p.right===node&&[ts.SyntaxKind.AmpersandAmpersandToken,
         ts.SyntaxKind.BarBarToken,ts.SyntaxKind.QuestionQuestionToken].includes(p.operatorToken.kind))continue;
    if(ts.isJsxExpression(p)&&!p.dotDotDotToken) {
      if(!ts.isJsxAttribute(p.parent))return visibleChild(p.parent);
      continue;
    }
    if(ts.isJsxAttribute(p)&&p.initializer===node) {
      const key=named(p.name);
      return attributes.has(key)||display(key);
    }
    if(ts.isArrayLiteralExpression(p)){list=true;continue;}
    if(ts.isPropertyAssignment(p)&&p.initializer===node)
      return dataField(p,file,list);
    if(ts.isVariableDeclaration(p)&&p.initializer===node&&ts.isIdentifier(p.name))
      return !!(p.parent.flags&ts.NodeFlags.Const)&&(list?plural:display)(p.name.text);
    if(ts.isReturnStatement(p)) {
      while(p&&!ts.isFunctionLike(p))p=p.parent;
      if(!p)return false;
      if(ts.isFunctionDeclaration(p)||ts.isMethodDeclaration(p))return display(named(p.name));
      return ts.isVariableDeclaration(p.parent)&&display(named(p.parent.name));
    }
    if(ts.isArrowFunction(p)&&p.body===node&&ts.isVariableDeclaration(p.parent))
      return display(named(p.parent.name));
    return false;
  }
  return false;
}

// Keep placeholders, markup and link targets intact, even inside one literal.
const protectedText = /(?:https?:\/\/|mailto:|tel:|www\.)[^\s)]+|\]\([^)]*\)|<[^>]*>|\{[^{}]*\}|\$\d+|%(?:\d+\$)?[sdif]|\b[\w.+-]+@[\w.-]+\.\w+|(?:^|\s)(?:#|\/)[\w/?&=.-]+|[{}<>]/gu;

function shape(file,text) {
  if(file.endsWith('.json'))try{JSON.parse(text);}catch{return;}
  const ast=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);
  if(ast.parseDiagnostics.length)return;
  const parts=[];
  let cursor=0;
  function visit(node) {
    let start,end;
    if(ts.isJsxText(node)&&visibleChild(node.parent)) {
      start=node.pos;end=node.end;
    } else if((ts.isStringLiteral(node)||ts.isNoSubstitutionTemplateLiteral(node))&&output(node,file)) {
      start=node.getStart(ast)+1;end=node.end-1;
    } else if(ts.isTemplateHead(node)||ts.isTemplateMiddle(node)||ts.isTemplateTail(node)) {
      const template=ts.isTemplateHead(node)?node.parent:node.parent.parent;
      if(ts.isTemplateExpression(template)&&output(template,file)) {
        start=node.getStart(ast)+1;end=node.end-(ts.isTemplateTail(node)?1:2);
      }
    }
    if(start!==undefined&&node.text.trim()) {
      parts.push(text.slice(cursor,start),node.kind,node.text.match(protectedText)??[]);
      cursor=end;
    }
    ts.forEachChild(node,visit);
  }
  visit(ast);
  if(parts.length)return JSON.stringify([...parts,text.slice(cursor)]);
}

export function onlyPresentationText(file,before,after) {
  if(!supported(file)||typeof before!=='string'||typeof after!=='string'||before===after)return false;
  const previous=shape(file,before);
  return previous!==undefined&&previous===shape(file,after);
}

// Pin actual reader/Studio journeys in addition to the import graph. Each
// route uses the same paths whether copy lives in JSX, a helper or a catalog.
const reader = [
  [/skyDebility/iu,['handoff-v4-states','sky-dignity-visibility']],
  [/content\/sky(?:DailySummary|MoonSummary)/iu,['sky-daily-summary','sky-summary-paragraphs','sky-summary-studio','calendar-day-summary']],
  [/skyMotionLabels/iu,['sky-daily-summary','calendar-day-summary']],
  [/sky.*(?:placement|detail|ingress)/iu,['sky-placement-date-labels','sky-detail-module-contract']],
  [/sky|retrograde|astrologyDisplay/iu,['sky-daily-summary','sky-summary-paragraphs']],
  [/journal/iu,['calendar-journal-handoff']],
  [/calendar.*hour/iu,['calendar-planetary-hours']],
  [/calendar.*(?:moon|lunation)/iu,['calendar-moon-ui']],
  [/calendar/iu,['calendar-day-summary','calendar-month-overview']],
  [/friends?.*(?:feed|transit)/iu,['friends-feed-exact','friends-feed-range-labels']],
  [/friends?|bondEffect|relationship|composite|connectionTransit|frictionFlow/iu,['friends-directory-handoff','friends-pair-forecast']],
  [/horoscope/iu,['horoscope-reader-ux']],
  [/learn|astro101/iu,['astro-101-learn','learn-article-discovery']],
  [/article/iu,['article-library','article-navigation-stability']],
  [/reports?/iu,['reports-handoff','report-library-ui']],
  [/charts\/|wheelTooltip|zodiacWheel/iu,['chart-table-viewport','interactive-zodiac-wheel']],
  [/you|natal|personalTransit|emptyHouse/iu,['you-transit-card-flow','chart-table-viewport']],
  [/auth|signup|login/iu,['reader-viewport-containment','overlay-viewport']],
  [/account|settings|themeControls/iu,['reader-viewport-containment','empty-error-viewport']],
  [/modal|dialog/iu,['modal-focus','overlay-viewport']],
  [/loading|skeleton/iu,['loading-handoff']],
  [/tooltip|toast/iu,['tooltip-toast-viewport']],
  [/unavailable|error/iu,['reader-unavailable-design','empty-error-viewport']],
  [/prose|writing|card/iu,['body-paragraph-type','card-typography']]
];
const studio = [
  [/AdminAccessGate/u,['studio-startup']],
  [/calendar/iu,['calendar-workspace']],
  [/horoscope/iu,['horoscope-writing']],
  [/sky/iu,['sky-summary-studio']],
  [/variable/iu,['studio-variable-availability']],
  [/composite/iu,['studio-composite-review']],
  [/filter|form/iu,['studio-filter-form-layout']]
];

export function presentationJourneys(file) {
  const admin=file.startsWith('apps/admin/');
  const feature=file.match(/\/features\/([^/]+)\//u)?.[1];
  const routes=admin?studio:reader;
  const find=path=>routes.find(([pattern])=>pattern.test(path));
  const matches=find(file);
  const parent=feature&&find(feature);
  // A nested component can serve two areas (e.g. relationship settings).
  // Keep the enclosing screen when the filename points to another family.
  const enclosing=parent&&parent!==matches?parent[1]:[];
  const names=matches?.[1]??(admin?['studio-section-visibility']:['header-navigation-overflow','reader-viewport-containment']);
  const specs=[...new Set([...names,...enclosing])].map(name=>'tests/visual/'+name+'.spec.ts');
  if(admin)specs.push('tests/visual/studio-wide-readability.spec.ts');
  if(file.endsWith('/AdminAccessGate.tsx'))specs.push('tests/studio-auth/studio-owner-login.spec.ts');
  return specs;
}

export function presentationOnly(root,base,file,readBase=baseSource) {
  if(!supported(file))return false;
  const target=path.join(root,file);
  const stat=lstatSync(target,{throwIfNoEntry:false});
  if(!stat?.isFile()||(stat.mode&0o111))return false;
  return onlyPresentationText(file,readBase(root,base,file),readFileSync(target,'utf8'));
}
