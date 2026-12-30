import {lstatSync,readFileSync} from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import ts from 'typescript';
import {baseSource} from './ci-calendar-presentation.mjs';

// A class needs both a matching source surface and a known rendered journey.
// Pin the journeys that exercise each control, including role-based tests.
// Selector and renderer evidence is added separately for changed classes.
const contracts = {
  horoscopes: [
    [/^horoscope-page$/u, ['horoscope-header-navigation','design-handoff-pages'], undefined,
      ({selectors,methods})=>selectors.has('horoscope-edition-arrow')||
        selectors.has('horoscope-periods')&&methods.has('boundingBox')],
    [/^horoscope-all-planets$/u, ['planetary-horoscope-navigation','dated-planetary-horoscopes'],
      ({buttons})=>buttons.has('Back')||buttons.has('All planets')],
    [/^horoscope-planet-/u, ['planetary-horoscope-navigation','dated-planetary-horoscopes']],
    [/^horoscope-periods$/u, ['horoscope-header-navigation','horoscope-reader','design-handoff-pages']],
    [/^horoscope-edition-/u, ['horoscope-header-navigation','horoscope-reader','planetary-horoscope-navigation']],
    [/^horoscope-context\b/u, ['design-handoff-pages']],
    [/^horoscope-empty\b/u, ['empty-error-viewport','horoscope-reader-ux']],
    [/^horoscope-(?:signs?|personal-signs|explore|timing-note)\b/u, ['horoscope-reader-ux','horoscope-monthly']],
    [/^horoscope-(?:reading|prose|weekday|year|date|controls|passage)\b/u,
      ['horoscope-reader-ux','horoscope-monthly','planetary-horoscope-navigation','body-paragraph-type']]
  ],
  friends: [
    [/^friends?-(?:directory|chart|page|layout|toolbar)/u,
      ['friends-directory-handoff','design-handoff-pages','visual-regression-baseline','connection-transit-separation']],
    [/^friends?-feed-/u, ['friends-feed-exact','friends-feed-range-labels']],
    [/^friend-(?:detail|profile)-/u, ['friends-directory-handoff','friends-pair-forecast']]
  ],
  sky: [
    [/^date-picker-/u, ['date-picker-confirmation']],
    [/^sky-(?:daily-summary|today-ledger|lunar-pills)/u, ['sky-daily-summary','sky-summary-paragraphs']]
  ],
  calendar: [[/^calendar-subscribe(?:__|$)/u, ['calendar-subscriptions']]],
  'you|profile': [
    [/^you-transit-flow$/u, ['you-transit-card-flow']],
    [/^you-transit-group(?:__|$)/u, ['design-handoff-pages']]
  ],
  'signup|login|auth': [[/^auth-flow-/u, ['signup-auth-continuity','design-handoff-pages']]],
  'learn|guide': [[/^learn-(?:page|content-column|article-|chapter-)/u, ['astro-101-learn','learn-article-discovery']]],
  'reports?': [[/^report-library/u, ['report-library-ui','reports-handoff']]],
  account: [[/^account-(?:page|overview)/u, ['design-handoff-pages']]],
  settings: [[/^settings-(?:page|group)/u, ['design-handoff-pages']]],
  studio: [
    [/^admin-filter-disclosure(?:-|$)/u, ['studio-filter-form-layout','content-dashboard-admin-user-flows']],
    [/^admin-access-gate(?:-|$)/u, ['studio-startup','content-studio-needs-attention']]
  ]
};

// Compare the full cascade in order, including media boundaries. A rule
// deletion must contribute its OLD selectors, even if no trace remains.
function cssEntries(source) {
  const entries=[];
  function visit(node) {
    if(node.type==='atrule'&&node.name==='media'&&node.nodes) {
      entries.push({text:'@media '+node.params+'{'});
      node.nodes.forEach(visit);
      entries.push({text:'}'});
    } else entries.push({text:node.toString(),node});
  }
  postcss.parse(source).nodes.forEach(visit);
  return entries;
}

function cssChanges(before,after) {
  const a=cssEntries(before),b=cssEntries(after);
  let start=0;
  while(start<a.length&&start<b.length&&a[start].text===b[start].text)start++;
  while(a.length>start&&b.length>start&&a.at(-1).text===b.at(-1).text){a.pop();b.pop();}
  const groups=new Set(),properties=new Map(),specific=new Set();
  // Disjoint declaration edits can surround unchanged shared rules. Compare
  // by position when aligned, and keep both sides of insertions/removals.
  const changed=(entries,other)=>entries.slice(start).flatMap((entry,i)=>{
    const opposite=entries.length===other.length?other[start+i]:undefined;
    return entry.text===opposite?.text?[]:[{node:entry.node,other:opposite?.node}];
  });
  for(const {node,other} of [...changed(a,b),...changed(b,a)]) {
    if(node?.type!=='rule'||node.nodes.some(n=>n.type!=='decl'||n.prop.startsWith('--')||/url\(/iu.test(n.value)))return;
    for(const selector of node.selectors) {
      // Descendants stay inside the owned element. Siblings, nesting,
      // functional selectors and unscoped branches require normal selection.
      const match=/^\.([\w-]+)[ .>:#\w-]*$/u.exec(selector);
      if(!match)return;
      groups.add(match[1]);
      if(node.parent.type==='atrule'||selector.includes(':'))specific.add(match[1]);
      if(!properties.has(match[1]))properties.set(match[1],new Set());
      for(const [i,decl] of node.nodes.entries()) {
        if(other?.selector===node.selector&&other.nodes?.[i]?.toString()===decl.toString())continue;
        properties.get(match[1]).add(decl.prop);
      }
    }
  }
  return {groups:[...groups].map(name=>[name]),properties,specific};
}

const literal=attr=>ts.isJsxAttribute(attr)&&attr.initializer&&ts.isStringLiteral(attr.initializer);
const name=attr=>ts.isJsxAttribute(attr)&&attr.name.getText();

// A static button caption may gain a plain span and a decorative icon may
// change size. Keep the button type, handler, icon identity and all other
// props verbatim. Never normalize an expression or a custom component prop.
function buttonSlot(node,icons) {
  const attrs=node.openingElement.attributes.properties;
  if(!attrs.some(a=>name(a)==='type'&&literal(a)&&a.initializer.text==='button')||
    attrs.some(ts.isJsxSpreadAttribute))return;
  const fixed=[];
  for(const attr of attrs) {
    if(literal(attr)&&['aria-label','aria-description'].includes(name(attr)))continue;
    if(name(attr)!=='className')fixed.push(attr.getText());
  }
  for(const child of node.children) {
    if(ts.isJsxText(child))continue;
    if(ts.isJsxElement(child)&&child.openingElement.tagName.getText()==='span'&&
      !child.openingElement.attributes.properties.length&&child.children.every(ts.isJsxText))continue;
    if(ts.isJsxSelfClosingElement(child)&&icons.has(child.tagName.getText())&&
      child.attributes.properties.some(a=>name(a)==='aria-hidden'&&literal(a)&&a.initializer.text==='true')) {
      fixed.push(child.tagName.getText(),child.attributes.properties.filter(a=>
        !(name(a)==='size'&&a.initializer&&ts.isJsxExpression(a.initializer)&&
          a.initializer.expression&&ts.isNumericLiteral(a.initializer.expression))).map(a=>a.getText()));
    } else return;
  }
  const label=attrs.find(a=>name(a)==='aria-label'&&literal(a))?.initializer.text;
  const caption=node.children.map(child=>ts.isJsxText(child)?child.text:
    ts.isJsxElement(child)?child.children.map(part=>part.text).join(''):'').join('');
  return {fixed,label:(label??caption).trim().replace(/\s+/gu,' ')};
}

function jsxShape(file,source) {
  const ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true);
  if(ast.parseDiagnostics.length)return;
  const icons=new Set(),parts=[],slots=[];
  let cursor=0;
  function record(slot,attr,button) {
    parts.push(source.slice(cursor,slot.getStart()),button?.fixed??null);
    slots.push({classes:attr.initializer.text.split(/\s+/u),text:slot.getText(),label:button?.label});
    cursor=slot.end;
  }
  function visit(node) {
    if(ts.isImportDeclaration(node)&&node.moduleSpecifier.text==='lucide-react') {
      const bindings=node.importClause?.namedBindings;
      if(bindings&&ts.isNamedImports(bindings))for(const spec of bindings.elements)icons.add(spec.name.text);
    }
    if(ts.isJsxElement(node)&&node.openingElement.tagName.getText()==='button') {
      const attrs=node.openingElement.attributes.properties.filter(a=>name(a)==='className');
      const button=attrs.length===1&&literal(attrs[0])&&buttonSlot(node,icons);
      if(button)return record(node,attrs[0],button);
    }
    if(literal(node)&&name(node)==='className'&&/^[a-z][a-z0-9]*$/u.test(node.parent.parent.tagName.getText())) {
      return record(node.initializer,node);
    }
    ts.forEachChild(node,visit);
  }
  visit(ast);
  return {code:JSON.stringify([...parts,source.slice(cursor)]),slots};
}

function jsxChanges(file,before,after) {
  const a=jsxShape(file,before),b=jsxShape(file,after);
  if(!a||!b||a.code!==b.code)return;
  const groups=[],changedClasses=new Set(),buttonNames=new Map();
  for(const [i,slot] of a.slots.entries()) {
    const next=b.slots[i];
    if(slot.text===next.text)continue;
    // A retained class identifies the rendered control, but locators using it
    // as an ancestor still work. Only added/removed tokens change membership.
    const group=new Set([...slot.classes,...next.classes]);
    groups.push(group);
    buttonNames.set(group,[slot.label,next.label].filter(Boolean));
    for(const value of group)if(slot.classes.includes(value)!==next.classes.includes(value))changedClasses.add(value);
  }
  return {groups,changedClasses,buttonNames};
}

export function classifyUiPresentation(surface,file,before,after) {
  if(!contracts[surface]||!before||!after||before===after)return;
  let changes;
  try {
    changes=file.endsWith('.css')?cssChanges(before,after):jsxChanges(file,before,after);
  } catch {return;}
  if(!changes?.groups.length)return;
  const classes=new Set(),changedClasses=new Set(),specs=new Set(),controls=[];
  for(const group of changes.groups) {
    const control={classes:new Set(),changedClasses:new Set(),specs:new Set(),indirect:[],related:[]};
    const labels=changes.buttonNames?.get(group);
    if(labels?.length) {
      control.labels=labels;
      control.indirect.push(({buttons})=>labels.some(label=>buttons.has(label)));
    }
    for(const value of group)for(const [pattern,names,matchCase,related] of contracts[surface])if(pattern.test(value)) {
      if(matchCase)control.indirect.push(matchCase);
      if(related)control.related.push(related);
      if(changes.specific?.has(value))control.keepMatrix=true;
      if(changes.properties&&!matchCase)control.properties=changes.properties.get(value);
      control.classes.add(value);
      classes.add(value);
      if(changes.changedClasses?.has(value)){control.changedClasses.add(value);changedClasses.add(value);}
      for(const name of names)control.specs.add('tests/visual/'+name+'.spec.ts');
    }
    if(!control.classes.size)return;
    for(const file of control.specs)specs.add(file);
    controls.push(control);
  }
  return {classes,changedClasses,specs:[...specs],controls};
}

export function uiPresentation(root,base,file,surface,readBase=baseSource) {
  if(!contracts[surface])return;
  const target=path.join(root,file),stat=lstatSync(target,{throwIfNoEntry:false});
  if(!stat?.isFile()||(stat.mode&0o111))return;
  return classifyUiPresentation(surface,file,readBase(root,base,file),readFileSync(target,'utf8'));
}
